---
name: harness-evolve
description: >-
  Improve the harness itself: turn a repeated mistake, review finding, incident or new decision
  into a guard with fixtures, a test, an atomic rule or a skill; shrink the findings baseline; tune
  budgets, scopes and policy. Use when the same defect class appears a second time, after a
  postmortem or accepted ADR, when the human asks to add a rule or check, or when harness check,
  doctor or budget report problems.
---

# Harness evolve

The harness is code: it improves through small, reviewed changes. Its files are protected
(`harness/**`, `.githooks/**`, CI). You **propose** changes; the human approves and applies them,
or explicitly authorizes you to write the specific files. `H` means `node harness/bin/harness.mjs`.

## 1. Pick the cheapest mechanism that would have caught it

Prefer the earliest, most deterministic layer:

| The defect is… | Encode it as | Why |
| :--- | :--- | :--- |
| Visible in one file's text (call, pattern, config key) | **Guard** + fixtures | runs on every edit, pre-commit and CI; zero judgment |
| About behavior (wrong result, missing check, race) | **Test** (negative or property) | proves the invariant, survives refactors |
| About dependency direction | `dependsOn` / `layers` in `harness/config.json` | enforced by `boundaries` / `layers` guards |
| A command or path agents must not touch | `harness/policy/*.json` entry | blocked before it runs |
| Judgment that needs context (design, naming, trade-off) | **Rule** (atomic, scoped) | served by `rules-for` only where it applies |
| A multi-step procedure | **Skill** | loaded on demand, not always in context |
| A choice expensive to reverse | **ADR** (skill `adr-writer`) + the above for enforcement | records why |

Never add prose to `AGENTS.md` for this (DOC-06): it is generated and budgeted.

## 2. Guards

1. `H new guard <id>` creates `harness/guards/<id>.mjs` and `harness/evals/<id>/{bad,good}.*`.
2. Write fixtures **first**: `bad.*` reproduces the real defect (≥ 1 finding expected), `good.*`
   holds the correct pattern and the nearest false positives (0 findings). Use the real file
   extension. For several cases, use `cases.json` (see `harness/evals/core/*/cases.json`).
3. Implement `scan({ file, content, lines, lang, options, config, component })`:
   - strip comments with `stripComments(content, lang)` from `harness/lib/scan.mjs`;
   - match narrowly; return `{ line, message, fix? }`; the message names the problem and the fix
     says what to do instead — an agent reads it and must be able to act;
   - set `include` to the file types it understands and `rules` to the rule IDs it verifies;
   - `severity: "warning"` until false positives are understood, then `error`.
4. `H eval` must pass; then `H guard --all-findings` on the repository to measure noise.
5. Existing violations: fix them, or record them with `H guard --update-baseline` — which only
   ever shrinks the baseline unless the human runs it with `--allow-growth`.
6. Legitimate exceptions use an inline suppression with a reason on the same or previous line:
   `// harness-ignore <guard-id>: <why this is safe>`. A suppression without a reason is reported.

## 3. Rules

1. `H new rule <PREFIX>` appends a correctly numbered stub to `harness/rules/<prefix>.md`.
   Project domain rules use `DOM-<AREA>-NN`.
2. Format: `### ID · MUST|SHOULD|MAY · Imperative title`, then `scope`, `verify`, optional
   `refs`, `origin`, `tags`, and a body of ≤ 120 words: the invariant, how to comply, the allowed
   exception. The *why* lives in the ADR or incident named by `origin:`.
3. Scope as narrowly as possible (aliases like `@server`, `@component:<name>`, `@migrations`, or
   globs). `@all` rules cost context in every session; use them only for true invariants.
4. `verify` names how compliance is proven. A MUST verified only by `review` is a candidate for a
   guard or test later.
5. Run `H check` (format, IDs, references) and `H budget` (context cost per component).

## 4. Skills

`H new skill <name>`. Frontmatter `name` equals the directory; `description` says *when* to use it
(agents load skills by that text). Body under ~300 lines; move detail to files next to `SKILL.md`.

## 5. Adopt a third-party skill

A published skill can bring craft this harness does not have. It is also text agents obey, so the user
decides, and the content is pinned.

1. Is the gap real, and is there room? Three per component is the limit; `H skills` lists what is here.
2. Read its `SKILL.md` in full at the commit you will propose, and skim the other files. Refuse one that
   downloads its instructions at run time.
3. Ask the user: name, purpose, source and commit, license, public audit, rules that would give way.
   "No" → `H skills decline <name> --why "<reason>"`.
4. `npx --yes skills@1.12.2 add <owner/repo>@<commit> --skill <name> -a universal --copy` — never with
   `-y` after `add`, which skips its audit stop.
5. `H skills scan <name>`: a `stop` finding goes back to the user.
6. `H skills adopt <name> --role <role> --why "<reason>" --applies @component:<name> --when "<moment>"
   --by "<who approved>"`, adding `--yields "<ids>"` only for rules tagged `craft`. Then `H sync`.

Update the same way, reading the difference between the two commits first. Remove: delete the entry in
`harness/skillset.json`, `npx skills remove <name>`, `H sync`.

## 6. Apply and verify

1. `H check` — integrity (config, rules, guards ↔ fixtures, skills, budgets, adapter drift).
2. `H sync` — regenerate agent adapters (entry file block, native scoped rules, skill mirrors,
   hook configs). Never hand-edit generated files.
3. `H eval` and `H verify`.
4. `H doctor` — maturity per dimension; note improvements in the PR description.

## 7. Maintenance

- **Shrink the baseline:** pick a guard with baselined findings, fix a batch, run
  `H guard --update-baseline`. The baseline may only shrink; CI rejects growth.
- **Retire noise:** a rule nobody can verify or that never fires is deleted or merged, not kept "just in case".
- **Budgets:** if `H budget` reports an overflow, narrow scopes or move bodies to skills; do not
  raise the budget first.
- **Upgrades:** engine files (`harness/bin`, `harness/lib`, `harness/guards/core`,
  `harness/evals/core`) are managed by the harness-bootstrap skill's upgrade mode; project files
  (`harness/rules`, `harness/skills`, `harness/guards/*.mjs`, `harness/config.json`) are never
  overwritten.

## Done when

- [ ] The defect class has a deterministic check (guard/test/config) or a scoped rule with `origin:`.
- [ ] `H check`, `H eval` and `H verify` exit 0; `H sync --check` reports no drift.
- [ ] The change was shown to and approved by the human.
