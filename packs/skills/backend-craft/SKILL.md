---
name: backend-craft
description: >-
  How to build server-side code in this repository so it is correct under retries, concurrency,
  partial failure and growth: API contracts and errors, validation, transactions, idempotency,
  migrations, tenancy, timeouts and retries, events, observability. Use when creating or changing
  an endpoint, handler, consumer, job, query, migration or integration in a backend-service or
  worker component.
---

# Backend craft

The enforceable invariants are the rules `rules-for` returns for your paths (`ARCH-API-*`, `RES-*`,
`OBS-*`, `DB-*`, `PERF-*`, `TIME-*`, `MONEY-*`, `SEC-*`). This skill is the procedure that
satisfies them by construction. `H` means `node harness/bin/harness.mjs`.

## Before writing code

1. `H rules-for <paths>`; read `docs/ARCHITECTURE.md` for the component's boundaries, layers
   and data ownership. A component only imports what `dependsOn` allows (`boundaries` guard) and
   layers only point inward (`layers` guard).
2. Find the existing example of the same kind of thing (endpoint, consumer, repository, migration)
   and follow it. Consistency beats local cleverness.
3. **Contract first** (ARCH-API-01): write or update the OpenAPI / AsyncAPI / proto / GraphQL schema
   and its contract test before the implementation. Additive changes only on published versions.

## Shape of a request path

```
transport (route/consumer)  →  validate + authenticate  →  use case (owns the transaction)
   →  domain (pure rules, no I/O)  →  repositories/clients (I/O, timeouts)  →  map to DTO/problem
```

- **Validate at the edge** with a schema (types, lengths, ranges, enums); reject unknown fields.
  Convert to domain primitives (IDs, Money, EmailAddress) once; the core never sees raw input.
- **Identity and tenant** come from the verified token or session, never from the body, query or
  headers (DB-TENANT-01). Authorize the *object*, not just the route.
- **Use case owns the transaction** (DB-TX-01): short, no network I/O inside (PERF-DB-05). Side
  effects (emails, webhooks, events) go through a transactional outbox (RES-04).
- **DTOs are not entities** (ARCH-API-04): map explicitly; never serialize ORM objects.
- **Errors** as RFC 9457 problem details with stable machine codes (ARCH-API-02); no stack traces,
  SQL or internal IDs in responses; log the detail with the correlation ID.
- **Collections** are capped server-side and paginated with keyset cursors (ARCH-API-03, PERF-DB-03).

## Correct under retries and concurrency

- Critical mutations accept an **idempotency key**, stored with a unique constraint in the same
  transaction as the effect (RES-02, DB-CONC-02).
- **Contested invariants live in the database**: unique constraints, check constraints, exclusion
  constraints, `SELECT … FOR UPDATE` or optimistic versions (DB-CONC-01, DB-CONC-05). Map
  violations to `409 Conflict` (DB-CONC-03). Prove it with a race test (DB-CONC-04).
- Retry only **transient** failures of **idempotent** operations, with capped exponential backoff and
  jitter (RES-03); retry serialization failures by re-running the whole transaction (DB-TX-02).
- Every **event consumer is idempotent** (dedupe by event ID), versioned (ARCH-EVT-02) and sends
  poison messages to a dead-letter queue (ARCH-EVT-03).

## Dependencies and failure

- Every outbound call has an explicit **timeout** (RES-01), a bounded retry policy, and, for flaky
  dependencies, a circuit breaker or bulkhead (RES-08).
- Load is bounded: rate limits, queue limits, backpressure (RES-05).
- Configuration is validated at startup; missing or invalid config fails fast (RES-07).
- The process shuts down gracefully on SIGTERM: stop accepting, drain, close pools (RES-06).

## Data

- **Queries:** never inside loops (PERF-DB-01); explicit columns (PERF-DB-04); an index for every
  query path, checked with the query plan (PERF-DB-02); parameterized always (`sql-injection` guard).
- **Migrations:** expand → migrate → contract across releases (DB-MIG-01); never edit an applied
  migration (DB-MIG-02, `migration-immutable` guard); destructive statements are separate,
  reviewed steps (DB-MIG-03); every migration states rollback or forward-fix (DB-MIG-04);
  backfills run in resumable batches outside schema migrations (DB-MIG-05).
- **Tenancy:** every query, cache key, job and object-storage path is scoped by tenant
  (DB-TENANT-02); where row-level security is used, it is forced and tested (DB-RLS-01/02).
- **Time and money:** instants in UTC with zone-aware types (TIME-01); money as integer minor
  units or decimals with an ISO 4217 currency and a declared rounding mode (MONEY-01..03).

## Observability

- Structured logs with correlation and trace IDs, no personal data or secrets (OBS-01).
- RED metrics (rate, errors, duration) per endpoint and consumer (OBS-02); traces propagated
  across HTTP, queues and jobs (OBS-03).
- Liveness says "the process is alive"; readiness says "I can serve now" (OBS-04).
- New failure modes get a symptom-based alert linked to a runbook (OBS-05).

## Tests to write

| Change | Tests |
| :--- | :--- |
| Endpoint | contract test; happy path; validation errors; unauthenticated; **other tenant / other owner** (authz) |
| Mutation | idempotent replay returns the same result; concurrent duplicates produce one effect (race test) |
| Consumer | duplicate delivery; out-of-order; poison message goes to DLQ |
| Migration | applies on a copy of the previous schema with data; old and new code both run during expand |
| Domain rule | allowed **and forbidden** transitions (DOM-02); boundary values; time zones; rounding |

## Done when

- [ ] Contract updated and contract test green.
- [ ] Negative and authorization tests exist for every new path.
- [ ] `H guard --changed` clean; `H verify` exit 0.
- [ ] `docs/ARCHITECTURE.md` updated if components, datastores, integrations or trust boundaries changed.
