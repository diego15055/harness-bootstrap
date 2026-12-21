# Backend engineering

Production-grade rules for server-side components (backend services and workers): database performance, resilience, observability, migrations, transactions, multi-tenant isolation, API contracts and event-driven messaging. Activated by `backend-service` or `worker` archetypes; database, tenancy and event rules additionally require the `sql`, `multiTenant` and `events` flags.

## Database performance

### PERF-DB-01 · MUST · Never query inside a loop
- scope: @server
- verify: review, test:**/*.perf.test.*
- refs: CWE-1073
- tier: mvp
- when: flag:sql
- tags: performance, database, n-plus-one

Never execute one query per element of a collection: loops or `map` over rows, lazy-loaded ORM relations touched in loops, per-field GraphQL resolvers. Fetch in one round trip with `JOIN`, `WHERE id = ANY($1::uuid[])` or `IN (…)`, batch loaders (DataLoader) or eager loading (Django `select_related`/`prefetch_related`, Prisma `include`, JPA `JOIN FETCH`/`@EntityGraph`, ActiveRecord `includes`). Prove it with a query-count assertion in the endpoint's integration test. Exception: fixed small batches in background jobs, commented at the call site.

### PERF-DB-02 · MUST · Back every query path with a matching index
- scope: @server, @migrations
- verify: review, test:**/*.perf.test.*
- refs: PostgreSQL docs, Multicolumn Indexes; PostgreSQL docs, Using EXPLAIN
- tier: commercial
- when: flag:sql
- tags: performance, database, indexes

Check each new request-path or job query with `EXPLAIN (ANALYZE, BUFFERS)` (MySQL `EXPLAIN ANALYZE`) on realistic volume: no sequential scans of growing tables. Composite index order: equality columns first, then range and sort columns; in multi-tenant tables the tenant column leads, e.g. `(tenant_id, status, created_at DESC)`. Index foreign keys used in joins and cascades. Build indexes on live tables without blocking writes (`CREATE INDEX CONCURRENTLY`, MySQL `ALGORITHM=INPLACE, LOCK=NONE`). Drop indexes that no query uses.

