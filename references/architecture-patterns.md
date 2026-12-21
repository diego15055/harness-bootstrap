# Architecture patterns: topology, internal structure, communication

Load this file in the interview (block B: `components`, `topology`, `pattern`, `comms`,
`data_access`, `error_strategy`; block C: `bff`) and when reviewing the `suggestedLayers` that
`scripts/detect.mjs` proposes for a brownfield repository. It produces the plan's
`components[].dependsOn` and `components[].layers`, plus the inputs of the architecture ADR.
This is guidance: the enforceable invariants are the rules cited by ID (`ARCH-*`, `CODE-*`, …),
served by `rules-for`. In every choice the recommended option comes first, with the signal that
justifies it. Pick one convention per component and record it; never mix styles ad hoc.

## 1. How the plan turns architecture into checks

| Plan field | Enforced by (guard enabled from) | Rules (tier) |
| :--- | :--- | :--- |
| `components[].dependsOn` | `boundaries` guard (mvp; needs ≥ 2 components) | ARCH-01 (mvp), ARCH-04 (critical) |
| `components[].layers` | `layers` guard (commercial) | ARCH-02 (commercial), FE-UI-04 (critical) |
| pattern, comms, data access, error strategy | ADR, review, tests | ARCH-05 (commercial), CODE-04 and DB-TX-01 (critical) |

How the `layers` guard reads a template (write templates with this in mind):

- `path` is relative to the component path and is a **prefix**, not a glob. A file belongs to the
  layer with the longest matching path; imports inside the same layer are always allowed.
- Files outside every layer are not checked. Keep the composition root (`main`, bootstrap,
  dependency wiring) outside all layer paths so it can import everything.
- `mayImport` may only name layers declared in the same component (`check` fails otherwise).
- It parses JS/TS, Python, Go, Java, Kotlin, C#, Rust, PHP and Ruby, resolving relative imports and
  imports that start with one of the component's `packageNames` (e.g. a Go module path). Unresolved
  aliases are skipped silently: after scaffolding, add one forbidden import, run
  `node harness/bin/harness.mjs guard <file>`, expect a `layers` finding, then revert.
- `.vue`/`.svelte` files, Swift, Dart, C/C++ and HCL are not parsed: keep logic in parsed files, or
  enforce direction with build-system visibility (Swift targets, Dart packages, CMake targets,
  Terraform modules) plus review.

Changing `dependsOn` or `layers` later edits `harness/config.json` (an *ask* path), needs an ADR
(ARCH-05) and updates `docs/ARCHITECTURE.md` in the same change (DOC-03).

## 2. Components and repository topology

**Components.** One component per deployable, publishable or separately owned unit: app, service,
worker, library/contracts package, IaC root. Split by data ownership and runtime, not by noun. A
background process that works on the same tables and rules as an API is a second entry point of
that component (its consumers and schedulers sit in the `api` layer); a separate `worker` component
owns its own data or consumes only published contracts. Shared code is a declared `library`
component holding domain-neutral building blocks only (ARCH-04). Apps and services depend on
contracts, never on each other's code; business rules are never shared as code (ARCH-01, ARCH-03).

```json
"components": [
  { "name": "web",       "path": "apps/web",           "archetype": "web-frontend",    "dependsOn": ["contracts"] },
  { "name": "api",       "path": "services/api",       "archetype": "backend-service", "dependsOn": ["contracts"] },
  { "name": "notifier",  "path": "services/notifier",  "archetype": "worker",          "dependsOn": ["contracts"] },
  { "name": "contracts", "path": "packages/contracts", "archetype": "library",         "dependsOn": [] },
  { "name": "infra",     "path": "infra",              "archetype": "infra",           "dependsOn": [] }
]
```

**Topology (`topology`).**

