import json
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

app = FastAPI(title="Typeform Builder")
root = Path(__file__).resolve().parent
database = os.getenv("DATABASE_PATH", str(root / "forms.db"))


class Question(BaseModel):
    id: str = Field(pattern=r"^[\w-]{1,64}$")
    kind: Literal["Short text", "Long text", "Multiple choice", "Dropdown",
                  "Email", "Number", "Yes/No", "Rating"]
    title: str = Field(max_length=500)
    description: str = Field(default="", max_length=2000)
    required: bool = False
    options: list[str] = Field(default_factory=list, max_length=100)


class Form(BaseModel):
    title: str = Field(min_length=1, max_length=150, pattern=r"\S")
    questions: list[Question] = Field(max_length=100)
    color: str = Field(default="#2563eb", pattern="^#[0-9a-fA-F]{6}$")
    thanks: str = Field(default="Thanks for your time!", max_length=300)
    published: bool = False
    version: int = 0
    cover: int = Field(default=0, ge=0, le=5)


class Submission(BaseModel):
    version: int
    answers: dict[str, str]


def connect():
    db = sqlite3.connect(database, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def validate(form):
    if len({q.id for q in form.questions}) != len(form.questions):
        raise HTTPException(422, "Duplicate question IDs")
    if not form.published:
        return
    if not form.questions or not form.thanks.strip():
        raise HTTPException(422, "Add a question and a thank-you message")
    for i, q in enumerate(form.questions, 1):
        if not q.title.strip():
            raise HTTPException(422, f"Give question {i} a title")
        if q.kind in ("Multiple choice", "Dropdown"):
            labels = {s.strip() for s in q.options}
            if not labels or "" in labels or len(labels) != len(q.options):
                raise HTTPException(422, f"Enter distinct choices for question {i}")


def save(db, form, fid=None):
    validate(form)
    if fid is None:
        fid = uuid4().hex
        db.execute("INSERT INTO forms VALUES (?,0)", (fid,))
        form.version = 0
    cursor = db.execute("UPDATE forms SET current=current+1 WHERE id=? AND current=?",
                        (fid, form.version))
    if not cursor.rowcount:
        raise HTTPException(409, "Form changed. Reload before editing.")
    form.version += 1
    db.execute("INSERT INTO revisions(form,version,body) VALUES (?,?,?)",
               (fid, form.version, form.model_dump_json()))
    return {"id": fid, **form.model_dump()}


def read(db, fid):
    row = db.execute("""SELECT body FROM forms JOIN revisions
                        ON id=form AND current=version WHERE id=?""", (fid,)).fetchone()
    if not row:
        raise HTTPException(404, "Form unavailable")
    return Form.model_validate_json(row[0])


@app.get("/api/forms")
def forms():
    with closing(connect()) as db:
        return [{"id": r["id"], "count": r["n"], "updated": r["updated"],
                 **json.loads(r["body"])} for r in db.execute("""
            SELECT id, body, updated, (SELECT count(*) FROM responses s WHERE s.form=f.id) n
            FROM forms f JOIN revisions ON id=form AND current=version
            ORDER BY revisions.rowid DESC""")]


@app.post("/api/forms")
def create(form: Form):
    with closing(connect()) as db, db:
        return save(db, form)


@app.put("/api/forms/{fid}")
def update(fid: str, form: Form):
    with closing(connect()) as db, db:
        return save(db, form, fid)


@app.delete("/api/forms/{fid}")
def delete(fid: str):
    with closing(connect()) as db, db:
        db.execute("DELETE FROM forms WHERE id=?", (fid,))


@app.get("/api/forms/{fid}/responses")
def results(fid: str):
    with closing(connect()) as db:
        return [{"id": r["id"], "date": r["created"], "answers": json.loads(r["answers"]),
                 "questions": json.loads(r["body"])["questions"]}
                for r in db.execute("""SELECT * FROM responses JOIN revisions USING(form,version)
                                       WHERE form=? ORDER BY id DESC""", (fid,))]


@app.get("/api/public/{fid}")
def public(fid: str):
    with closing(connect()) as db:
        form = read(db, fid)
        if not form.published:
            raise HTTPException(404, "This form is closed")
        return form


def valid(q, value):
    if not value.strip():
        return not q.required
    if q.kind in ("Dropdown", "Multiple choice"):
        return value in q.options
    if q.kind == "Yes/No":
        return value in ("Yes", "No")
    if q.kind == "Rating":
        return value in list("12345")
    if q.kind == "Number":
        return re.fullmatch(r"-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)", value)
    if q.kind == "Email":
        return re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value)
    return True