### PERF-DB-03 · MUST · Paginate growing lists with keyset cursors
- scope: @server
- verify: review, test:**/*.perf.test.*
- refs: PostgreSQL docs, LIMIT and OFFSET
- tier: critical
- when: flag:sql
- tags: performance, pagination

Lists over unbounded or growing tables (feeds, orders, logs, audit trails) use keyset pagination: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT $3`, with a unique tiebreaker column and a matching index. Cursors are opaque to clients (encoded, optionally signed). `OFFSET` is allowed only for small bounded tables (admin lists under ~10k rows) or when random page access is a stated requirement, because skipped rows are still read.

### PERF-DB-04 · MUST · Select explicit columns, never SELECT *
- scope: @server
- verify: review
- tier: critical
- when: flag:sql
- tags: performance, database

Production queries list the columns the caller needs and map them to a row type or DTO; ORMs use projections (Django `only()`/`values()`, Prisma `select`, JPA constructor or interface projections, explicit selects in Drizzle, Kysely or SQLAlchemy). Never load large columns (`jsonb` documents, `bytea`, long text) for list views. `SELECT *` and `RETURNING *` also break expand/contract migrations when columns are added or dropped. Allowed only in migrations, tests and one-off scripts.

### PERF-DB-05 · MUST · Keep transactions short with no network I/O inside
- scope: @server
- verify: review, skill:backend-craft
- tier: commercial
- when: flag:sql
- tags: performance, transactions

Inside a database transaction do only database work: no HTTP or RPC calls, emails, broker publishes, file uploads, LLM calls or waits on users. Fetch external data before `BEGIN`; trigger side effects after commit through an outbox. Keep transactions to milliseconds and bound them with `idle_in_transaction_session_timeout` and `lock_timeout` (Postgres) or `innodb_lock_wait_timeout` (MySQL). A slow remote call inside a transaction holds locks and a pool connection and cascades into timeouts.

### PERF-DB-06 · MUST · Size the connection pool and always release connections
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: HikariCP wiki, About Pool Sizing
- tier: critical
- when: flag:sql
- tags: performance, database, pooling

One pool per process, sized so that pool size × replicas × processes stays below the database's `max_connections` with headroom for migrations and admin sessions. Set an acquire timeout so exhaustion fails fast instead of queueing forever. Release connections on every path (`finally`, `defer`, `using`, context managers). Behind a transaction-mode pooler (PgBouncer, RDS Proxy) avoid session state: session-level `SET`, session advisory locks, unsupported prepared statements. Serverless functions use a pooler or data API, never a pool per invocation.

### PERF-DB-07 · MUST · Scope per-request settings with SET LOCAL
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: PostgreSQL docs, SET; PostgreSQL docs, Configuration Settings Functions
- tier: commercial
- when: stack:postgres
- tags: database, pooling, tenancy

Per-request settings (`app.tenant_id`, `app.user_id`, `statement_timeout`, `search_path`) are set inside an explicit transaction with `SET LOCAL` or `SELECT set_config('app.tenant_id', $1, true)`, so they reset at commit or rollback and never leak to the next borrower of a pooled connection. Never use session-level `SET` on pooled connections. Pass values as bind parameters through `set_config`, never by concatenating them into a `SET` statement.

### PERF-CACHE-01 · MUST · Cache only with explicit invalidation and isolation
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: RFC 9111
- tier: critical
- when: archetype:backend-service|archetype:worker
- tags: performance, cache

Add a cache only for a measured need and with a documented strategy: key schema, TTL, invalidation trigger (write-through, event-driven, or TTL-only with accepted staleness) and stampede protection (request coalescing or jittered TTL). Keys include the tenant, every input that changes the result, and a version prefix. Authenticated or personal responses carry `Cache-Control: private` or `no-store` and never enter shared caches or CDNs. Correctness never depends on the cache being warm.

## Resilience

### RES-01 · MUST · Set an explicit timeout on every outbound call
- scope: @server
- verify: review, test:**/*.resilience.test.*
- refs: CWE-1088; Google SRE book, Addressing Cascading Failures
- tier: mvp
- when: archetype:backend-service|archetype:worker
- tags: resilience, timeouts

Every HTTP or gRPC call, database query, cache or queue operation and SDK call sets connect and total timeouts (or a context deadline) shorter than the caller's own deadline; library defaults are often infinite. Examples: `fetch(url, { signal: AbortSignal.timeout(2000) })`, `requests.get(url, timeout=(3, 10))`, Go `context.WithTimeout`, Java `HttpClient` `connectTimeout` plus request `timeout`, Postgres `statement_timeout`. Propagate the remaining budget downstream (gRPC deadlines, deadline headers).

### RES-02 · MUST · Accept idempotency keys on critical mutations
- scope: @server
- verify: test:**/*.integration.test.*, review
- refs: IETF draft-ietf-httpapi-idempotency-key-header; RFC 9110
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: resilience, idempotency

Endpoints and commands that move money, create orders or bookings, send messages or trigger external side effects accept an `Idempotency-Key` header or message ID. Persist key, request fingerprint and response atomically with the effect, for a stated retention window (e.g. 24 h). Same key and payload → replay the stored response; same key with a different payload → `422`; a duplicate still in flight → `409`. Forward your own idempotency key to providers that support one.

### RES-03 · MUST · Retry only transient failures of idempotent operations
- scope: @server
- verify: review, test:**/*.resilience.test.*
- refs: RFC 9110; AWS Architecture Blog, Exponential Backoff and Jitter (2015)
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: resilience, retries

Retry only timeouts, connection resets, `408`, `429`, `502`, `503`, `504`, gRPC `UNAVAILABLE`, and database serialization or deadlock errors, and only for idempotent operations: safe or idempotent methods per RFC 9110, or requests carrying an idempotency key. Never retry other 4xx. Use exponential backoff with full jitter, a small attempt cap (e.g. 3) and a total budget inside the caller's deadline; honor `Retry-After`. Retry at one layer only, never in client, SDK and gateway at once.

