# Contributing

Thank you for improving harness-bootstrap. The project has one hard constraint: **the engine has zero
runtime dependencies** (Node.js ≥ 18 standard library only), because it is copied into other people's
repositories and runs inside their agent hooks.

## Setup

```bash
node --version   # 18 or newer
npm test         # unit + end-to-end suites (no install step: there are no dependencies)
npm run eval     # every core guard against its fixtures
```

CI (`.github/workflows/ci.yml`) runs both commands on Linux with every supported Node.js line and on
macOS. The `ci` job must pass. Windows also runs, but does not block yet. To check policy changes
against Windows paths from any system, `tests/windows.test.mjs` reruns the policy suites under a simulated
Windows (`tests/win32-sim.mjs`, Node.js 22.15 or newer).

End-to-end tests scaffold throwaway repositories in the OS temp directory; they never touch this one.

## Quality bar for every change

- Tests pass (`npm test`) and fixtures pass (`npm run eval`).
- Behaviour visible to users is documented: `SKILL.md`, `references/harness-spec.md`, or the
  relevant reference, plus an entry under "Unreleased" in `CHANGELOG.md`.
- No invented facts. Standards are cited by their real names and section numbers; if you are not
  sure a section exists, cite the document without the section.
- Text is English, concise, and written for an agent that will act on it literally.

## Adding or changing a rule

Rules live in `packs/rules/<pack>.md`. Format: `references/harness-spec.md` §3.

- One invariant per rule; body ≤ 120 words: the invariant, how to comply, the allowed exception.
- `verify:` must name something that can actually catch a violation. Prefer `guard:` or `test:`;
  `review` alone is acceptable only when no deterministic check is feasible.
- `scope:` as narrow as the invariant allows (aliases over raw globs). Broad `@all` rules cost
  context in every session.
- `tier:` is the lowest tier where the rule pays for itself; `when:` keeps it out of projects it does
  not fit.
- IDs are permanent. Never renumber a released rule: projects reference IDs in code, ADRs and
  suppressions. Retire a rule by deleting it and noting the ID in the changelog.
- Run the rules tests (`node --test tests/rules.test.mjs`): they parse and validate every pack.

## Adding a guard

1. `engine/guards/core/<id>.mjs` exporting `{ id, title, rules, severity, include, exclude, fix, scan }`
   (or `scanProject`). Every finding must say what to do (`fix`).
2. Fixtures in `engine/evals/core/<id>/cases.json`: at least one case that must fire and one
   look-alike that must not. Use `parts` for secret-shaped samples so no literal token is committed.
3. Cite the guard from the rules it verifies (`verify: guard:<id>`), then add its tier/when entry to
   `packs/guards.json`.
4. Keep it fast: guards run after every agent edit. Regex and line structure, no parsing of whole
   programs, no network, no child processes.
5. Precision over recall: a noisy guard gets disabled, and then it protects nothing.

## Adding an agent

See `references/agent-adapters.md` ("Adding a new agent"): a registry entry in
`engine/lib/agents.mjs`, payload and response dialects in `engine/lib/hooks.mjs` if it has hooks, and
cases in `tests/hooks.test.mjs`. Base every format on the agent's current official documentation and
link it in the pull request.

## Pull requests

- One concern per pull request; describe the user-visible effect and how you verified it.
- Do not commit generated adapter files, scratch plans or secrets.

By contributing you agree that your contributions are licensed under the Apache License 2.0.
