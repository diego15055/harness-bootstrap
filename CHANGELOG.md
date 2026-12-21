# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The version of the engine copied into
projects is `engine/VERSION`; `scaffold --upgrade` reads this file to tell users what changed.

## [1.0.0] — 2026-12-20

First public release.

### Added

- **Skill workflow** (`SKILL.md`): greenfield, brownfield, legacy migration, upgrade and audit modes
  with approval gate G1 before any write and handoff gate G2.
- **Engine** (`engine/`, zero dependencies, Node.js ≥ 18): `status`, `rules-for` (ranked, budgeted,
  `--id`), `check`, `guard` (staged/changed/base, text/JSON/SARIF, ratchet baseline, inline
  suppression with mandatory reason), `eval`, `verify` (`--fast`, `--changed`, `--ci`), `sync`
  (`--check`), `hook`, `policy`, `doctor` (six maturity dimensions; asks commercial components to
  declare layers), `budget`, `new`, `install-hooks`.
- **27 core guards** with fixtures: secrets, env files, conflict markers, dangerous code, shell
  safety, test integrity, suppressions without a reason, TLS verification, CI hardening, component
  boundaries, layers, SQL injection, destructive SQL, tenant from input, dangerous HTML, CORS
  wildcard, CSP unsafe, dependency pinning, weak crypto, Docker hardening, debug artifacts, large
  files, IaC exposure, immutable migrations, PII logging, float money, naive time. Debug leftovers
  are recognized in JS/TS, Python, Go, Java, Kotlin, Rust, C#, Swift, Dart and Elixir (prints
  allowed in CLI components and entry points); suppressions cover ESLint, TypeScript, mypy/pyright,
  Ruff/flake8, pylint, Bandit/gosec, golangci-lint, RuboCop, PHPCS/PHPStan/Psalm, ShellCheck,
  hadolint, SwiftLint, Semgrep, Checkov, tfsec/Trivy, TFLint, KICS, clang-tidy, PMD, Sonar,
  `@SuppressWarnings`, Rust `#[allow]`, C# pragmas and coverage exclusions. `secrets` findings never
  carry the matched line.
- **12 rule packs, 329 rules**, selected by archetype, flags and tier: core, security, backend,
  domain invariants, frontend, mobile, infra, data/ML, AI/LLM, library/CLI, embedded, compliance.
- **8 project skills**: feature-workflow, session-handoff, adr-writer, harness-evolve,
  security-review, privacy-review, backend-craft, frontend-craft (templated from the UX interview).
- **Agent adapters for 16 agents** from one canonical source; hooks for Claude Code, Codex,
  Antigravity, Gemini CLI, Cursor, Copilot, Devin/Windsurf, Kiro and Factory Droid. Shell wrappers
  (`bash -lc`) are judged by their inner script; path decisions resolve symlinks; `ask` fails closed
  where an agent has no approval prompt.
- **`scripts/detect.mjs`**: read-only inventory (languages, workspaces, components and archetypes
  with confidence and evidence, IaC, CI, tests, quality tooling, security signals, agent configs,
  legacy harness, flags, maturity) and `--format plan` draft plans. Suggested layers describe the
  folders as they are (server: api, application, infrastructure, domain; UI: features, kit, tokens).
- **`scripts/scaffold.mjs`**: install from an approved plan, upgrade with pack provenance
  (`harness/.packs.json`), legacy migration to `harness/.legacy/<date>/`.
- **Templates**: project brief, architecture, progress log, roadmap, adoption ADR, GitHub Actions and
  GitLab CI jobs with SHA-pinned actions, pre-commit and pre-push hooks.
- **`schemas/plan.schema.json`** and `node:test` suites (unit and end-to-end).