### RES-04 · MUST · Trigger side effects through a transactional outbox
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: microservices.io, Pattern: Transactional outbox
- tier: commercial
- when: flag:events|flag:money
- tags: resilience, outbox, consistency

When a state change must emit an event, webhook, email or call to another component, insert an outbox row in the same transaction as the state change; a relay (polling worker or CDC such as Debezium) delivers it after commit, at least once, using the outbox row ID as deduplication key. Never publish to a broker or call an API inside the transaction, nor after commit without the outbox: that dual write loses or invents events. Mark rows delivered and purge them on a retention schedule.

### RES-05 · MUST · Bound load with rate limits and backpressure
- scope: @server
- verify: test:**/*.security.test.*, review
- refs: OWASP API4:2023 Unrestricted Resource Consumption; CWE-770; RFC 6585
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: resilience, rate-limiting

Public, authentication and expensive endpoints are rate-limited per API key, user, tenant and IP, answering `429 Too Many Requests` with `Retry-After`. Bound every input and queue: request body size, page size, array lengths, GraphQL depth and complexity, upload size, worker concurrency and queue length. When saturated, shed load early (`503` with `Retry-After`, or rejecting new jobs) instead of queueing without limit. Limits live in configuration, not as literals scattered across handlers.

### RES-06 · MUST · Shut down gracefully on SIGTERM
- scope: @server
- verify: test:**/*.resilience.test.*, review
- refs: The Twelve-Factor App, IX. Disposability; Kubernetes docs, Pod Lifecycle
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: resilience, lifecycle

On `SIGTERM` or `SIGINT`: fail `/readyz`, stop accepting connections and consuming messages, drain in-flight requests and jobs within a deadline shorter than the orchestrator's grace period (Kubernetes `terminationGracePeriodSeconds`, 30 s by default), commit or nack consumer offsets, flush telemetry, then close pools and exit 0. Jobs are resumable or idempotent, so a hard kill after the deadline loses nothing. Cover it with a test that sends the signal during an in-flight request.

### RES-07 · MUST · Validate configuration at startup and fail fast
- scope: @server
- verify: test:**/*.integration.test.*, review
- refs: The Twelve-Factor App, III. Config
- tier: critical
- when: archetype:backend-service|archetype:worker
- tags: resilience, configuration

Read configuration from the environment or a secret store once at boot, parse it with a typed schema (zod, pydantic-settings, envconfig, Spring `@ConfigurationProperties` with `@Validated`), and exit non-zero with a message naming each missing or invalid key, never its value. No defaults for secrets, production endpoints or security switches; defaults only for harmless tuning values. Code reads the typed config object, never `process.env` or `os.environ` scattered across modules.

### RES-08 · SHOULD · Isolate flaky dependencies with circuit breakers and bulkheads
- scope: @server
- verify: review, test:**/*.resilience.test.*
- refs: Google SRE book, Addressing Cascading Failures; Michael Nygard, Release It! (2nd ed., 2018)
- tier: critical
- when: archetype:backend-service|archetype:worker
- tags: resilience, circuit-breaker

Calls to dependencies that can be slow or fail go through a circuit breaker (opens on error-rate or slow-call thresholds, half-open probes) and a bulkhead (separate pool or semaphore per dependency), so one bad dependency cannot exhaust shared threads or connections. Define the fallback per call: stale cached value, degraded feature, or a fast explicit error; never a silent default that corrupts data. Use resilience4j, Polly, opossum, gobreaker or the service mesh, and expose breaker state as a metric.

## Observability

### OBS-01 · MUST · Log structured events with correlation IDs and no PII
- scope: @server
- verify: guard:pii-logging, review
- refs: CWE-532; OpenTelemetry Logs Data Model; W3C Trace Context
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: observability, logging

Log one JSON object per line through the project logger (pino, structlog, slog, Logback or Log4j2 JSON layout) with `timestamp` (UTC), `level`, `service`, `version`, `trace_id`, `span_id`, `request_id`, opaque `tenant_id`, a stable `event` name, `duration_ms` and `outcome`. Never log personal data, credentials, tokens, full request or response bodies, or SQL with bound values; log identifiers instead. Accept or create a request ID at the edge and return it in the response.

