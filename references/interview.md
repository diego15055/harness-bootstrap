# Adaptive interview (greenfield, and gaps in brownfield)

Load this file in **phase 1** of a greenfield run, or in brownfield when detection leaves a fact at
`low` confidence. It turns a product idea into an approved `plan.json` (`schemas/plan.schema.json`).
Talk to the user in their language; write the plan and rules in English unless they choose otherwise.

The interview is a means, not a ritual. Ask only what changes the harness. Every answer must land in
a plan field, a rule, an ADR or the brief. If an answer would change nothing, skip the question.

---

## 1. Format

- **Rounds of 1–4 questions.** Before each round, 2–4 lines of reflection: what you understood, the
  hypothesis behind the next questions. No walls of text.
- **Use the agent's structured-question tool when it has one** (e.g. a multiple-choice prompt with
  single/multi select). Put the recommended option first, suffixed `(Recommended)`; do not add
  "Other" if the tool adds it.
- **Without such a tool**, print a numbered menu, one question per block:

  ```
  [Q3] Tenancy — will several organizations share one deployment, isolated from each other?
    1) Yes, multi-tenant (Recommended for B2B SaaS)
    2) No, single organization per deployment
    3) Not sure yet — decide later (assumed: no)
  Answer with numbers, e.g. "3: 1"
  ```
- **Single choice** for exclusive decisions (tier, topology, pattern, auth kind, languages).
  **Multi choice** for combinable facts (data kinds, compliance, actors, invariants).
- **Free text** only for open facts: purpose, name, critical journeys.
- **Never block on a missing answer.** Choose the recommended default, mark it `origin: "assumed"` in
  `brief.answers`, and list assumptions at gate G1 so the user can overturn them in one pass.
- **Hard limit:** about 6 rounds in total. A prototype needs 3.

---

## 2. Brief identifiers

State lives in `plan.brief.answers[]` as `{ id, question, answer, origin }` and is rendered into
`docs/PROJECT-BRIEF.md`. Use these ids so later sessions can find answers:

| Block | Ids |
| :--- | :--- |
| Opening | `purpose`, `name` |
| 0 · Product sparring | `core_lifecycle`, `business_invariants`, `roles_permissions`, `scope_boundaries`, `product_evolution` |
| A · Domain and rigor | `actors`, `data`, `tenancy`, `tier` |
| B · Shape | `components`, `topology`, `pattern`, `comms`, `data_access`, `error_strategy` |
| C · Stack and integrations | `stack`, `bff`, `datastore`, `auth`, `providers`, `delivery`, `observability` |
| D · Cross-cutting invariants | `time`, `money`, `contention`, `api_contract`, `perf_profile` |
| E · UX (only with a UI component) | `ui_kit`, `surfaces`, `direction`, `critical_journeys`, `design_skills` |
| F · Compliance, AI, tests, team | `compliance`, `llm`, `testing`, `agents`, `languages` |

---

## 3. Blocks

### Opening

Ask for the **purpose** in the user's words (one or two sentences) and a **name** (kebab-case is
derived). Reflect back the product in one line: actor → action → value. That line becomes
`project.summary`.

### Block 0 · Product sparring (always, 1–2 rounds)

Act as a staff product engineer before talking about technology. Bring concrete hypotheses for the
user to confirm, correct or discard; do not interrogate.

| Id | Ask / provoke | Lands in |
| :--- | :--- | :--- |
| `core_lifecycle` | The central object and its state machine (e.g. draft → active → done / cancelled / expired). Which transitions are forbidden? | `DOM-01` state machine; project rule for forbidden transitions; transition tests |
| `business_invariants` | Propose 3–4 real edge cases inferred from the purpose (two people taking the last unit, a late change, quota exhaustion, expiry, approvals, partial failure). Which exact rule holds for each? | one `rules.custom` entry per invariant (`DOM-<AREA>-NN`, MUST, verified by a test glob) |
| `roles_permissions` | Who can do what; what each role must never see or change (public, customer, operator, admin, machine) | authorization matrix in `docs/ARCHITECTURE.md`; `SEC-AUTHZ-*`; negative tests |
| `scope_boundaries` | What v1 needs to deliver value; what is explicitly out | `brief.scopeIn` / `brief.scopeOut` (enforced by `DOM-04`); ROADMAP |
| `product_evolution` | Suggest 2–3 high-impact improvements fitting the domain. v1, roadmap, or discard? | `roadmap.next` |

Invariants are the most valuable output of the whole interview: they are the rules an AI agent will
otherwise silently get wrong. Write each as one testable sentence.

