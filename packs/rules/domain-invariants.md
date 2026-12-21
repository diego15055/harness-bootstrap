# Domain invariants

Cross-cutting invariants that break products in production regardless of segment: time and time zones, money, concurrency on contested resources, and the discipline that turns business rules into tested code. Time and business-rule rules always apply; money and concurrency rules activate with the `money` and `concurrency` flags.

## Time

### TIME-01 · MUST · Store instants in UTC with zone-aware types
- scope: @all
- verify: guard:naive-time, review
- refs: RFC 3339; ISO 8601; PostgreSQL docs, Date/Time Types
- tier: mvp
- tags: time, timezone

Instants (when something happened or will happen) are stored as `timestamptz` in Postgres; in MySQL, `DATETIME(6)` written and read in UTC with session `time_zone = '+00:00'`, recorded in an ADR. APIs serialize them as RFC 3339 with `Z` or an explicit offset. Code holds zone-aware values: Java `Instant`, Python `datetime` with `tzinfo=timezone.utc` (never `utcnow()`), Go `time.Time`, JavaScript `Date` or `Temporal.Instant`. Never persist naive local datetimes or `timestamp without time zone` for instants.

### TIME-02 · MUST · Store recurring local times as wall-clock time plus IANA zone
- scope: @all
- verify: review, test:**/*.time.test.*
- refs: IANA Time Zone Database; RFC 5545
- tier: commercial
- tags: time, timezone, scheduling

Business hours, schedules, reminders and recurring events are stored as local wall-clock values (`TIME` or `"HH:MM"`, `DATE`, RRULE) plus the IANA zone of the resource, tenant or user (`America/Sao_Paulo`), never pre-converted to UTC or to a fixed offset such as `-03:00`, which breaks across DST changes and tz database updates. Resolve to an instant only when needed, with a zone-aware API (Temporal, `zoneinfo`, `java.time.ZonedDateTime`, Go `time.LoadLocation`), and define behavior for skipped and repeated local times.

### TIME-03 · MUST · Compute calendar windows in the business time zone
- scope: @all
- verify: guard:naive-time, test:**/*.time.test.*
- tier: commercial
- tags: time, timezone, reporting

"Today", "this week", "this month", billing periods and daily reports start from the business zone (tenant, resource or user IANA zone): compute the local calendar boundaries there, convert them to a half-open UTC range `[startUtc, endUtc)`, and query with `ts >= $1 AND ts < $2`. Never derive calendar dates in UTC (`new Date().toISOString().slice(0, 10)`, `CURRENT_DATE` in a UTC session, `date_trunc('day', ts)` without `AT TIME ZONE`). Week start and fiscal calendars are explicit configuration.

### TIME-04 · MUST · Render server-generated times in the recipient's zone
- scope: @server
- verify: review, test:**/*.time.test.*
- tier: commercial
- tags: time, timezone, i18n

Emails, PDFs, exports, reports, push and SMS notifications generated on the server convert instants to the recipient's or resource's IANA zone explicitly: `ZonedDateTime.withZoneSameInstant(zone)`, Python `astimezone(ZoneInfo(tz))`, Go `t.In(loc)`, `Intl.DateTimeFormat(locale, { timeZone })`. Never rely on the process default zone; containers usually run in UTC while recipients do not. Show the zone name or offset whenever the reader could misread it. UI rendering is covered by the frontend pack.

### TIME-05 · MUST · Test time logic across zone boundaries
- scope: @tests
- verify: test:**/*.time.test.*, ci:verify
- tier: commercial
- tags: time, testing

Every function that buckets, windows or schedules time has fixed-clock tests covering: a late-night local time that is already the next day in UTC (22:30 `America/Sao_Paulo` is 01:30Z the next day), month and year end, a DST transition in a zone that observes it (`America/New_York`, `Europe/Berlin`), 29 February, and a non-whole-hour offset (`Asia/Kolkata`). CI runs the suite with `TZ` set to a non-UTC zone to expose reliance on the default zone.

### TIME-06 · MUST · Model dates and durations with their own types
- scope: @all
- verify: review, test:**/*.time.test.*
- tier: critical
- tags: time, types

Birthdays, due dates, holidays and business days are date-only values (`DATE`, `LocalDate`, Python `date`, `Temporal.PlainDate`), never midnight-UTC instants that shift a day when rendered west of UTC. Durations are `interval`, `Duration` or `timedelta`, or integers whose name carries the unit (`ttl_seconds`). "Plus one day" or "plus one month" is calendar arithmetic in the business zone, not adding 86,400 seconds.

## Money

### MONEY-01 · MUST · Never represent money with binary floating point
- scope: @all
- verify: guard:float-money, test:**/*.money.test.*
- refs: CWE-1339
- tier: mvp
- when: flag:money
- tags: money, precision

