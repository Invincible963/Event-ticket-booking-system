# Security Review — Event Ticket Booking System

> **Update 2026-12-12:** sections 1–5 reviewed the original **Node/Express** backend (last Node commit `7e8c2df`).
> The backend was then re-implemented in Django (ADR-6). **Section 6 re-assesses every finding against the Django code**;
> where sections 1–5 name Node files, libraries or test files, read the Django equivalents given in section 6.

Author: Hanuman (security role, AI-assisted) · Scope: `backend/src`, `frontend/src`, dependencies, running local API
Method: threat model (STRIDE), manual code review of every route and trust boundary, `npm audit`, live probes
against the local API. Not performed: external penetration test, TLS/hosting review (no deployment exists yet).

## 1. Assets and trust boundaries

```
Browser (SPA)  --[Bearer JWT, JSON]-->  Express API  --[parameterised SQL]-->  SQLite file
   untrusted                         trust boundary 1                         trust boundary 2
```

Assets: user credentials, the integrity of seat counts and bookings (money-adjacent), admin capability.
Actors: anonymous visitor, registered user, admin, an attacker holding a stolen token.

| STRIDE | Main threat | Control in place |
|---|---|---|
| Spoofing | Forged/stolen JWT; credential stuffing | HS256 pinned (`alg=none` rejected), secret ≥ 32 chars required, 1 h expiry, bcrypt cost 12, rate limit on `/api/auth` |
| Tampering | Overselling via races; changing someone else's booking | Atomic conditional `UPDATE` in a `BEGIN IMMEDIATE` transaction; owner check in the service layer |
| Repudiation | Admin/cancel actions denied | **Gap:** no audit log (SEC-005) |
| Information disclosure | Password hashes, stack traces, user enumeration | Hashes never selected into responses; generic 500; constant-cost login (SEC-002) |
| Denial of service | Brute force, huge bodies, hot loops | Rate limit, 50 kB body limit (413), pagination absent (accepted, small data) |
| Elevation of privilege | Self-assigned admin, IDOR | Role never read from request; admin-only routes use `requireAdmin`; even admins cannot cancel others' bookings |

## 2. Findings

| ID | Severity | Title | Status |
|---|---|---|---|
| SEC-001 | **High** (CVSS 8.1, AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H) | Built-in default JWT secret enabled admin-token forgery | **Fixed & verified** |
| SEC-002 | Medium (5.3) | Login timing revealed which emails are registered | **Fixed & verified** |
| SEC-003 | Low | Rate limit ignored reverse proxies (shared bucket or spoofable) | **Fixed** (`TRUST_PROXY`) |
| SEC-004 | Low | Token kept in `sessionStorage` (readable by script if XSS ever occurs) | Accepted, documented |
| SEC-005 | Low | No security audit log (failed logins, admin changes) | Open (recommendation) |
| SEC-006 | Low | `POST /auth/register` reveals whether an email exists (409) | Accepted (rate limited) |
| SEC-007 | Low | bcrypt cost 10 and silent truncation of passwords over 72 bytes | **Fixed** |
| SEC-008 | Low | JWT claims trusted until expiry (role change / deletion not reflected for ≤ 1 h) | Accepted, documented |
| SEC-009 | Low | `createApp` reflected any Origin when no CORS list was passed | **Fixed** (closed by default) |

### SEC-001 — Default JWT secret (High)

- **Description:** `loadConfig` fell back to a hard-coded dev secret whenever `NODE_ENV` was not `production`.
  Any deployment that forgot `NODE_ENV` (or `JWT_SECRET`) accepted tokens signed with a secret that is public in git.
- **Proof of concept (against the local API, before the fix):** a token signed with that secret and
  `{ "role": "admin" }` returned `201 Created` from `POST /api/events`.
- **Impact:** full administrative control of events and seats; impersonation of any user id.
- **Remediation required:** no secret in source; refuse to start without `JWT_SECRET` (≥ 32 chars) in every environment.
- **Implemented (Bhima):** `loadConfig` throws without a strong `JWT_SECRET`. Local dev loads one from
  `backend/.env.development` (clearly labelled public/dev-only) through `npm run dev` / `npm run seed`.
- **Verification:** unit test (`config.test.ts`), and the same forged token now returns `401` on the live server.

### SEC-002 — Login timing / account enumeration (Medium)

- **Description:** for unknown emails the service compared against a dummy hash of cost 4, real hashes were cost 10.
- **PoC (before):** median login latency 154.5 ms (existing email, wrong password) vs 8.2 ms (unknown email).
- **Remediation required:** the dummy hash must use the same cost factor as real hashes.
- **Implemented:** dummy hash is generated at the configured cost in `AuthService`'s constructor; a test spies on
  `bcrypt.compare` and asserts the cost factor. **Verified live:** 539.1 ms vs 522.3 ms.

### Accepted risks (owner: product owner)

- **SEC-004:** keeping the token in memory/`sessionStorage` instead of an httpOnly cookie is a deliberate trade-off for a
  stateless SPA + API on different origins. Mitigations: React escapes all output, no `dangerouslySetInnerHTML`/`eval`
  anywhere in `frontend/src` (grep-verified), sessions end with the tab. For a production deployment the hosting layer
  should add a strict `Content-Security-Policy` (Nakula).
- **SEC-006 / SEC-008:** standard kata-scale trade-offs; revisit with refresh tokens and a token-version claim if this grows.

