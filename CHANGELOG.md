# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The version of the engine copied into
projects is `engine/VERSION`; `scaffold --upgrade` reads this file to tell users what changed.

## [Unreleased]

### Added

- CI for this repository: tests and guard fixtures on Linux (Node.js 18 to 26), macOS and
  Windows. `.gitattributes` keeps LF line endings on every platform.

### Fixed

- `detect.mjs` and `scaffold.mjs` printed nothing and exited 0 when the skill was reached through a
  symlink; `detect.mjs` also did so when its path had spaces or non-ASCII characters, and on Windows.
- A copy of this skill inside the project (`.agents/skills/harness-bootstrap/` or the same folder under
  `.claude`, `.cline`, `.cursor`, `.gemini`, `.github` or `.kiro`) is no longer treated as project
  code: detection does not list it as a component or count it as agent configuration, and guards do
  not scan it. The command policy still sees every file.
- The command policy crashed, blocking the call, on a bracket class with a reversed range: a
  Markdown link in an inline Python string, or a route folder such as `app/[user-id]/`. Such a
  class now counts as any character where a match widens what is judged, and as nothing in a search
  exclusion. A glob written in the policy files with such a range is still reported as an error.
- `dependency-add` asked about `npm install 2>&1` and `npm install > log.txt`: a redirect was taken
  for a package name (also `pnpm`, `bun`, `pip` and `go`).
- `detect.mjs --format plan` wrote `"mode": "brownfield"` for a folder with no code, a plan that
  `scaffold.mjs` rejected. It now writes `greenfield`.

### Security

- **Windows: the command policy did not protect the project.** It built POSIX paths, so `D:\repo\.env`
  was judged as a path outside the project: `cat .env` was allowed and writes to the engine were at
  most asked. File tools and guards were not affected. Paths now follow the platform
  (`engine/lib/paths.mjs`), and on Windows the policy also reads:
  - every spelling of a path: `C:\x`, `C:/x`, `/c/x`, `/cygdrive/c/x`, `/mnt/c/x`, `\\?\C:\x`,
    `\\localhost\C$\x`, any letter case, `.env.` or `.env::$DATA`, and `..` walked over Git Bash's
    own root (`/usr/../c/x`, or `../c/x` after `cd /usr`);
  - each line both as a POSIX shell and as cmd/PowerShell would, keeping the stricter answer;
  - `git.exe` and other extensions, `cmd /c`, `start`, `/s /q` switches, `robocopy`, `xcopy`,
    `findstr`, `for /f`, `%VAR%` and `$env:VAR`.

  **Windows users of 1.0.0 should run `scaffold --upgrade`.**
- PowerShell, on every platform: `Select-String KEY file`, `-Command` followed by several words or a
  `{ block }`, `powershell "…"`, `Invoke-Expression`, and `Get-ChildItem | Select-String` or
  `ForEach-Object` are judged by the files they reach. So is code run by the `py` launcher.
- **Command policy judges effects, not spelling.** A new shell model (`engine/lib/shell.mjs`) and
  effect table (`engine/lib/effects.mjs`) replace the tokenizer. Fixes policy bypasses found in
  review:
  - relative paths after `cd`/`pushd`/`env -C`/`git -C` were judged from the starting directory;
  - `>|`, `<>`, `>&file` redirections, globs (`cat .e*`), braces, `$(…)`/backticks and variables
    were not resolved;
  - global options hid the subcommand from rules (`git -C . push --force`,
    `git -C . commit --no-verify`, `kubectl -n x delete`, `terraform -chdir=x destroy`);
  - inline interpreter code could write protected paths unless it used one of a few API names;
  - search tools ignored their filter (`Grep` with `glob: ".env*"` read the file).
  Also covered: computed command names (`cat${IFS}.env`, `$X`), `$'\x63at'`, aliases, `eval`,
  heredocs fed to shells and interpreters, `find -exec`, `xargs` (scoped by what the pipe feeds
  it), recursive operations on directories that hold protected files (`rm -rf harness`,
  `grep -r .`, `tar c .`, `cp -r`), copy/move/link destinations, `curl -F @file`/`-T`, `dd if=`,
  `git show REV:path`, `git apply` patches, PowerShell cmdlets and `-EncodedCommand`. Paths known
  only at run time are asked when they may reach a protected file.
- `git-hooks-path` matches `core.hooksPath` in any letter case and through `GIT_CONFIG_*`;
  `git-no-verify` matches `--no-verify` on any git subcommand; `git-force-push` covers `-uf`,
  `--mirror` and `+refspec`; `chmod-world` covers numeric and symbolic world-writable modes.
  New ask rule `git-alias`.
- Search tools: the root, the filter and the files the search reaches are judged, in every agent
  dialect; read tools given globs are judged by every match.
- Second review, fixed:
  - `$"…"` strings were read as a literal `$` followed by the text;
  - wrapper options that read a file were ignored (`xargs -a`, `uv run --env-file`, `dotenv -e`,
    `node --env-file`);
  - expansions that add words were judged one argument per word, so `{cat,.env}`, `/bin/ca? .env`,
    `grep {KEY,.env}` and `X="KEY .env"; grep $X` read the file; the command is now judged as the
    argument list the shell builds;
  - arguments after inline code (`python3 -c '…sys.argv[1]…' .env`) were not judged; `sh -c`
    arguments now bind `$0`, `$1`… (`set --` too), and `${X:-word}` resolves to either value;
  - recursive operations skipped dependency and build directories and stopped silently at 20,000
    entries; they now walk everything but `.git` (checked by name) and ask above 200,000 entries;
  - read globs outside the working directory (`~/.ssh/id*`) were matched against the project only.
