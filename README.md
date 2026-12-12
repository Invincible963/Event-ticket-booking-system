# Stubly — Event Ticket Booking System

A full-stack ticket-booking app: browse upcoming events, search and filter them, book and cancel tickets, and
(for admins) manage events and seats. Built as a TDD kata with a **Python + Django + SQLite** REST API and a
**React + Tailwind** single-page app.

| | |
|---|---|
| Document | README · v2.0 · 2026-12-12 |
| Backend | Python ≥ 3.12, Django 5.2 (plain Django, no REST framework), SQLite (file database), JWT (PyJWT), PBKDF2 password hashing |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 3, React Router |
| Tests | 119 backend + 56 frontend + 82 live API checks + 20 browser checks + axe accessibility scan |

## Screenshots

| Dashboard | Book dialog |
|---|---|
| ![Dashboard with search and ticket-style event cards](docs/screenshots/03-dashboard.png) | ![Booking dialog with live total](docs/screenshots/05-book-dialog.png) |

| My bookings | Cancel confirmation |
|---|---|
| ![My bookings list](docs/screenshots/06-my-bookings.png) | ![Cancel booking confirmation](docs/screenshots/07-cancel-confirm.png) |

| Admin panel | Add / edit event | Mobile |
|---|---|---|
| ![Admin event table](docs/screenshots/08-admin.png) | ![Event form](docs/screenshots/09-admin-form.png) | ![Dashboard at 390px wide](docs/screenshots/10-dashboard-mobile.png) |

More: [login](docs/screenshots/01-login.png), [register](docs/screenshots/02-register.png), [search](docs/screenshots/04-search.png).

## Features

- **Auth:** register and log in; JWT bearer tokens protect every API route except register/login.
- **Events:** list upcoming events (soonest first), search by name, venue, category, date range and price range, plus a free-text box.
- **Booking:** choose the number of tickets; the **Book** button is disabled when an event is sold out or has started.
  The total is price × tickets, with the price frozen at booking time.
- **My bookings:** every booking with status; **Cancel** only appears while it is still allowed.
- **Admin:** add, edit and delete events, and add seats (admin-only in the UI *and* enforced by the API).
- **Quality:** responsive layout, keyboard-accessible dialogs, WCAG 2.1 AA colour contrast, consistent error envelope.

## Getting started

Prerequisites: **Python 3.12 or newer** (SQLite ships with Python; no database server to install) and a current **Node.js** (22 or newer; tested on 24) for the
frontend.

### 1. Backend (API on port 4000)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate                 # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed
python manage.py runserver 4000
```

`python manage.py seed` fills the SQLite file `backend/data/tickets.db` with an **admin account** and six sample events
(it is safe to run repeatedly). Default demo admin: `admin@example.com` / `Admin123!`
(override with the `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables). Registered users are always regular users.

