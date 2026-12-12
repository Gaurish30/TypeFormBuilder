from contextvars import ContextVar
from tempfile import TemporaryDirectory
from starlette.concurrency import run_in_threadpool
import logging
import secrets
import smtplib
import ssl
import time
from collections import deque
from email.message import EmailMessage

from fastapi import APIRouter, BackgroundTasks, Depends, Request
import base64
import json
from fastapi.responses import Response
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


password_file = root.parent / ".env.creator"
creator_password = os.getenv("CREATOR_PASSWORD") or (
    password_file.read_text().strip() if password_file.exists() else "")
sessions = {}
# Workspace selection comes from the session for management operations.
# Only public endpoints use the prefix of a published form ID.
demo_context = ContextVar("demo_context", default=None)
demos = {}
demo_ttl = 3600


def discard_demo(workspace):
    directory = demos.pop(workspace, None)
    if directory is not None:
        directory.cleanup()


def expire_sessions():
    now = time.monotonic()
    for key, (expiry, workspace) in list(sessions.items()):
        if expiry <= now:
            sessions.pop(key, None)
            discard_demo(workspace)


def set_session(request, response, duration, workspace=None):
    token = secrets.token_urlsafe(32)
    sessions[token] = (time.monotonic() + duration, workspace)
    response.set_cookie("creator", token, httponly=True, samesite="strict",
                        secure=bool(os.getenv("RENDER")) or request.url.scheme == "https",
                        max_age=duration, path="/api")
    return {"ok": True}
attempts = deque()
ttl = 12 * 3600


class Login(BaseModel):
    password: str = Field(max_length=512)


@app.middleware("http")
async def private_api(request: Request, call_next):
    expire_sessions()
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/login")
async def login(data: Login, request: Request, response: Response):
    now = time.monotonic()
    if len(creator_password) < 12:
        raise HTTPException(503, "Set CREATOR_PASSWORD to at least 12 characters on the server.")
    while attempts and attempts[0] < now - 60:
        attempts.popleft()
    if len(attempts) >= 15:
        raise HTTPException(429, "Too many attempts. Try again in a minute.")
    if not secrets.compare_digest(data.password.encode(), creator_password.encode()):
        attempts.append(now)
        raise HTTPException(401, "Incorrect password")
    return set_session(request, response, ttl)


@app.post("/api/demo")
async def start_demo(request: Request, response: Response):
    if request.cookies.get("creator") in sessions:
        raise HTTPException(409, "Sign out before starting a new demo.")
    if len(demos) >= 64:
        raise HTTPException(503, "All demo spaces are busy. Please try again later.")
    workspace = uuid4().hex
    directory = TemporaryDirectory(prefix="form-demo-", ignore_cleanup_errors=True)
    demos[workspace] = directory
    demo_context.set((workspace, directory))
    try:
        await run_in_threadpool(initialize)
    except BaseException:
        discard_demo(workspace)
        raise
    return set_session(request, response, demo_ttl, workspace)


async def public_workspace(fid: str):
    if fid.startswith("demo-"):
        workspace = fid.split("-", 2)[1]
        directory = demos.get(workspace)
        if not directory:
            raise HTTPException(404, "This demo has ended")
        demo_context.set((workspace, directory))


@app.post("/api/logout")
async def logout(request: Request, response: Response):
    _, workspace = sessions.pop(request.cookies.get("creator"), (0, None))
    discard_demo(workspace)
    response.delete_cookie("creator", path="/api")
    return {"ok": True}


async def require_creator(request: Request):
    expiry, workspace = sessions.get(request.cookies.get("creator"), (0, None))
    if expiry <= time.monotonic() or (workspace and workspace not in demos):
        raise HTTPException(401, "Sign in to your workspace")
    if workspace:
        demo_context.set((workspace, demos[workspace]))


creator = APIRouter(dependencies=[Depends(require_creator)])


def email_enabled():
    return not demo_context.get() and all(os.getenv(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "NOTIFY_EMAIL"))


def send_alert(title):
    try:
        message = EmailMessage()
        message["From"] = os.getenv("SMTP_FROM") or os.environ["SMTP_USER"]
        message["To"] = os.environ["NOTIFY_EMAIL"]
        message["Subject"] = "New form response"
        message.set_content(f"You received a submission for {title}. Sign in to your workspace to view Results.")
        port = int(os.getenv("SMTP_PORT", "465"))
        context = ssl.create_default_context()
        host = os.environ["SMTP_HOST"]
        client = (smtplib.SMTP_SSL(host, port, timeout=10, context=context)
                  if port == 465 else smtplib.SMTP(host, port, timeout=10))
        with client:
            if port != 465:
                client.starttls(context=context)
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            client.send_message(message)
    except Exception:
        logging.exception("Could not deliver creator notification")


class Question(BaseModel):
    id: str = Field(pattern=r"^[\w-]{1,64}$")
    kind: Literal["Short text", "Long text", "Multiple choice", "Dropdown",
                  "Email", "Number", "Yes/No", "Rating", "File upload"]
    title: str = Field(max_length=500)
    description: str = Field(default="", max_length=2000)
    when: str = ''
    jump: str = ''
    required: bool = False
    options: list[str] = Field(default_factory=list, max_length=100)


