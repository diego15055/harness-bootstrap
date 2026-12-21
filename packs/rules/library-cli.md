# Libraries and command-line tools

Rules for reusable packages and command-line tools. `LIB-*` rules activate for `library` components (API stability, versioning, dependencies, publishing); `CLI-*` rules activate for `cli` components (I/O contracts, non-interactive safety, privacy).

## Libraries

### LIB-01 · MUST · Versions follow Semantic Versioning, enforced by an API diff in CI
- scope: @library
- verify: ci:api-diff, review
- refs: Semantic Versioning 2.0.0
- tier: mvp
- when: archetype:library
- tags: library, semver

Breaking changes to the public API or documented behavior bump major; additions bump minor; fixes bump patch. CI compares the public API with the last release (API Extractor, `cargo-semver-checks`, japicmp or revapi, `gorelease`/apidiff, griffe, PublicApiAnalyzers) and fails when the version bump is too small for the change. While in 0.x, document the project's own compatibility policy in the README. Exception: none.

### LIB-02 · MUST · The public API surface is explicit and minimal
- scope: @library
- verify: ci:api-diff, review
- refs: Semantic Versioning 2.0.0
- tier: commercial
- when: archetype:library
- tags: library, api-surface

Declare exactly what is public: the `exports` map in `package.json`, `__all__` plus underscore-prefixed private modules in Python, `pub(crate)` in Rust, `internal/` packages in Go, `internal` in Kotlin and C#, module exports in Java. Deep imports into internals are unsupported and blocked by the exports map. Every public symbol is typed and documented; anything users do not need stays private. A committed API report makes surface changes visible in review. Exception: none.

### LIB-03 · MUST · Every release has a human-readable changelog entry
- scope: @library, @docs
- verify: ci:changelog, review
- refs: Keep a Changelog 1.1.0; Conventional Commits 1.0.0
- tier: commercial
- when: archetype:library
- tags: library, changelog, release

Each PR that changes behavior adds a changelog entry or changeset (Changesets, towncrier, release-please, git-cliff) under Added, Changed, Deprecated, Removed, Fixed or Security. Breaking changes include a migration note with before/after code. Release notes are generated from these entries, not from raw commit logs. Exception: internal refactors and CI-only changes, labeled to skip the changelog check.

### LIB-04 · MUST · Public APIs are deprecated before they are removed
- scope: @library
- verify: ci:api-diff, review
- refs: Semantic Versioning 2.0.0; PEP 387
- tier: commercial
- when: archetype:library
- tags: library, deprecation

Before removing or changing a public API, mark it deprecated in a minor release with the replacement and the planned removal version (`@deprecated` in JSDoc/TSDoc, `warnings.warn(..., DeprecationWarning)` or the `deprecated` decorator, `#[deprecated]`, a `Deprecated:` doc comment in Go, `@Deprecated(forRemoval = true)`). Keep it working for at least one minor release — longer for widely used APIs — and remove it only in the next major, with a migration note. Exception: security fixes that require immediate removal, announced in an advisory.