| Option | Choose when (signal) | Harness consequence |
| :--- | :--- | :--- |
| **Monorepo with strict component boundaries** (recommended) | One team, or a few teams releasing together; shared contracts; changes that must land atomically across components | One harness; `boundaries` guard replaces repo walls; workspace tooling (pnpm/npm/yarn/bun workspaces, Cargo, `go.work`, Gradle, Maven, uv) supplies `packageNames` |
| Multi-repo | Independent teams with separate release cadence, access control or compliance scope; open-source parts with their own lifecycle | One harness per repo; cross-repo contracts are versioned packages or schemas with breaking-change detection in CI (ARCH-03); `dependsOn` lists only in-repo components |
| Single component (`path: "."`) | One deployable | `boundaries` idle; `layers` carries the architecture |

Splitting repositories "for cleanliness" with one team adds coordination cost and no isolation
beyond what the `boundaries` guard already gives.

## 3. Internal pattern of a server component (`pattern`)

Decision tree for `backend-service` and `worker` (other archetypes in §8). Start from the default
and move only on a clear signal:

1. CRUD plus moderate rules, one team, mvp or commercial tier → **Layered** (recommended default).
2. Many independent features changing at different rates, few shared invariants → **Vertical slices**.
3. Complex or long-lived domain, two or more interchangeable adapters for the same need
   (providers, channels, stores), or critical tier → **Hexagonal (ports and adapters)**.
4. Rich invariants (money, inventory, scheduling, clinical, insurance) or contention on business
   objects → add **tactical DDD** on top of 1 or 3.

| Pattern | Typical failure to watch in review |
| :--- | :--- |
| Layered | Handlers running SQL; repositories holding business rules; "service" classes that only forward |
| Vertical slices | The same invariant (balance, authorization, pricing) re-implemented in several slices |
| Hexagonal | A port for everything, each with exactly one implementation forever |
| Tactical DDD | Aggregates, events and factories applied to plain CRUD |

Every pattern keeps: inward dependencies and a domain without I/O (ARCH-02); the use case owns the
transaction (DB-TX-01); DTOs apart from entities (ARCH-API-04); one error strategy (CODE-04); small
files (CODE-03); an ADR (ARCH-05). Server layer names match `detect.mjs`: `api` (any driving
adapter: HTTP, RPC, CLI, consumer, scheduler), `application`, `domain`, `infrastructure` (driven
adapters: database, broker, external clients). Patterns change paths and `mayImport`, not names;
adjust the root (`src/`, `app/`, `internal/`, `lib/`) to the repository.

