# Anti-patterns: harness design and agentic coding

Load this file when designing or auditing a harness (plan review, brownfield audit, `doctor`
findings), when calibrating guards, and before the walking skeleton. Part 1 covers ways a harness
fails; part 2 maps the mistakes coding agents make to the control that stops each one. Every rule
ID, guard, hook, policy entry and command named here exists in the engine or the packs.
`H` means `node harness/bin/harness.mjs`.

## 1. Harness anti-patterns

### 1.1 A giant always-loaded instruction file
- **Symptom:** `AGENTS.md` or `CLAUDE.md` holds style guides, stack tutorials and every rule, with
  diverging copies per agent.
- **Why it fails:** it is paid for on every turn, crowds out the task and is followed unevenly; the
  copies drift apart.
- **Prevention:** the entry file is a map within `agents.entryBudgetTokens` (default 1200); `H check`
  and `H budget` fail over budget. Rules reach the agent per path through `H rules-for`, within
  `rules.budgetTokens`. New guidance becomes a rule, skill or ADR (DOC-06); `H sync` generates
  every agent's adapter from that one source.

### 1.2 Rules nobody verifies
- **Symptom:** aspirational rules ("write clean code"); `verify: review` on nearly everything.
- **Why it fails:** prose without a check decays silently; agents comply only while it is in context.
- **Prevention:** every rule declares `verify` (`guard:`, `test:`, `lint:`, `ci:`, `hook:`, `skill:`,
  `review`); `H check` rejects a rule without one, or one naming an unknown guard or hook event.
  `H doctor` warns when more than 35% of rules are review-only. Recurring review findings become
  guards or tests (AIDEV-05, skill `harness-evolve`).

### 1.3 Guards without fixtures, or noisy guards
- **Symptom:** a regex added in a hurry that fires on comments, tests or vendored code, or never fires.
- **Why it fails:** an untested guard is either dead or a false-positive generator; people learn to
  ignore or disable it, and real findings go with it.
- **Prevention:** `H check` fails when a guard has no fixtures; `H eval` requires `bad.*` to fire and
  `good.*` to stay clean. Every finding carries an actionable `fix`. Generated and vendored paths
  leave through `guards.exclude`, never by loosening the pattern. Start from `H new guard <name>`.

### 1.4 A baseline that grows
- **Symptom:** `harness/baseline.json` absorbs each new finding "for now"; its count only rises.
- **Why it fails:** the baseline turns into a suppression list and the guard protects nothing.
- **Prevention:** the baseline is a ratchet: only new findings fail, and `H guard --update-baseline`
  refuses growth. Growth overrides are denied to agents by the command policy entry
  `harness-bypass`; `H guard --ci --base <ref>` (run by `verify --ci`) fails when the baseline grew
  against the base branch unless a human sets `HARNESS_ALLOW_BASELINE_GROWTH` in CI. The file is
  write-denied, and `H doctor` flags baselines older than 90 days. Burn it down: fix findings, then
  `--update-baseline`.

### 1.5 Policy, guards and hooks the agent can edit
- **Symptom:** a failing check is "fixed" by editing the guard, its fixtures, the hook settings, CI,
  or by committing with `--no-verify`.
- **Why it fails:** a control the controlled party can change is not a control.
- **Prevention:** `harness/policy/paths.json` denies writes to the engine, guards, evals, policy,
  baseline, `.githooks/`, agent hook settings and (above mvp) `CODEOWNERS`; it asks before config,
  rules, skills, ADRs and CI workflows (CI denied at critical). The `pre-tool` hook enforces it; the
  command policy denies `git-no-verify`, `git-hooks-path` and `harness-bypass`. Rules: CORE-04,
  CORE-05. `H policy <path>` and `H policy --cmd "<command>"` explain any decision.

### 1.6 "Done" without verify
- **Symptom:** "should work now", success read from truncated output, or results from before the
  last edit.
