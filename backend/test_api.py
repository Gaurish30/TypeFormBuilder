import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from backend import main


class FormTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(main, "database", str(Path(directory.name) / "data.db"))
        db.start()
        self.addCleanup(db.stop)
        main.initialize()
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)
        credential = patch.object(main, "creator_password", "test-password-local")
        credential.start()
        self.addCleanup(credential.stop)
        self.client.post("/api/login", json={"password": "test-password-local"})
        self.form = self.client.get("/api/forms").json()[1]
        self.admin = "/api/forms/" + self.form["id"]
        self.public = "/api/public/" + self.form["id"]
        self.answers = {"0": "Alex", "1": "a@example.com", "2": "Friday", "3": "2", "4": "Yes"}

    def submit(self, answers):
        return self.client.post(self.public, json={"version": 1, "answers": answers})

    def test_validation(self):
        for field, value in enumerate([" ", "bad@", "Monday", "2e", "Maybe", "unknown"]):
            self.assertEqual(self.submit({**self.answers, str(field): value}).status_code, 422)
        self.assertEqual(self.submit(self.answers).status_code, 200)

    def test_history_and_closure(self):
        self.submit(self.answers)
        old = self.form["questions"][0]["title"]
        self.form["questions"][0]["title"] = "New prompt"
        self.form["published"] = False
        self.assertEqual(self.client.put(self.admin, json=self.form).status_code, 200)
        self.assertEqual(self.client.put(self.admin, json=self.form).status_code, 409)
        self.assertEqual(self.client.get(self.public).status_code, 404)
        self.assertEqual(self.submit(self.answers).status_code, 409)
        rows = self.client.get(self.admin + "/responses").json()
        self.assertEqual(rows[0]["questions"][0]["title"], old)
        self.client.delete(self.admin)
        self.assertEqual(self.client.get(self.admin + "/responses").json(), [])

    def test_all_seed_types(self):
        forms = self.client.get("/api/forms").json()
        seen = set()
        for form in forms:
            for question in form["questions"]:
                seen.add(question["kind"])
            if form["published"]:
                for row in self.client.get("/api/forms/" + form["id"] + "/responses").json():
                    for q in row["questions"]:
                        self.assertTrue(main.valid(main.Question(**q), row["answers"][q["id"]]))
        self.assertEqual(len(seen), 8)


    def test_branch_validation_and_session_completion(self):
        form = {"title": "Logic", "published": True, "questions": [
            {"id": "a", "kind": "Yes/No", "title": "Skip?", "when": "Yes", "jump": "c"},
            {"id": "b", "kind": "Short text", "title": "Required", "required": True},
            {"id": "c", "kind": "Rating", "title": "Score", "required": True}]}
        fid = self.client.post("/api/forms", json=form).json()["id"]
        url = "/api/public/" + fid
        data = {"session": "a" * 36, "version": 1, "answers": {"a": "Yes"}}
        self.assertEqual(self.client.post(url + "/progress", json=data).status_code, 200)
        partial = "/api/forms/" + fid + "/partials"
        self.assertEqual(len(self.client.get(partial).json()), 1)
        for answers in [{"a": "No", "c": "3"}, {"a": "Yes", "b": "Skipped", "c": "3"}]:
            response = self.client.post(url, json={**data, "answers": answers})
            self.assertEqual(response.status_code, 422)
        data["answers"]["c"] = "3"
        for _ in range(2):
            self.assertEqual(self.client.post(url, json=data).status_code, 200)
        self.client.post(url + "/progress", json=data)
        self.assertEqual(self.client.get(partial).json(), [])
        self.assertEqual(len(self.client.get("/api/forms/" + fid + "/responses").json()), 1)
        form["questions"][0]["jump"] = "a"
        self.assertEqual(self.client.post("/api/forms", json=form).status_code, 422)

    def test_uploads(self):
        import base64
        form = {"title": "Files", "published": True, "questions": [
            {"id": "a", "kind": "File upload", "title": "File", "required": True}]}
        fid = self.client.post("/api/forms", json=form).json()["id"]
        url = "/api/public/" + fid
        data = {"version": 1, "answers": {"a": "test.pdf"}}
        for raw in [b"wrong format", b"%PDF-" + b"x" * 1048576]:
            data["files"] = {"a": base64.b64encode(raw).decode()}
            self.assertEqual(self.client.post(url, json=data).status_code, 422)
        data["files"] = {"a": base64.b64encode(b"%PDF-1.4").decode()}
        self.assertEqual(self.client.post(url, json=data).status_code, 200)
        path = "/api/forms/" + fid
        rid = self.client.get(path + "/responses").json()[0]["id"]
        file_url = path + "/files/" + str(rid) + "/a"
        self.assertEqual(self.client.get(file_url).content, b"%PDF-1.4")
        self.client.delete(path)
        self.assertEqual(self.client.get(file_url).status_code, 404)

    def test_private_api_and_logout(self):
        guest = TestClient(main.app)
        for url in ("/api/forms", "/api/inbox", self.admin + "/partials",
                    self.admin + "/responses", self.admin + "/files/1/a"):
            self.assertEqual(guest.get(url).status_code, 401)
        self.assertEqual(guest.get(self.public).status_code, 200)
        self.assertEqual(guest.delete(self.admin).status_code, 401)
        self.assertEqual(guest.post("/api/login", json={"password":"wrong"}).status_code, 401)
        self.client.post("/api/logout")
        self.assertEqual(self.client.get(self.admin + "/responses").status_code, 401)

    def test_identity_and_notifications(self):
        self.form["collect"] = True
        self.client.put(self.admin, json=self.form)
        body = {"answers":self.answers, "version":2, "session":"b"*36}
        guest = TestClient(main.app)
        self.assertEqual(guest.post(self.public,json=body).status_code,422)
        body.update(name="Riley",email="name@example.com")
        with patch.dict("os.environ", SMTP_HOST="mock", SMTP_USER="me@example.com",
                        SMTP_PORT="465", SMTP_PASSWORD="test", NOTIFY_EMAIL="me@example.com"), \
                patch("smtplib.SMTP_SSL") as smtp:
            for _ in range(2):
                self.assertEqual(guest.post(self.public,json=body).status_code,200)
            send = smtp.return_value.send_message
            send.assert_called_once()
            self.assertNotIn("Riley", str(send.call_args.args[0]))
        row=self.client.get(self.admin+"/responses").json()[0]
        self.assertEqual(row["name"], "Riley")
        self.assertTrue(row["unread"])
        self.client.post(self.admin+"/read/"+str(row["id"]))
        self.assertEqual(self.client.get("/api/inbox").json()["counts"][self.form["id"]]["unread"],0)

    def test_demo_isolation_and_public_link(self):
        with TestClient(main.app) as demo, TestClient(main.app) as other:
            for client in (demo, other):
                self.assertEqual(client.post("/api/demo").status_code, 200)
            forms = demo.get("/api/forms").json()
            self.assertEqual(len(forms), 6)
            self.assertTrue(demo.get("/api/inbox").json()["demo"])
            self.assertFalse(demo.get("/api/inbox").json()["email"])
            self.assertEqual(demo.get(self.admin + "/responses").json(), [])
            self.assertEqual(demo.get(self.admin + "/files/1/a").status_code, 404)
            demo.delete(self.admin)
            self.assertEqual(self.client.get(self.public).status_code, 200)
            form = forms[1]
            path = "/api/forms/" + form["id"]
            public = "/api/public/" + form["id"]
            self.assertEqual(other.get(path + "/responses").json(), [])
            self.assertEqual(self.client.get(path + "/responses").json(), [])
            with patch.object(main, "send_alert") as send:
                body = {"version":1, "answers":self.answers}
                self.assertEqual(other.post(public, json=body).status_code, 200)
                send.assert_not_called()
            self.assertEqual(len(demo.get(path + "/responses").json()), form["count"] + 1)
            demo.post("/api/logout")
            self.assertEqual(other.get(public).status_code, 404)
            self.assertEqual(demo.get("/api/forms").status_code, 401)
            other.post("/api/logout")