**Layered** (identical to detect's `suggestedLayers`). Repository and unit-of-work interfaces live
in `application` (or `domain`); `infrastructure` implements them; wiring sits outside the layers.

```json
"layers": [
  { "name": "api",            "path": "src/api",            "mayImport": ["application", "domain"] },
  { "name": "application",    "path": "src/application",    "mayImport": ["domain"] },
  { "name": "infrastructure", "path": "src/infrastructure", "mayImport": ["application", "domain"] },
  { "name": "domain",         "path": "src/domain",         "mayImport": [] }
]
```

**Hexagonal.** Driving ports (use-case interfaces) and driven ports (repositories, clock, ID
generator, providers) live in `src/application/ports`. Inbound adapters see only the application
(which exposes the DTOs and error types they map); to stop outbound adapters importing each other, split `infrastructure` into one layer per adapter
(`infrastructure-postgres`, `infrastructure-payments`) with the same `mayImport`.

```json
"layers": [
  { "name": "api",            "path": "src/adapters/inbound",  "mayImport": ["application"] },
  { "name": "application",    "path": "src/application",       "mayImport": ["domain"] },
  { "name": "infrastructure", "path": "src/adapters/outbound", "mayImport": ["application", "domain"] },
  { "name": "domain",         "path": "src/domain",            "mayImport": [] }
]
```

**Vertical slices.** One layer per slice: the guard has no globs, and a single `features` layer
would allow slice-to-slice imports. Invariants shared by slices move to `domain`, never copied.
`platform` holds domain-neutral plumbing (database client, HTTP server, telemetry), not a
`shared/` dumping ground (ARCH-04, CODE-06). Slices react to each other through in-process domain
events. A new slice means a new layer entry, approved like any `config.json` change.

```json
"layers": [
  { "name": "feature-orders",  "path": "src/features/orders",  "mayImport": ["domain", "platform"] },
  { "name": "feature-billing", "path": "src/features/billing", "mayImport": ["domain", "platform"] },
  { "name": "domain",          "path": "src/domain",           "mayImport": [] },
  { "name": "platform",        "path": "src/platform",         "mayImport": [] }
]
```

**Tactical DDD overlay.** Split `domain` per aggregate (or aggregate cluster). Aggregates reference
each other by ID only and coordinate through use cases and domain events (RES-04 outbox).
Constrained values are domain primitives (DOM-05); each state machine lives in one place (DOM-01);
concurrent updates use the aggregate version (DB-CONC-05).

```json
"layers": [
  { "name": "api",               "path": "src/api",               "mayImport": ["application", "domain-primitives"] },
  { "name": "application",       "path": "src/application",       "mayImport": ["domain-ordering", "domain-inventory", "domain-primitives"] },
  { "name": "infrastructure",    "path": "src/infrastructure",    "mayImport": ["application", "domain-ordering", "domain-inventory", "domain-primitives"] },
  { "name": "domain-ordering",   "path": "src/domain/ordering",   "mayImport": ["domain-primitives"] },
  { "name": "domain-inventory",  "path": "src/domain/inventory",  "mayImport": ["domain-primitives"] },
  { "name": "domain-primitives", "path": "src/domain/primitives", "mayImport": [] }
]
```

**Web frontend** (FE-UI-04: `features → kit → tokens`). Code that holds secrets or tokens stays in
`server`, which client features never import (FE-SEC-02, SEC-SESS-01). The API client is generated
from the contract (ARCH-API-01).

```json
"layers": [
  { "name": "app",        "path": "src/app",           "mayImport": ["features", "kit", "tokens", "server", "api-client"] },
  { "name": "features",   "path": "src/features",      "mayImport": ["kit", "tokens", "api-client"] },
  { "name": "server",     "path": "src/server",        "mayImport": ["api-client"] },
  { "name": "api-client", "path": "src/api-client",    "mayImport": [] },
  { "name": "kit",        "path": "src/components/ui", "mayImport": ["tokens"] },
  { "name": "tokens",     "path": "src/tokens",        "mayImport": [] }
]
```

**Brownfield.** Accept `suggestedLayers` when it matches how the code already depends; otherwise
map existing folders to the closest template. Detection describes what exists: with no
application folder, `api` may import `infrastructure` (handlers call repositories today); for a UI
it proposes `features → kit → tokens` when a kit folder (`components/ui`, `ui`, `design-system`)
exists. Never move code to fit a template during bootstrap
(CORE-01): existing violations go to the baseline and the restructuring becomes a plan.

## 4. Browser-facing shape: BFF and token handler (`bff`)

Ask only when a component is `web-frontend` (or `desktop-app` with a web UI). Always confirm.

1. **Server-rendering framework with a server runtime** (Next.js, Remix/React Router, SvelteKit,
   Nuxt, server-rendered Rails/Django/Laravel) → **embedded BFF** (recommended): server routes run
   the OIDC flow as a confidential client, keep tokens server-side and give the browser an opaque
   `__Host-` session cookie. No separate BFF service. Rules: SEC-SESS-01, SEC-WEB-03, SEC-WEB-04.
2. **Static SPA without a server runtime** → **dedicated thin BFF / token handler**: its own
   `backend-service` component, `dependsOn` limited to contracts; the SPA never sees a token
   (FE-SEC-01).
3. **Several channels with different payloads** (web + mobile) → **one thin BFF per channel**.
   Native apps use the OAuth native-app flow and platform secure storage (MOB-04, MOB-01).
4. **Public API for third parties** → **API gateway** for authentication, rate limits and
   versioning (SEC-DOS-02, ARCH-API-05); a BFF only for first-party frontends.
5. **No UI, or a server-rendered monolith with server-side sessions** → **no BFF**.

Invariant in every case: the BFF authenticates, aggregates and translates. Authorization and
business rules stay in the owning service (SEC-AUTHZ-01, SEC-AUTHZ-02). A BFF has `api` and
`application` layers and no `domain`.

## 5. Communication between components (`comms`)

| Option | Choose when (signal) | Rules |
| :--- | :--- | :--- |
| **Typed sync API + events through a transactional outbox** (recommended) | Default once there are two server components or any side effect that must survive failure (email, webhook, payment, another service) | ARCH-03, ARCH-API-01..03, RES-01, RES-03, RES-04, ARCH-EVT-01..03; set `flags.events` |
| Sync API only | One backend, no side effects that must outlive a crash | ARCH-API-*, RES-01..03 |
| gRPC / RPC | Internal, polyglot, streaming or strict schemas between services | ARCH-03 (`.proto` + breaking-change check), RES-01 deadlines |
| Events only (choreography) | High fan-out, long asynchronous workflows | ARCH-EVT-*, OBS-03; accept eventual consistency explicitly in the ADR |

Use sync calls when the caller needs the answer to proceed; use events for facts others react to.
Never publish to a broker or call another component inside a transaction, nor after commit
without an outbox (RES-04). Consumers are idempotent and tolerate reordering (ARCH-EVT-01); events
are versioned past facts with the tenant in the envelope (ARCH-EVT-02, DB-TENANT-02).

**Broker** (adding one is an ADR). Start without one: outbox table plus a relay worker
(recommended while there are few consumers, one database and modest throughput). A managed queue
(SQS, Pub/Sub, Cloud Tasks, RabbitMQ) fits work distribution with retries and dead-lettering
(ARCH-EVT-03). A log-based broker (Kafka, Redpanda, Kinesis, NATS JetStream) fits replay, many
independent consumer teams, per-key ordering, change data capture, or throughput beyond a relay.

## 6. Data access (`data_access`)

| Option | Choose when (signal) | Notes and rules |
| :--- | :--- | :--- |
| **Repository + parameterized SQL or typed query builder** (recommended) | Relational store, tenancy or row-level security, performance-sensitive queries | Use case opens the transaction and passes the handle (DB-TX-01); `sql-injection` guard; PERF-DB-01..07 |
| Repository wrapping an ORM | Team prefers schema-in-code and generated migrations | ORM types never leave `infrastructure` (ARCH-API-04); watch N+1 (PERF-DB-01) and explicit columns (PERF-DB-04) |
| + Unit of work | A use case writes several aggregates plus an outbox row atomically | One business operation, one transaction (DB-TX-01, RES-04) |
| + Light CQRS (read models) | Heavy dashboards and reports next to transactional commands | Reads in dedicated query modules returning DTOs; still tenant-scoped and paginated (DB-TENANT-02, ARCH-API-03, PERF-DB-03) |

Default datastore: relational with constraints, because contested invariants belong in the
database (DB-CONC-01). Choose a document or key-value store only when access is by key and no
invariant spans records. Each component owns its datastore; nobody else reads its tables (ARCH-01).

## 7. Error strategy (`error_strategy`)

| Option | Choose when (signal) |
| :--- | :--- |
| **Typed domain errors, mapped once at the edge** (recommended) | Exception-based languages (TypeScript, Java, Kotlin, C#, Python, Ruby, PHP) |
| `Result` / `Either` values | Errors-as-values languages (Rust, Go) or teams that want every failure path in the type system |

Either way: expected outcomes (validation, not found, forbidden, conflict) are typed with stable
codes; one mapper in the `api` layer turns them into RFC 9457 problem details or gRPC status
(ARCH-API-02); constraint violations become `409` (DB-CONC-03); unexpected errors return a safe
message with a trace ID (SEC-ERR-01) and are logged once where handled (CODE-04, OBS-01); a failing
security decision fails closed (SEC-ERR-02).

## 8. Other archetypes

Arrows show import direction: `A → B` means A may import B.

| Archetype | Typical boundaries and layers | What to enforce |
| :--- | :--- | :--- |
| `worker` | As a server component: consumers and schedulers in `api`; same `application`/`domain`/`infrastructure` | ARCH-EVT-01..03, RES-03, RES-06; jobs carry the tenant (DB-TENANT-02); backfills as resumable batches (DB-MIG-05) |
| `mobile-app` | `ui` → `features` (presentation state) → `domain` ← `data` (repositories, sync outbox, API client); platform services behind interfaces | MOB-01, MOB-04, MOB-07, MOB-11, MOB-09 (old versions live for months: additive API changes only); FE-UI-04; `secrets`, `tls-verify-off`, `pii-logging`. Kotlin is parsed by `layers`; Swift and Dart use module visibility |
| `desktop-app` | Privileged `main` process ↔ narrow `preload` bridge ↔ unprivileged `renderer`; the renderer never imports `main` | FE-SEC-04 (context isolation, validated IPC), FE-SEC-01 (OS keychain); `dangerous-html`, `csp-unsafe` |
| `data-pipeline` | `io` (connectors) ← `jobs` (orchestration) → `transforms` (pure, importing neither); notebooks outside layers | DATA-01, DATA-02, DATA-07, DATA-08; `sql-injection`, `destructive-sql`, `secrets` |
| `ml-model` | `features` (one implementation for training and serving) ← `training`, `serving`, `evaluation`; `serving` never imports `training` | ML-01, ML-03, ML-06, ML-07; `dangerous-code` (unsafe deserialization), `deps-pinning` |
| `infra` | Reusable `modules` ← per-environment roots; modules never reference environments; one state per environment | IAC-01..03, OPS-01, CI-*, CTR-*, K8S-* by stack; `iac-exposure`, `docker-hardening`, `ci-hardening`; policy `iac-destroy` (deny), `iac-apply` (ask). HCL is not parsed by `layers` |
| `library` | Public entry point → `internal`; consumers import only the public entry | LIB-01, LIB-02, LIB-05; in a monorepo consumers declare it in `dependsOn` (ARCH-01) |
| `cli` | `commands` (parsing, I/O, exit codes, wiring) → `core` (pure, reusable) ← `adapters` (filesystem, network) | CLI-01, CLI-02, CLI-04, CLI-05, CLI-08 |
| `embedded` | `app` logic → `hal` interfaces ← `drivers`/`bsp`; logic builds and tests on the host | EMB-02, EMB-03, EMB-11; `secrets`, `dangerous-code`. C/C++ is not parsed by `layers`: one build target per layer |
| `game` | Deterministic `simulation` (rules, state) ← `presentation` (render, audio, input) and `net`; engine APIs only in adapters | No dedicated pack: core and security rules apply. Version save formats and network protocols as contracts (ARCH-03). C# is parsed by `layers`; C++ and GDScript are not |
| `docs` | No layers; one component for the docs site | DOC-01..06 for project docs; `commands.build` builds the site; `@docs` scopes privacy and compliance documents |

## 9. Recording the decision

One ADR per decision (ARCH-05, DOC-01; `node harness/bin/harness.mjs new adr <slug>`) with the
folder layout, the forbidden directions and a Verification section naming the `layers` and
`boundaries` guards. Scaffolding renders the plan's `layers` into `docs/ARCHITECTURE.md`. The
`backend-craft` and `frontend-craft` skills explain how to build within the shape and cite rule
IDs instead of restating them.
