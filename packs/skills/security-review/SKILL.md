---
name: security-review
description: >-
  Security review of a change or area before it is reported done. Use when a diff touches a trust
  boundary: request parsing or validation, authentication, authorization, tenancy, sessions, SQL or
  other queries, file paths and uploads, deserialization, outbound HTTP, redirects, HTML rendering,
  cryptography, secrets, logging of sensitive data, CI/CD, infrastructure, dependencies or LLM
  prompts and tools. Also use when the human asks for a security review or threat model.
---

# Security review

Goal: find exploitable problems in **this change** before it merges, with evidence, and leave a
deterministic check behind for anything that could recur. `H` means `node harness/bin/harness.mjs`.

## 1. Scope

1. List changed files: `git diff --name-only` (plus `--staged`, or `<base>...HEAD`).
2. `H rules-for <files>` and read every `SEC-*`, `AI-*`, `PRIV-*`, `CI-*`, `IAC-*` rule returned.
3. `H guard --changed` (or `H guard <files>`): every new finding is in scope. Do not re-review
   what a guard already proves; review what guards cannot see.
4. Identify the **entry points** (handlers, consumers, CLI args, webhooks, scheduled jobs, LLM tool
   calls) and the **assets** (credentials, personal data, money, tenant data, admin actions).

## 2. Threat model the change (STRIDE, briefly)

For each trust boundary the change crosses, ask one question per letter and note only real risks:

| Threat | Question |
| :--- | :--- |
| **S**poofing | Who is the caller, and how is that proven on *this* path? |
| **T**ampering | Can input, IDs, prices, roles or state be modified by the caller or in transit? |
| **R**epudiation | Would we know who did it? Is the security-relevant action audit-logged? |
| **I**nformation disclosure | Can the response, error, log, cache or timing leak data across users or tenants? |
| **D**enial of service | Unbounded input, pagination, regex, recursion, fan-out, retries? |
| **E**levation of privilege | Can a lower role or another tenant reach this action or object? |

## 3. Checklist (only the items the change touches)

**Access control** — deny by default; authorization checked server-side on every object access
(not just the route); tenant and owner taken from the authenticated context, never from the
body, query or headers; no IDOR via sequential or guessable IDs; admin and support paths audited.

**Input and output** — validate at the boundary with an allowlist schema (type, length, range,
format); parameterized queries only — no string-built SQL, NoSQL, LDAP, shell or template
expressions; output encoded for its context (HTML, attribute, URL, JS, CSV formula); file paths
canonicalized and confined to a base directory; uploads checked by content type and size and
stored outside the web root; no unsafe deserialization of untrusted data (pickle, Java/.NET
binary, YAML full loaders).

**Outbound and redirects** — SSRF: outbound URLs from user input go through an allowlist of hosts
and schemes, block private, loopback and metadata ranges after DNS resolution, no redirects
followed blindly; open redirects use relative paths or an allowlist.

**Authentication and sessions** — vetted library or identity provider; no custom crypto or
password hashing (argon2id, scrypt or bcrypt only); tokens validated for signature, algorithm,
issuer, audience and expiry; cookies `Secure`, `HttpOnly`, `SameSite`; CSRF protection for
cookie-authenticated state changes; rate limits and lockout on credential endpoints.

**Secrets and crypto** — no secrets in code, config, logs, URLs, error messages or client
bundles; secrets from the platform's secret store; TLS verification never disabled; modern
algorithms only (AES-GCM, ChaCha20-Poly1305, SHA-256+, Ed25519/ECDSA P-256+); randomness for
security from a CSPRNG.

**Errors and logging** — errors to clients are generic with a correlation ID; stack traces and
internal identifiers stay in logs; logs never contain secrets, tokens, passwords or unnecessary
personal data; security events (login, permission change, export, admin action) are logged.

**Web** — CSP without `unsafe-inline`/`unsafe-eval` for scripts; CORS allowlist, never `*` with
credentials; security headers (HSTS, `X-Content-Type-Options`, frame-ancestors); no raw HTML
injection of untrusted content.

**Supply chain and pipeline** — new dependencies are maintained, licensed compatibly and pinned
with a lockfile; CI uses least-privilege tokens, actions pinned to a commit SHA, no untrusted
input interpolated into shell steps; infrastructure not publicly exposed by default and encrypted.

**LLM features** — prompts never carry secrets; model output is untrusted input (validate before
executing, rendering or querying); tools exposed to the model are least-privilege and
authorization-checked as the end user; retrieval is filtered by the user's permissions;
indirect prompt injection from documents, web pages and tool results is assumed.

## 4. Verify findings

- Reproduce each finding with a test or a concrete request where feasible (an authorization test
  for another tenant, an injection payload, an oversized input). A finding without a plausible
  exploit path is a *hardening note*, not a vulnerability.
- Fix in this change when in scope; otherwise report it with severity and do not silently expand
  the scope (CORE-01). Never weaken a guard or test to make a finding disappear (CORE-04).

## 5. Report

For each finding:

```
[severity: critical|high|medium|low] <title>
where: <file:line or endpoint>
why exploitable: <attacker, precondition, impact — one or two lines>
evidence: <test, request, or code path>
fix: <concrete change>   ·   prevent recurrence: <guard / test / rule to add>
refs: <CWE / OWASP ASVS / OWASP Top 10 item — only real identifiers>
```

End with: checks run (guards, tests) and their results, residual risks, and items that need a
human decision. If nothing was found, say which boundaries and checklist sections were reviewed.

Recurring classes go to the `harness-evolve` skill: a guard if a pattern detects it, a negative test
if behavior does.