### OBS-02 · MUST · Expose RED metrics for every endpoint and consumer
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: Google SRE book, Monitoring Distributed Systems; OpenTelemetry Semantic Conventions
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: observability, metrics

For each route, RPC method and message consumer, emit Rate, Errors (by status class or gRPC code) and Duration as a histogram (read p50, p95, p99), following OpenTelemetry semantic conventions such as `http.server.request.duration`. Label by route template (`/orders/{id}`), never by raw path, user ID or other unbounded values. Workers also export queue depth and the age of the oldest message; connection pools export in-use, idle and wait time.

### OBS-03 · MUST · Propagate OpenTelemetry traces across every boundary
- scope: @server
- verify: review, test:**/*.integration.test.*
- refs: OpenTelemetry Specification; W3C Trace Context
- tier: critical
- when: archetype:backend-service|archetype:worker
- tags: observability, tracing

Instrument inbound and outbound HTTP and gRPC, database, cache and messaging with OpenTelemetry (auto-instrumentation first, manual spans for key domain steps). Propagate `traceparent` and `tracestate` on outbound calls, in message headers and in outbox rows, so asynchronous flows join the originating trace. Span names are low-cardinality (`GET /orders/{id}`); attributes follow semantic conventions and carry no personal data or secrets. The sampling strategy is decided in an ADR.

### OBS-04 · MUST · Separate liveness from readiness
- scope: @server
- verify: test:**/*.integration.test.*, review
- refs: Kubernetes docs, Configure Liveness, Readiness and Startup Probes
- tier: commercial
- when: archetype:backend-service|archetype:worker
- tags: observability, health

`/healthz` (liveness) answers whether the process can serve at all and checks no dependencies, so a database outage never triggers restart loops. `/readyz` (readiness) checks critical dependencies with short timeouts and returns `503` during startup, warm-up and shutdown drain. Both are unauthenticated, cheap, excluded from request metrics and access logs, and reveal no versions, hostnames or error details. Workers expose the same through a small HTTP port or the orchestrator's exec probe.

### OBS-05 · MUST · Alert on symptoms and link every alert to a runbook
- scope: @server, @iac, docs/runbooks/**
- verify: review
- refs: Google SRE book, Monitoring Distributed Systems; Google SRE Workbook, Alerting on SLOs
- tier: critical
- when: archetype:backend-service|archetype:worker
- tags: observability, alerting, slo

Define SLOs for user-facing journeys and alert on symptoms (error-budget burn rate, latency, queue age), not on causes such as CPU. Every paging alert is actionable, owned and has a severity, and links a runbook in `docs/runbooks/<alert>.md` covering meaning, dashboards, diagnosis, mitigation and escalation. Alerts that fire without requiring action are removed or downgraded. A new critical path ships with its SLO, alert and runbook.

## Migrations

### DB-MIG-01 · MUST · Evolve schemas with expand and contract
- scope: @migrations
- verify: review, test:**/*.migration.test.*
- refs: Martin Fowler bliki, ParallelChange; PostgreSQL docs, ALTER TABLE
- tier: commercial
- when: flag:sql
- tags: database, migrations, zero-downtime

Every migration must work with both the deployed code and the new code. Expand: add nullable columns, new tables and indexes; deploy code that writes both shapes; backfill; switch reads. Contract: drop the old shape in a later release, once nothing reads it. Never rename a column, change its type in place, or add `NOT NULL` to a large table in one step. Postgres: `ADD CONSTRAINT … NOT VALID`, then `VALIDATE CONSTRAINT`; set `lock_timeout` for DDL.

### DB-MIG-02 · MUST · Never edit a migration that has been applied
- scope: @migrations
- verify: guard:migration-immutable, hook:pre-tool
- tier: mvp
- when: flag:sql
- tags: database, migrations, immutability

