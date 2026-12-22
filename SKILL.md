---
name: harness-bootstrap
description: >-
  Builds an enterprise-grade harness for AI coding agents in any repository: path-scoped atomic
  rules, deterministic guards with fixtures, agent hooks, git hooks, CI gate, ADRs and session
  memory, rendered for every major coding agent (Claude Code, Codex, Gemini/Antigravity, Cursor,
  Copilot, Devin, Kiro, Cline, and more) from one canonical source. Use it to set up a new project
  for AI-assisted development (greenfield interview → plan → scaffold), to adopt guardrails in an
  existing codebase (detect architecture → suggest harness → baseline existing debt), to upgrade or
  audit an installed harness, or when the user asks for agent rules, AGENTS.md, guardrails, hooks,
  "keep the agent on track", "harness", or enterprise quality and security for AI coding.
license: Apache-2.0
metadata:
  version: 1.0.0
  runtime: Node.js >= 18, zero dependencies
---

# harness-bootstrap

A harness is everything around the model that keeps its work correct over hundreds of sessions:
**context** it can afford to read, **constraints** it cannot talk its way past, **feedback** it gets
immediately, and **memory** that survives the session. This skill installs one, sized to the project.

```
            instructions  →  agent hooks  →  git hooks  →  CI (verify)
            AGENTS.md        pre-tool deny     pre-commit     the gate that
            rules-for        post-edit guards  pre-push       cannot be skipped
            skills           stop gate
```

Every layer runs the **same** engine (`harness/bin/harness.mjs`), so an agent, a human and CI get
the same answer. Instructions are advice; hooks and CI are enforcement.

## Operating principles (non-negotiable)

1. **Read before writing.** Detection is read-only. Nothing is written before gate G1 approval.
2. **Never overwrite what the project owns.** Existing docs, CI files and instruction files are kept;
   scaffold reports what it kept. Legacy harness folders move to `harness/.legacy/<date>/`, never deleted.
3. **Never handle secrets.** Do not read `.env*`, keys or credentials, and never ask the user for them.
   Record variable *names* only.
4. **Enforce, don't exhort.** Prefer a guard, hook or CI check over a sentence. A rule without a
   `verify:` method is not a rule.
5. **Ratchet, don't block adoption.** In existing code, pre-existing findings go to a baseline that
   may only shrink; only new findings fail.
6. **Budget context.** `AGENTS.md` stays under its token budget; detail lives in path-scoped rules
   and on-demand skills.
7. **Ask before outward or irreversible actions:** `git init`, commits, pushes, branch protection,
   installing dependencies.
8. **Converse in the user's language** (`project.languages.conversation`); write code and rules in
   `languages.code` (English by default) and docs prose in `languages.docs`.

## Paths used below

- `SKILL_DIR` — the directory containing this file. Scripts run with `node "$SKILL_DIR/scripts/…"`.
- `ROOT` — the target repository (usually the current working directory).
- After install, the project's own CLI is `node harness/bin/harness.mjs` (no install, no network).

## Choose the mode

Run, from `ROOT`:

```bash
node "$SKILL_DIR/scripts/detect.mjs" --root . --format text
```

| What detect reports | Mode | Go to |
| :--- | :--- | :--- |
| `greenfield: true` (no code yet) | **Greenfield** | Phase 1G |
| code, no `harness/` | **Brownfield** | Phase 1B |
| `harness/` without `VERSION`/`config.json` (hand-made or older harness) | **Brownfield + migrate legacy** | Phase 1B, scaffold with `--migrate-legacy` |
| `harness/VERSION` older than this skill's `engine/VERSION` | **Upgrade** | Upgrade mode |
| installed and current, user wants a review | **Audit** | Audit mode |

If `ROOT` is not a git repository, ask whether to run `git init` (hooks, baselines and `--changed`
need git). Do not run it unasked.

---

## Phase 1G · Discover (greenfield)

Load `references/interview.md` and run the adaptive interview: purpose → product sparring (state
machine, business invariants, roles, scope) → domain and rigor → shape → stack → cross-cutting
invariants → UX (only with a UI) → compliance, AI, tests, agents, languages.

- Use your structured-question tool if you have one; otherwise numbered menus (format in the reference).
- Recommended option first. Unanswered → recommended default, recorded as `origin: "assumed"`.
- Load `references/architecture-patterns.md` for topology, internal pattern, BFF and layer templates.
- Load `references/ux-direction.md` only if a component has a UI archetype. A new product with a screen
  leaves this phase with a component kit and a concrete visual concept the user chose, not a mood.
- Aim for ≤ 6 rounds; a prototype needs 3.

## Phase 1B · Discover (brownfield)

```bash
node "$SKILL_DIR/scripts/detect.mjs" --root . --format json --out "$TMP/inventory.json"
node "$SKILL_DIR/scripts/detect.mjs" --root . --format plan --out "$TMP/plan.json"
```

`TMP` is a scratch directory outside the repository. Then:

1. Present the inventory briefly: components and archetypes (with confidence), stacks, CI, tests,
   quality tooling, security signals, existing agent configs, maturity per dimension.