### Recommendation (open)

- **SEC-005:** emit structured logs for failed logins, admin create/update/delete/add-seats and cancellations
  (who, what, when, IP). Required before any real production use.

## 3. Verified-good controls

- **SQL injection:** every statement uses bound parameters; the only interpolated fragments are fixed column lists and
  clauses built from constants. `LIKE` wildcards in user text are escaped. Black-box check with `' OR 1=1 --` returns nothing.
- **Broken access control:** all 9 protected endpoints return 401 without a token, the 4 admin endpoints 403 for users,
  cross-user booking cancellation 403 (including admins). No client-supplied user id is ever trusted.
- **Mass assignment:** zod schemas pick known fields only; `role` in the register body is ignored (tested).
- **JWT:** algorithm pinned to HS256; `alg=none`, wrong-secret and expired tokens rejected (tested).
- **Business-logic abuse:** price frozen at booking; integer-cent arithmetic; 40 concurrent bookings for 10 seats → exactly 10.
- **Dependencies:** `npm audit --omit=dev` reports 0 vulnerabilities for `backend`, `frontend` and `e2e`.
- **Headers/leaks:** helmet defaults, no `X-Powered-By`, errors use a fixed envelope and never include stack traces.
- **Secrets:** none in the repo; `.env` is git-ignored; `.env.development` contains a public dev-only value by design.

## 4. Not covered

No external penetration test, no fuzzing beyond the cases above, no TLS/HSTS/CSP review (nothing is deployed),
no review of the CI/CD pipeline (none exists). Re-review before the first real deployment.

## 5. Security requirements handed to QA (Sahadeva)

- [x] SR-001 No default signing secret: server refuses to start without `JWT_SECRET` ≥ 32 chars. (`config.test.ts`)
- [x] SR-002 Forged admin token signed with any non-configured secret returns 401. (`security.test.ts`, live probe)
- [x] SR-003 Login latency for unknown vs known email is statistically indistinguishable. (`security.test.ts`, live probe)
- [x] SR-004 Passwords > 72 bytes rejected; bcrypt cost ≥ 12. (`security.test.ts`)
- [x] SR-005 No CORS headers for unlisted origins. (`security.test.ts`)

## 6. Re-assessment of the Django backend (2026-12-12)

Scope: `backend/config`, `backend/ticketing` (Django 5.2.20, PyJWT 2.15.1, waitress 3.0.2). Method: code review of every
route and trust boundary, the 119-test suite, `pip-audit`, and live probes of the running API.

| ID | Django status | Evidence |
|---|---|---|
| SEC-001 default JWT secret | **Not present.** `config/settings.py` raises `ImproperlyConfigured` without a ≥ 32-char `JWT_SECRET`; `config/wsgi.py` never reads `.env.development` (only `manage.py` does), so a deployment fails closed. | `StartupConfigurationTests` (subprocess start-up checks) |
| SEC-002 login timing | **Mitigated.** Unknown emails are checked against a dummy hash made with the same hasher and cost. | Unit test (one hash per attempt); live probe, median of 5: 1590 ms (known email, wrong password) vs 1546 ms (unknown email) |
| SEC-003 proxies and rate limit | **Mitigated.** `client_address()` trusts `X-Forwarded-For` only for `TRUST_PROXY` hops, counted from the right; otherwise the socket address. | `RateLimitTests` (spoofed header, trusted proxy) |
| SEC-004, 006, 008 | Unchanged (frontend token storage, registration enumeration, stateless JWT). Accepted as before. | — |
| SEC-005 audit log | **Still open** (no structured security log). | — |
| SEC-007 hash strength | **Fixed.** PBKDF2-SHA256, 600,000 iterations (OWASP minimum); password length capped at 128 characters, with no silent truncation (PBKDF2 has no 72-byte limit). | `test_security.py` |
| SEC-009 CORS | **Closed by default.** Allow-list middleware echoes only listed origins; empty list = no CORS headers. | `CorsAndHeadersTests` |

New observations for the Django build:

- **SEC-010 (Low, accepted):** the rate limiter's counters live in process memory. Several workers each get their own
  budget and a restart resets it. Use a shared store (database or cache) before running more than one process.
- **SEC-011 (Info):** `DEBUG` is off unless `DEBUG=1`; `ALLOWED_HOSTS` defaults to localhost; no sessions, admin site or
  `auth` app is installed (smaller attack surface). There is no CSRF middleware because credentials travel in an
  `Authorization` header, never in cookies; if cookies are ever introduced, CSRF protection must be added first.
- **Verified good:** every query goes through the ORM (a grep finds no `.raw(`, `.extra(`, `cursor(`, `.execute(` in
  `backend/ticketing`); wildcards in search text match literally; forged, `alg=none`, other-algorithm, expired,
  no-`exp`/no-`sub` and tampered tokens all return 401; unknown routes under `/api` return 401 before 404 so callers
  cannot probe for routes; unexpected exceptions return a fixed 500 envelope with no internals; bodies over 50 KB get 413.
- **Dependencies:** `pip-audit -r requirements.txt` → *No known vulnerabilities found* (2026-12-12). Frontend/e2e `npm audit`
  results from section 3 are unchanged.
- **Not covered:** same as section 4, plus no review of waitress/reverse-proxy deployment settings (nothing is deployed).

Security requirements SR-001…SR-005 map to `ticketing/tests/test_security.py` and all pass.