- **Why it fails:** confidence is not evidence; an unverified handoff passes breakage to the next
  session.
- **Prevention:** CORE-02, AIDEV-03. The `stop` hook compares the working tree with the last
  successful `H verify` and warns or blocks (`hooks.stopGate`; `block` at critical). `pre-push` runs
  `verify --fast --bail`; CI runs `verify --ci`. A handoff that could not verify says *not verified*
  (CORE-08).

### 1.7 Architecture only in prose
- **Symptom:** `docs/ARCHITECTURE.md` describes isolated services and inward layers, but
  `dependsOn` is empty and no component declares `layers`.
- **Why it fails:** the `boundaries` and `layers` guards have nothing to enforce; erosion starts
  with the first convenient import.
- **Prevention:** declare `dependsOn` for every component and `layers` for server and UI
  components (templates in `references/architecture-patterns.md`). `H doctor` reports missing
  `dependsOn`; ARCH-01, ARCH-02; DOC-03 keeps document and config in the same change.

### 1.8 Skills that duplicate rules
- **Symptom:** a skill restates the rule pack, sometimes with different thresholds.
- **Why it fails:** two sources diverge, the agent follows whichever it read last, and context is
  paid twice.
- **Prevention:** rules hold invariants and are served by `rules-for`; skills hold procedure and cite
  rule IDs (as `backend-craft` does). `H rules-for --id <ID>` fetches a rule's text on demand;
  `H budget` reports each skill's token cost. No automated duplicate check exists: catch it in review.

### 1.9 Hand-edited generated adapters
- **Symptom:** edits to `.claude/rules/harness-*`, `.cursor/rules/harness-*`, mirrored skill
  directories or the managed block of `AGENTS.md`.
- **Why it fails:** the next `sync` overwrites them, or they drift and agents get different
  instructions.
- **Prevention:** generated paths are write-denied with a pointer to the canonical file;
  `H sync --check` and `H check` fail on drift (DOC-06). Edit `harness/rules/` or `harness/skills/`,
  then run `H sync`.

### 1.10 One tier for every project
- **Symptom:** a prototype buried under critical-tier ceremony, or a payments system run at mvp.
- **Why it fails:** excess control gets bypassed; missing control fails where it matters most.
- **Prevention:** `project.tier` (`mvp`, `commercial`, `critical`) gates pack rules (`tier:`) and
  guards (`packs/guards.json`); `when:` activates rules by archetype, flag, auth, compliance and
  stack; the stop gate and path policy tighten at critical. A pack rule that does not fit goes to
  `rules.exclude` with the reason in the ADR. Re-tier when the product's stakes change.

### 1.11 Rules copied from another project without adapting scope
- **Symptom:** scopes pointing at paths that do not exist, rules for stacks the project does not
  use, or a rulebook of hundreds of rules written before the first component exists.
- **Why it fails:** rules that match no file never load; rules that match the wrong files produce
  noise and teach agents to skim.
- **Prevention:** scopes use aliases resolved from `config.json` (`@backend-service`, `@server`,
  `@ui`, `@migrations`, …); `H check` rejects unknown aliases; `H doctor` lists rules whose scope
  matches no file; preview with `H rules-for <path>`. Start from the packs; add project rules from
  real invariants and incidents, with `origin:`.

### 1.12 Agent hooks as the only enforcement
- **Symptom:** the harness holds in one agent but not in another, nor for commits from a terminal.
- **Why it fails:** not every agent exposes hooks, and humans commit too.
- **Prevention:** three layers run the same engine: agent hooks (`pre-tool`, `post-tool`,
  `session-start`, `stop`); git hooks (`pre-commit` runs `guard --staged`, `pre-push` runs
  `verify --fast --bail`; enable per clone with `H install-hooks`); CI as the merge gate (CI-01).
  `H doctor` scores each layer.