### Block A · Domain, data and rigor

| Id | Question | Options (recommended first) | Lands in |
| :--- | :--- | :--- | :--- |
| `actors` | Who uses or calls the system? | end users · organizations/teams · internal operators · machines/APIs | surfaces, `flags.publicApi`, threat model |
| `data` | Which sensitive data exists? | personal data · financial · health · minors · secrets/IP · none | `flags.pii`, `flags.money`, compliance prompts |
| `tenancy` | Several isolated organizations in one deployment? (ask only if organizations are actors) | multi-tenant (B2B SaaS) · single | `flags.multiTenant` → `DB-TENANT-*`, `DB-RLS-01`, `tenant-from-input` |
| `tier` | How much rigor? | **commercial** (product with users and data) · mvp (prototype to validate) · critical (regulated, money movement, health, safety) | `project.tier` (see §5) |

### Block B · Shape of the system

Load `references/architecture-patterns.md` for the decision trees.

| Id | Question | Recommended default | Lands in |
| :--- | :--- | :--- | :--- |
| `components` | Which deployable or publishable units? Propose them from the purpose (e.g. web app + API + worker + shared contracts) | the smallest set that separates different runtimes | `components[]` with `archetype` |
| `topology` | One repository or several? | monorepo with strict boundaries for one team; multi-repo for independent teams | component paths; `dependsOn` |
| `pattern` | Internal structure of each server component | layered for CRUD-plus-rules; hexagonal for complex domains or many adapters; vertical slices for many independent features | `components[].layers`; ADR |
| `comms` | How components talk | typed sync API + events through an outbox | `flags.events` → `ARCH-EVT-*`, `RES-04` |
| `data_access` | Persistence style | repository + parameterized queries / query builder | `flags.sql`; ADR |
| `error_strategy` | Domain errors | typed domain errors mapped once at the edge | `CODE-04`, `ARCH-API-02` |

### Block C · Stack and integrations

| Id | Question | Notes | Lands in |
| :--- | :--- | :--- | :--- |
| `stack` | Language/framework per component | respect what the team knows; recommend typed languages | `components[].stack`, commands |
| `bff` | Browser ↔ backend shape (only with a web UI) | follow the BFF tree in `architecture-patterns.md`; always confirm | ADR; `SEC-WEB-*` |
| `datastore` | Primary datastore | relational with constraints for invariants unless the data model says otherwise | `flags.sql`; `DB-*` rules |
| `auth` | Authentication | OIDC (managed or self-hosted) for people; mTLS or scoped API keys for machines; none only for public read-only | `flags.auth` → `SEC-AUTHN-*`, `SEC-OAUTH-*` |
| `providers` | External providers already chosen (IdP, payments, e-mail, messaging, webhooks) | names and flows only — **never ask for secrets** | ARCHITECTURE integrations table; SSRF allowlists |
| `delivery` | Where it runs and which CI | GitHub Actions or GitLab CI; cloud/target | `ci.provider`; infra component if IaC lives here |
| `observability` | Logs, metrics, traces | structured logs without PII + OpenTelemetry | `OBS-*` |

### Block D · Cross-cutting invariants (one quick round)

| Id | Question | Recommended | Lands in |
| :--- | :--- | :--- | :--- |
| `time` | How do dates and time zones work? | store instants in UTC; compute and display in the IANA zone of the tenant/user | `TIME-*`; `naive-time` guard at critical |
| `money` | Money or high-precision quantities? | integer minor units or decimal types, never binary floats | `flags.money` → `MONEY-*`, `float-money` |
| `contention` | Resources several users compete for (slots, stock, balances, seats)? | database constraint or lock + idempotency key | `flags.concurrency` → `DB-CONC-*`; race tests |
| `api_contract` | Contract and error format | contract-first (OpenAPI/GraphQL/proto), RFC 9457 errors, mandatory pagination limits | `ARCH-API-*` |
| `perf_profile` | Load and resilience profile | standard: no N+1, indexed tenant paths, timeouts, idempotency | `PERF-DB-*`, `RES-*` |

### Block E · UX (skip entirely without a UI component)

Load `references/ux-direction.md` first.

