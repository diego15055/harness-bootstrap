---
name: adr-writer
description: >-
  Write or supersede an Architecture Decision Record in docs/adr/. Use when a change chooses or
  replaces a framework, datastore, protocol, auth or tenancy model, public contract shape, cloud
  service, build or deploy approach, or deviates from an existing ADR or MUST rule; also when the
  human asks "why do we do X this way" and no ADR answers it.
---

# ADR writer

An ADR records one decision, the forces behind it and how it is enforced, so future sessions do
not relitigate it or silently break it. `docs/adr/**` is an *ask* path: show the draft to the human
and get approval before writing the file.

## Is it ADR-worthy?

Write one when the decision is **expensive to reverse** or **constrains future work**:

- choosing or replacing a language, framework, datastore, queue, cloud service or major library;
- a public contract shape (API style, versioning, event schema, error format);
- identity, authorization, tenancy, encryption, secrets or data-residency model;
- component boundaries, dependency direction, sync vs. async integration;
- a deliberate deviation from a MUST rule or from an accepted ADR;
- a visual direction for UI surfaces (see `frontend-craft`).

Not ADR-worthy: naming, refactors that keep behavior, choices already covered by an accepted ADR.

## Steps

1. Search `docs/adr/` for related decisions. If one exists and the new decision changes it, you
   are **superseding** it (step 5).
2. Gather the forces: requirements, constraints (team, budget, compliance, latency, scale), the
   options seriously considered and the evidence for each. Ask the human for missing business
   constraints instead of inventing them.
3. Create the file: `node harness/bin/harness.mjs new adr "<decision title>"`
   (`docs/adr/NNNN-<slug>.md`; numbers are sequential and never reused).
4. Fill the sections:

```markdown
# ADR-NNNN · <Decision, as a short imperative or noun phrase>

- **Status:** Proposed | Accepted | Superseded by ADR-MMMM | Deprecated
- **Date:** YYYY-MM-DD
- **Deciders:** <names or roles>
- **References:** <standards, issues, prior ADRs — real sources only>

## Context
The problem and the forces: requirements, constraints, what happens if we do nothing. 3–8 lines.

## Decision
One decision in active voice: what the system does and what is forbidden, stated so it can be checked.

## Alternatives considered
- **Option A** — the strongest reason it was rejected.
- **Option B** — …

## Consequences
- **Positive:** …
- **Costs / risks accepted:** …
- **Follow-ups:** plan steps, migrations, deprecations.

## Verification
Rules (IDs), guards and tests that enforce the decision; what review checks.
```

5. **Superseding:** never rewrite an accepted ADR's Context, Decision or Consequences (DOC-02).
   Write a new ADR with `Supersedes ADR-NNNN` under References, and edit the old one only to set
   `Status: Superseded by ADR-MMMM`. Review rules whose `origin:` is the old ADR.
6. **Make it enforceable.** A decision nobody checks erodes. For each constraint in the Decision,
   add or reference a rule (`node harness/bin/harness.mjs new rule <PREFIX>` with `origin: ADR-NNNN`),
   a guard (skill `harness-evolve`), a test, or a `layers` / `dependsOn` entry in
   `harness/config.json`. List them under Verification.
7. If the decision changes structure, update `docs/ARCHITECTURE.md` in the same change (DOC-03).

## Quality bar

- About one page. Detail (benchmarks, diagrams, spike results) goes in linked documents.
- Alternatives are real options with honest trade-offs, not straw men.
- No invented standards, section numbers, benchmarks or quotes; cite only what you verified.
- Status starts as **Proposed**; the human accepts it.