- Third review, fixed:
  - values attached to a wrapper's short option (`xargs -a.env`, `dotenv -e.env`, `env -Cdir`)
    and flag clusters (`sudo -iu root`) were not seen;
  - `shift N` moved positional parameters by one; any later argument may now fill any slot;
  - possible values of a variable were capped at eight, dropping the oldest; past sixteen the
    value is unknown (asked) instead;
  - globs, brace products and alternatives beyond their limits were cut silently; they are now
    judged as paths known only at run time, or asked.
- Fourth review, fixed: an unmodeled program given a variable whose value is unknown is asked (command
  output such as `kill $(lsof -t …)` is still not followed); a flag cluster whose last letter takes
  the next word (`sudo -Xu x cmd`) is also judged as if that word were the command.
- Fifth review, fixed: those extra readings could multiply (a chain of `nice -Xn` took seconds per
  link pair). Each simple command is now held to the nesting depth, and a command line to 1,000
  judged segments; beyond either it is asked.
- **Commands that reach a program indirectly are judged.** `echo 'git push --force' | sh` was allowed:
  the policy read `echo` and `sh`, not the text between them. These are now judged as the commands
  they become:
  - text piped or redirected into a shell or an interpreter (`echo`, `printf`, `cat <<EOF`, a file;
    `|`, `<<<`, `<(…)`, `>(…)`, `exec <`), also through groups, loops and functions of the line;
  - `trap`, `crontab -`, `at`, `parallel` and `xargs sh -c`;
  - variables that hold a command: `GIT_EDITOR`, `PAGER`, `LESSOPEN`, `GIT_SSH_COMMAND`, `GIT_CONFIG_*`;
  - git settings and options that run one: `-c core.pager=…`, `config core.editor …`, `rebase -x`,
    `bisect run`, `submodule foreach`, `difftool -x`, `grep -O`, `--upload-pack`, `ext::` addresses;
  - options of other programs: `tar --checkpoint-action`, `rsync -e`, `ssh -o ProxyCommand`,
    `vim -c '!…'`, `npx -c`, `tmux`, `gh alias set`;
  - process calls written out in inline code: `os.system("…")`, `spawn("git", ["push"])`, `` `…` ``;
  - the arguments of a program the policy does not model (`rtk git push`, `strace sh -c …`).

  What `echo`, `printf` and a heredoc write is worked out as bash, zsh and dash do, and checked against
  them in the tests; where they differ, both readings are judged. Text that cannot be known
  (`base64 -d | sh`, `echo "ls $(node gen.mjs)" | sh`) is asked. A git alias given
  with `-c alias.x=…` is judged by what it runs, so one that skips hooks is now denied, not asked.
- Nested expansions (`${X:-${X:-…}}`) were read twice per level: about 20 levels hung the policy, and
  thousands made it fail, which the `mvp` tier lets through. Each level is now read once, and a command
  nested too deeply to check is denied.
- A variable is followed however it is set: `X+=…`, `X=(…)`, `printf -v X`, `${X:=…}`, `export "$K=…"`,
  `env X=…` and `getopts`, besides `X=…` and `read`. `X=.e; X+=nv; cat $X` read `.env`. This also holds
  for variables that contain a command (`GIT_EDITOR`). A value that only the run decides is asked: one
  built in a loop or a function, a name held in another variable, `declare -n`, and the subcommand in
  `git $X`.
- Heredocs: a line that ends in a backslash takes the next one in, so a delimiter after it is text. The
  policy ended the block there, and a command after the real end could be read as text and allowed.
  Quotes inside `$(…)` in a heredoc hid the file too (`$(cat ".env")`).
- Programs the policy does not model are asked when given a read- or write-denied file
  (`mytool .env`, `node x.js .env`, `docker run --env-file .env`).
- `git diff`, `log`, `blame`, `grep`, `add`, `stash` and `hash-object` read the paths they are given
  (`git add -f .env` is denied). `git-no-verify` and `git-force-push` match the abbreviations git
  accepts (`--no-veri`, `--mirr`).
- `scaffold --upgrade` refreshes default command rules the project never edited and adds new
  ones; edited rules are kept and listed.
- A file whose name holds brackets as written (`app/[slug]/.env`) was read as a glob only: the
  read tools and inline code could reach it. The name itself is now judged too.
- The command policy did not read POSIX classes: `cat .en[[:alpha:]]` was allowed, though the shell
  expands it to `.env`. A bracket expression that tools would read differently (`[!]`, `[=e=]`, a
  class left open) now counts as any characters, and an exclusion such as `--exclude='[!]env'` no
  longer takes `.env` out of what is judged. A quoted `!` inside a class (`.en['!'v]`) and a
  backslash in a `--include` or `--exclude` glob no longer hide the file either. The gaps that remain
  are listed in `references/agent-adapters.md`.
- `dependency-add` let a package through when an option came first (`npm install -D left-pad`,
  `pip install -r requirements.txt requests`), and did not know `pnpm i`, `bun i`, `yarn global add`
  or npm's other spellings of `install`. It no longer asks about `pip install -q -r requirements.txt`.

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
