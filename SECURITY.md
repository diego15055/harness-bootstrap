# Security policy

harness-bootstrap runs inside developers' repositories and inside AI agents' tool hooks, so we treat
bypasses of its controls as security issues.

## Reporting a vulnerability

Please report privately through the repository's **private vulnerability reporting** (GitHub
Security Advisories) rather than a public issue. Include the version (`engine/VERSION`), the agent
and operating system, a minimal reproduction, and the impact you observed. We aim to acknowledge
reports within 5 business days and to agree on a disclosure date with you.

## In scope

- **Policy bypass:** a command or file path that should be denied or asked (per
  `harness/policy/*.json` defaults) but is allowed — e.g. through quoting, wrappers, symlinks,
  encodings or agent-specific payload shapes.
- **Hook failure modes:** a crash, timeout or malformed payload that makes a hook fail open.
- **Guard false negatives** for the patterns a guard claims to detect (secrets, injection, CI
  script injection…), especially when trivially evadable.
- **Integrity:** ways for an agent to alter the engine, policy, guards, baseline or CI gate without a
  human noticing; baseline growth that CI does not reject.
- **Policy bypass:** a command line, search or tool call that reads or writes a protected path, or
  runs a denied command, while the policy allows it: through quoting, expansions, globs, `cd`,
  global options, wrappers, inline code, search filters or agent-specific payload shapes.
- **Supply chain:** anything that would make the engine fetch or execute remote code. It must never
  do either. Also: a changed or unapproved third-party skill that `harness check` accepts or `sync`
  copies to an agent; a page that makes `harness look` reach a host other than this machine.

## Out of scope

- The harness is a set of guardrails, not a sandbox. An agent with unrestricted shell access and a
  determined adversarial prompt can do anything the user's account can; run untrusted agents in an
  isolated environment. Reports that only restate this are out of scope.
- The command policy judges what a command line would do, not what the programs it starts do
  afterwards. Out of scope: code in script files or project scripts the command runs (`bash x.sh`,
  `npm run x`, `make`), paths an inline program builds from non-literal data (encoded, computed or
  fetched strings), files a program finds on its own (a tool that loads `.env` from its working
  directory), and commands run in containers or on other hosts. Protected files named on the line
  are in scope even for programs the policy does not model: those are asked. In scope: any spelling of a command line, path or option that makes the
  policy misjudge what the line itself names, as listed above.
- PowerShell and cmd syntax beyond common cmdlets, aliases and builtins is modeled on a best-effort
  basis. Reports are welcome, as normal issues unless they show an everyday command being misjudged.
- Findings in third-party agents themselves (report those to their vendors).
- Missing rules for a technology the packs do not claim to cover (open a normal issue).

## Design commitments

- Zero runtime dependencies, no network access, no telemetry.
- `harness look` starts a browser that is already installed, with a throwaway profile, and only for
  loopback addresses. The browser is told to resolve no other host and is driven over a pipe, not a port.
  Some containers forbid the browser's own sandbox; there it starts without it, still for local pages only.
  `--steps <file>` runs a script from the project, like `npm test` does.
- Third-party skills are never fetched by the engine. The user approves each one, the public `skills` CLI
  installs it at a fixed commit, and `harness check` compares its content with what was approved.
- Pre-tool hooks fail closed: if the engine cannot decide, the action is denied with an explanation
  (default at `commercial` and `critical` tiers; `hooks.failClosed` in `harness/config.json`).
- CI runs the same engine as the hooks and is the gate that cannot be skipped locally.