class Form(BaseModel):
    title: str = Field(min_length=1, max_length=150, pattern=r"\S")
    questions: list[Question] = Field(max_length=100)
    color: str = Field(default="#2563eb", pattern="^#[0-9a-fA-F]{6}$")
    background: str = Field(default="#ffffff", pattern="^#[0-9a-fA-F]{6}$")
    font: Literal["Inter", "Georgia", "Monospace"] = "Inter"
    thanks: str = Field(default="Thanks for your time!", max_length=300)
    collect: bool = False
    published: bool = False
    version: int = 0
    cover: int = Field(default=0, ge=0, le=5)


class Submission(BaseModel):
    version: int
    name: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=254)
    answers: dict[str, str]
    session: str | None = Field(default=None, pattern="^[a-f0-9-]{36}$")
    files: dict[str, str] = Field(default_factory=dict)


def connect():
    demo = demo_context.get()
    location = Path(demo[1].name) / "demo.db" if demo else database
    db = sqlite3.connect(location, timeout=10)
    if demo:
        db.execute("PRAGMA max_page_count=4096")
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
        if q.jump:
            allowed = {"Yes/No": ["Yes", "No"], "Rating": list("12345"),
                       "Dropdown": q.options, "Multiple choice": q.options}
            targets = {item.id for item in form.questions[i:]} | {"$end"}
            if q.when not in allowed.get(q.kind, []) or q.jump not in targets:
                raise HTTPException(422, f"Update logic on question {i}")
        if not q.title.strip():
            raise HTTPException(422, f"Give question {i} a title")
        if q.kind in ("Multiple choice", "Dropdown"):
            labels = {s.strip() for s in q.options}
            if not labels or "" in labels or len(labels) != len(q.options):
                raise HTTPException(422, f"Enter distinct choices for question {i}")


def save(db, form, fid=None):
    validate(form)
    if fid is None:
        demo = demo_context.get()
        fid = (f"demo-{demo[0]}-" if demo else "") + uuid4().hex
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


@creator.get("/api/forms")
def forms():
    with closing(connect()) as db:
        return [{"id": r["id"], "count": r["n"], "updated": r["updated"],
                 **json.loads(r["body"])} for r in db.execute("""
            SELECT id, body, updated, (SELECT count(*) FROM responses s WHERE s.form=f.id) n
            FROM forms f JOIN revisions ON id=form AND current=version
            ORDER BY revisions.rowid DESC""")]


@creator.post("/api/forms")
def create(form: Form):
    with closing(connect()) as db, db:
        return save(db, form)


@creator.put("/api/forms/{fid}")
def update(fid: str, form: Form):
    with closing(connect()) as db, db:
        return save(db, form, fid)


@creator.delete("/api/forms/{fid}")
def delete(fid: str):
    with closing(connect()) as db, db:
        db.execute("DELETE FROM forms WHERE id=?", (fid,))


@creator.get("/api/forms/{fid}/responses")
def results(fid: str):
    with closing(connect()) as db:
        return [{"id": r["id"], "date": r["created"], "name": r["name"],
                 "email": r["email"], "unread": bool(r["unread"]), "answers": json.loads(r["answers"]),
                 "questions": json.loads(r["body"])["questions"]}
                for r in db.execute("""SELECT * FROM responses JOIN revisions USING(form,version)
                                       LEFT JOIN inbox ON inbox.response=responses.id
                                       WHERE form=? ORDER BY id DESC""", (fid,))]


@creator.get("/api/inbox")
def inbox():
    with closing(connect()) as db:
        rows = db.execute("""SELECT form, count(*) AS total, sum(coalesce(unread,0)) AS unread
                             FROM responses LEFT JOIN inbox ON response=id GROUP BY form""")
        return {"demo": bool(demo_context.get()), "email": email_enabled(), "counts": {r["form"]: dict(r) for r in rows}}


@creator.post("/api/forms/{fid}/read/{rid}")
def mark_read(fid: str, rid: int):
    with closing(connect()) as db, db:
        db.execute("""UPDATE inbox SET unread=0 WHERE response IN
                      (SELECT id FROM responses WHERE form=? AND (id=? OR ?=0))""",
                   (fid, rid, rid))
        return {"ok": True}


@app.get("/api/public/{fid}", dependencies=[Depends(public_workspace)])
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


def route(form, answers):
    index = 0
    positions = {q.id: i for i, q in enumerate(form.questions)}
    while index < len(form.questions):
        q = form.questions[index]
        yield index + 1, q
        if q.jump and answers.get(q.id) == q.when:
            index = positions.get(q.jump, len(form.questions))
        else:
            index += 1


@creator.get("/api/forms/{fid}/partials")
def partials(fid: str):
    with closing(connect()) as db:
        return [{"id": r["rowid"], "date": r["updated"], "answers": json.loads(r["answers"]),
                 "questions": json.loads(r["body"])["questions"]}
                for r in db.execute("""SELECT p.rowid,p.updated,p.answers,r.body
                    FROM progress p JOIN revisions r USING(form,version)
                    WHERE form=? AND NOT completed ORDER BY p.updated DESC""", (fid,))]


