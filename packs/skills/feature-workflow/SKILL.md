---
name: feature-workflow
description: >-
  The default loop for any change to this repository: feature, bug fix, refactor, dependency or
  config change. Use it before writing code whenever the task is more than a one-line typo fix:
  orient from harness status, size the work, plan, load the path rules, test first, implement in
  small verified steps, self-review, run verify and hand off. Also use it to resume a plan another
  session or agent started.
---

# Feature workflow

The harness keeps quality from depending on memory: state lives in files, rules are loaded per
path, and `verify` decides when work is done. Follow these steps in order. `H` below means
`node harness/bin/harness.mjs`.

## 1. Orient (always)

1. Run `H status`. Read the tier, active plan and its next unchecked step, the last
   `docs/PROGRESS.md` entry, the last verify result and the dirty files.
2. If a plan is active and the request continues it, resume at its next unchecked step. Do not
   re-plan or redo recorded work. If the request is unrelated, say so and ask whether to park the
   active plan (CORE-09).
3. Uncommitted changes you did not make belong to someone else: never revert, reformat or stage them.

## 2. Size the work

| Size | Signal | What you need |
| :--- | :--- | :--- |
| Trivial | one file, no behavior change (typo, comment, log text) | nothing extra; still `verify --fast` |
| Small | one component, one session, one behavior | a failing test first; no plan file |
| Large | several sessions, components or commits; new data model, contract or dependency | an execution plan (`H new plan <slug>`), and an ADR for each architectural decision |

Write an ADR (skill `adr-writer`) before code when the change picks a datastore, framework,
protocol, auth model, tenancy model, public contract shape, or anything that would be expensive to
reverse. A plan says *what and in which order*; an ADR says *why this way*.

## 3. Plan (large work)

`H new plan <slug>` creates `docs/plans/active/<date>-<slug>.md`. Fill it before coding:

- **Goal** — the outcome and how a user notices it.
- **Out of scope** — what you will not touch. Out-of-scope ideas go to `docs/ROADMAP.md`, one line each.
- **Acceptance criteria** — observable, testable behaviors.
- **Steps** — ordered checkboxes, each small enough to leave `verify` green on its own, each naming
  the files or components it touches and how it is verified.

Show the plan to the human when it changes a public contract, data model, tenancy or security
posture, or when the request was ambiguous. Otherwise proceed.

## 4. Load the rules for the paths you will touch

```bash
node harness/bin/harness.mjs rules-for <every path you plan to edit or create>
```

Batch the paths in one call. Comply with every MUST it returns; a SHOULD you deviate from needs a
one-line reason in the handoff. Project-wide rules are listed by title; add `--full` when you need
their bodies. If two rules conflict, or a rule conflicts with the request, stop and show both to
the human (AIDEV-01). Load the skills the rules name (`skill:<name>`) when they apply.

## 5. Test first

- **Bug:** reproduce it with a test that fails for the reported reason before touching the fix.
  Fix the root cause, not the symptom. The test stays as a regression test.
- **Feature:** write the acceptance test (or the closest level that can express the criterion)
  and at least one negative case: invalid input, unauthorized caller, other tenant, empty and
  boundary values, concurrency or retry where relevant.
- **Refactor:** behavior must not change, so existing tests must pass unmodified. If coverage of
  the touched code is thin, add characterization tests first.
- Expected values come from the specification, never from copying the code's current output (TEST-06).

## 6. Implement in small verified steps

- Reuse before creating: search the codebase for an existing helper, component, error type or
  pattern and follow it. Never invent an API, flag or file you have not seen (AIDEV-07).
- After each step: `H verify --fast` (or `H guard --changed` for a quick pass). Fix new findings now;
  they are cheapest while the change is fresh.
- Tick the plan step in the same change that completes it and note deviations under the step.
- Respect boundaries and layers from `harness/config.json`: a component imports only what its
  `dependsOn` allows. A needed exception is an ADR, not a workaround.
- Adding a dependency is a decision: check it is maintained, licensed compatibly and not already
  covered by the standard library or an existing dependency, pin it, and ask the human first.

Stop and ask (AIDEV-04) when the requirement has two plausible readings, when the change exceeds
the plan, when a policy answers *ask* or *deny*, when an action is irreversible, or after three
failed attempts at the same failure. Report what you tried; do not loop.

## 7. Self-review the diff

Read your own diff (`git diff`) as a reviewer would, then check:

- [ ] Every changed line serves the request or plan step; no drive-by edits (CORE-01).
- [ ] Names, errors and logs follow the configured code language and existing conventions.
- [ ] Trust boundaries touched (input parsing, auth, queries, files, outbound calls, secrets)?
      Run the `security-review` skill on the diff.
- [ ] Personal data collected, stored, logged or shared? Run the `privacy-review` skill.
- [ ] Server code: errors, idempotency, transactions, timeouts and observability per `backend-craft`.
- [ ] UI code: states, accessibility and tokens per `frontend-craft`.
- [ ] Structure changed (component, dependency, datastore, trust boundary)? `docs/ARCHITECTURE.md`
      and `harness/config.json` updated in the same change (DOC-03).
- [ ] No debug output, commented-out code, focused or skipped tests, or TODO without a tracked item.

## 8. Verify

```bash
node harness/bin/harness.mjs verify
```

Done means exit 0 on the final state of the change. Quote the command, exit code and summary line
in your report (CORE-02, AIDEV-03). If a step cannot run (missing tool, service or network),
report *not verified* with the reason. Never weaken a check to get green (CORE-04): fix the cause,
or show the evidence that the check is wrong and propose the change to the human.

## 9. Hand off

Use the `session-handoff` skill: append the `docs/PROGRESS.md` entry, tick or move the plan, and
report to the human in the conversation language:

- what changed (files, behavior) and why;
- verify evidence (command, exit code, summary);
- decisions and assumptions made, with ADR links;
- risks, open questions and the exact next step.

Never commit, push, open pull requests or publish unless the human asked for that action in this
session (CORE-03).
