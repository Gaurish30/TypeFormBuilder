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