2. Correct what detection got wrong with the user (low-confidence archetypes, guessed flags; each
   carries its evidence).
3. Ask what no scanner can know: tier, business invariants, scope boundaries, compliance
   (interview blocks 0, A and F; skip what is already evident).
4. Read existing instruction files (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, …): durable guidance
   becomes project rules (`rules.custom`) or ADRs; the rest is trimmed later (rule `DOC-06`).
5. Respect existing conventions: layers and boundaries come from the code as it is
   (`suggestedLayers`), not from a textbook. Propose improvements as ADRs, not as rules that fail
   on day one.

## Phase 2 · Plan

Write `plan.json` (schema: `schemas/plan.schema.json`; example: `tests/fixtures/plan-greenfield.json`)
in the scratch directory. Mapping from answers to fields: `references/interview.md` §6.

- One `rules.custom` entry per business invariant: MUST, scoped to the owning component, verified by a
  named test glob (`test:**/*.quote.test.*`) or a guard.
- **Third-party skills and UI kit.** `node "$SKILL_DIR/scripts/skillset.mjs" --plan "$TMP/plan.json"`
  lists reviewed skills that fit the stack, the UI kits to choose from, and the roles without a pick.
  Load `references/skillset.md` before proposing one. Few: one to three per component.
- `rules.exclude` only with a reason the user accepts; it goes into the adoption ADR.
- From `commercial` up, every component of a layered archetype (server, worker, UI, CLI, pipeline,
  model, game) gets `layers` from the architecture-patterns templates, or from `suggestedLayers` in
  brownfield. `doctor` warns about any it lacks.
- Preview exactly what will happen, without writing:

```bash
node "$SKILL_DIR/scripts/scaffold.mjs" --plan "$TMP/plan.json" --root . --dry-run
```

## Gate G1 · Approval (mandatory)

Show the user, in their language, in one message:

- components (path, archetype, stack, dependsOn, layers) and the tier, with one line on what the
  tier implies (`interview.md` §5);
- flags and the rule packs they activate, rule counts by pack and level, guards, skills;
- third-party skills proposed: what each is for, source and commit, license, audit, what you read of it,
  and which rules give way to it — installing them is its own yes;
- the UI kit and the visual concept (colors as swatches if you can draw them);
- agents that will get adapters; CI provider; git hooks;
- files to be **created**, files **kept** (already exist), anything **moved** (legacy);
- every `assumed` answer, as a list they can overturn in one reply;
- for brownfield: that existing findings will be baselined, not fixed now.

Proceed only on an explicit yes. Changes → update the plan, re-run the dry run, show the delta.

## Phase 3 · Scaffold

Install the approved third-party skills first, with the commands `skillset.mjs` printed; the scaffold
verifies their content and records them in `harness/skillset.json`. It stops if one is missing.

```bash
node "$SKILL_DIR/scripts/scaffold.mjs" --plan "$TMP/plan.json" --root .            # greenfield/brownfield
node "$SKILL_DIR/scripts/scaffold.mjs" --plan "$TMP/plan.json" --root . --migrate-legacy
```

Scaffold copies the engine, writes `harness/config.json`, policy, selected rules, skills and guards,
docs (brief, architecture, progress, roadmap, adoption ADR), git hooks, CI, `.gitignore` entries;
then runs `sync` (agent adapters), records the baseline (brownfield) and runs `check`. It ends with
`PASS scaffold` or the failing step. Fix failures before continuing; do not edit engine files to do it.

## Phase 4 · Make it the project's own

Generated files are skeletons where the project knows more than the scaffold. Complete them now,
while the interview is fresh:

1. **`TODO(harness)` markers.** `grep -rn "TODO(harness)" docs harness/skills` — fill trust
   boundaries, data ownership, integrations and invariants in `docs/ARCHITECTURE.md`; the UX section
   of `harness/skills/frontend-craft/SKILL.md` if present. Leave none without telling the user why.
2. **Localize prose.** If `languages.docs` is not English, translate the prose of `docs/*.md`
   (headings may stay; identifiers, rule IDs, paths and commands never change).
3. **ADRs for decisions made in the interview** (skill `adr-writer`, `node harness/bin/harness.mjs
   new adr <slug>`): architecture pattern, auth, datastore and tenancy, UX direction, any excluded rule.
4. **Guards for invariants that a regex can see** (skill `harness-evolve`, `new guard <id>`), each
   with `bad`/`good` fixtures. Invariants that need runtime proof get a named test instead.
5. **Brownfield:** migrate durable guidance from pre-existing instruction files, then trim them
   until `check` reports no entry-budget error. Port legacy guards from `harness/.legacy/`.
6. Re-run `node harness/bin/harness.mjs sync` after editing rules or skills.

## Phase 5 · Verify

```bash
node harness/bin/harness.mjs check          # integrity: config, rules, guards↔fixtures, skills, budgets, drift
node harness/bin/harness.mjs eval           # guard fixtures
node harness/bin/harness.mjs budget         # tokens: entry file, skills, rules-for per component
node harness/bin/harness.mjs policy --cmd "cat .env"     # expect DENY
node harness/bin/harness.mjs rules-for <a real path in the main component>
node harness/bin/harness.mjs verify --fast  # what pre-push runs
node harness/bin/harness.mjs doctor         # maturity per dimension, with the next fix for each
```