@app.post("/api/public/{fid}")
def submit(fid: str, data: Submission):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        form = read(db, fid)
        if not form.published or data.version != form.version:
            raise HTTPException(409, "Form changed or closed. Please reload.")
        if data.answers.keys() - {q.id for q in form.questions}:
            raise HTTPException(422, "Unknown question")
        for i, q in enumerate(form.questions, 1):
            answer = data.answers.get(q.id, "")
            if len(answer) > 5000 or not valid(q, answer):
                raise HTTPException(422, f"Check your answer to question {i}")
        db.execute("INSERT INTO responses(form,version,answers) VALUES (?,?,?)",
                   (fid, form.version, json.dumps(data.answers)))
        return {"ok": True}


def initialize():
    with closing(connect()) as db, db:
        if db.execute("PRAGMA user_version").fetchone()[0]:
            return
        db.executescript("""
        BEGIN;
        CREATE TABLE forms(id TEXT PRIMARY KEY, current INTEGER NOT NULL);
        CREATE TABLE revisions(form TEXT REFERENCES forms ON DELETE CASCADE,
          version INTEGER, body TEXT NOT NULL CHECK(json_valid(body)),
          updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(form,version));
        CREATE TABLE responses(id INTEGER PRIMARY KEY, form TEXT, version INTEGER,
          answers TEXT NOT NULL CHECK(json_valid(answers)), created TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(form,version) REFERENCES revisions ON DELETE CASCADE);
        CREATE INDEX by_form ON responses(form,version);
        PRAGMA user_version=1;
        """)
        for index, title in reversed(list(enumerate([
                "Customer feedback", "Event registration", "Product research",
                "Team check-in", "Contact us", "Newsletter signup"]))):
            fields = [
                [("Short text", "What’s your first name?"), ("Rating", "How was your experience?"),
                 ("Multiple choice", "Where did you hear about us?", "Friends", "Social media", "Search"),
                 ("Long text", "What could we improve?")],
                [("Short text", "What’s your name?"), ("Email", "What’s your email address?"),
                 ("Dropdown", "Which day works best?", "Friday", "Saturday"),
                 ("Number", "How many guests are coming?"), ("Yes/No", "Will you join us for dinner?")],
                [("Multiple choice", "How often do you use our product?", "Daily", "Weekly", "Monthly")],
                [("Rating", "How was your week?"), ("Long text", "What went well?")],
                [("Email", "How can we reach you?"), ("Long text", "How can we help?")],
                [("Email", "Where should we send the newsletter?")]
            ][index]
            questions = [Question(id=str(i), kind=k, title=t, options=o, required=i == 0)
                         for i, (k, t, *o) in enumerate(fields)]
            form = Form(title=title, cover=index, questions=questions, published=index in (0, 1, 3))
            fid = save(db, form)["id"]
            for j in range([24, 12, 0, 8, 0, 0][index]):
                name = ["Sam", "Alex", "Jamie", "Riya", "Robin"][j % 5]
                values = [[name, str(5-j % 3), questions[2].options[j % 3] if index == 0 else "",
                           ["Faster delivery", "More colors", ""][j % 3]],
                          [name, f"{name.lower()}{j}@example.com", ["Friday","Saturday"][j%2],
                           str(j%3), ["Yes","No"][j%2]], [], [str(5-j%3), "Teamwork"]][index]
                db.execute("""INSERT INTO responses(form,version,answers,created)
                              VALUES (?,1,?,datetime('now',?))""",
                           (fid, json.dumps(dict(zip(map(str, range(len(values))), values))), f"-{j} hours"))


initialize()
dist = root.parent / "frontend" / "out"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))

