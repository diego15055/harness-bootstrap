# harness-bootstrap

**An enterprise-grade harness for AI coding agents, for any repository and any agent.**

[![ci](https://github.com/diego15055/harness-bootstrap/actions/workflows/ci.yml/badge.svg)](https://github.com/diego15055/harness-bootstrap/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Node.js 18+](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)

Models write good code in short sessions. Large projects fail in long ones: context runs out,
decisions get forgotten, tests get weakened to pass, a secret gets printed, a refactor crosses a
boundary nobody wrote down. A *harness* is the environment that prevents that: the context an agent
can afford to read, the constraints it works within, the feedback it gets right away and the memory
that outlives the session.

`harness-bootstrap` is an [Agent Skill](SKILL.md) that builds one, sized to your project:

- **New project:** your agent interviews you, proposes a plan and, once you approve it, writes the harness.
- **Existing project:** it detects your architecture, proposes a harness that fits it and records
  existing problems in a baseline, so adoption never blocks work.

```
  instructions      →   agent hooks         →   git hooks     →   CI
  AGENTS.md (map)       deny secrets/engine     pre-commit        `verify`: the gate
  rules-for <path>      post-edit guards        pre-push          to make required
  skills                stop gate (verify)
```

Every layer runs the same zero-dependency engine, so an agent, a developer and CI get the same answer.

## Benchmark

The same app, built once with the harness and once without it. Both passed every hidden test. A blind
reviewer preferred the harness version, for its structure, security, tests and interface. It cost 4× as
much and took 2.9× as long, and it was weaker in one place (the refund preview). It is one run, so an
observation and not proof.

![The same screen without the harness (left) and with it (right)](docs/benchmark/04-sala-horarios-desktop.png)

[Numbers, screenshots and the defects it turned up](docs/BENCHMARK.md)

## Contents

- [Benchmark](#benchmark)
- [Quick start](#quick-start)
- [Requirements](#requirements)
- [Install the skill](#install-the-skill)
- [Use it on a new project](#use-it-on-a-new-project)
- [Use it on an existing project](#use-it-on-an-existing-project)
- [After the install](#after-the-install)
- [Run the scripts by hand](#run-the-scripts-by-hand)
- [What you get in your repository](#what-you-get-in-your-repository)
- [Day to day](#day-to-day)
- [Screens are looked at](#screens-are-looked-at)
- [Third-party skills](#third-party-skills)
- [Command reference](#command-reference)
- [Customize the harness](#customize-the-harness)
- [Upgrade](#upgrade)
- [Audit](#audit)
- [Uninstall](#uninstall)
- [Supported agents](#supported-agents)
- [Security model and limits](#security-model-and-limits)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Design principles](#design-principles)
- [Repository layout](#repository-layout)
- [Contributing](#contributing)
- [License](#license)

## Quick start

With Claude Code, install the skill once for all your projects:

```bash
git clone https://github.com/diego15055/harness-bootstrap.git ~/.claude/skills/harness-bootstrap
```

Then open your project in the agent and ask:

> Use the harness-bootstrap skill on this repository. Show me the plan and wait for my approval
> before writing anything.

The same request works in an empty folder and in a codebase that is years old: the skill detects
which one it is. For other agents, see [Install the skill](#install-the-skill).

## Requirements

| Requirement | Why |
| :--- | :--- |
| **Node.js 18 or newer** | Runs the skill and the installed engine, whatever language your project uses. There is nothing to `npm install`. |
| **git** | Hooks, the baseline check and `--changed` need a repository. If there is none, the skill asks before running `git init`. |
| **An AI coding agent** | Runs the interview and the review. [16 are supported](#supported-agents); you can also [run the scripts by hand](#run-the-scripts-by-hand). |

The engine makes no network requests. For projects with a UI it can start a browser that is already on
your machine, only against `localhost`, to take screenshots. Adopting third-party skills uses the
[`skills` CLI](https://github.com/vercel-labs/skills), which needs Node.js 22.20 or newer.

## Install the skill

The **skill** is the installer. You need it to set up, upgrade or audit a harness. The **harness** it
writes into your project is self-contained and keeps working without the skill.

### Option A: once per machine

Best for Claude Code, which loads skills from your home folder:

```bash
git clone https://github.com/diego15055/harness-bootstrap.git ~/.claude/skills/harness-bootstrap
```

### Option B: inside one project

Run this from the root of the project, using the folder your agent reads:

| Agent | Folder |
| :--- | :--- |
| Codex, Antigravity, Gemini CLI, Cursor, GitHub Copilot, Devin/Windsurf, Factory Droid, OpenCode, Amp, Zed, Junie, Goose | `.agents/skills/harness-bootstrap/` |
| Claude Code | `.claude/skills/harness-bootstrap/` |
| Kiro | `.kiro/skills/harness-bootstrap/` |
| Cline | `.cline/skills/harness-bootstrap/` |

```bash
git clone https://github.com/diego15055/harness-bootstrap.git .agents/skills/harness-bootstrap
```

Then tell git to ignore the copy, so it is not committed with your project, changing the path if you used another folder:

```bash
printf '\n.agents/skills/harness-bootstrap/\n' >> .gitignore
```

> [!NOTE]
> Detection and guards skip the skill in the folders above, even if you commit it, so no guard checks
> the files there. Anywhere else in the project (for example `tools/harness-bootstrap/`) it is treated
> as your code unless git ignores it.

### Option C: any other agent

Clone the skill anywhere and point the agent at it:

```bash
git clone https://github.com/diego15055/harness-bootstrap.git ~/harness-bootstrap
```

> Read `~/harness-bootstrap/SKILL.md` and follow it to set up this repository.

This also works if your agent does not discover the skill in the folders above.

### Update the skill

Pull in the folder where you cloned it, for example:

```bash
git -C ~/.claude/skills/harness-bootstrap pull
```

This updates the installer only. To update a project that already has a harness, see [Upgrade](#upgrade).

## Use it on a new project

**1. Create the folder and the repository.**

```bash
mkdir my-app && cd my-app && git init
```

**2. Open it in your agent and ask:**

> Use the harness-bootstrap skill to set up this new project. Interview me first.

You can say what you already know, which shortens the interview:

> Use the harness-bootstrap skill to set up this new project. It is a booking SaaS for clinics:
> React web app, Fastify API, Postgres, multi-tenant, GDPR. The team uses Claude Code and Cursor.

**3. Answer the interview.** Questions come with a recommended option, and later ones depend on your
earlier answers. Expect about 3 rounds for a prototype and up to 6 for a larger product.

| Topic | Examples |
| :--- | :--- |
| Purpose and scope | What it does, for whom, what is out of scope |
| **Business invariants** | "A slot holds at most one confirmed booking" |
| Data and rigor | Personal data, money, multi-tenancy, [tier](#choose-a-tier) |
| Shape | Components, how they communicate, internal layers |
| Stack | Language, framework, datastore, authentication, CI |
| Cross-cutting | Time zones, money, concurrency, API errors |
| UX | Only if there is a UI: a component kit, and two concrete visual concepts to choose from |
| Skills | Third-party skills that fit your stack, each with source, license and audit, for you to approve |
| Compliance and team | LGPD, GDPR, PCI DSS, HIPAA, SOC 2, ISO 27001; agents and languages |

Spend your time on the invariants: they are what an agent gets wrong without noticing, and only you
know them. Never paste secrets; the skill asks only for variable names.

**4. Review the plan (gate G1).** The agent shows components, tier, rules, guards, agents, CI, every
file it will create, and every answer it assumed. Nothing has been written to your repository yet. Ask
for changes, or approve with an explicit yes.

**5. Let it build.** The agent writes the harness, completes the parts that are specific to your
project and runs the checks.

**6. Follow [After the install](#after-the-install)**, then start the first piece of work:

> Create a plan for the walking skeleton of the first critical journey, and implement step 1.

## Use it on an existing project

**1. Start from a clean working tree**, ideally on a new branch, so the harness is one reviewable change:

```bash
git switch -c chore/agent-harness
```

**2. Open the project in your agent and ask:**

> Use the harness-bootstrap skill on this repository: detect the architecture, propose a harness, and
> wait for my approval before writing anything.

**3. Correct the inventory.** A read-only scan lists components, stacks, commands, CI, tests and
existing agent files, with evidence and a confidence level:

```
## Components (proposed)
- demo-api · . · backend-service [medium] · javascript, fastify
  evidence: backend-service: depends on fastify
  commands: test=`npm run test`
```

Check three things in particular: the archetype of each component, the detected commands, and the list
of agents (inferred from the agent files already in the repository, or a default set if there are none).

**4. Answer what a scan cannot see:** the tier, business invariants, compliance and scope.

**5. Review the plan (gate G1) and approve it.** It also shows which existing files are kept.

**6. Let it build.** Problems that already exist go into a baseline, and only new ones fail:

```
✔ check (exit 0)
    PASS check — 0 error(s), 0 warning(s) · 92 rules · 27 guards · 6 skills
baseline: 2 pre-existing finding(s) accepted — only new findings fail; the baseline may only shrink.
PASS scaffold
```

### What happens to the files you already have

| You already have | What the skill does |
| :--- | :--- |
| `AGENTS.md`, `CLAUDE.md` | Keeps your text and adds a marked block above it. Later, move lasting guidance into rules and trim the file. |
| `docs/ARCHITECTURE.md` and other files with the same name | Keeps them and reports it. |
| ADRs in `docs/adr/` | Continues your numbering. |
| `.gitignore` | Adds a marked block at the end. |
| Agent hook settings, such as `.claude/settings.json` | Adds its own entries and keeps yours. Exceptions: `.github/hooks/harness.json` and `.kiro/hooks/harness.json` are fully generated. |
| Husky, lefthook, pre-commit or a custom `core.hooksPath` | Leaves it active and tells you which [two commands](#git-hooks) to add. |
| Your CI workflows | Leaves them alone and adds a separate `harness.yml`. On GitLab, you add one `include`. |
| A hand-made `harness/` folder | Stops. With `--migrate-legacy`, moves it to `harness/.legacy/<date>/`; nothing is deleted. |
| A harness from this skill | Refuses to reinstall. Use [Upgrade](#upgrade). |

### Pay down the baseline

List everything, including accepted findings:

```bash
node harness/bin/harness.mjs guard --all-findings
```

Fix some, then shrink the baseline so they cannot come back:

```bash
node harness/bin/harness.mjs guard --update-baseline
```

## After the install

The agent's handoff report ends with steps only a human should do:

1. **Review the change.** Read `AGENTS.md`, `harness/config.json` and the CI workflow first.
2. **Fill what is still open.** Look for `TODO(harness)` in `docs/` and `harness/skills/`.
3. **Commit it** as one change. The skill does not commit or push unless you ask.
4. **Make the CI job required.** On GitHub, make `verify` a required status check in branch protection
   or a ruleset. On GitLab, include `harness/ci/gitlab-ci.yml` and require pipelines to succeed.
5. **Enable the git hooks in each clone.** Every teammate runs this once:

```bash
node harness/bin/harness.mjs install-hooks
```

6. **Restart your agent session** so it loads the new instructions, skills and hooks. If your agent
   asks you to review or trust project hooks, do that too.

Step 4 matters most. Hooks give fast feedback, but a local hook can be skipped; a required CI check cannot
be skipped the same way.

Check that it works:

```bash
node harness/bin/harness.mjs policy --cmd "cat .env"
```

```
DENY
  - [deny] path:read: read .env — Protected path (read denied).
```

## Run the scripts by hand

You can do everything without an agent. These examples assume the skill is in `~/harness-bootstrap` and
that you are at the root of your project.

**1. Inspect the repository.** This writes nothing:

```bash
node ~/harness-bootstrap/scripts/detect.mjs --root . --format text
```

**2. Create a draft plan** outside the repository, then edit it:

```bash
node ~/harness-bootstrap/scripts/detect.mjs --root . --format plan --out ../plan.json
```

For a new project, start from the [example below](#the-plan-file) instead.

**3. Preview:**

```bash
node ~/harness-bootstrap/scripts/scaffold.mjs --plan ../plan.json --root . --dry-run
```

**4. Install:**

```bash
node ~/harness-bootstrap/scripts/scaffold.mjs --plan ../plan.json --root .
```

It ends with `PASS scaffold`, or names the step that failed.

| Script | Option | Effect |
| :--- | :--- | :--- |
| `detect.mjs` | `--root <dir>` | Repository to inspect |
| | `--format json\|text\|plan` | Full inventory, readable summary or draft plan |
| | `--out <file>` | Write to a file instead of the terminal |
| `scaffold.mjs` | `--plan <file>` | Install from this plan |
| | `--root <dir>` | Target repository |
| | `--dry-run` | Show what would happen; write nothing |
| | `--json` | Machine-readable result |
| | `--no-baseline` | Do not accept existing findings |
| | `--no-git-hooks` | Write `.githooks/` without activating it |
| | `--migrate-legacy` | Move a hand-made `harness/` aside first |
| | `--upgrade` | Upgrade an installed harness; no plan needed |
| | `--add-new-rules` | With `--upgrade`, also add rules that are new in this version |

### The plan file

Only `project.name` is required. This is a realistic plan for a new project:

```json
{
  "mode": "greenfield",
  "project": {
    "name": "acme-booking",
    "summary": "Booking SaaS for clinics: patients book, staff manage schedules.",
    "tier": "commercial",
    "languages": { "code": "en", "docs": "en", "conversation": "en" }
  },
  "components": [
    {
      "name": "web",
      "path": "apps/web",
      "archetype": "web-frontend",
      "stack": ["typescript", "react"],
      "dependsOn": ["contracts"],
      "layers": [
        { "name": "features", "path": "src/features", "mayImport": ["kit"] },
        { "name": "kit", "path": "src/components/ui", "mayImport": [] }
      ]
    },
    {
      "name": "api",
      "path": "services/api",
      "archetype": "backend-service",
      "stack": ["typescript", "fastify", "postgres"],
      "dependsOn": ["contracts"],
      "layers": [
        { "name": "api", "path": "src/api", "mayImport": ["application", "domain"] },
        { "name": "application", "path": "src/application", "mayImport": ["domain"] },
        { "name": "infrastructure", "path": "src/infrastructure", "mayImport": ["application", "domain"] },
        { "name": "domain", "path": "src/domain", "mayImport": [] }
      ]
    },
    { "name": "contracts", "path": "packages/contracts", "archetype": "library", "stack": ["typescript"] }
  ],
  "flags": { "sql": true, "multiTenant": true, "pii": true, "concurrency": true, "auth": "oidc", "compliance": ["gdpr"] },
  "ux": {
    "concept": {
      "palette": { "paper": "#F7FAFA", "ink": "#12282E", "petrol": "#0F5C66", "sand": "#EFE6D8" },
      "type": "Atkinson Hyperlegible; 600 for times and names",
      "layout": "Phone: one day at a time. Desktop: the week side by side, the chosen appointment on the right",
      "signature": "The day drawn as a ruler: free time is open space, taken time is filled"
    },
    "kit": ["React Aria Components, styled with our tokens"]
  },
  "agents": { "enabled": ["claude", "codex", "cursor"] },
  "ci": { "provider": "github" },
  "rules": {
    "custom": [
      {
        "id": "BOOK-SLOT-01",
        "level": "MUST",
        "title": "A slot holds at most one confirmed booking",
        "scope": "@component:api",
        "verify": "test:**/*.booking.test.*",
        "body": "Enforce it with a database constraint, not only application code. Concurrent requests for one slot confirm exactly one booking."
      }
    ]
  }
}
```

| Field | Values |
| :--- | :--- |
| `mode` | `greenfield` (default) or `brownfield`, which creates a baseline |
| `project.tier` | `mvp`, `commercial` (default), `critical` |
| `components[].archetype` | `web-frontend`, `mobile-app`, `desktop-app`, `backend-service`, `worker`, `data-pipeline`, `ml-model`, `infra`, `library`, `cli`, `embedded`, `game`, `docs` |
| `components[].dependsOn` | The only components this one may import |
| `components[].commands` | `format`, `lint`, `typecheck`, `test`, `build`: what `verify` runs |
| `flags` | `sql`, `multiTenant`, `pii`, `money`, `concurrency`, `llm`, `events`, `publicApi`: true or false |
| `flags.auth` | `none`, `oidc`, `jwt`, `session`, `apikey`, `mtls` |
| `flags.compliance` | `lgpd`, `gdpr`, `pci`, `hipaa`, `soc2`, `iso27001` |
| `ux.concept`, `ux.kit` | Required for a new product with a UI. `ux.system` replaces the concept when a design system exists |
| `skillset.skills` | Approved third-party skills. The [reviewed ones](#third-party-skills) need only their name: `"frontend-design": {}` |
| `agents.enabled` | IDs from [Supported agents](#supported-agents) |
| `ci.provider` | `auto` (default), `github`, `gitlab`, `none` |

The full contract is [schemas/plan.schema.json](schemas/plan.schema.json).

### Choose a tier

| | `mvp` | `commercial` | `critical` |
| :--- | :--- | :--- | :--- |
| For | Prototypes, internal demos | Products with real users and data | Regulated, money movement, health, safety |
| Rules in a full-stack project | About 50 | About 130–190 | About 240 or more |
| Guards | Core security and integrity | Adds supply chain, layers, crypto, infrastructure and data | Every applicable guard |
| Agent stops with unverified changes | Warns | Warns | Blocks, where the agent supports it |

A higher tier does not mean more context in every session: agents read only the rules for the files
they touch.

## What you get in your repository

| Piece | What it does |
| :--- | :--- |
| `AGENTS.md` | A map of 1,200 tokens or less for new projects: session loop, components, always-on rules, hard limits. `CLAUDE.md` imports it, and agents that read other files are pointed at it. |
| `harness/config.json` | Components, commands, enabled guards and agents. |
| `harness/rules/` | Atomic rules (`SEC-SECRET-01 · MUST · Never commit secret material`), each with a scope and a **verification method**. `rules-for <path>` serves only the relevant ones, within a token budget. |
| `harness/guards/` | 27 deterministic scanners, each with fixtures that prove it fires and stays quiet. |
| `harness/baseline.json` | Fingerprints of accepted existing findings (existing projects). |
| `harness/policy/` | Protected paths and commands. By default, agents cannot read `.env`, edit the engine that governs them, force-push or use `--no-verify`. |
| `harness/skills/` | Procedures loaded on demand: feature workflow, session handoff, harness evolution and security review, plus ADR writer, privacy review, backend craft and frontend craft when they apply. |
| `harness/skillset.json` | The third-party skills you approved: why, where, when to load, reviewed commit and content hash. The skills themselves live in `.agents/skills/`. |
| `docs/` | Project brief, architecture, roadmap, ADRs, plans with checkboxes and an append-only progress log: memory between sessions and between agents. |
| `.githooks/` | `pre-commit` and `pre-push`. |
| CI | A least-privilege `verify` job: `.github/workflows/harness.yml` with SHA-pinned actions, or `harness/ci/gitlab-ci.yml`. |
| Agent files | Hooks, scoped rules and skill copies for each agent you enable, generated by `sync`. |

Commit all of it. The only local state, `harness/state/.cache/`, is git-ignored for you.

Rules come from 12 packs (330 rules): core, security, backend, domain invariants, frontend, mobile,
infra, data/ML, AI/LLM, library/CLI, embedded and compliance. The scaffold selects them by component
archetype, project flags and tier. They cite public standards such as OWASP ASVS 5.0, NIST SSDF, SLSA and
WCAG 2.2.

<details>
<summary><strong>The 27 guards</strong></summary>

| Area | Guards |
| :--- | :--- |
| Secrets and privacy | `secrets`, `env-files`, `pii-logging` |
| Injection and unsafe code | `sql-injection`, `dangerous-code`, `dangerous-html`, `shell-safety` |
| Web and crypto | `cors-wildcard`, `csp-unsafe`, `tls-verify-off`, `weak-crypto` |
| Architecture | `boundaries`, `layers`, `large-files` |
| Data and domain | `destructive-sql`, `migration-immutable`, `tenant-from-input`, `float-money`, `naive-time` |
| Tests and hygiene | `test-integrity`, `suppressions`, `debug-artifacts`, `conflict-markers` |
| Supply chain and infrastructure | `deps-pinning`, `ci-hardening`, `docker-hardening`, `iac-exposure` |

Guards are pattern-based: fast enough to run after every edit, but not a replacement for a full static
analyzer, dependency scanner or penetration test.

</details>

## Day to day

Ask your agent for work as usual. `AGENTS.md`, and hooks where available, lead it through this loop:

1. **Start:** read `status` (active plan, last handoff, last verify).
2. **Before editing:** read `rules-for <path>`.
3. **While editing:** guards check each change, and policy denies or asks about risky actions.
4. **After changing a screen:** run `look`, open the pictures, fix what looks wrong.
5. **Before saying "done":** run `verify`.
6. **Before ending:** add a handoff to `docs/PROGRESS.md`.

Useful requests:

> Where did we stop? Continue the active plan.

> Create a plan for password reset. Do not implement it yet.

> Record an ADR: we chose Postgres row-level security for tenant isolation.

> The guard caught the same mistake twice. Turn it into a project rule with a guard.

For yourself, one command answers "is this ready?":

```bash
node harness/bin/harness.mjs verify
```

```
✔ check      0 error(s), 0 warning(s)
✔ guard      no new findings
✔ eval       134/134 cases
✔ test       demo-api (0.3s) npm run test
PASS verify — 4/4 steps passed
```

## Screens are looked at

Tests cannot tell that a screen is ugly or confusing. In a project with a UI, `verify` has a `look` step
that fails while a changed screen was not seen:

```bash
node harness/bin/harness.mjs look http://localhost:3000 /agenda /bookings
```

It uses a Chromium-based browser already on the machine (Chrome, Edge, or one cached by Playwright or
Puppeteer; set `HARNESS_BROWSER` to choose), opens only local addresses, and reports sideways scrolling,
blank pages and console errors. The agent opens each picture, fixes what it sees and closes the look with
`look done --notes`. Where the agent's hooks report file reads, pictures it never opened are refused.
Without a browser, use `look record` with pictures from another tool, or `look skip --reason`: `verify`
then passes and says the screens were **not seen**. CI skips this step.

## Third-party skills

The skill can propose published skills for your stack, for example a design skill for a product without a
design system. Nothing is installed without your approval, and there is a limit of a few per component.

- **Reviewed before it is proposed.** [packs/skillset.json](packs/skillset.json) lists the ones read at a
  fixed commit, how much was read, and the public audit result on that date.
- **Pinned.** `harness/skillset.json` records why each skill is here and the hash of the content you
  approved. `check` recomputes it offline, in every session and in CI: a changed skill is an error.
- **Bounded.** A skill can take precedence only over rules about taste (`craft`), never over security,
  accessibility or testing.
- **Policed.** By default, agents must ask before running a skill installer.

[references/skillset.md](references/skillset.md) has the whole procedure. A pinned hash proves that the
content did not change, not that it is good: reading it is still the review.

## Command reference

Run every command from your project as `node harness/bin/harness.mjs <command>`.

| Command | What it does |
| :--- | :--- |
| `status` | Session briefing: plan, last handoff, last verify, git state |
| `rules-for <path…>` | Rules for those paths. `--full` prints every body; `--id <ID>` prints one rule |
| `verify` | Definition of Done: check, guards, fixtures, then your lint, typecheck, test and build |
| `verify --fast` | Skips fixtures, tests, build and `look`. Also: `--component <name>`, `--changed`, `--bail`, `--ci` |
| `guard [path…]` | Run guards. Also: `--staged`, `--changed[=<ref>]`, `--all-findings`, `--strict` |
| `guard --format sarif --out <file>` | Export findings for code scanning |
| `check` | Integrity of the harness itself: config, rules, fixtures, budgets, generated files |
| `eval` | Prove each guard against its fixtures |
| `look <local url> [/route …]` | Screenshot the running app at a phone and a desktop size. `--steps <file.mjs>` signs in or fills forms first |
| `look done --notes "<text>"` | Close the look after opening the pictures. Also: `look record <image…>`, `look skip --reason "<text>"` |
| `skills` | Third-party skills adopted here. Also: `skills scan <name>`, `skills adopt <name> …`, `skills decline <name>` |
| `sync` | Regenerate agent files after editing rules, skills or config. `--check` only reports drift |
| `policy <path> [--write]` | Explain a decision about a path |
| `policy --cmd "<command>"` | Explain a decision about a command. It does not run the command |
| `doctor` | Health and maturity score, with the next fix for each gap |
| `budget` | Estimated token cost of instructions, skills and rules |
| `new <adr\|plan\|skill\|guard\|rule> <name>` | Create a correctly shaped file |
| `install-hooks` | Enable the git hooks in this clone |
| `version`, `help` | Version and full usage |

Exit codes: `0` for success and `1` for failure. `policy` uses `0` allow, `1` ask, `2` deny.

### Git hooks

| Hook | Runs |
| :--- | :--- |
| `pre-commit` | `node harness/bin/harness.mjs guard --staged` |
| `pre-push` | `node harness/bin/harness.mjs verify --fast --bail` |

If you use another hook manager, add these two commands to it.

## Customize the harness

Edit the sources below, never the generated agent files. Then run:

```bash
node harness/bin/harness.mjs sync
```

```bash
node harness/bin/harness.mjs check
```

Agents need your approval to edit rules, skills and `config.json`. By default they cannot edit policy,
guards or the baseline; those changes are yours to make.

### Add a rule

```bash
node harness/bin/harness.mjs new rule BOOK-SLOT --title "A slot holds at most one confirmed booking" --scope @component:api --file project.md
```

This adds `BOOK-SLOT-01` to `harness/rules/project.md`. Complete it:

```markdown
### BOOK-SLOT-01 · MUST · A slot holds at most one confirmed booking
- scope: @component:api
- verify: test:**/*.booking.test.*
- origin: ADR-0004

Enforce it with a database constraint, not only application code. Concurrent requests for one slot
confirm exactly one booking.
```

`verify` says how a violation is caught: `guard:<id>`, `test:<glob>`, `lint:<tool>`, `ci:<job>`,
`hook:<event>`, `skill:<name>` or `review`. Prefer anything over `review` alone.

### Add a guard

```bash
node harness/bin/harness.mjs new guard no-legacy-client
```

1. Write the check in `harness/guards/no-legacy-client.mjs`.
2. Fill the fixtures in `harness/evals/no-legacy-client/`: `bad.*` must fire, `good.*` must not.
3. Add `no-legacy-client` to `guards.enabled` in `harness/config.json`.
4. Run `node harness/bin/harness.mjs eval`.

### Change `harness/config.json`

| To… | Edit |
| :--- | :--- |
| Turn a guard on or off | `guards.enabled` |
| Skip generated or vendored files | `guards.exclude`, for example `["**/generated/**"]` |
| Tune a guard | `guards.options`, for example `{ "large-files": { "maxLines": 800 } }` |
| Set what `verify` runs | `components[].commands` and `verify.steps` |
| Allow an import between components | `components[].dependsOn` |
| Enforce layers inside a component | `components[].layers` |
| Add an agent | `agents.enabled` |
| Block an agent from finishing with unverified changes | `hooks.stopGate`: `off`, `warn` or `block` |

### Change the policy

`harness/policy/paths.json` protects files and `harness/policy/commands.json` protects commands. Each has
`deny` and `ask` lists. Test a change without running anything:

```bash
node harness/bin/harness.mjs policy --cmd "git push --force"
```

### Accept one finding

When a finding is a deliberate exception, say why on the same line or the line above. The reason is
mandatory:

```js
// harness-ignore dangerous-code: trusted build-time template, never user input
```

For existing findings in bulk, use the baseline. It grows only when a human runs
`guard --update-baseline --allow-growth`, and CI rejects that growth unless a reviewer sets
`HARNESS_ALLOW_BASELINE_GROWTH=1` in the pipeline.

## Upgrade

First [update the skill](#update-the-skill). Then ask your agent:

> Upgrade the harness with harness-bootstrap. Show me the dry run first.

Or run it by hand, starting with a preview:

```bash
node ~/harness-bootstrap/scripts/scaffold.mjs --upgrade --root . --dry-run
```

```bash
node ~/harness-bootstrap/scripts/scaffold.mjs --upgrade --root .
```

| Files | On upgrade |
| :--- | :--- |
| Engine, core guards and their fixtures, `harness/README.md` | Replaced |
| Pack rules and default command rules you never edited | Updated |
| Pack rules and default command rules you edited | Kept and reported |
| New default command rules | Added |
| New pack rules | Listed; added only with `--add-new-rules` |
| `config.json`, `paths.json`, project rules and guards, installed skills, baseline, docs, CI, git hooks | Not changed |

Generated agent files are then refreshed. See the [changelog](CHANGELOG.md) for what changed.

## Audit

Ask for a read-only review of an installed harness:

> Audit this repository's harness with harness-bootstrap.

You get a score for context, constraints, feedback, enforcement, memory and security, with the
highest-leverage fixes. For a quick version, run `node harness/bin/harness.mjs doctor`.

## Uninstall

If the harness was committed as one change and has not been edited since, revert that commit. Otherwise,
remove these by hand:

1. `harness/`, `.githooks/` and `.github/workflows/harness.yml`, or the GitLab `include`.
2. The agent files listed in `harness/.sync-manifest.json`. Read it before deleting `harness/`.
3. The harness entries in agent hook settings, such as `.claude/settings.json`.
4. The blocks between `harness:begin` and `harness:end` in `AGENTS.md`, `CLAUDE.md`, `.gitignore` and
   the agent ignore files.

In both cases, each clone that enabled the git hooks also runs:

```bash
git config --unset core.hooksPath
```

You may want to keep `docs/`: the decisions and history are useful without the harness.

## Supported agents

One canonical source is rendered into each agent's own formats.

| Coverage | Agents (ID for `agents.enabled`) |
| :--- | :--- |
| **Hooks**, instructions and skills | Claude Code (`claude`), OpenAI Codex (`codex`), Google Antigravity (`antigravity`), Gemini CLI (`gemini`), Cursor (`cursor`), GitHub Copilot (`copilot`), Devin/Windsurf (`devin`), Kiro (`kiro`), Factory Droid (`droid`) |
| **Instructions and skills**, enforced by git hooks and CI | Cline (`cline`), OpenCode (`opencode`), Amp (`amp`), Zed (`zed`), JetBrains Junie (`junie`), Goose (`goose`) |
| **Instructions only**, enforced by git hooks and CI | Aider (`aider`) |

Hook support differs between agents. For example, some cannot ask you for approval, so "ask" becomes
"deny" with an explanation. See [references/agent-adapters.md](references/agent-adapters.md).

To add one later, add its ID to `agents.enabled` in `harness/config.json` and run `sync`.

## Security model and limits

- **It is a guardrail, not a sandbox.** Policy judges the effects of commands and tool calls that reach
  the hooks. It reduces accidents and common bypasses; it does not contain a hostile process. Keep
  least-privilege credentials and your agent's own sandbox.
- **CI is the source of truth.** Local hooks can be absent or skipped. Make `verify` required.
- **Unknown means ask.** Commands whose target is known only at run time, or that give a protected file
  to an unknown program, need approval.
- **Windows.** The policy understands Git Bash, PowerShell and cmd, and because it cannot tell which one
  runs a line, it keeps the strictest reading. So `cat *` is denied in a folder that holds a `.env`, even
  though Git Bash would skip it: name the files instead. PowerShell and cmd are modeled less completely
  than POSIX shells.
- **Secrets stay out.** The skill records variable names, never values.
- **Agents change.** Adapters follow each agent's documented hook format; if one changes it, the adapter
  needs an update.

Details: [safety properties and known limits](references/agent-adapters.md#4-safety-properties). Report
bypasses privately, as described in [SECURITY.md](SECURITY.md).

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| The agent does not find the skill | Restart it and check the folder name. Otherwise ask it to read the full path of `SKILL.md`. |
| `A harness is already installed here` | Use [Upgrade](#upgrade), or edit `harness/config.json`. |
| `harness/ exists without VERSION/config.json` | It is a hand-made harness. Preview with `--migrate-legacy --dry-run`, then run it without `--dry-run`. |
| Detection lists `harness-bootstrap` as a component, or guards report files in it | The skill is outside the [folders of Option B](#option-b-inside-one-project), or the harness predates this fix. Move the skill to one of them, add its folder to `.gitignore` (if it is tracked, first run `git rm -r --cached <folder>`), or [upgrade](#upgrade) the harness. |
| `agent adapters out of date` | Run `sync` and commit the result. |
| `AGENTS.md` is over budget | Move prose into rules, skills or ADRs. |
| A legitimate command is denied | Run `policy --cmd "<command>"` to see which rule matched. Run it yourself, or change the policy. |
| A guard reports a false positive | Add a `harness-ignore` comment with a reason, or adjust `guards.options`. |
| Commits do not run the guards | Run `install-hooks`, then check that `git config core.hooksPath` prints `.githooks`. |
| `node not found` during a commit | Hooks skip when Node.js is not on the `PATH`; CI still checks. Common with graphical git clients. |
| `verify` does not run your tests | Set `components[].commands.test` and include `test` in `verify.steps`. |
| CI fails with `baseline grew` | Fix the new findings, or have a reviewer accept them ([how](#accept-one-finding)). |

`node harness/bin/harness.mjs doctor` finds most configuration problems and suggests the fix.

## FAQ

**Does my project have to use Node.js?**
No. Node.js only runs the harness. `verify` calls whatever commands your project uses, and rules cover
many stacks. Import checks (`boundaries`, `layers`) understand JS/TS, Python, Go, Java, Kotlin, C#, Rust,
PHP and Ruby.

**Do I keep the skill in my project after the install?**
You do not need to. Keep it on your machine for upgrades and audits.

**Do teammates need the skill?**
No. They need Node.js and one `install-hooks` per clone.

**Can a team use different agents?**
Yes. Enable all of them; they share the same rules, policy, plans and progress log.

**Does it work with a monorepo?**
Yes. Each app, service or package becomes a component with its own rules and commands. Install once, at
the repository root.

**Will it change my application code?**
The installer does not. It adds the harness, docs, hooks, CI and agent files.

**Is it only for English-speaking teams?**
No. Set separate languages for code, docs and conversation. Rules and skills are in English.

**What if I start with `mvp` and grow?**
Changing `project.tier` in `harness/config.json` does not add everything on its own. Change it, then run
`--upgrade --add-new-rules` for the rules, and enable the extra guards, skills and stop gate you want. Ask
the agent to do this with the skill and show you the difference.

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
docs/           benchmark results and screenshots
```

| Read this | For |
| :--- | :--- |
| [SKILL.md](SKILL.md) | The exact procedure the agent follows |
| [references/harness-spec.md](references/harness-spec.md) | The full contract: config, rules, guards, policy, CLI |
| [references/agent-adapters.md](references/agent-adapters.md) | What each agent receives, and known limits |
| [references/interview.md](references/interview.md) | Every interview question and what it affects |
| [references/architecture-patterns.md](references/architecture-patterns.md) | Topologies, layers and boundaries |
| [references/ux-direction.md](references/ux-direction.md) | How a visual direction is chosen |
| [references/anti-patterns.md](references/anti-patterns.md) | Why the harness is shaped this way |

## Contributing

Issues and pull requests are welcome: rules, guards, agents, fixes and documentation. There is nothing to
install before running the tests:

```bash
npm test
```

```bash
npm run eval
```

Tests create throwaway repositories in the system's temporary folder. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before you start, and report vulnerabilities through
[SECURITY.md](SECURITY.md), not a public issue.

## License

[Apache License 2.0](LICENSE).