A migration merged to the main branch or applied to any shared environment is immutable: no edits, renames, reordering or deletion. Fix mistakes with a new forward migration. Migrations are uniquely numbered or timestamped and land in the same change as the code that needs them. Exception: squashing or re-baselining old migrations, decided in an ADR and performed by a human.

### DB-MIG-03 · MUST · Block destructive SQL
- scope: @migrations, @server
- verify: guard:destructive-sql, hook:pre-tool
- tier: mvp
- when: flag:sql
- tags: database, migrations, safety

`DROP TABLE`, `DROP COLUMN`, `DROP SCHEMA`, `TRUNCATE`, `DELETE` or `UPDATE` without `WHERE`, and type changes that rewrite data are blocked in migrations and application code. The only exception is the contract phase of an approved expand/contract plan, with a verified backup or point-in-time-recovery checkpoint, reviewed and accepted by a human (baseline growth is human-only). Agents never run destructive statements against any shared or production database, including through ad-hoc scripts or database CLIs.

### DB-MIG-04 · MUST · Give every migration a rollback or forward-fix plan
- scope: @migrations
- verify: review, test:**/*.migration.test.*
- tier: critical
- when: flag:sql
- tags: database, migrations, recovery

Each migration states how to recover from it: a down migration tested in CI for reversible changes, or, for irreversible ones (data deletion, lossy type changes), a forward-fix plan plus a confirmed backup or PITR point taken before it runs. CI applies all migrations to an empty database and to the previous release's schema with representative data, then runs the test suite against the result.

### DB-MIG-05 · MUST · Backfill data in resumable batches outside schema migrations
- scope: @migrations, @worker
- verify: review
- tier: critical
- when: flag:sql
- tags: database, migrations, backfill

Backfills on large or growing tables run as idempotent, resumable batch jobs (e.g. 1–10k rows per transaction, walking the primary key, with a progress marker and throttling), not inside the schema migration's transaction. Each batch commits independently so locks stay short and replication lag stays bounded. The job can be paused and re-run safely, and the contract step waits until the backfill is verified complete.

## Transactions

### DB-TX-01 · MUST · Own transaction boundaries in the use case
- scope: @server
- verify: review, skill:backend-craft
- refs: Martin Fowler, Patterns of Enterprise Application Architecture (Unit of Work)
- tier: critical
- when: flag:sql
- tags: database, transactions

The application or use-case layer begins and commits the transaction (unit of work) and passes an explicit transaction handle to repositories; repositories never begin or commit on their own, and handlers never manage transactions. One business operation is one transaction: all writes that together uphold an invariant (state, outbox row, audit entry) commit or roll back together. Multi-statement writes never rely on autocommit.

### DB-TX-02 · MUST · Retry serialization failures by re-running the whole transaction
- scope: @server
- verify: test:**/*.race.test.*, review
- refs: PostgreSQL docs, Transaction Isolation; PostgreSQL docs, PostgreSQL Error Codes
- tier: critical
- when: flag:sql
- tags: database, transactions, isolation

Document any isolation level other than the default (Postgres READ COMMITTED, MySQL InnoDB REPEATABLE READ) per use case. On SQLSTATE `40001` (serialization_failure) or `40P01` (deadlock_detected; MySQL error 1213), roll back and re-run the entire transaction function with bounded attempts and jitter; never retry a single statement or continue a failed transaction. Acquire row locks in a consistent order to avoid deadlocks.

## Multi-tenancy

### DB-TENANT-01 · MUST · Take the tenant only from the validated identity
- scope: @server
- verify: guard:tenant-from-input, test:**/*.authz.test.*
- refs: OWASP API1:2023 Broken Object Level Authorization; CWE-639
- tier: mvp
- when: flag:multiTenant
- tags: tenancy, authz

Resolve the tenant once at the edge from the authenticated principal (validated token claim or server-side session) and pass it down as request context. Never take it from a path or query parameter, body field, client-set header such as `X-Tenant-Id`, or cookie value. A tenant slug in the URL is only a selector: verify membership, then use the verified ID. Cross-tenant access for support or administration uses a separate, audited role and code path.

### DB-TENANT-02 · MUST · Scope every query, key and job by tenant
- scope: @server, @migrations
- verify: test:**/*.authz.test.*, review
- refs: CWE-639
- tier: commercial
- when: flag:multiTenant
- tags: tenancy, isolation

