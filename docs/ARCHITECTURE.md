# Architecture Note — Event Ticket Booking System

Author: Mayasura (architecture role, AI-assisted) · Status: Accepted

## 1. Problem and scale

A small booking system: users browse events and book/cancel tickets; admins manage events and seats.
Scale assumption: a single instance, hundreds of users, tens of concurrent bookings. The one
non-trivial correctness concern is **never overselling seats**.

**Trade-off:** a modular monolith on SQLite gives zero-ops local setup and strong consistency
(serialised writes), at the cost of horizontal write scaling. Moving to PostgreSQL later only touches
the repository layer (see ADR-2).

## 2. Containers

```
 React SPA (Vite, Tailwind)  --HTTPS/JSON + Bearer JWT-->  Django API (WSGI)  -->  SQLite file
```

## 3. Backend layers (dependency rule: outer -> inner)

| Layer | Responsibility | Depends on |
|---|---|---|
| `views.py`, `http.py`, `validation.py`, `middleware.py` | HTTP, allow-list validation, bearer auth, role checks, error envelope, CORS, throttling | services |
| `services/` | Business rules (unique code, ticket count, past events, cancel rules) and transactions | models, `errors`, `clock` |
| `models.py` (+ QuerySet helpers) | Schema, constraints, SQL via the ORM (the repository role, ADR-6) | Django ORM |
| `errors.py`, `money.py`, `clock.py` | Error types, cent arithmetic, the injectable clock — no framework imports | nothing |

Services receive a `now()` clock by constructor injection (DIP), so rules about "event already started"
are testable without real time.

## 4. Data model

```
users(id PK, name, email UNIQUE, password_hash, role CHECK IN ('user','admin'), created_at)
events(id PK, code UNIQUE ignoring case, name, venue, category, starts_at (ISO-8601 UTC), price_cents INT >=0,
       seats_available INT CHECK >=0, created_at)
bookings(id PK, user_id FK, event_id FK, tickets INT CHECK >=1, total_price_cents INT,
         status CHECK IN ('confirmed','cancelled'), booked_at, cancelled_at NULL)
```

Money is stored as integer minor units (cents) to avoid float error; the API exposes `price` /
`totalPrice` as decimal numbers. Price at booking time is frozen into `total_price_cents`.

## 5. API contract

Errors are always `{ "error": { "code": "STRING", "message": "human text" } }`.

| Method & path | Auth | Success | Failures |
|---|---|---|---|
| POST `/api/auth/register` `{name,email,password}` | – | 201 `{user,token}` | 400 validation, 409 email taken |
| POST `/api/auth/login` `{email,password}` | – | 200 `{user,token}` | 400, 401 |
| GET `/api/events` | user | 200 upcoming events (starts_at > now), sorted by date | 401 |
| GET `/api/events/search?q&venue&category&from&to&minPrice&maxPrice` | user | 200 | 400 bad filter |
| POST `/api/events` | admin | 201 | 400, 403, 409 duplicate code |
| PUT `/api/events/:id` | admin | 200 | 400, 403, 404, 409 duplicate code |
| DELETE `/api/events/:id` | admin | 204 | 403, 404, 409 if confirmed bookings exist* |
| POST `/api/events/:id/book` `{tickets}` | user | 201 booking | 400 invalid count, 404, 409 sold out/insufficient, 409 event started |
| POST `/api/events/:id/add-seats` `{seats}` | admin | 200 event | 400, 403, 404 |
| GET `/api/bookings/me` | user | 200 | 401 |
| POST `/api/bookings/:id/cancel` | user | 200 booking | 403 not owner, 404, 409 already cancelled / event started |

\* ADR-3: deleting an event with confirmed bookings is rejected rather than cascading away
customers' records; admin must wait or the bookings must be cancelled. Past/empty events delete freely.

Search/list return all events with `seatsAvailable`; the **list** hides past events, and the UI
disables Book when `seatsAvailable === 0` or the event has started.

## 6. Concurrency: seat decrement (critical component)

Failure to design: two users read `seats=1`, both book -> oversell.

Decision: do the check-and-decrement in **one atomic SQL statement inside a transaction**:

```sql
BEGIN IMMEDIATE;
UPDATE events SET seats_available = seats_available - :n
 WHERE id = :id AND seats_available >= :n AND starts_at > :now;   -- changes = 0 => reject
INSERT INTO bookings (...);
COMMIT;
```

`BEGIN IMMEDIATE` takes the write lock up front; SQLite serialises writers, and the conditional
`UPDATE` makes the invariant `seats_available >= 0` hold regardless of interleaving (plus a CHECK
constraint as a backstop). Cancellation is the mirror: flip status `confirmed -> cancelled`
(`WHERE status='confirmed'` so a double cancel changes 0 rows) and add the tickets back in the
same transaction. A test fires N parallel bookings against limited seats to prove no oversell.

In Django this is `Event.objects.filter(id=…, seats_available__gte=n, starts_at__gt=now).update(seats_available=F('seats_available') - n)`
inside `transaction.atomic()`, with the SQLite option `transaction_mode: IMMEDIATE` so every atomic block begins with
`BEGIN IMMEDIATE`. The threaded tests and the 40-way live check run against a real file database.

## 7. Cross-cutting

- **Auth:** passwords hashed with PBKDF2-SHA256 (600,000 iterations, `ticketing/hashers.py`); JWT HS256 via PyJWT (algorithm pinned), 1h expiry, secret from env (`JWT_SECRET`, required ≥ 32 chars in every environment, no default). The role is read only from a signed token.
- **Registration cannot self-assign admin.** Admin is created via seed script / env-configured bootstrap.
- **Validation:** hand-written allow-list parsers in `validation.py` (unknown fields ignored, JSON booleans are not numbers, `NaN`/`Infinity` rejected); services re-assert domain invariants.
- **Dates:** stored/compared as UTC ISO strings; "now" comes from the injected clock.
- **Rate limiting** on `/api/auth/*` (sliding window per client address, proxy-aware via `TRUST_PROXY`); Django `SecurityMiddleware` + clickjacking headers; CORS allow-list middleware (closed when unset). No CSRF middleware: authentication is a bearer header, never a cookie.

## 8. ADRs

- **ADR-1 Modular monolith, layered.** Accepted. Simplicity beats microservices at this scale.
- **ADR-2 SQLite.** Accepted; driver details superseded by ADR-6 (Django's `sqlite3` backend, standard library, no native build step). Real persistent file DB; moving to PostgreSQL means changing `DATABASES` (the transaction option is SQLite-specific, row locks would replace it).
- **ADR-3 Reject deletion of events having confirmed bookings.** Accepted. Trade-off: slightly less admin freedom, preserves data integrity.
- **ADR-4 Money in integer cents.** Accepted.
- **ADR-5 Event listing requires auth** (the brief marks Events as Protected).

- **ADR-6 Backend moves from Node/Express to Python 3.12 + Django 5.2 (plain Django, no DRF).** Accepted 2026-12-12; supersedes the Express/`node:sqlite`/bcrypt/zod specifics of §2, §3, §7 and ADR-2 (the *decisions* — layered monolith, SQLite, cents, atomic seat decrement — are unchanged). Forces: the submitter wants a Python/Django stack. Decisions: (1) the public API contract in §5 is kept byte-for-byte, so the React SPA and the black-box API checks run unchanged against the new backend; (2) Django's ORM (custom QuerySet methods) takes the repository layer's place, services stay framework-light; (3) PyJWT (HS256 pinned) for tokens, Django's PBKDF2-SHA256 hasher for passwords; (4) no Django REST Framework — request parsing, validation, auth/permission checks and the error envelope are small hand-written modules. Trade-offs: more code and more room for security mistakes than DRF (mitigated by the 80+ black-box checks and a dedicated security test module); no CSRF middleware because auth is a bearer header, never a cookie. SQLite is opened with `transaction_mode=IMMEDIATE` so every `atomic()` block takes the write lock up front (the §6 design, expressed through Django).

## 9. Risks / assumptions

- Assumes single API process (SQLite file). Multiple instances need PostgreSQL + row locks.
- JWT is stateless: no revocation before expiry (acceptable for the kata).
- Admin bootstrap via seed; if unset, no admin UI is reachable — documented in README.
- The auth rate limiter is in-process memory: with several workers each has its own budget.
- PBKDF2 at 600,000 iterations costs about 1.5 s per login on the development laptop (deliberate security/UX trade-off).