| Id | Question | Lands in |
| :--- | :--- | :--- |
| `ui_kit` | Existing design system or kit? If none, choose one: options and trade-offs from `scripts/skillset.mjs`. **Required for a new product.** | `ux.system` or `ux.kit`, `FE-UI-*` |
| `surfaces` | Authenticated app, public site, or both? | route separation, caching, SEO, PII exposure |
| `direction` | Show two concrete concepts — hex palette, type, phone and desktop layout, signature — and let the user choose (`ux-direction.md` §1). **Required for a new product without a design system.** | `ux.concept`, `ux.tokens`, ADR, `frontend-craft` skill |
| `critical_journeys` | The 1–2 journeys where the experience must shine first | first plan (walking skeleton); e2e tests |
| `design_skills` | Third-party skills to adopt, and ones already in the user's agent (`skillset.md`) | `skillset.skills`; `ux.loadBefore` for ones outside the project |

### Block F · Compliance, AI, tests, team

| Id | Question | Lands in |
| :--- | :--- | :--- |
| `compliance` | Regulations that apply: LGPD · GDPR · PCI DSS · HIPAA · SOC 2 · ISO 27001 · none | `flags.compliance` → `compliance.md` rules, `privacy-review` |
| `llm` | Does the product call LLMs, run RAG or ship agents? | `flags.llm` → `AI-LLM-*`, `SEC-AGENT-*`; add `llm` to the component stack |
| `testing` | Test strategy | domain unit tests + integration against a real database + negative security tests; e2e on critical journeys at commercial+ |
| `agents` | Which coding agents the team uses (all that apply) | `agents.enabled` |
| `languages` | Language of code vs. docs vs. conversation | `project.languages` |

---

## 4. Brownfield gaps

Detection (`scripts/detect.mjs`) answers most of blocks B and C from evidence. Ask only for:

- facts detection marked `low` confidence or could not see (tier, compliance, invariants, scope);
- archetype disagreements (`alternatives` in the inventory);
- flags guessed from weak evidence (`flags.<x>.evidence` lists why).

Always ask block 0 `business_invariants` and `scope_boundaries`, even in brownfield: no scanner can
infer them, and they are what agents break most often.

---

## 5. Tier calibration

| Dimension | mvp | commercial (default) | critical |
| :--- | :--- | :--- | :--- |
| Intended for | prototypes, spikes, internal demos | products with real users and data | regulated, money movement, health, safety, high-value targets |
| Rules (typical, full-stack project) | ~50 MUST | ~130–190, MUST-heavy | ~240+, adds SHOULD rules and stricter MUSTs |
| Guards | core security and integrity set | + supply chain, layers, crypto, IaC, data | + naive time and every applicable guard |
| Stop gate | warn | warn | block (agent cannot finish with unverified changes) |
| Policy | default | default | CI/workflow edits denied to agents |
| Tests in Definition of Done | domain unit + negative security | + integration on a real datastore | + e2e on critical journeys, race and load tests |
| ADRs at start | adoption ADR | + architecture, pattern, auth, data | + threat model per trust boundary |

Agents do not read all of these rules at once: `AGENTS.md` lists only always-on rules and
`rules-for <path>` serves the relevant ones within a token budget. Tier changes what is enforced,
not how much context each session carries.

---

## 6. Deriving the plan

Apply these mappings, then show the whole plan at gate G1 (see `SKILL.md`).

| Answer | Plan effect |
| :--- | :--- |
| always | `project`, `components`, `agents`, `ci`; core/security/backend/frontend… packs selected by archetype and tier |
| `business_invariants` | `rules.custom[]` (one MUST rule per invariant, verified by a named test glob) |
| `scope_boundaries` | `brief.scopeIn`, `brief.scopeOut` |
| `product_evolution` | `roadmap.next[]` |
| `pattern` | `components[].layers` (templates in `architecture-patterns.md`) |
| `tenancy = multi` | `flags.multiTenant: true` |
| `data` personal / health / minors | `flags.pii: true` (+ compliance prompt) |
| `data` financial or `money` | `flags.money: true` |
| `contention` | `flags.concurrency: true` |
| `comms` with events | `flags.events: true` |
| `datastore` relational | `flags.sql: true`; aliases such as `@migrations` if paths differ from defaults |
| `auth` | `flags.auth` |
| `actors` include third parties calling an API | `flags.publicApi: true` |
| `llm` | `flags.llm: true`; `stack` of the calling component includes `llm` |
| `compliance` | `flags.compliance[]` |
| `direction`, `ui_kit` | `ux.concept` (or `ux.system`), `ux.kit` |
| `design_skills` and any other approved skill | `skillset.skills` (refused ones: `skillset.declined` with the reason) |
| `tier` | `project.tier`; `hooks.stopGate` follows unless overridden |
| a pack rule clearly does not fit | `rules.exclude[]` with the reason recorded in the adoption ADR |

Answers marked `assumed` stay visible in `docs/PROJECT-BRIEF.md` so a later session can revisit them.