Every query on tenant-owned data filters by the context tenant (`WHERE tenant_id = $1`), in addition to any row-level security. Unique constraints and indexes on tenant-owned tables include `tenant_id`. Cache keys, object-storage prefixes, search indexes, queue messages and rate-limit buckets are namespaced by tenant. Background jobs carry the tenant ID in their payload and re-establish the tenant context before touching data.

### DB-RLS-01 · MUST · Enforce tenant isolation with forced row-level security
- scope: @migrations, @server
- verify: test:**/*.authz.test.*, review
- refs: PostgreSQL docs, Row Security Policies; PostgreSQL docs, CREATE POLICY
- tier: commercial
- when: flag:multiTenant,stack:postgres
- tags: tenancy, rls, postgres

Every tenant-owned table has `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` (so the table owner is also subject to it), with policies whose `USING` and `WITH CHECK` compare `tenant_id` to the request's tenant setting. The application connects as a role that does not own the tables and lacks `BYPASSRLS`; migrations run as a separate owner role. A test lists every table with a `tenant_id` column and asserts `pg_class.relrowsecurity` and `relforcerowsecurity` are true.

### DB-RLS-02 · MUST · Read the tenant setting through NULLIF in policies
- scope: @migrations
- verify: test:**/*.authz.test.*, review
- refs: PostgreSQL docs, Configuration Settings Functions
- tier: commercial
- when: flag:multiTenant,stack:postgres
- tags: tenancy, rls, postgres, pitfall

Policies read the tenant as `NULLIF(current_setting('app.tenant_id', true), '')::uuid`. Once a custom setting has been set on a pooled connection, it reads as `''` rather than NULL after the transaction ends, and a bare `::uuid` cast then fails with `invalid input syntax for type uuid: ""` even on legitimate queries. With NULLIF an unset tenant matches no rows, failing closed. Test it: on a connection with no tenant set, a query returns zero rows instead of erroring.

## API contracts

### ARCH-API-01 · MUST · Define the API contract before implementing it
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: OpenAPI Specification 3.1; Protocol Buffers Language Guide
- tier: commercial
- when: archetype:backend-service
- tags: api, contracts

The schema (OpenAPI 3.1 for HTTP, `.proto` for gRPC, SDL for GraphQL) is the checked-in source of truth, reviewed before the implementation. Server validators or stubs and client types are generated from it, or the running service is tested for conformance against it in CI; never maintain hand-written types in parallel. A change to a request or response shape updates the schema in the same change.

### ARCH-API-02 · MUST · Return errors as RFC 9457 problem details with stable codes
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: RFC 9457; RFC 9110; CWE-209
- tier: commercial
- when: archetype:backend-service
- tags: api, errors

HTTP errors use `application/problem+json` with `type`, `title`, `status`, `detail` (safe and actionable) and `instance`, plus extensions: `code` (stable machine code such as `ORDER_ALREADY_PAID`), `trace_id`, and `errors[]` for field validation. Map domain errors to status codes in one place: validation `400` or `422`, unauthenticated `401`, forbidden `403`, not found or hidden `404`, conflict `409`, rate limited `429`. Never expose stack traces, SQL, hostnames or exception class names. gRPC uses status codes with `google.rpc` error details.

### ARCH-API-03 · MUST · Cap every collection with a server-side limit
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: OWASP API4:2023 Unrestricted Resource Consumption; RFC 8288
- tier: commercial
- when: archetype:backend-service
- tags: api, pagination

Every collection endpoint paginates with a `limit` that has a default (e.g. 20) and a server-enforced maximum (e.g. 100); larger values are clamped or rejected with `400`, never honored. Responses carry the next cursor (`next_cursor` field or a `Link` header with `rel="next"`). No endpoint returns an unbounded collection; exports run as asynchronous jobs that produce a file.