Amounts, prices, taxes, fees and balances are never `float`/`double`, a fractional JavaScript `number`, or `REAL`/`FLOAT`/`DOUBLE` columns. Use integer minor units (`amount_minor BIGINT`) or fixed-point decimals end to end: `NUMERIC(19,4)`, Java `BigDecimal`, Python `Decimal`, Go `int64` minor units or a decimal library, JavaScript `bigint` or a decimal library. In JSON, send integer minor units or decimal strings, never JSON floats, and parse incoming amounts directly into the exact type.

### MONEY-02 · MUST · Pair every amount with an ISO 4217 currency
- scope: @all
- verify: review, test:**/*.money.test.*
- refs: ISO 4217; Martin Fowler, Patterns of Enterprise Application Architecture (Money)
- tier: commercial
- when: flag:money
- tags: money, currency

Every stored or transmitted amount carries its ISO 4217 code (`currency CHAR(3)`, `"BRL"`), modeled as a Money value `{ amount, currency }`. Take the minor-unit exponent from ISO 4217 per currency (JPY 0, BRL and USD 2, KWD 3); never assume 2. Arithmetic across currencies is a type error; conversion is an explicit operation that records rate, source and timestamp.

### MONEY-03 · MUST · Declare the rounding mode and allocate remainders exactly
- scope: @all
- verify: test:**/*.money.test.*, review
- tier: commercial
- when: flag:money
- tags: money, rounding

Every operation that can produce fractions of a minor unit (percentages, tax, interest, currency conversion, proration) states its rounding mode in code (`HALF_EVEN` by default, or what law or contract requires) and where rounding happens (per line or on the total), recorded in an ADR. Splits (installments, split payments, cost allocation) distribute the remainder so the parts sum exactly to the total: 100.00 / 3 → 33.34 + 33.33 + 33.33. Property tests assert `sum(parts) == total`.

### MONEY-04 · MUST · Keep the ledger append-only
- scope: @server, @migrations
- verify: test:**/*.money.test.*, review
- tier: critical
- when: flag:money
- tags: money, ledger, audit

Balances derive from an append-only, double-entry ledger of immutable entries: each transaction's debits equal its credits. Corrections are reversing entries, never `UPDATE` or `DELETE` of past rows. Enforce it in the database: revoke `UPDATE` and `DELETE` on ledger tables from the application role or block them with a trigger, and add `CHECK` constraints on amounts. Each entry references the idempotency key or business event that caused it. A scheduled job reconciles cached balances against the ledger and alerts on drift.

## Concurrency

### DB-CONC-01 · MUST · Enforce contested invariants in the database
- scope: @server, @migrations
- verify: test:**/*.race.test.*, review
- refs: CWE-362; CWE-367; PostgreSQL docs, Explicit Locking; PostgreSQL docs, Constraints
- tier: commercial
- when: flag:concurrency
- tags: concurrency, database, integrity

Uniqueness, capacity, non-overlap and non-negative balances on contested resources (bookings, stock, seats, coupons, balances) are guaranteed by the database, never by read-check-write in application code. Use `UNIQUE` (partial if needed), `EXCLUDE USING gist (resource_id WITH =, during WITH &&)` for time ranges (requires `btree_gist`), `CHECK (balance >= 0)`, conditional updates (`UPDATE … SET stock = stock - 1 WHERE id = $1 AND stock > 0`, then check affected rows) or `SELECT … FOR UPDATE` inside the transaction. MySQL lacks `EXCLUDE`: lock the parent row.

### DB-CONC-02 · MUST · Deduplicate retried commands with a unique key in the same transaction
- scope: @server, @migrations
- verify: test:**/*.race.test.*, review
- tier: commercial
- when: flag:concurrency
- tags: concurrency, idempotency

Store each `Idempotency-Key` (or the provider's event ID for webhooks) in a table with `UNIQUE (tenant_id, key)` and insert it first, in the same transaction as the effect: `INSERT … ON CONFLICT DO NOTHING`, then branch on affected rows. Never check for the key with a `SELECT` and insert afterwards; two concurrent retries both pass that check. Persist the request hash, status (in progress or completed) and response, and expire old keys with a retention job.

### DB-CONC-03 · MUST · Map constraint violations to 409 Conflict
- scope: @server
- verify: test:**/*.race.test.*, test:**/*.contract.test.*
- refs: PostgreSQL docs, PostgreSQL Error Codes; RFC 9110; RFC 9457
- tier: commercial
- when: flag:concurrency
- tags: concurrency, errors, api

Translate conflict errors in the data layer into typed domain errors, then into `409 Conflict` with a problem-details body and a stable `code` (e.g. `SLOT_TAKEN`): Postgres SQLSTATE `23505` (unique_violation) and `23P01` (exclusion_violation), MySQL error `1062`, and serialization failures that exhausted their retries. Match on SQLSTATE and constraint name, never on message text. Never surface these as `500`, and never leak constraint or table names to clients.

### DB-CONC-04 · MUST · Prove concurrency control with race tests
- scope: @tests
- verify: test:**/*.race.test.*
- tier: commercial
- when: flag:concurrency
- tags: concurrency, testing

