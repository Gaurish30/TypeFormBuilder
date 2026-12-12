# Typeform Builder

A full-stack assignment project for creating conversational forms, publishing links and inspecting responses. This is an independent implementation. All six starter forms and 44 responses are fictional.

![Workspace](docs/workspace.png)

## Run locally

Use Python 3.12, Node.js 24 or newer and npm. Run from the repository root in PowerShell.

```powershell
$env:CREATOR_PASSWORD = Read-Host "Choose a private creator password with at least 12 characters" -MaskInput
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.venv/Scripts/python -m uvicorn backend.main:app --port 8020
```

Open [the workspace](http://127.0.0.1:8020) or [interactive API documentation](http://127.0.0.1:8020/docs). On macOS or Linux use python3, .venv/bin/python and npm in place of the Windows commands.

For hot reload, run the API on port 8000 and run `npm --prefix frontend run dev` in a second terminal. Open http://localhost:3000. Development requests to /api are proxied to FastAPI. Rebuild and restart the API when switching back to the static production build.

## Try Demo

Open the homepage and choose **Try Demo** without entering a password. Each visitor receives an isolated temporary SQLite workspace with six fictional forms. Create a form, preview it, publish a link and submit a test response in another tab. Use Results to inspect submissions and export CSV. Demo submissions never send email alerts.

Demo access and shared links expire after one hour, sign-out or a server restart. Demo files are temporary. Use fictional information only. A single server supports up to 64 simultaneous demo workspaces, each with a 16 MiB SQLite budget at the default page size. The creator password stays private. Evaluators only need the deployed homepage URL.

## Creator access and alerts

The workspace has one creator password. Set CREATOR_PASSWORD on the server. For local use you can alternatively put the password alone in .env.creator at the repository root. This file is ignored by Git and excluded from Docker. Never put credentials in client code. Without a password of at least 12 characters, sign-in is disabled. Use HTTPS in production. The HTTP-only session cookie lasts up to 12 hours. Restarting the server invalidates all sessions. Use a single process.

- Use the bell in the workspace to find forms with new submissions. The visible workspace checks for changes every five seconds and on focus. Opening a response marks it viewed. Results also offers Mark all as read. Existing submissions are treated as viewed.
- Enable **Collect respondent details** in the editor and publish the change to require a self-reported full name and email before the form questions. These details are saved on final submission only and included in CSV exports. They are not verified. The default is off. Ordinary questions can still ask for identifying information.
- Email alerts are optional. Configure SMTP_HOST, SMTP_USER, SMTP_PASSWORD and NOTIFY_EMAIL in server secrets. SMTP_FROM defaults to SMTP_USER. SMTP_PORT defaults to 465 for TLS. Other ports use STARTTLS. The host must support outbound SMTP. New submissions trigger a background email with the form title and no answers. There are no retries. Check the server logs for failures. The bell shows configuration status only.

## Try it

1. Open Customer feedback or create a new form. Click the question title or description to edit inline. Change the type or required setting in the right panel. Drag questions in the left panel or use the move arrows.
2. Choose Design to customize the answer color and thank-you message. Preview runs locally without saving responses.
3. Save draft or publish. Published edits take effect when you choose Publish changes. Share copies a link on the current origin. A localhost link works only on the machine running the server.
4. Open the link and answer one question at a time. Enter and Down advance, Up returns, and Shift+Enter adds a line in a long answer. Native dropdowns and multiline fields keep their arrow keys. Use letters for choices and 1–5 for ratings.
5. In Results, select a row for its full submission or choose Summary for counts. Unpublishing closes the link and retains submissions. Deleting a form removes its history.

![Editor](docs/editor.png)

## Bonus features and mobile use

- **Logic** supports one answer condition per multiple choice, dropdown, rating or yes/no question. Choose a later question or submit immediately. Other answers continue in order. Check rules after reordering questions. Both the preview and API follow the selected path.
- **Design** supports Inter, Georgia and monospace fonts, background and accent colors, light and dark presets, and a custom ending. The workspace moon icon separately toggles creator dark mode and saves the preference in the browser.
- **Results** exports completed or partial rows to CSV. Attachments appear as filenames. Open a completed row to download its files.
- **Partial responses** count a start on first interaction or advance. Advancing saves answered fields through the current step. File contents and filenames are only submitted at the end. Tracking is best effort and requires connectivity. Reloading begins a new session. Completion rate is submissions divided by submissions plus unfinished sessions, including historical submissions. The preview sends no data.
- **File upload** accepts one JPEG, PNG or PDF per upload question, up to 1 MiB. The server checks the name, size and file signature. Files are served as downloads. There is no malware scanning. Use only trusted sample files in this shared demo.
- **Responsive design** uses a horizontal question strip and stacked settings on small screens. Use the move buttons for touch reordering. Wide response tables scroll within the results area. Chrome viewport tests cover 320, 375, 430, 768, 1024 and 1440 pixels.

## Architecture

Next.js App Router, TypeScript and React implement the workspace, editor, respondent flow and results. The production build exports static assets. FastAPI serves them alongside the JSON API so shared links and requests use one origin. The public URL uses `/?form=<id>` to support arbitrary IDs without generating a page per form. The same Flow component handles previews and public answers.

Pydantic checks form shape. The API also enforces publication rules, required fields, choice membership, rating bounds, numeric syntax and email format. Each write uses a SQLite transaction. An update must match the current revision to prevent overwriting another edit. Stale public submissions return HTTP 409 so answers cannot be silently attached to a changed questionnaire.

### SQLite schema

| Table | Keys and fields | Purpose |
| --- | --- | --- |
| forms | id (UUID hex primary key), current | Stable public identity and current version number |
| revisions | (form, version) primary key, body, updated | Immutable JSON snapshot with title, publication status, appearance, ordered questions and options |
| responses | id primary key, (form, version) foreign key, answers, created | Submission with JSON answers keyed by question ID and UTC timestamp |
| progress | (form, version, session) primary key, answers, updated, completed | Partial answers and a completion marker that prevents duplicate submissions |
| inbox | response primary key, name, email, unread | Optional contact information and read status, removed with the submission |
| uploads | (response, question) primary key, content | File bytes stored as a BLOB and removed when the response is deleted |

Revisions reference forms. Both relationships cascade on delete. An index on responses(form, version) supports per-form queries. JSON keeps ordering and type-specific options together and avoids duplicating every question per submission. Results resolve the original revision and group answers by question ID, title and type. For large datasets, paginate results and aggregate on the server.

The default file is backend/forms.db. Set DATABASE_PATH before startup to change it. Schema creation and seeding run once per fresh file using SQLite user_version.

### API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | /api/health | Public health check |
| POST | /api/login, /api/logout | Start or revoke a creator session |
| GET | /api/inbox | Creator response counts and email configuration status |
| POST | /api/forms/{id}/read/{rid} | Mark one response viewed, or use 0 for the whole form |
| GET, POST | /api/forms | List current forms with counts or create a form |
| PUT, DELETE | /api/forms/{id} | Save a versioned form or delete it |
| GET | /api/forms/{id}/responses | Return submissions with original prompts |
| GET, POST | /api/public/{id} | Read a published form or submit version and answers |
| POST | /api/public/{id}/progress | Save a partial session |
| GET | /api/forms/{id}/partials | List unfinished sessions |
| GET | /api/forms/{id}/files/{response}/{question} | Download an attachment |

Rename and publication changes use PUT. Duplication creates a draft through POST without copying submissions.

## Tests

```powershell
.venv/Scripts/python -m unittest backend.test_api
npm.cmd --prefix frontend test
```

API tests use temporary databases. The Playwright suite requires installed Chrome and the running app on port 8020. Set CREATOR_PASSWORD in the test shell to the same password as the running server. Override APP_URL to test a different instance. It creates and removes test forms and expects the seeded Customer feedback form.

## Deployment

Before upgrading an existing Render deployment, back up the database or export important responses and download attachments. Changing settings may cause a restart. Use the blueprint from the branch containing creator authentication. Set the CREATOR_PASSWORD secret and use /api/health as the health check path. The previous /api/forms health check now requires authentication. The free configuration uses temporary storage. Restarts and redeployments can reset the database. For persistent submissions use a disk-backed service with a volume mounted at /data and DATABASE_PATH set to /data/forms.db. Run one instance per database.

For a local Docker deployment with persistent storage run

```sh
docker build -t form-builder .
docker run --rm -e CREATOR_PASSWORD -p 8020:8000 -v form-data:/data form-builder
```

## Assumptions and limits

The assignment assumes a single creator. Published links require no login. Use synthetic data for the demo. Configure persistent storage, backups, upload limits at the reverse proxy and public request throttling before production use. The demo does not include integrations or team accounts. The UI approximates Typeform and uses original SVG illustrations.