### LIB-05 · MUST · Importing the library has no side effects
- scope: @library
- verify: test:**/*test*, review
- tier: commercial
- when: archetype:library
- tags: library, side-effects, tree-shaking

Importing a module performs no network or file I/O, reads no environment or configuration, starts no threads or timers, configures no global logging, patches no globals or prototypes, and registers no process handlers. Initialization happens in explicit functions or constructors. Declare `"sideEffects": false` (listing exceptions such as CSS) so bundlers can tree-shake, and ship ESM with type declarations for JavaScript. A test imports every entry point in a clean process and asserts nothing observable happened. Exception: polyfill packages whose documented purpose is the side effect.

### LIB-06 · MUST · Dependencies are minimal, ranged and correctly classified
- scope: @library, @deps
- verify: ci:matrix, review
- tier: commercial
- when: archetype:library
- tags: library, dependencies

The published manifest declares compatible version ranges (`^2.3.0`, `>=2.3,<3`), not exact pins, so consumers can deduplicate; the committed lockfile is the pin for this repository's CI and development (this refines generic pinning rules for library manifests). Frameworks and singletons provided by the host (React, Vue, Angular, plugin hosts) are peer dependencies with the widest tested range. Every runtime dependency is justified; tooling stays in dev dependencies. CI also resolves the lowest supported versions (`--resolution lowest-direct`, `-Z minimal-versions`). Exception: none.

### LIB-07 · MUST · The supported runtime matrix is declared and tested
- scope: @library, @ci
- verify: ci:matrix, review
- tier: commercial
- when: archetype:library
- tags: library, compatibility

Declare supported runtimes and platforms (`engines`, `requires-python`, `rust-version`, the `go` directive, target frameworks, operating systems and architectures) and test the matrix in CI — at least the oldest and newest supported version of each. Dropping a supported runtime version is a breaking change unless that runtime is end-of-life and the published policy says so. Exception: none.

### LIB-08 · SHOULD · Packages are published only from CI, with provenance
- scope: @library, @ci
- verify: ci:provenance, review
- refs: SLSA v1.0
- tier: critical
- when: archetype:library
- tags: library, publishing, supply-chain

Publish only from a CI workflow triggered by a protected tag, using OIDC trusted publishing (npm, PyPI, crates.io, RubyGems) instead of stored tokens, with provenance attestations (`npm publish --provenance`, PyPI attestations, Sigstore). Maintainer accounts use phishing-resistant MFA. Check the package contents before publishing (`npm pack --dry-run`, `twine check`) to exclude tests, fixtures, secrets and unintended source maps. Exception: none.

## Command-line tools

### CLI-01 · MUST · Exit codes are meaningful and documented
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev)
- tier: mvp
- when: archetype:cli
- tags: cli, exit-codes

Exit `0` only on success; any failure — partial failure, validation error, caught exception — exits non-zero. Use distinct, documented codes for failure classes (e.g., `1` general error, `2` usage error, a dedicated code for "changes detected" or "not found"; `sysexits.h` values if adopted). Never print an error and exit `0`. Tests assert exit codes for success, usage errors and runtime failures. Exception: none.

### CLI-02 · MUST · stdout carries data; stderr carries diagnostics
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev); NO_COLOR (no-color.org)
- tier: mvp
- when: archetype:cli
- tags: cli, streams, output

Primary output (results, IDs, generated content) goes to stdout so it can be piped; logs, progress, warnings, prompts and errors go to stderr. When stdout is not a TTY, emit no colors, spinners or progress bars; honor `NO_COLOR` and `--no-color`. No decorative banners on stdout. Exception: none.

### CLI-03 · MUST · Data-producing commands offer stable machine-readable output
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev)
- tier: commercial
- when: archetype:cli
- tags: cli, json, automation

Every command that outputs data supports `--json` (or `--output json`) with a documented, versioned schema: fields are added in minor versions and never renamed or removed without a major. Human-formatted output may change freely; scripts are told to use JSON. In JSON mode, errors are emitted as structured objects on stderr with a non-zero exit code. Exception: commands that produce no data.

### CLI-04 · MUST · The tool never prompts when it is not interactive
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev)
- tier: commercial
- when: archetype:cli
- tags: cli, non-interactive, ci

Prompt only when stdin is a TTY and `CI` is not set; every prompt has a flag equivalent (`--yes`, `--no-input`, explicit value flags). In non-interactive mode, missing required input fails fast with a usage error that names the flag to pass. Never block waiting on stdin in CI or pipelines. Exception: none.

### CLI-05 · MUST · Destructive operations support dry-run and require explicit confirmation
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev)
- tier: commercial
- when: archetype:cli
- tags: cli, destructive, dry-run

Commands that delete, overwrite, migrate or deploy support `--dry-run`, which prints exactly what would change without changing it, and require interactive confirmation or `--force`/`--yes` when non-interactive. Severe operations (deleting a project, wiping data) require typing the resource name or passing `--confirm=<name>`. Defaults always choose the safe option. Exception: none.

### CLI-06 · SHOULD · Commands are idempotent and safe to retry
- scope: @cli
- verify: test:**/*test*, review
- tier: critical
- when: archetype:cli
- tags: cli, idempotency

Re-running a command with the same input converges to the same state without errors or duplicates: create-or-update semantics, "already exists" treated as success when the state matches, resumable operations after interruption, and atomic file writes (write to a temporary file, then rename). Report what changed versus what was already in place. Exception: commands whose documented purpose is to append.

### CLI-07 · MUST · No telemetry without explicit opt-in
- scope: @cli
- verify: test:**/*test*, review
- refs: Command Line Interface Guidelines (clig.dev)
- tier: commercial
- when: archetype:cli
- tags: cli, telemetry, privacy

Send no usage analytics or crash reports until the user opts in (first-run prompt when interactive, config setting or environment variable). Honor `DO_NOT_TRACK=1` and a tool-specific off switch, and document exactly what is collected — never arguments, paths, file contents or identifiers. Non-interactive and CI runs stay off by default. Version checks, if any, send no identifiers and can be disabled. Exception: none.

### CLI-08 · MUST · Secrets are never echoed or accepted as flag values
- scope: @cli
- verify: guard:secrets, test:**/*test*, review
- refs: CWE-214; CWE-532
- tier: commercial
- when: archetype:cli
- tags: cli, secrets

Accept secrets through environment variables, files (`--token-file`), stdin (`--password-stdin`) or the OS credential store — never as flag values, which leak into shell history and process listings. Mask secrets in all output, logs, `--verbose` and debug dumps, and keep them out of error messages and crash reports. Store credentials with `0600` permissions or in the system keychain. Exception: none.