@creator.get("/api/forms/{fid}/files/{rid}/{qid}")
def download(fid: str, rid: int, qid: str):
    with closing(connect()) as db:
        row = db.execute("""SELECT content FROM uploads JOIN responses ON response=id
                            WHERE form=? AND response=? AND question=?""", (fid, rid, qid)).fetchone()
        if not row:
            raise HTTPException(404, "Missing file")
        return Response(row[0], media_type="application/octet-stream",
                        headers={"Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff"})


def decode_file(name, encoded):
    if len(encoded) > 1398104 or not re.fullmatch(r"[^/\\\x00-\x1f]{1,150}\.(png|jpe?g|pdf)", name, re.I):
        raise HTTPException(422, "Choose a PNG, JPEG or PDF up to 1 MiB")
    try:
        raw = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise HTTPException(422, "Invalid file data")
    extension = name.rsplit(".", 1)[1].lower()
    signature = {"png": b"\x89PNG\r\n\x1a\n", "pdf": b"%PDF-"}.get(extension, b"\xff\xd8\xff")
    if len(raw) > 1048576 or not raw.startswith(signature):
        raise HTTPException(422, "Check file type and size")
    return raw


@app.post("/api/public/{fid}/progress", dependencies=[Depends(public_workspace)])
def progress(fid: str, data: Submission):
    if not data.session or data.files:
        raise HTTPException(422, "Invalid progress")
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        form = read(db, fid)
        if not form.published or data.version != form.version:
            raise HTTPException(409, "Form changed. Please reload.")
        fields = {q.id:q for _, q in route(form, data.answers) if q.kind != "File upload"}
        for key, value in data.answers.items():
            if key not in fields or len(value) > 5000 or not valid(fields[key], value):
                raise HTTPException(422, "Invalid partial response")
        db.execute("""INSERT INTO progress(form,version,session,answers) VALUES (?,?,?,?)
            ON CONFLICT(form,version,session) DO UPDATE SET answers=excluded.answers,
            updated=CURRENT_TIMESTAMP WHERE NOT completed""",
                   (fid, data.version, data.session, json.dumps(data.answers)))
        return {"ok": True}


@app.post("/api/public/{fid}", dependencies=[Depends(public_workspace)])
def submit(fid: str, data: Submission, tasks: BackgroundTasks):
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        form = read(db, fid)
        if not form.published or data.version != form.version:
            raise HTTPException(409, "Form changed or closed. Please reload.")
        name, email = data.name.strip(), data.email.strip()
        if form.collect and (not name or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)):
            raise HTTPException(422, "Please provide your name and a valid email")
        if not form.collect:
            name, email = "", ""
        path = list(route(form, data.answers))
        if data.answers.keys() - {q.id for _, q in path}:
            raise HTTPException(422, "Unknown or skipped question")
        uploads = {}
        for i, q in path:
            answer = data.answers.get(q.id, "")
            if q.kind == "File upload" and answer:
                uploads[q.id] = decode_file(answer, data.files.get(q.id, ""))
            if len(answer) > 5000 or not valid(q, answer):
                raise HTTPException(422, f"Check your answer to question {i}")
        if uploads.keys() != data.files.keys():
            raise HTTPException(422, "Unexpected upload")
        if data.session:
            cursor = db.execute("""INSERT INTO progress(form,version,session,answers,completed)
                VALUES (?,?,?,'{}',1) ON CONFLICT(form,version,session)
                DO UPDATE SET completed=1, answers='{}' WHERE NOT completed""",
                (fid, data.version, data.session))
            if not cursor.rowcount:
                return {"ok": True}
        rid = db.execute("INSERT INTO responses(form,version,answers) VALUES (?,?,?)",
                         (fid, form.version, json.dumps(data.answers))).lastrowid
        db.execute("INSERT INTO inbox(response,name,email) VALUES (?,?,?)", (rid, name, email))
        if email_enabled():
            tasks.add_task(send_alert, form.title)
        db.executemany("INSERT INTO uploads VALUES (?,?,?)",
                       [(rid, key, raw) for key, raw in uploads.items()])
        return {"ok": True}


def seed():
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


def initialize():
    seed()
    with closing(connect()) as db:
        db.executescript("""
    CREATE TABLE IF NOT EXISTS inbox(
      response INTEGER PRIMARY KEY REFERENCES responses ON DELETE CASCADE,
      name TEXT, email TEXT, unread INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS progress(
      form TEXT, version INTEGER, session TEXT, answers TEXT NOT NULL,
      updated TEXT DEFAULT CURRENT_TIMESTAMP, completed INTEGER DEFAULT 0,
      PRIMARY KEY(form,version,session),
      FOREIGN KEY(form,version) REFERENCES revisions ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS uploads(
      response INTEGER REFERENCES responses ON DELETE CASCADE,
      question TEXT, content BLOB NOT NULL, PRIMARY KEY(response,question));
    """)

initialize()
app.include_router(creator)
dist = root.parent / "frontend" / "out"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))

