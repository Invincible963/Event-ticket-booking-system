# QA Report — Event Ticket Booking System

> **Update 2026-12-12:** sections 1–5 describe the original **Node/Express** build (last Node commit `7e8c2df`).
> The backend was re-implemented in Django (ADR-6) behind the same API contract. **Section 6 records the re-verification
> and one new defect (BUG-003).** The test counts in section 1 are those of the Node build.

Author: Sahadeva (QA role, AI-assisted) · Build: `main` at the commit that contains this file (retested after the SEC-001/002 fixes) (retested after the SEC-001/002 fixes)
Environment: Windows 11, Node 24, Chrome (headless), API on :4000 with a seeded SQLite file, web on :5173

## 1. Scope and approach

Independent, black-box verification against the **running** system, separate from the developer-written tests.
Risk drove depth: seat accounting (overselling), authorisation boundaries (IDOR, admin-only), money maths,
and the cancellation rules received the most coverage.

| Layer | Suite | Result |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real SQLite file) | 106 tests | **106 pass** — 96.6% stmts, 89.1% branches |
| Frontend component tests (Vitest + Testing Library) | 56 tests | **56 pass** |
| Black-box API rule checks vs live server (`e2e/api-check.mjs`) | 82 checks | **82 pass** |
| Real-browser UI journey (`e2e/ui-smoke.mjs`) | 20 checks, desktop + 390px mobile | **all pass** |
| Automated accessibility, axe-core WCAG 2.1 A/AA (`e2e/a11y-check.mjs`) | 7 views/dialogs | **0 violations** (after BUG-002 fix) |

Raw outputs: `docs/test-reports/`.

## 2. Requirement coverage (from the brief)

| Business rule | Verified by | Status |
|---|---|---|
| Register / login, JWT-protected endpoints | API check: 401 without/with bad token on all 9 protected routes | Pass |
| Admin-only create/update/delete/add-seats | API check: 403 for a normal user on all 4 | Pass |
| Unique event code (create **and** update, case-insensitive) | API + UI (duplicate shows clear inline error) | Pass |
| Ticket count: whole number ≥ 1, ≤ seats; seats unchanged on rejection | API: 0, −1, 1.5, "2", null, "abc", missing, 11 of 10, 1e21 | Pass |
| No booking of past / started events | API: past event, and an event that starts 2.5 s after booking | Pass |
| Booking record: user, event, tickets, total, time, status | API field checks; total = 12.34 × 3 = 37.02 exactly | Pass |
| Price frozen at booking time | API: price raised after booking, old total unchanged | Pass |
| Cancel: owner only, before start, returns seats, no double cancel | API: other user 403, admin 403, 2nd cancel 409 (seats not double-returned), after start 409 | Pass |
| Search by name, venue, category, date range, price range | API + UI; inverted ranges → 400 | Pass |
| Book button disabled when sold out / started | Component tests + real browser (sold-out card) | Pass |
| No overselling under concurrency | 40 parallel HTTP bookings for 10 seats → exactly 10 succeed, 0 seats left | Pass |

## 3. Defects

### BUG-001 — Oversized request body returns HTTP 500 instead of 413

- **Environment:** Node 24, API on :4000, SQLite, build before the fix.
- **Reproduction Status:** Reproducible.
- **Steps:** 1. `POST /api/auth/register` with a JSON body whose `name` is 200,000 characters.
- **Expected:** a client error (413) in the standard error envelope.
- **Actual:** `500 INTERNAL_ERROR` and an error logged server-side as if the server had failed.
- **Evidence:** `e2e/api-check.mjs` check "oversized body rejected (413/400)" → `got 500` (first run).
- **Severity:** Minor (no data exposure or corruption; mis-classified client error and noisy logs).
- **Root cause / fix (Bhima):** the error handler only mapped the malformed-JSON parser error; `entity.too.large`
  fell through to the 500 branch. Regression test added first (red), then fixed (green).
- **Retest (QA):** 82/82 API checks pass against the restarted server. **Closed.**

### BUG-002 — Colour contrast below WCAG 2.1 AA on primary button, faint text and hero eyebrow

- **Environment:** Chrome headless 1280×900, axe-core, WCAG 2.1 A/AA rule set.
- **Reproduction Status:** Reproducible.
- **Steps:** 1. Open any page. 2. Run `node e2e/a11y-check.mjs`.
- **Expected:** every text/background pair ≥ 4.5:1 (normal text).
- **Actual:** white on `#e5472b` = 3.98 (all primary buttons); `#7b7894` on white = 4.23 (event codes, hints,
  table headers); `#e5472b` on `#17142b` = 4.49 (hero eyebrow). 163 violating elements across 6 of 7 views.
- **Evidence:** `docs/test-reports/e2e-accessibility.txt` (final run); first-run output quoted above.
- **Severity:** Major (accessibility conformance is a stated quality target).
- **Fix (Arjun):** design tokens changed to `#d03a1f` (4.88:1), `#66637f` (≥ 4.84:1 on every surface),
  eyebrow `#ff7a5c` (6.99:1 on the dark hero).