`manage.py` loads `backend/.env.development`, which holds a **public, development-only** JWT secret. The production
entry point (`config/wsgi.py`) deliberately does not, so a deployed server without its own `JWT_SECRET` refuses to start.
For a real deployment copy `backend/.env.example`, set a strong `JWT_SECRET`, `CORS_ORIGIN`, `ALLOWED_HOSTS` and
`TRUST_PROXY`, and serve it with a proper WSGI server, e.g. `python -m waitress --listen=0.0.0.0:4000 config.wsgi:application`.
(Django's `runserver` only queues 5 pending connections, so use waitress for load tests such as the 40-way concurrency check.)

### 2. Frontend (web app on port 5173)

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. In development Vite proxies `/api` to `http://localhost:4000`, so no CORS setup is needed.
For a separately hosted API, set `VITE_API_URL` at build time.

### Configuration reference (backend)

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | none (**required**, ≥ 32 chars) | Signs access tokens |
| `DB_PATH` | `data/tickets.db` | SQLite file location |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins (empty = CORS closed) |
| `ALLOWED_HOSTS` | localhost only | Extra comma-separated host names the API may be served under |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the API, so rate limits see real client IPs |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | demo values | Used only by `python manage.py seed` |

## Testing

```powershell
cd backend ; python manage.py test    # 119 tests (Django test runner, real SQLite file, real threads for concurrency)
cd frontend ; npm test                # 56 component/unit tests
```

Black-box checks against the **running** system (start both servers first):

```powershell
cd e2e ; npm install
node api-check.mjs                    # 82 business-rule checks over HTTP, incl. 40 concurrent bookings (serve the API with waitress)
node ui-smoke.mjs                     # real-browser user journeys (needs Chrome or Edge; regenerates screenshots)
node a11y-check.mjs                   # axe-core WCAG 2.1 A/AA scan of every page and dialog
```

### Test report (latest run, 2026-12-12)

| Suite | Result | Coverage |
|---|---|---|
| Backend (Django test runner) | **119 / 119 passed** | 99% statements (566 statements, 8 missed; branch coverage not measured) |
| Frontend (Vitest + Testing Library) | **56 / 56 passed** | 78.5% statements (pages and components behaviour-tested; `main.tsx` excluded) |
| Live API rule checks | **82 / 82 passed** | every business rule in the brief |
| Browser journeys (desktop + 390 px) | **all passed** | register → search → book → cancel → admin CRUD |
| Accessibility (axe, 7 views) | **0 violations** | WCAG 2.1 A/AA automated rules |

Raw outputs are in [`docs/test-reports/`](docs/test-reports/). Narrative QA report with defects and residual risks:
[`docs/QA_REPORT.md`](docs/QA_REPORT.md). Security review: [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md).

## API reference

All errors use `{ "error": { "code": "…", "message": "…" } }`. Prices are decimal numbers; dates are ISO-8601 UTC.

| Method and path | Auth | Description |
|---|---|---|
| `POST /api/auth/register` | – | `{name,email,password}` → `201 {user,token}` |
| `POST /api/auth/login` | – | `{email,password}` → `{user,token}` |
| `GET /api/events` | user | Upcoming events, soonest first |
| `GET /api/events/search` | user | Query: `q`, `name`, `venue`, `category`, `from`, `to`, `minPrice`, `maxPrice` |
| `POST /api/events` | admin | Create (`code`, `name`, `venue`, `category`, `startsAt`, `price`, `seatsAvailable`); `409` on duplicate code |
| `PUT /api/events/:id` | admin | Update; `409` if the code belongs to another event |
| `DELETE /api/events/:id` | admin | `204`; `409` while confirmed bookings exist |
| `POST /api/events/:id/book` | user | `{tickets}` → `201` booking; `400` invalid count, `409` too many / sold out / started |
| `POST /api/events/:id/add-seats` | admin | `{seats}` → updated event |
| `GET /api/bookings/me` | user | The caller's bookings with event details and `canCancel` |
| `POST /api/bookings/:id/cancel` | owner | `409` if already cancelled or the event has started; seats are returned |

Full contract and data model: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Design decisions

- **Layered backend** (views → services → Django ORM → SQLite). Business rules live in services, which get a clock injected,
  so rules like "event already started" are tested with a fake clock. Model `QuerySet` helpers play the repository's part.
- **Plain Django, no REST framework** (ADR-6): request parsing, allow-list validation, bearer authentication, role checks and
  the error envelope are small hand-written modules (`ticketing/http.py`, `validation.py`, `middleware.py`).
- **No overselling.** Booking reserves seats with one conditional `UPDATE … WHERE seats_available >= n AND starts_at > now`
  (a Django `F()` expression) inside a transaction that SQLite opens with `BEGIN IMMEDIATE`, and the booking row is written in
  the same transaction. A 25-way threaded test and a 40-way live check prove exactly the available seats are sold.
- **Passwords:** PBKDF2-SHA256 at 600,000 iterations (OWASP's minimum); an unknown email still costs one hash, so login time
  does not reveal which emails exist.
- **Money in integer cents** internally, exposed as decimals; the total uses the price at booking time.
- **Cancellation** flips `confirmed → cancelled` with a status guard (so a double cancel cannot return seats twice) and
  restores seats atomically. Even admins cannot cancel someone else's booking.
- **Deleting an event with confirmed bookings is rejected** (ADR-3) instead of silently destroying customers' records.
- **Frontend:** typed API client in one place, route guards at the router level, lazy-loaded admin area, ticket-stub card
  design with a warm paper palette, and an accessible modal (focus trap, Esc, focus restore).

### Trade-offs and known limitations

- SQLite via a single API process is ideal for this scope; scaling to several instances needs PostgreSQL and row locks.
- The login rate limiter keeps its counters in process memory, so each worker has its own budget and a restart resets it.
- Hashing at 600,000 PBKDF2 iterations is deliberate but slow on weak hardware: about 1.5 s per login/registration on the
  development laptop. Lower `ProjectPBKDF2Hasher.iterations` only with that security trade-off in mind.
- The JWT is kept in `sessionStorage` (survives refresh, cleared with the tab) rather than an httpOnly cookie, and there is
  no server-side revocation. Reasoned in the security review.
- Admins are provisioned by the seed script, not by the UI. No pagination (small data set). No email notifications or payments.
- No automated assistive-technology (screen reader) testing; browser coverage is Chromium only.

## Repository layout

```
backend/    Django project: config/ (settings, urls, wsgi), ticketing/ (models, views, services, validation, middleware, tests/)
frontend/   React SPA (src/pages, components, api, auth, lib)
e2e/        Black-box QA scripts: API rules, browser journeys, accessibility
docs/       ARCHITECTURE.md (+ADRs), QA_REPORT.md, SECURITY_REVIEW.md, screenshots/, test-reports/
prompts/    AI chat history exactly as exported by the tool (see "My AI Usage")
```

## Git history and TDD

Commits follow Red → Green → Refactor and are labelled: for each slice (auth, events, bookings, security hardening,
frontend helpers, components, pages) a `test(...)` commit with **failing** tests precedes the `feat(...)`/`fix(...)` commit
that makes them pass. Bugs found later by QA and security review also got a failing regression test first
(`git log --oneline` shows the pairs). Every commit made with AI help carries a `Co-Authored-By` trailer.

**The backend was written twice.** The project was first built on Node/Express; the history up to the commit
`docs: add README, security review; refresh QA report and test outputs` is that version. The author then asked to move to
Python/Django, which starts at `docs(adr): ADR-6 …`: the Node backend is removed and the Django backend is rebuilt
test-first (red/green pairs again) behind the **same API contract**, so the React app and the black-box `e2e/` scripts ran
unchanged. Those scripts caught one real gap in the first Django version (event codes were case-sensitive), fixed test-first.

## My AI Usage

> **Submitter: this section must be in your own voice and must match what really happened.** The factual part below
> was written to describe how this repository was produced; the reflection is left for you on purpose. Edit anything
> that does not match your actual involvement before you submit.

### Which AI tools

- **Claude Code** (Anthropic) running **Claude Sonnet 5.5**, in the Claude desktop app. No other AI tool was used for this project.

### How they were used

Claude Code produced this project end to end from the assessment PDF, working through the roles below. I did not
hand-write the code; the human involvement was directing the work, answering questions, and reviewing.
*(Replace this sentence with what you personally did, e.g. which parts you read, ran, changed or decided.)*

| Stage | What the AI did |
|---|---|
| Architecture | Drafted `docs/ARCHITECTURE.md`: layers, data model, API contract, the atomic seat-reservation strategy, ADRs. |
| Backend | Wrote the failing tests first, then the Express/SQLite implementation, slice by slice (auth, events, bookings, hardening). When asked to switch stacks, wrote ADR-6 and re-implemented the whole backend in Django test-first (119 tests), keeping the API contract identical. |
| Frontend | Wrote component tests first, then the React/Tailwind app, and the visual design. |
| QA | Wrote the black-box API/browser/accessibility scripts in `e2e/`, ran them against both backends, and filed defects (a 500-vs-413 bug and a WCAG contrast bug on the Node build; a case-sensitive event-code bug on the Django build), each fixed with a regression test. |
| Security review | Reviewed the code and probed the running API; found a default-JWT-secret admin-forgery issue and a login timing leak on the Node build, and re-assessed every finding against the Django build. |
| Docs | Wrote this README, the QA report and the security review. |

What was **not** delegated to the AI: running the project locally, reading the code, and the decision to submit it.
*(Edit to reflect reality.)*

### Verification of AI output

Nothing was accepted on trust: tests were run after every change, the app was exercised in a real browser and over HTTP
against the live server, and the AI's own first attempts were corrected by that process (see `docs/QA_REPORT.md` for the
two product bugs and three test-script mistakes it caught, and `docs/SECURITY_REVIEW.md` for the vulnerabilities).

### Reflection

*(Write 4–6 sentences in your own words: what AI made faster, what it got wrong or you had to correct, what you learned
about TDD with an AI pair, and what you would do differently. Be prepared to discuss it in the interview.)*

### Chat history

The complete, unedited session export is in [`prompts/`](prompts/), exactly as saved by Claude Code (`.jsonl`).
Personal details and local file paths may have been redacted by the submitter; nothing else was altered.