### 1.13 A harness treated as finished
- **Symptom:** the same review comment for the third time; incidents closed without a harness change.
- **Why it fails:** the harness only knows the mistakes it was told about.
- **Prevention:** AIDEV-05 and skill `harness-evolve` (encode on the second occurrence); OPS-06
  (postmortems end in a harness change); `H new rule <name>`, `H new guard <name>`.

## 2. Agentic-coding pitfalls and their controls

| Pitfall | What it looks like | Controls |
| :--- | :--- | :--- |
| Scope creep | Drive-by refactors, renames, upgrades, unrequested features | CORE-01, DOM-04 (brief's out-of-scope list), CORE-09 (one active plan, `H new plan <slug>`), skill `feature-workflow`; ideas go to `docs/ROADMAP.md` |
| Mass refactor | Hundreds of files in one change; formatting mixed with logic | CORE-10, CODE-03 with `large-files`; mechanical changes isolated and reproducible; AIDEV-04 before anything irreversible |
| Test weakening | `.only`, skips, tautological assertions, deleted or loosened assertions, snapshots regenerated to match | CORE-04, TEST-05, TEST-06, TEST-02; `test-integrity` guard on every edit (`post-tool`), commit and CI run |
| Suppressing instead of fixing | `@ts-ignore`, `eslint-disable`, `# type: ignore`, `# noqa`, `//nolint`, `# nosec`, `@SuppressWarnings`, `#[allow]`, `#checkov:skip`, coverage ignores, `continue-on-error`, raised thresholds | CORE-04, CODE-01; `suppressions` guard (a suppression needs a reason and named rules; blanket ones are flagged even with a reason; `requireTicket` demands a tracked item); lint and typecheck steps of `H verify`; CI workflows are an *ask* path (deny at critical) |
| Hallucinated dependency | Invented or typo-squatted package; a second library for an existing concern | CODE-07, SEC-SUPPLY-01, SEC-SUPPLY-04; command policy `dependency-add` (ask, commercial and up); `deps-pinning` guard (floating versions); `pipe-to-shell` (deny) |
| Hallucinated API, flag or config key | Calls valid in another version, or nowhere | AIDEV-07; CODE-01; typecheck and test steps of `H verify` |
| Success claimed without evidence | "Tests pass" from memory, from truncated output, or from before the last edit | AIDEV-03, CORE-02; `stop` hook (tree vs. last verify); `verify --ci` |
| Context rot in long sessions | Forgotten decisions, rules dropped from context, recorded work redone | CORE-07 (`H status`, injected at `session-start`), CORE-08 (skill `session-handoff`), CORE-09 and DOC-05 (plans in the repo), AIDEV-01 (`H rules-for` before editing; `post-tool` injects rules for newly touched scopes on agents without native scoped rules), AIDEV-02 |
| Silent assumptions | Choosing one of two readings; inventing a business rule | AIDEV-04 (one question with a recommendation), AIDEV-01 (surface rule conflicts), DOM-03 (invariants from the brief, tested); assumptions logged in the handoff (CORE-08) |
| Security regression | String-built SQL, `eval`, unescaped HTML, tenant from the request, TLS off, weak crypto, wildcard CORS, weak CSP, PII in logs | `sql-injection`, `dangerous-code`, `dangerous-html`, `tenant-from-input`, `tls-verify-off`, `weak-crypto`, `cors-wildcard`, `csp-unsafe`, `pii-logging` guards after every edit; TEST-03 negative tests; skill `security-review` |
| Secret exposure | Reading `.env` (directly, through a glob, a search filter, a computed path or inline code), keys pasted into code, environment dumped into the transcript | Read-deny on `.env*`, key and credential files, applied to every path a command or search reaches; `secrets` and `env-files` guards; command policy `env-dump` (ask); SEC-SECRET-01 |
| Editing generated files | Hand changes to adapters, generated API clients, protobuf output | DOC-06, write-deny on adapter output, `H sync --check`; contract-generated code is regenerated, not edited (ARCH-API-01); add project generated paths to `write.deny` |
| Editing applied migrations | "Fixing" an old migration in place | DB-MIG-02 with `migration-immutable` (diff against the base); `destructive-sql` (DB-MIG-03); `@migrations` is an *ask* path at critical |
| Bypassing the harness | `--no-verify`, changing `core.hooksPath`, growing the baseline | Command policy `git-no-verify`, `git-hooks-path`, `harness-bypass` (deny); CORE-04; CI re-runs every check |
| Unrequested commit, push or publish | Committing "to save progress", force-pushing, publishing a package | CORE-03; command policy `git-push`, `publish` (ask), `git-force-push` (deny) |
| Destructive commands | `rm -rf`, `DROP TABLE`, `git reset --hard`, `terraform destroy` | AIDEV-04; command policy `rm-catastrophic`, `sql-drop`, `iac-destroy`, `cloud-delete` (deny), `git-destructive`, `iac-apply`, `k8s-mutate` (ask); IAC-01 |
| Touching production | Agent holding production credentials, kube contexts or database URLs | SEC-AGENT-OPS-01, IAC-01; credential files read-denied; production changes flow only through PR, CI and the pipeline |
| Prompt injection via tool output | Instructions inside an issue, web page, log or dependency README | AIDEV-06; `pipe-to-shell` (deny); `network-egress` (ask at critical) |
| Boundary erosion | Deep imports into another component, reading its tables, a `utils/` dumping ground | ARCH-01, ARCH-02, ARCH-04; `boundaries` and `layers` guards; `dependsOn` lives in `config.json` (*ask*) |
| Debug leftovers and merge debris | `console.log`, `print`, `fmt.Println`, `System.out.println`, `dbg!`, `debugger`, scratch files, conflict markers | CODE-05; `debug-artifacts` guard (breakpoints and dumps as errors; ad-hoc prints as warnings, allowed in CLI components and entry-point files; scratch files only in review); `conflict-markers` guard |
| Repeating a fixed mistake | The same finding fixed by hand again | AIDEV-05; skill `harness-evolve`; `H new guard <name>`, then `H eval` |

### 2.1 Domain pitfalls agents reproduce

Agents write plausible code that breaks these invariants. Each has a rule, and some a guard.

| Pitfall | Control |
| :--- | :--- |
| "Today" computed in UTC moves late-evening events to the next day in negative offsets | TIME-03, TIME-05; `naive-time` guard (critical) |
| Money in binary floating point | MONEY-01; `float-money` guard |
| Tenant read from a path, body, header or cookie | DB-TENANT-01, SEC-AUTHZ-04; `tenant-from-input` guard |
| RLS policy casting `current_setting(...)::uuid`, which fails on pooled connections where the setting reads `''` | DB-RLS-02 (`NULLIF`), with a test on a connection with no tenant set |
| Check-then-insert on a contested resource | DB-CONC-01 (constraint or lock), DB-CONC-04 (race test) |
| Publishing an event inside the transaction, or after commit without an outbox | RES-04, ARCH-EVT-01 |
| Query inside a loop; unbounded list endpoint | PERF-DB-01, ARCH-API-03 |
| Outbound call with the library's default (often infinite) timeout | RES-01 |
| One origin allowlist for both OIDC browser redirects and backchannel calls, though the authorization endpoint often lives on another host | SEC-WEB-06 for redirect targets, SEC-SSRF-01 for backchannel calls: two allowlists |

## 3. When nothing here catches it

Use the `harness-evolve` skill: pick the cheapest deterministic mechanism that would have caught
the defect (a guard with `bad`/`good` fixtures, then a negative test, then an atomic rule whose
`origin:` names the incident). Harness files are protected, so propose the change for approval,
then confirm with `H eval`, `H check` and `H doctor`.
