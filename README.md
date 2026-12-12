# Typeform Builder

A full-stack assignment project for creating conversational forms, publishing links and inspecting responses. This is an independent implementation. All six starter forms and 44 responses are fictional.

![Workspace](docs/workspace.png)

## Run locally

Use Python 3.12, Node.js 24 or newer and npm. Run from the repository root in PowerShell.

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.venv/Scripts/python -m uvicorn backend.main:app --port 8020
```

Open [the workspace](http://127.0.0.1:8020) or [interactive API documentation](http://127.0.0.1:8020/docs). On macOS or Linux use python3, .venv/bin/python and npm in place of the Windows commands.

For hot reload, run the API on port 8000 and run `npm --prefix frontend run dev` in a second terminal. Open http://localhost:3000. Development requests to /api are proxied to FastAPI. Rebuild and restart the API when switching back to the static production build.

## Try it

1. Open Customer feedback or create a new form. Click the question title or description to edit inline. Change the type or required setting in the right panel. Drag questions in the left panel or use the move arrows.
2. Choose Design to customize the answer color and thank-you message. Preview runs locally without saving responses.
3. Save draft or publish. Published edits take effect when you choose Publish changes. Share copies a link on the current origin. A localhost link works only on the machine running the server.
4. Open the link and answer one question at a time. Enter and Down advance, Up returns, and Shift+Enter adds a line in a long answer. Native dropdowns and multiline fields keep their arrow keys. Use letters for choices and 1–5 for ratings.
5. In Results, select a row for its full submission or choose Summary for counts. Unpublishing closes the link and retains submissions. Deleting a form removes its history.

![Editor](docs/editor.png)

## Architecture

Next.js App Router, TypeScript and React implement the workspace, editor, respondent flow and results. The production build exports static assets. FastAPI serves them alongside the JSON API so shared links and requests use one origin. The public URL uses `/?form=<id>` to support arbitrary IDs without generating a page per form. The same Flow component handles previews and public answers.

Pydantic checks form shape. The API also enforces publication rules, required fields, choice membership, rating bounds, numeric syntax and email format. Each write uses a SQLite transaction. An update must match the current revision to prevent overwriting another edit. Stale public submissions return HTTP 409 so answers cannot be silently attached to a changed questionnaire.

### SQLite schema

| Table | Keys and fields | Purpose |
| --- | --- | --- |
| forms | id (UUID hex primary key), current | Stable public identity and current version number |
| revisions | (form, version) primary key, body, updated | Immutable JSON snapshot with title, publication status, appearance, ordered questions and options |
| responses | id primary key, (form, version) foreign key, answers, created | Submission with JSON answers keyed by question ID and UTC timestamp |

Revisions reference forms. Both relationships cascade on delete. An index on responses(form, version) supports per-form queries. JSON keeps ordering and type-specific options together and avoids duplicating every question per submission. Results resolve the original revision and group answers by question ID, title and type. For large datasets, paginate results and aggregate on the server.

The default file is backend/forms.db. Set DATABASE_PATH before startup to change it. Schema creation and seeding run once per fresh file using SQLite user_version.

### API

| Method | Path | Behavior |
| --- | --- | --- |
| GET, POST | /api/forms | List current forms with counts or create a form |
| PUT, DELETE | /api/forms/{id} | Save a versioned form or delete it |
| GET | /api/forms/{id}/responses | Return submissions with original prompts |
| GET, POST | /api/public/{id} | Read a published form or submit version and answers |

Rename and publication changes use PUT. Duplication creates a draft through POST without copying submissions.

## Tests

```powershell
.venv/Scripts/python -m unittest backend.test_api
npm.cmd --prefix frontend test
```

API tests use temporary databases. The Playwright test requires installed Chrome and the running app on port 8020. Override APP_URL to test a different instance. It creates and removes a test form.

## Deployment

[Deploy on Render](https://render.com/deploy?repo=https://github.com/Gaurish30/TypeFormBuilder) using the included blueprint. The free configuration uses temporary storage. Restarts and redeployments can reset the database. For persistent submissions use a disk-backed service with a volume mounted at /data and DATABASE_PATH set to /data/forms.db. Run one instance per database.

For a local Docker deployment with persistent storage run

```sh
docker build -t form-builder .
docker run --rm -p 8020:8000 -v form-data:/data form-builder
```

## Assumptions and limits

The assignment assumes a single default creator. Anyone who can access the app can manage forms and read all responses. Use synthetic data only. Add creator authentication, authorization and rate limits before collecting real information. The demo does not include branching, integrations, uploads or team accounts. The UI approximates Typeform and uses original SVG illustrations.