- **Retest (QA):** axe reports 0 violations on all seven views. **Closed.**

### Test-code defects found along the way (not product bugs)

QA's own scripts had three flaws that were fixed: sending a body on GET, asserting 400 for a *valid but absurd*
ticket count (409 is the correct response), and assuming a pristine database / racing page navigation in the UI
smoke test.

## 4. Not covered / residual risks

- **Manual assistive-technology testing** (NVDA/VoiceOver) was not performed; axe finds only part of WCAG.
  Keyboard handling in modals (focus trap, Esc, focus restore) is covered by code review and component tests only.
- **Cross-browser:** verified in Chromium only (Chrome headless).
- **Performance/load:** only the 40-way concurrency check; no throughput or latency thresholds were defined.
- **Single-process SQLite:** the seat-safety guarantee relies on one API process (documented in ADR-2).
- **JWT is stateless** (1 h): no server-side revocation; token kept in `sessionStorage` (XSS-readable by design trade-off).
- **Admin provisioning** is by seed script only, so a deployment with no seeded admin has no admin UI.
- **No pagination** on list/search endpoints (fine for the kata data size).

## 5. Outcome

TESTING: PASS — all executed tests pass; the two defects found were fixed and re-verified.

RECOMMENDATION: GO WITH RISKS — risks are the residual items in section 4 (no manual screen-reader pass,
Chromium-only, no load thresholds, single-instance SQLite). None block the kata submission.
Final release approval belongs to the product owner.

## 6. Re-verification after the Django rewrite (2026-12-12)

Environment: Windows 11, Python 3.12.10, Django 5.2.20, API served by waitress on :4000 with a freshly seeded SQLite file,
Vite on :5173, Chrome headless. The React app and the `e2e/` scripts were **not modified**; only the backend changed.

| Layer | Suite | Result |
|---|---|---|
| Backend (Django test runner, real SQLite file, real threads) | 119 tests | **119 pass** — 99% statements (coverage.py; branch coverage not measured) |
| Frontend component tests | 56 tests | **56 pass** (unchanged) |
| Black-box API rule checks (`e2e/api-check.mjs`) | 82 checks | **82 pass** after the fixes (the first run failed one check, BUG-003, and then could not reach Django's dev server, see Observations) |
| Real-browser UI journey (`e2e/ui-smoke.mjs`) | desktop + 390px mobile | **all pass** |
| Accessibility (`e2e/a11y-check.mjs`) | 7 views/dialogs | **0 violations** |

Every row of the requirement-coverage table in section 2 passes again against the Django build, including exactly 10
successful bookings out of 40 concurrent requests for 10 seats. Raw outputs: `docs/test-reports/`.

### BUG-003 — Event code uniqueness was case-sensitive in the first Django build

- **Environment:** Django 5.2.20, SQLite, API on :4000.
- **Reproduction Status:** Reproducible.
- **Steps:** 1. As admin, `POST /api/events` with `code: "qa-x-1"`. 2. `POST /api/events` again with `code: "QA-X-1"`.
- **Expected:** `409 DUPLICATE_EVENT_CODE` (the brief requires a unique event code; the Node build treated codes case-insensitively).
- **Actual:** `201 Created` — two events whose codes differ only by case.
- **Evidence:** `e2e/api-check.mjs` first run against Django: `FAIL duplicate code on create (case-insensitive) -> 409 …`.
  The 117 developer-written Django tests of that moment all passed: they had not ported this rule. A QA script found it.
- **Severity:** Major (violates a stated business rule; ambiguous codes for admins and customers).
- **Root cause / fix (Bhima):** the `unique=True` constraint and the service check were both case-sensitive. Now a
  functional unique constraint on `lower(code)` (migration `0002`) plus an `iexact` service check. Regression tests added
  first (red, commit `test(events): event codes must be unique ignoring case…`), then fixed (green).
- **Retest (QA):** 82/82 API checks pass. **Closed.**

### Observations (not product defects)

- Django's development server (`runserver`) accepts only 5 pending connections, so the 40-way concurrency check got
  `ECONNREFUSED`; with waitress the same check passes. The README says to use waitress for load. Tooling limitation only.
- Login and registration take about 1.5 s on this laptop because of the deliberate 600,000-iteration PBKDF2 cost.
  Acceptable for the kata, noticeable on slow hardware.
- As before, development and QA were performed by the same AI assistant under different roles, so independence is limited;
  the black-box scripts did find a defect the unit tests missed, which is the value of keeping them separate.

### Outcome (Django build)

TESTING: PASS — all executed tests pass; BUG-003 was fixed and re-verified.

RECOMMENDATION: GO WITH RISKS — residual risks are those in section 4 plus an in-process (per-worker) login rate limiter and
the ~1.5 s login time on slow hardware. None block the kata submission. Final release approval belongs to the product owner.