### ARCH-API-04 · MUST · Separate DTOs from persistence entities
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: OWASP API3:2023 Broken Object Property Level Authorization; CWE-915
- tier: commercial
- when: archetype:backend-service
- tags: api, dto, mass-assignment

Request and response types are explicit DTOs or schemas, distinct from ORM entities and table rows, with explicit mapping between them. Never serialize an entity directly (it leaks internal or sensitive columns and couples the API to the schema) and never bind request bodies onto entities: allowlist writable fields and reject unknown ones. Public, authenticated and admin views of the same resource are separate DTOs.

### ARCH-API-05 · MUST · Version public APIs and deprecate them on a published schedule
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: RFC 8594; RFC 9745
- tier: commercial
- when: flag:publicApi
- tags: api, versioning

Use one versioning scheme per API, chosen in an ADR (URI `/v1`, media type or date-based header), consistently. Additive changes stay within the version; breaking changes create a new one. Announce deprecations with the `Deprecation` and `Sunset` response headers, a changelog entry and a migration guide, and keep the old version for the published window (e.g. at least 6 months for external clients). Measure traffic on deprecated endpoints before removing them.

### ARCH-API-06 · SHOULD · Respect HTTP method semantics
- scope: @backend-service
- verify: test:**/*.contract.test.*, review
- refs: RFC 9110; RFC 7396; RFC 6902
- tier: critical
- when: archetype:backend-service
- tags: api, http

`GET`, `HEAD` and `OPTIONS` are safe: no side effects. `PUT` and `DELETE` are idempotent. `POST` creates resources or triggers non-idempotent actions and returns `201` with `Location`, or `202` for asynchronous work. `PATCH` documents its format (JSON Merge Patch or JSON Patch). Use status codes for their defined meaning, never `200` with an error body, and return `405` with `Allow` for unsupported methods.

## Events and messaging

### ARCH-EVT-01 · MUST · Make every event consumer idempotent
- scope: @server
- verify: test:**/*.consumer.test.*, review
- refs: Hohpe and Woolf, Enterprise Integration Patterns (Idempotent Receiver)
- tier: commercial
- when: flag:events
- tags: events, idempotency

Assume at-least-once delivery. Deduplicate by event ID in the same transaction as the effect (`INSERT INTO processed_events (consumer, event_id) … ON CONFLICT DO NOTHING`, proceeding only if a row was inserted), or make the effect naturally idempotent (upsert guarded by aggregate version). Tolerate reordering: compare version or sequence and ignore stale events; never assume ordering across partitions or keys. Test by delivering the same event twice and an older event after a newer one.

### ARCH-EVT-02 · MUST · Version event schemas and evolve them compatibly
- scope: @server
- verify: test:**/*.contract.test.*, review
- refs: CloudEvents 1.0 (CNCF); AsyncAPI Specification
- tier: commercial
- when: flag:events
- tags: events, schemas, contracts

Every event type has a registered schema (JSON Schema, Avro or Protobuf, cataloged with AsyncAPI) and an envelope with `id`, `type`, `source`, `time` (UTC), schema version, subject or aggregate ID, tenant ID and `traceparent`; CloudEvents attributes are the default. Within a version allow only backward-compatible changes (new optional fields); breaking changes publish a new type or version in parallel until every consumer has migrated. Events state past facts (`order.paid`), not commands.

### ARCH-EVT-03 · MUST · Dead-letter poison messages instead of blocking or dropping them
- scope: @server
- verify: test:**/*.consumer.test.*, review
- refs: Hohpe and Woolf, Enterprise Integration Patterns (Dead Letter Channel)
- tier: commercial
- when: flag:events
- tags: events, dlq

Consumers retry transient failures with backoff up to a bounded attempt count, then move the message with error metadata (attempts, last error, consumer, timestamp) to a dead-letter queue; non-retryable failures (validation error, unknown schema version) go there immediately. Never block a partition or queue on one message and never drop it silently. DLQ depth and age are alerted on, and a documented, idempotent replay procedure exists.
