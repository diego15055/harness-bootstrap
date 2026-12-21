---
name: session-handoff
description: >-
  Write the handoff that lets the next session or another agent continue without re-discovering
  anything. Use before ending a session, when the context window is getting full, before switching
  tasks or agents, after finishing or parking a plan, and whenever the human says stop, pause or
  wrap up. Appends the docs/PROGRESS.md entry, updates the active plan and produces the final report.
---

# Session handoff

Memory between sessions lives only in files. The next session starts from `harness status`, which
reads the active plan and the **last** entry of `docs/PROGRESS.md`. Write for a reader who has
none of your context: another agent, another model, or you next week.

## When

- The task is done, blocked, or the human asks to stop.
- Your context is filling up (long session, many large reads): hand off *before* quality drops,
  then continue in a fresh session that starts with `node harness/bin/harness.mjs status`.
- You are about to switch task, branch or agent.

## Steps

1. **Get evidence.** Run `node harness/bin/harness.mjs verify` (or `verify --fast` if the full run
   is impossible now, and say so). Record the command, exit code and summary line. Results from
   before your last edit are stale.
2. **Update the plan** (if one is active in `docs/plans/active/`):
   - tick completed steps; record deviations under the step they affect;
   - add newly discovered steps in order; move out-of-scope ideas to `docs/ROADMAP.md`;
   - if every step is done: add `Status: completed <date>` and move the file to
     `docs/plans/completed/`; if abandoned: `Status: parked|superseded — <reason>` and move it too.
3. **Append one entry** to the end of `docs/PROGRESS.md`. Never edit earlier entries (DOC-04).
4. **Report** to the human in the conversation language (format below).

## Entry format

```markdown
## YYYY-MM-DD · <agent/model> · <short title>
- **Plan:** docs/plans/active/<file>.md · step <n> (<done|in progress|blocked>) — or "none"
- **Changed:** <files or areas, one line each for anything non-obvious>
- **Verify:** `node harness/bin/harness.mjs verify` → exit 0 · "<summary line>" — or "not verified: <reason>"
- **Decisions:** <assumptions made, ADR links> — or "none"
- **Open:** <failing checks, questions for the human, risks> — or "none"
- **Next:** <the exact first action for the next session: command, file, step>
```

- Keep it under ~15 lines. Reasoning belongs in the plan or an ADR; the entry points to them.
- **Next** must be executable without thinking: "Implement step 4: add `RefundPolicy.apply` in
  `services/billing/src/domain/refund.ts`; failing test is `refund.money.test.ts:42`", not
  "continue the work".
- A session that changed nothing still records what was learned or what blocked it.
- Never write secrets, tokens, connection strings or personal data into an entry.
- When the file passes ~300 lines, move the oldest whole entries verbatim to
  `docs/progress/<YYYY-MM>.md` and leave a pointer line.

## Final report (conversation)

1. Outcome in one or two sentences.
2. What changed, grouped by component.
3. Verify evidence (command, exit code, summary), or *not verified* and why.
4. Decisions and assumptions the human should confirm.
5. What is left: open items and the next step.
6. Uncommitted state: list changed files; do not commit or push unless asked (CORE-03).

## Done when

- [ ] `docs/PROGRESS.md` ends with an entry in the format above.
- [ ] The active plan's checkboxes match reality, or it moved to `completed/`.
- [ ] `node harness/bin/harness.mjs status` shows the right next step.