With a UI, also check that `node harness/bin/harness.mjs look <any local url>` finds a browser: from now
on `verify` waits until changed screens were seen. If it finds none, give the user the options it prints.

All must pass except `verify` steps whose component commands do not exist yet (doctor lists them).

## Gate G2 · Handoff

Report to the user: what was installed (counts), maturity score, baseline size, what you completed
in phase 4 and what is still `TODO(harness)`. Then the human-only steps:

- make the CI job **`verify`** a required check (GitHub branch protection or rulesets; GitLab:
  "pipelines must succeed" for merge requests);
- each clone runs `node harness/bin/harness.mjs install-hooks` once;
- review and commit the harness as one change (offer to commit only if they ask);
- start the first plan: `node harness/bin/harness.mjs new plan <slug>` (greenfield: the walking
  skeleton of the first critical journey; brownfield: burn down the noisiest baselined guard).

Scaffold already appended the first entry to `docs/PROGRESS.md`.

---

## Upgrade mode

```bash
node "$SKILL_DIR/scripts/scaffold.mjs" --upgrade --root . --dry-run
node "$SKILL_DIR/scripts/scaffold.mjs" --upgrade --root . [--add-new-rules]
```

Engine files (`harness/bin`, `lib`, `guards/core`, `evals/core`) are replaced. Pack rules the project
never edited are updated in place (tracked in `harness/.packs.json`); edited ones are kept and
reported. New pack rules are listed, and added only with `--add-new-rules` after the user agrees.
Default command rules in `harness/policy/commands.json` that still carry a pattern an earlier
version shipped are refreshed, and new default rules are added; rules the project edited are kept
and reported. Then `sync`, `check`, `eval`, and summarize the CHANGELOG entries between the two
versions.

## Audit mode

Read-only. Run `detect --format text`, `doctor`, `budget`, `check`, `guard --all-findings` and
`sync --check`. Report per doctor dimension (context, constraints, feedback, enforcement, memory,
security): score, the three highest-leverage fixes, and rules whose `verify:` is only `review` in
areas where a guard is feasible. Load `references/anti-patterns.md` to name what you find.

---

## What gets installed

| Piece | Where | Purpose |
| :--- | :--- | :--- |
| Entry map | `AGENTS.md` (managed block) + agent stubs | session loop, components, always-on rules, hard limits, map — under budget |
| Rules | `harness/rules/*.md` | atomic `ID · MUST/SHOULD/MAY · title` + scope + verify; served by `rules-for <path>` |
| Guards | `harness/guards/` + `harness/evals/` | deterministic scanners with fixtures; baseline ratchet; SARIF |
| Policy | `harness/policy/{paths,commands}.json` | protected paths and commands for agent hooks |
| Adopted skills | `.agents/skills/` + `harness/skillset.json` | third-party skills the user approved: why, where, when, reviewed commit and content hash |
| Skills | `harness/skills/*/SKILL.md` | procedures: feature workflow, handoff, ADRs, harness evolution, security/privacy review, backend/frontend craft |
| Hooks | per agent (`sync`) + `.githooks/` | pre-tool deny/ask, post-edit guards, session briefing, stop gate; pre-commit, pre-push |
| CI | `.github/workflows/harness.yml` or `.gitlab-ci.yml` job | `verify --ci`, pinned actions, least privilege |
| Memory | `docs/` | brief, architecture, ADRs, plans with checkboxes, append-only progress |

The contract for all of it: `references/harness-spec.md`.

## References (load on demand)

| File | Load when |
| :--- | :--- |
| `references/interview.md` | greenfield phase 1; brownfield gaps |
| `references/architecture-patterns.md` | choosing topology, internal pattern, layers, BFF, per-archetype boundaries |
| `references/ux-direction.md` | a component has a UI archetype |
| `references/skillset.md` | proposing, installing, recording, updating a third-party skill; UI kits |
| `references/harness-spec.md` | the contract: layout, config, rule format, guards, policy, CLI |
| `references/agent-adapters.md` | what each agent receives; adding an agent; hook troubleshooting |
| `references/anti-patterns.md` | audits; explaining why the harness is shaped this way |
| `schemas/plan.schema.json` | writing or validating a plan |

## Repository layout of this skill

```
SKILL.md            this file
engine/             the harness engine copied into projects (CLI, lib, core guards + fixtures)
packs/rules/        rule packs (core, security, backend, frontend, infra, domain-invariants, ai-llm, compliance, …)
packs/skills/       project skills installed by tier/flags (manifest.json)
packs/guards.json   guard selection by tier/flags
packs/skillset.json third-party skills read at a pinned commit, and UI kits
templates/          docs, CI, git hooks, harness README
scripts/            detect.mjs (read-only inventory, plan draft) · skillset.mjs (skills and kits that fit) · scaffold.mjs (install, upgrade)
schemas/            plan.schema.json
references/         loaded on demand (table above)
tests/              node --test suites (unit + end-to-end)
```
