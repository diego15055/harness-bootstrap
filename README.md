# harness-bootstrap

**An enterprise-grade harness for AI coding agents, for any repository and any agent.**

Models write good code in short sessions. Large projects fail in long ones: context runs out,
decisions get forgotten, tests get weakened to pass, a secret gets printed, a refactor crosses a
boundary nobody wrote down. A *harness* is the environment that prevents that: the context an agent
can afford to read, the constraints it cannot talk its way past, the feedback it gets right away and
the memory that outlives the session.

`harness-bootstrap` is an [Agent Skill](SKILL.md) that builds one, sized to your project. It works on
**new projects** (adaptive interview → plan → scaffold) and **existing codebases** (detect the
architecture → suggest a harness → baseline the existing debt, so adoption never blocks work).

```
  instructions      →   agent hooks         →   git hooks     →   CI
  AGENTS.md (map)       deny secrets/engine     pre-commit        `verify`: the gate
  rules-for <path>      post-edit guards        pre-push          nobody can skip
  skills                stop gate (verify)
```

Every layer runs the same zero-dependency engine, so an agent, a developer and CI get the same answer.

## What you get in your repository

| Piece | What it does |
| :--- | :--- |
| `AGENTS.md` | A ≤ 1,200-token map: session loop, components, always-on rules, hard limits. One canonical file: `CLAUDE.md` is a one-line import, and agents that read other files are pointed at it. |
| `harness/rules/` | Atomic rules (`SEC-SECRET-01 · MUST · Never commit secret material`), each with a scope and a **verification method**. `rules-for <path>` serves only the relevant ones, most relevant first, within a token budget. |
| `harness/guards/` | 27 deterministic scanners (secrets, lint and type suppressions without a reason, SQL injection, tenant isolation, destructive SQL, CI hardening, layer and component boundaries, PII in logs, float money…), each with fixtures that prove it fires and stays quiet. |
| Baseline | Existing findings are recorded as fingerprints; only **new** ones fail. The baseline can only shrink. |
| `harness/policy/` | Protected paths and commands: agents cannot read `.env`, edit the harness that governs them, force-push or `--no-verify`. |
| Agent adapters | Hooks, scoped rules and skill mirrors generated for each agent you use (`harness sync`). |
| Skills | Procedures the agent loads on demand: feature workflow, session handoff, ADR writer, harness evolution, security and privacy review, backend and frontend craft. |
| `docs/` | Project brief, architecture, ADRs, execution plans with checkboxes, append-only progress log: memory between sessions and between agents. |
| CI | A least-privilege `verify` job with SHA-pinned actions (GitHub Actions or GitLab CI), optional SARIF upload. |

Rules come from 12 packs (329 rules): core, security, backend, domain invariants (time, money,
concurrency, tenancy), frontend, mobile, infra, data/ML, AI/LLM, library/CLI, embedded, compliance
(LGPD, GDPR, PCI DSS, HIPAA, SOC 2, ISO 27001). The scaffold selects them by component archetype,
project flags and rigor **tier** (`mvp` · `commercial` · `critical`). References are to real standards
only (OWASP ASVS 5.0, OWASP Top 10 for LLM and Agentic applications, NIST SSDF, SLSA, WCAG 2.2…).

## Supported agents

One canonical source, rendered into each agent's native formats:

| Enforced by hooks (pre-tool deny/ask, post-edit guards, stop gate) | Instructions, scoped rules and skills |
| :--- | :--- |
| Claude Code · OpenAI Codex · Google Antigravity · Gemini CLI · Cursor · GitHub Copilot · Devin/Windsurf · Kiro · Factory Droid | Cline · OpenCode · Amp · Zed · JetBrains Junie · Goose · Aider |

Agents without hooks are still covered by git hooks and CI. Details: [references/agent-adapters.md](references/agent-adapters.md).

## Install the skill

Requirements: **Node.js 18+**. No packages, no network access at run time.

Copy (or clone) this folder into your agent's skills directory:

| Agent | Project-level location |
| :--- | :--- |
| Claude Code | `.claude/skills/harness-bootstrap/` (or `~/.claude/skills/` for all projects) |
| Codex, Antigravity, Gemini CLI, Cursor, Copilot, Devin, Droid, OpenCode, Amp, Zed, Junie, Goose | `.agents/skills/harness-bootstrap/` |
| Kiro | `.kiro/skills/harness-bootstrap/` |
| Cline | `.cline/skills/harness-bootstrap/` |
| Anything else | anywhere; tell the agent to read `harness-bootstrap/SKILL.md` |

## Use it

New project:

> Use the harness-bootstrap skill to set up this new project. Interview me first.

Existing project:

> Use the harness-bootstrap skill on this repository: detect the architecture, propose a harness, and wait for my approval before writing anything.

Upgrade or audit:

> Upgrade the harness with harness-bootstrap. / Audit this repository's harness with harness-bootstrap.

The agent follows [SKILL.md](SKILL.md): detect → interview or review → `plan.json` → **your approval
(gate G1)** → scaffold → complete the project-specific parts → verify → handoff. Nothing is written
before you approve, existing files you own are never overwritten, and nothing is committed or pushed
unless you ask.

The scripts also run by hand:

```bash
node scripts/detect.mjs --root ../my-app --format text          # read-only inventory
node scripts/detect.mjs --root ../my-app --format plan > plan.json
node scripts/scaffold.mjs --plan plan.json --root ../my-app --dry-run
node scripts/scaffold.mjs --plan plan.json --root ../my-app
node scripts/scaffold.mjs --upgrade --root ../my-app
```

## Day to day, inside the project

```bash
node harness/bin/harness.mjs status            # where we are: plan, last handoff, last verify
node harness/bin/harness.mjs rules-for src/x   # the rules for what you are about to edit
node harness/bin/harness.mjs verify            # Definition of Done: check + guards + lint/type/test/build
node harness/bin/harness.mjs doctor            # maturity per dimension, with the next fix for each
```

Agents call these through hooks; humans rarely need more than `verify`.

## Design principles

1. **Enforce, don't exhort.** A sentence in a prompt is a wish; a guard, hook or CI check is a fact.
   Every rule names how it is verified.
2. **Context is a budget.** The always-loaded file is a map; detail is served per path, on demand.
3. **Same gates everywhere.** Agent hooks, git hooks and CI run one engine; CI is the source of truth.
4. **Ratchet, never big-bang.** Legacy debt is baselined; new debt fails; the baseline only shrinks.
5. **The governed don't govern.** Agents cannot edit the engine, policy, guards or baseline.
6. **Memory is written down.** Decisions in ADRs, work in plans, handoffs in an append-only log.
7. **Agent- and stack-agnostic.** No agent, language or cloud is assumed; adapters are generated.

## Repository layout

```
SKILL.md        entry point for agents
engine/         copied into projects: CLI, library, 27 core guards with fixtures
packs/          rule packs, project skills, guard selection
templates/      docs, CI and git hook templates
scripts/        detect.mjs, scaffold.mjs
schemas/        plan.schema.json
references/     loaded by the agent on demand
tests/          node:test suites (unit and end-to-end)
```

## Development

```bash
npm test               # unit + end-to-end (scaffolds throwaway repositories in the OS temp dir)
npm run eval           # every guard against its fixtures
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for adding rules, guards and agents, and
[SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

[Apache License 2.0](LICENSE).