Each contested invariant has an integration test against the real database that fires N concurrent attempts on separate connections (e.g. 20 parallel bookings of the last seat via `Promise.all`, goroutines or a thread pool) and asserts that exactly the allowed number succeed, the rest receive the mapped conflict, and the final state satisfies the invariant. Mocked repositories or a single shared connection cannot prove this. Name these tests `*.race.test.*`.

### DB-CONC-05 · MUST · Prevent lost updates with optimistic concurrency
- scope: @server
- verify: test:**/*.race.test.*, review
- refs: RFC 9110; RFC 6585; Martin Fowler, Patterns of Enterprise Application Architecture (Optimistic Offline Lock)
- tier: critical
- when: flag:concurrency
- tags: concurrency, http

Resources edited concurrently carry a `version` integer. Updates run `UPDATE … SET …, version = version + 1 WHERE id = $1 AND version = $2`; zero affected rows means a conflict, never a silent overwrite. Over HTTP, expose the version as an `ETag` and require `If-Match` on `PUT` and `PATCH`: a mismatch returns `412 Precondition Failed`, a missing header `428 Precondition Required`.

## Business rules

### DOM-01 · MUST · Document every state machine and implement it in one place
- scope: @all
- verify: review, test:**/*.domain.test.*
- tier: commercial
- tags: domain, state-machine

Every entity with a lifecycle (order, booking, invoice, subscription, ticket) has its states, allowed transitions, triggering actor or event, and guards documented as a Mermaid `stateDiagram-v2` in `docs/ARCHITECTURE.md` or the component's domain doc. Code implements it in one transition function or table, never as scattered `status = '…'` assignments. Any transition not listed is forbidden. The database restricts the status column to the enumerated states (`CHECK` or an enum type).

### DOM-02 · MUST · Test forbidden transitions, not only allowed ones
- scope: @tests
- verify: test:**/*.domain.test.*
- tier: commercial
- tags: domain, state-machine, testing

For each state machine, tests cover every allowed transition and assert that each forbidden one (e.g. `refunded → paid`, `cancelled → confirmed`, confirming twice) is rejected with the typed domain error and leaves state, emitted events and side effects unchanged. Prefer table-driven tests over the full state × event matrix. A new state or event lands together with its updated tests.

### DOM-03 · MUST · Turn every business invariant in the brief into a tested rule
- scope: @all
- verify: test:**/*.domain.test.*, review
- tier: commercial
- tags: domain, invariants

Each invariant listed in `docs/PROJECT-BRIEF.md` (e.g. "a booking never exceeds capacity", "an invoice total equals the sum of its lines") becomes a project rule `DOM-<AREA>-NN` (e.g. `DOM-BOOKING-01`) created with `node harness/bin/harness.mjs new rule <name>`, with `origin:` pointing to the brief or ADR, scope on the owning component, and `verify:` naming its test. Enforce it in the domain layer, and in the database when the resource is contested; test the violating case. Invariants discovered during work go into the brief first.

### DOM-04 · MUST · Build nothing the brief marks out of scope
- scope: @all
- verify: review, skill:feature-workflow
- tier: commercial
- tags: domain, scope

Features on the out-of-scope list of `docs/PROJECT-BRIEF.md` are not built, stubbed or prepared for: no speculative tables, columns, flags, endpoints, permissions or UI placeholders. If a request needs one, stop and ask; the human updates the brief (and `docs/ROADMAP.md`) first. Extension points are added when the feature is scheduled, not before.

### DOM-05 · SHOULD · Model constrained values as domain primitives
- scope: @all
- verify: review, test:**/*.domain.test.*
- refs: Dan Bergh Johnsson, Daniel Deogun and Daniel Sawano, Secure by Design (2019)
- tier: critical
- tags: domain, types

Values with rules (entity IDs, email, quantity, percentage, money, date ranges, status) are immutable types that validate on construction (`OrderId`, `Quantity`, `DateRange`), not raw strings and numbers passed around. Parse untrusted input into them at the boundary; inside the domain they are valid by construction. Use branded types or newtypes so that IDs of different entities cannot be swapped.
