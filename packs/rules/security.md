# Security

Universal application-security rules: secrets, input and output handling, authentication, authorization, OAuth/OIDC, web and session hardening, cryptography, SSRF, resource limits, supply chain, security logging, and the operating limits of the coding agent itself. Always installed; each rule activates by its `tier` and `when`.

## Secrets

### SEC-SECRET-01 · MUST · Never commit secret material
- scope: @all
- verify: guard:secrets, guard:env-files, hook:pre-tool
- refs: OWASP ASVS 5.0 V13; CWE-798; CWE-540
- tier: mvp
- tags: secrets

No API key, password, token, private key, credentialed connection string or real `.env` file enters version control, fixtures, docs or test snapshots.
- Read secrets from the environment or a secret store at runtime; commit only `.env.example` with placeholders (`API_KEY=changeme`).
- Tests use generated fake values, never copies of real ones.
- Ask the user for a placeholder; never paste a real secret into code, commits or chat.
If a secret was ever committed, logged or shared: rotate it first, then purge history. Deleting the line is not remediation.

### SEC-SECRET-02 · MUST · Ship no secrets to clients
- scope: @ui
- verify: guard:secrets, review
- refs: OWASP ASVS 5.0 V13; CWE-798; CWE-200
- tier: commercial
- tags: secrets, frontend

Everything bundled into a browser, mobile or desktop app is public. Bundler-exposed variables (`NEXT_PUBLIC_*`, `VITE_*`, `EXPO_PUBLIC_*`, `REACT_APP_*`) hold only public identifiers: publishable keys, public OIDC client ids, feature flags.
- Calls that need a secret go through a backend or BFF that holds it.
- Production source maps are not publicly served when they embed configuration.
Exception: keys designed to be public (payment publishable keys, referrer-restricted map keys) — document the restriction next to the variable.

### SEC-SECRET-03 · SHOULD · Load secrets from a managed store with short-lived credentials
- scope: @server, @iac, @ci
- verify: guard:iac-exposure, guard:docker-hardening, review
- refs: OWASP ASVS 5.0 V13; OWASP Secrets Management Cheat Sheet; CWE-798
- tier: critical
- tags: secrets

Runtime secrets come from a secret manager (Vault, AWS/GCP/Azure secret managers, External Secrets for Kubernetes), never baked into images, IaC outputs or CI variables shared across environments.
- Prefer dynamically issued, short-lived credentials (workload identity, OIDC federation to the cloud) over static keys.
- Every remaining static secret has an owner, a rotation interval and a per-environment scope; production secrets are unreadable from non-production.
- Dockerfiles never carry secrets in `ENV`/`ARG`; use build-secret mounts.

## Input handling

### SEC-INPUT-01 · MUST · Validate untrusted input at the boundary with a schema
- scope: @server
- verify: test:**/*.validation.test.*, review
- refs: OWASP ASVS 5.0 V2; CWE-20; CWE-1321
- tier: mvp
- tags: input, validation

Every request body, query, header, path parameter, message payload, file metadata and webhook is parsed by a schema (Zod, Valibot, Pydantic, Bean Validation, go-playground/validator, JSON Schema) before reaching domain code.
- Allowlist types, lengths, ranges, formats and enums; reject unknown properties (`.strict()`, `extra="forbid"`, `additionalProperties: false`).
- Reject `__proto__`, `constructor` and `prototype` keys before merging objects.
- Validate on the server even when the client already did.
Domain code receives typed, validated values only.

### SEC-INPUT-02 · MUST · Keep data out of the code channel of every interpreter
- scope: @server, @data-pipeline, @cli
- verify: guard:sql-injection, guard:dangerous-code, test:**/*.security.test.*
- refs: OWASP ASVS 5.0 V1; OWASP Top 10:2025 A05 Injection; CWE-89; CWE-78; CWE-943
- tier: mvp
- tags: injection

Untrusted values are never concatenated or interpolated into SQL, NoSQL filters, LDAP, XPath, shell commands or template source.
- SQL: bound parameters (`$1`, `?`, `:name`) or a query builder; tagged templates only when the library parameterizes them.
- Dynamic identifiers (sort column, table) map through an allowlist, never raw.
- Processes: argv arrays — `execFile`/`spawn(cmd, args)`, `subprocess.run([...], shell=False)`, `exec.Command(name, args...)`; never `shell=True` or a command string.
- NoSQL: reject operator keys (`$where`, `$ne`, `$gt`) coming from input.

### SEC-INPUT-03 · MUST · Never turn untrusted data into code or live objects
- scope: @all
- verify: guard:dangerous-code, test:**/*.security.test.*
- refs: OWASP ASVS 5.0 V1; CWE-94; CWE-95; CWE-502; CWE-611
- tier: mvp
- tags: injection, deserialization

Forbidden on any data not authored by the team: `eval`, `new Function`, string `setTimeout`, `vm.runIn*`, Python `exec`/`eval`, `pickle`/`marshal`/`shelve` loads, `yaml.load` without `SafeLoader`, Java `ObjectInputStream`, .NET `BinaryFormatter`, PHP `unserialize`, Ruby `Marshal.load`.
- Exchange data formats (JSON, Protobuf) and parse them into schemas (SEC-INPUT-01).
- XML: disable DTDs and external entities (`defusedxml`, `disallow-doctype-decl`, `FEATURE_SECURE_PROCESSING`).
- Need dynamic behavior? Use a lookup table or a sandboxed expression parser.

### SEC-INPUT-04 · MUST · Confine file paths and validate uploads
- scope: @server
- verify: test:**/*.security.test.*, review
- refs: OWASP ASVS 5.0 V5; CWE-22; CWE-434; CWE-409
- tier: commercial
- tags: files, upload

The server chooses every storage path; user input never names a filesystem location.
- Resolve paths and reject anything outside the base directory (`path.resolve` + prefix check, `Path.resolve().is_relative_to(base)`, `filepath.IsLocal`), including archive extraction (zip slip).
- Uploads: size limit enforced while streaming, extension and magic-byte allowlist, random server-side name, stored outside the web root or in object storage, served with `Content-Disposition: attachment` and `nosniff`.
- Re-encode images; cap archive entry count and decompressed size.
- Malware-scan files that other users can download.

## Errors and output

### SEC-ERR-01 · MUST · Return safe errors; never leak internals
- scope: @server
- verify: test:**/*.errors.test.*, review
- refs: OWASP ASVS 5.0 V16; RFC 9457; CWE-209
- tier: commercial
- tags: errors

Clients never receive stack traces, SQL/ORM messages, file paths, library versions or raw upstream responses.
- One error-mapping layer at the edge turns typed domain errors into RFC 9457 `application/problem+json` (`type`, `title`, `status`, `detail`, `instance`) or the framework's equivalent, plus a correlation id.
- Unknown errors become a generic 500 problem; detail goes to logs only (SEC-LOG-01 applies).
- Production disables debug pages and verbose errors (`DEBUG=False`, `NODE_ENV=production`).
- Constraint violations map to 409/422, never 500.

### SEC-ERR-02 · MUST · Fail closed when a security decision errors
- scope: @server
- verify: test:**/*.authz.test.*, review
- refs: OWASP Top 10:2025 A10 Mishandling of Exceptional Conditions; CWE-636; CWE-755
- tier: commercial
- tags: errors, authz

When an authorization check, token validation, signature check, rate limiter or policy engine throws, times out or returns an unexpected value, the request is denied.
- No `catch { return true }`, no default-allow fallback, no "skip the check if the service is down".
- Flags that guard security controls default to the secure state when the flag service is unavailable.
- Test each control with a forced dependency failure.
Exception: availability-critical paths may degrade to read-only public data only, recorded in an ADR.

## Authentication

### SEC-AUTHN-01 · MUST · Hash passwords with a memory-hard algorithm
- scope: @server
- verify: guard:weak-crypto, test:**/*.auth.test.*
- refs: OWASP ASVS 5.0 V6; OWASP ASVS 5.0 V11; NIST SP 800-63B; OWASP Password Storage Cheat Sheet; CWE-916
- tier: mvp
- when: auth:session
- tags: authn, passwords

Stored passwords use argon2id (≥ 19 MiB memory, t=2, p=1), scrypt (N=2^17, r=8, p=1) or bcrypt (cost ≥ 10, input ≤ 72 bytes); PBKDF2-HMAC-SHA256 with ≥ 600 000 iterations only where FIPS requires it. Never MD5, SHA-*, unsalted or reversible encryption.
- Store the library's encoded hash (algorithm, params, salt); rehash on login when parameters increase.
- Accept long passphrases (≥ 64 chars) and all Unicode, block known-breached passwords; no composition or periodic-rotation rules.
Exception: authentication fully delegated to an external IdP stores no passwords.

### SEC-AUTHN-02 · MUST · Throttle credential checks and hide account existence
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: OWASP ASVS 5.0 V6; OWASP API Security Top 10 2023 API2; CWE-307; CWE-204; CWE-640
- tier: commercial
- when: flag:auth
- tags: authn, rate-limit

Every endpoint that verifies a credential (login, OTP/MFA, password reset, magic link, API-key exchange) limits attempts per account and per source, with exponential backoff or temporary lockout and `429` + `Retry-After`.
- Responses, status codes and timing are identical for "unknown user" and "wrong password"; reset and sign-up reply "if the account exists, we sent an email".
- Alert on credential stuffing (many accounts from one source, many sources on one account).
- Reset and verification tokens: CSPRNG ≥ 128 bits, single use, ≤ 1 h lifetime, stored hashed.
Exception: flows owned by an external IdP inherit its limits.

### SEC-AUTHN-03 · MUST · Require MFA for privileged access
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: OWASP ASVS 5.0 V6; NIST SP 800-63B; CWE-308
- tier: commercial
- when: flag:auth
- tags: authn, mfa

Admin, support and operator roles cannot act without a second factor; prefer phishing-resistant authenticators (WebAuthn/passkeys) over TOTP, and TOTP over SMS.
- With an external IdP, enforce MFA there and verify it in the token (`amr`/`acr` claims) before granting privileged scopes.
- Enrolling or removing a factor and using a recovery code require re-authentication and emit security events (SEC-LOG-02).
Exception: machine identities use workload credentials (mTLS, OIDC federation) instead of MFA.

### SEC-AUTHN-04 · SHOULD · Step up authentication for sensitive actions
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: OWASP ASVS 5.0 V6; OpenID Connect Core 1.0; NIST SP 800-63B
- tier: critical
- when: flag:auth
- tags: authn, step-up

Changing email, password or MFA, exporting data, adding payees, moving money, changing roles or deleting an account requires recent authentication (e.g. ≤ 5 min) with a phishing-resistant factor.
- OIDC: send `max_age`/`acr_values`, then verify `auth_time` and `acr` in the ID token server-side.
- Server sessions: re-prompt and record the step-up time in the session.
- Offer MFA to every user and enforce it for high-risk tenants or configurations.

## Authorization

### SEC-AUTHZ-01 · MUST · Deny by default; every operation declares its permission
- scope: @server
- verify: test:**/*.authz.test.*, review
- refs: OWASP ASVS 5.0 V8; OWASP Top 10:2025 A01 Broken Access Control; OWASP API Security Top 10 2023 API5; CWE-862; CWE-285
- tier: mvp
- when: flag:auth
- tags: authz

A route, RPC, GraphQL resolver, queue consumer or job handler without an explicit authorization rule is rejected — by a global guard/middleware that denies unannotated handlers, and by a test that enumerates registered routes and fails on any without a policy.
- Checks run server-side in one policy layer (`can(subject, action, resource)`), never only in UI code.
- Admin and internal functions check role or permission; hidden URLs are not a control.
Exception: explicitly public endpoints, marked `public` in code and listed in the test's allowlist.

### SEC-AUTHZ-02 · MUST · Authorize every object access against the caller
- scope: @server
- verify: test:**/*.authz.test.*, review
- refs: OWASP API Security Top 10 2023 API1; OWASP ASVS 5.0 V8; CWE-639
- tier: mvp
- when: flag:auth
- tags: authz, bola

Every read, update or delete by identifier verifies the caller may access that specific object. Scope the query (`WHERE id = $1 AND owner_id = $2`) instead of fetching by id and checking afterwards.
- Not-owned and not-found return the same status (usually 404) to prevent enumeration.
- Nested and bulk routes (`/orgs/:org/projects/:id`, batch ids) check every link in the chain.
- Each resource has a negative test: user B cannot read, modify or delete user A's object.
Random identifiers (UUIDv4/v7) are defense in depth, never the control.

### SEC-AUTHZ-03 · MUST · Bind writable and readable fields explicitly
- scope: @server
- verify: test:**/*.authz.test.*, review
- refs: OWASP API Security Top 10 2023 API3; OWASP ASVS 5.0 V8; CWE-915; CWE-213
- tier: commercial
- tags: authz, mass-assignment

Never pass a request body straight into a model or update call (`Model.create(req.body)`, `Model(**payload)`, `BeanUtils.copyProperties`).
- Input DTOs list writable fields per role; `role`, `tenant_id`, `owner_id`, `status`, `price`, `is_admin` are set by server logic only.
- Output DTOs list returned fields; never serialize entities directly (no password hashes, internal flags, other users' personal data).
- Field-level permissions (e.g. salary visible to HR only) live in the serializer and are tested.

### SEC-AUTHZ-04 · MUST · Take tenant identity only from the verified credential
- scope: @server
- verify: guard:tenant-from-input, test:**/*.authz.test.*
- refs: OWASP ASVS 5.0 V8; OWASP API Security Top 10 2023 API1; CWE-639
- tier: mvp
- when: flag:multiTenant
- tags: authz, tenant

`tenant_id`/`org_id` comes from the validated token or server session — never from body, query, header (`X-Tenant-Id`) or a client-set cookie.
- A tenant named in the path (`/orgs/:orgId`) is checked against the caller's memberships, never trusted.
- Propagate tenant context explicitly (request context → repository → `SET LOCAL app.tenant_id`) and filter every query by it; cache keys, object-storage prefixes, search indexes and queues are tenant-scoped.
- One cross-tenant negative test per resource.
Exception: platform-admin operations, separately authorized and audited.

## OAuth 2.0 and OpenID Connect

### SEC-OAUTH-01 · MUST · Use authorization code with PKCE and exact redirect URIs
- scope: @server, @ui
- verify: test:**/*.auth.test.*, review
- refs: RFC 9700; RFC 7636; RFC 9207; OpenID Connect Core 1.0; OWASP ASVS 5.0 V10; CWE-601
- tier: commercial
- when: auth:oidc
- tags: oauth

All clients, confidential ones included, use the authorization code grant with PKCE `S256`; implicit and resource-owner password grants are forbidden.
- Redirect URIs are registered and compared by exact string match: no wildcards, no open redirect after the callback.
- Bind each request with an unguessable `state` and `nonce`, stored server-side or in a `__Host-` cookie, checked once.
- With several IdPs, validate `iss` in the authorization response (RFC 9207).
- Issuer, audience, scopes and allowed origins come from configuration, never hardcoded.

### SEC-OAUTH-02 · MUST · Validate every token fully before trusting a claim
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: RFC 8725; RFC 9068; RFC 7519; OWASP ASVS 5.0 V9; CWE-347
- tier: mvp
- when: auth:oidc
- tags: oauth, jwt

Verify the signature with keys from the configured issuer's JWKS (cached, refreshed on unknown `kid`) and an algorithm allowlist (`RS256`, `PS256`, `ES256`, `EdDSA`); reject `none` and HMAC algorithms on asymmetric keys.
- Check `iss` (exact), `aud` (must contain this API), `exp`, `nbf`, `iat` with ≤ 60 s leeway, and `typ: at+jwt` for JWT access tokens.
- ID tokens are never accepted as API credentials.
- Use a maintained library (jose, PyJWT, golang-jwt, Nimbus); never decode without verifying.
- Opaque tokens: introspect, cache briefly.

### SEC-OAUTH-03 · MUST · Keep tokens short-lived and rotate refresh tokens
- scope: @server, @ui
- verify: test:**/*.auth.test.*, review
- refs: RFC 9700; RFC 6749; OWASP ASVS 5.0 V10
- tier: commercial
- when: auth:oidc
- tags: oauth, tokens

Access tokens live ≤ 15 min (≤ 60 min with written justification). Refresh tokens of public clients rotate on every use with reuse detection — a replayed refresh token revokes the whole token family — or are sender-constrained.
- Revoke refresh tokens on logout, password change, MFA reset and account disable.
- Request minimal scopes; audience-restrict each token to one API.
- Never put tokens in URLs, logs or `localStorage` (SEC-SESS-01).

### SEC-OAUTH-04 · SHOULD · Use PAR and sender-constrained tokens for high-value clients
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: RFC 9126; RFC 9449; RFC 8705; OpenID FAPI 2.0 Security Profile
- tier: critical
- when: auth:oidc
- tags: oauth, fapi

For money movement, health data, admin APIs and open-banking style integrations:
- Push authorization requests via PAR (RFC 9126) so parameters cannot be tampered with in the browser.
- Bind tokens to the client key with DPoP (RFC 9449) or mTLS (RFC 8705); resource servers reject tokens whose proof does not match the `cnf` claim, and check DPoP `htm`, `htu`, `iat` and replayed `jti`.
- Authenticate clients with `private_key_jwt` or mTLS instead of shared secrets.
Follow the FAPI 2.0 Security Profile where regulators require it.

## Web and browser

### SEC-WEB-01 · MUST · Encode output; never inject untrusted HTML
- scope: @ui, @server
- verify: guard:dangerous-html, test:**/*.security.test.*
- refs: OWASP ASVS 5.0 V1; OWASP ASVS 5.0 V3; OWASP Top 10:2025 A05 Injection; CWE-79
- tier: mvp
- tags: xss

Rely on the framework's auto-escaping and never bypass it with untrusted data: `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML`/`insertAdjacentHTML`, `document.write`, `v-html`, `[innerHTML]`, `bypassSecurityTrust*`, `{!! !!}`, `|safe`, `mark_safe`, `template.HTML`.
- Rich text: sanitize with an allowlist sanitizer (DOMPurify or the server-side equivalent) at render time.
- User-supplied URLs: allow `https:` and `mailto:` only; block `javascript:` and `data:` in `href`/`src`.
- Never build HTML by string concatenation on the server.

### SEC-WEB-02 · MUST · Send a strict Content Security Policy
- scope: @web-frontend, @server, @iac
- verify: guard:csp-unsafe, test:**/*.headers.test.*
- refs: W3C Content Security Policy Level 3; W3C Subresource Integrity; OWASP ASVS 5.0 V3; CWE-693
- tier: commercial
- when: archetype:web-frontend
- tags: csp, headers

HTML responses carry a nonce- or hash-based policy: `script-src 'nonce-{random}' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` (or an allowlist of embedding origins).
- No `'unsafe-inline'` or `'unsafe-eval'` in `script-src`, no wildcard hosts.
- A fresh nonce per response; never static or reused.
- Roll out with `Content-Security-Policy-Report-Only` plus reporting, then enforce.
- Third-party scripts are self-hosted or pinned with Subresource Integrity (`integrity="sha384-…"`).
Exception: `'unsafe-inline'` in `style-src` while a framework requires it, recorded in an ADR.

### SEC-WEB-03 · MUST · Harden every authentication cookie
- scope: @server
- verify: test:**/*.headers.test.*, review
- refs: RFC 6265bis (draft-ietf-httpbis-rfc6265bis); OWASP ASVS 5.0 V3; OWASP ASVS 5.0 V7; CWE-1004; CWE-614; CWE-1275
- tier: commercial
- when: auth:session|auth:oidc
- tags: cookies, session

Session and auth cookies are `HttpOnly; Secure; SameSite=Lax` (`Strict` for admin apps) and named with the `__Host-` prefix (forces `Secure`, `Path=/`, no `Domain`).
- The value is an opaque CSPRNG session id or an encrypted handle — never a browser-readable JWT, never user data.
- `Max-Age` ≤ the absolute session lifetime; logout clears the cookie with identical attributes.
- Never scope auth cookies to a parent domain shared with other applications.

### SEC-WEB-04 · MUST · Protect cookie-authenticated state changes from CSRF
- scope: @server
- verify: test:**/*.security.test.*, review
- refs: OWASP ASVS 5.0 V3; W3C Fetch Metadata Request Headers; CWE-352
- tier: commercial
- when: auth:session|auth:oidc
- tags: csrf

When a cookie authenticates the request, every state-changing method (`POST`, `PUT`, `PATCH`, `DELETE`) also requires a synchronizer or signed double-submit token bound to the session, or a mandatory custom header (`X-CSRF-Token`) combined with a strict CORS policy — in addition to `SameSite`.
- Reject cross-site requests using Fetch Metadata (`Sec-Fetch-Site` other than `same-origin`, `same-site`, `none`) and `Origin` checks.
- `GET` and `HEAD` never change state.
Exception: pure bearer-token APIs that accept no cookies.

### SEC-WEB-05 · MUST · Allowlist CORS origins explicitly
- scope: @server, @iac
- verify: guard:cors-wildcard, test:**/*.headers.test.*
- refs: OWASP ASVS 5.0 V3; CWE-942
- tier: commercial
- tags: cors

`Access-Control-Allow-Origin` comes from a configured allowlist compared exactly (scheme, host, port).
- Never reflect the request `Origin`, never `*` with `Access-Control-Allow-Credentials: true`, never suffix or regex matches like `.*example.com`, never allow `null`.
- Allow only the methods and headers in use; send `Vary: Origin`.
- Server-to-server APIs send no CORS headers at all.
Exception: genuinely public, unauthenticated read APIs may use `*` without credentials.

### SEC-WEB-06 · MUST · Validate every redirect target
- scope: @server, @ui
- verify: test:**/*.security.test.*, review
- refs: OWASP Unvalidated Redirects and Forwards Cheat Sheet; CWE-601
- tier: commercial
- tags: redirect

Redirect targets taken from input (`?next=`, `returnTo`, `redirect_uri`, `RelayState`) are accepted only when they are a relative path starting with a single `/` (not `//` or `/\`) or exactly match an allowlisted origin.
- Parse with a URL parser and compare the origin; never `startsWith("https://app.example.com")`, which `app.example.com.evil.io` bypasses.
- Prefer keeping the return path server-side (session or OAuth `state`) over round-tripping it.

### SEC-WEB-07 · MUST · Send the baseline security headers
- scope: @server, @web-frontend, @iac
- verify: test:**/*.headers.test.*, review
- refs: RFC 6797; OWASP ASVS 5.0 V3; OWASP Secure Headers Project; CWE-1021; CWE-524
- tier: commercial
- when: archetype:web-frontend|archetype:backend-service
- tags: headers, clickjacking

Responses from the edge or the app set:
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (`preload` only deliberately);
- `X-Content-Type-Options: nosniff`;
- clickjacking defense: CSP `frame-ancestors 'none'` (or an allowlist) plus `X-Frame-Options: DENY`;
- `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`;
- `Cache-Control: no-store` on authenticated or personal responses.
Remove `X-Powered-By` and version banners. Assert all of it in one integration test.

## Session management

### SEC-SESS-01 · MUST · Keep OAuth tokens out of the browser (BFF / token handler)
- scope: @web-frontend, @backend-service
- verify: test:**/*.auth.test.*, review
- refs: OAuth 2.0 for Browser-Based Applications (draft-ietf-oauth-browser-based-apps); RFC 9700; OWASP ASVS 5.0 V10
- tier: commercial
- when: archetype:web-frontend,auth:oidc
- tags: session, bff

Browser code never stores or reads access or refresh tokens: no `localStorage`, `sessionStorage`, IndexedDB or JS-readable cookies.
- A backend-for-frontend or token-handler proxy runs the OIDC flow as a confidential client, keeps tokens server-side (encrypted at rest) and gives the browser only a `__Host-` session cookie (SEC-WEB-03).
- The BFF attaches tokens to upstream calls; token code sits in server-only modules (`import "server-only"`), never bundled.
- The BFF holds no business rules.
Exception: native mobile apps keep tokens in the platform keychain/keystore.

### SEC-SESS-02 · MUST · Control the session lifecycle on the server
- scope: @server
- verify: test:**/*.auth.test.*, review
- refs: OWASP ASVS 5.0 V7; CWE-384; CWE-613
- tier: commercial
- when: auth:session|auth:oidc
- tags: session

Where server-side sessions exist:
- Issue a new session id at login, privilege change and step-up, and invalidate the old one (prevents fixation).
- Enforce an idle timeout (e.g. 30 min) and an absolute lifetime (e.g. 12–24 h), shorter for admin sessions.
- Logout, password change, MFA reset and account disable revoke sessions server-side — all of the user's sessions for credential changes — not just the cookie.
- Users can list and revoke their active sessions.
Session ids carry ≥ 128 bits from a CSPRNG and never appear in URLs.

## Cryptography

### SEC-CRYPTO-01 · MUST · Use vetted cryptography and a CSPRNG
- scope: @all
- verify: guard:weak-crypto, test:**/*.security.test.*
- refs: OWASP ASVS 5.0 V11; OWASP Top 10:2025 A04 Cryptographic Failures; CWE-327; CWE-338
- tier: commercial
- tags: crypto

Use maintained high-level libraries (libsodium, Tink, the platform `crypto`/`cryptography`/`crypto/*` packages) — never home-made algorithms or protocols.
- Encryption: AEAD only (AES-256-GCM, ChaCha20-Poly1305) with unique nonces; no ECB, unauthenticated CBC, DES/3DES or RC4.
- Integrity: SHA-256 or stronger, HMAC for authenticity; MD5 and SHA-1 never for security.
- Signatures: Ed25519, ECDSA P-256 or RSA-PSS ≥ 3072 bits.
- Tokens, ids, nonces and salts: `crypto.randomBytes`/`randomUUID`, `secrets`, `crypto/rand`, `SecureRandom` — never `Math.random`, `random`, `math/rand`.

### SEC-CRYPTO-02 · MUST · Compare secrets in constant time and verify webhook signatures
- scope: @server
- verify: lint:semgrep, test:**/*.security.test.*
- refs: OWASP ASVS 5.0 V11; CWE-208; CWE-345
- tier: commercial
- tags: crypto, webhooks

Secrets, API keys, CSRF tokens, MACs and signatures are compared with `crypto.timingSafeEqual`, `hmac.compare_digest`, `subtle.ConstantTimeCompare` or `MessageDigest.isEqual` — never `==`, `===` or `equals`.
- Store API keys and other bearer secrets hashed (SHA-256 suffices for high-entropy keys), show them once, and compare hashes.
- Inbound webhooks: verify the HMAC over the raw body, reject timestamps older than 5 minutes and replayed event ids, then process idempotently.

### SEC-CRYPTO-03 · MUST · Use TLS everywhere; never disable certificate verification
- scope: @all
- verify: guard:tls-verify-off, guard:iac-exposure
- refs: OWASP ASVS 5.0 V12; CWE-295; CWE-319
- tier: mvp
- tags: tls

Every connection carrying credentials or data uses TLS 1.2+ (prefer 1.3), including internal services, databases (`sslmode=verify-full`) and brokers.
- Forbidden: `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `verify=False`, `InsecureSkipVerify: true`, trust-all `TrustManager`/`HostnameVerifier`, `curl -k`.
- Private CAs are added explicitly to the trust bundle.
Exception: local-only test fixtures with a throwaway CA, never in shipped configuration.

### SEC-CRYPTO-04 · SHOULD · Manage keys in a KMS with envelope encryption and rotation
- scope: @server, @iac
- verify: guard:iac-exposure, review
- refs: OWASP ASVS 5.0 V11; NIST SP 800-57 Part 1; CWE-320
- tier: critical
- tags: crypto, kms

Data-encryption keys are wrapped by key-encryption keys held in a KMS or HSM (AWS KMS, Cloud KMS, Azure Key Vault, Vault Transit); plaintext master keys never sit in application config.
- One key, one purpose; every key has an owner, rotation schedule and compromise procedure.
- Store the key id/version with each ciphertext so rotation never breaks decryption.
- Keep a cryptographic inventory (algorithms, key sizes, libraries) to enable algorithm migration, including post-quantum readiness.

## Server-side request forgery

### SEC-SSRF-01 · MUST · Restrict outbound requests influenced by input
- scope: @server
- verify: test:**/*.security.test.*, review
- refs: OWASP API Security Top 10 2023 API7; OWASP Top 10:2025 A01 Broken Access Control; CWE-918
- tier: commercial
- tags: ssrf

Any fetch whose URL or host is influenced by users, tenants or third parties (webhooks, link previews, imports, OIDC discovery, image proxies) goes through one hardened client:
- Allowlist schemes (`https`) and, where possible, hosts.
- Resolve DNS, reject loopback, private, link-local and metadata ranges (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`, `fe80::/10`), then connect to the vetted IP (defeats DNS rebinding).
- Disable redirects or re-validate every hop; cap timeout and response size.
- Infrastructure adds an egress proxy/firewall and IMDSv2 with hop limit 1.

## Resource limits

### SEC-DOS-01 · MUST · Bound the size, count and duration of every operation
- scope: @server
- verify: test:**/*.security.test.*, review
- refs: OWASP API Security Top 10 2023 API4; CWE-400; CWE-770; CWE-1333
- tier: commercial
- tags: dos, limits

Nothing a client controls is unbounded:
- Request body limit (e.g. 1 MB JSON), JSON depth, multipart part count, header size, decompressed size.
- Lists: default page size plus a server-enforced maximum (e.g. 100); larger `limit` values are rejected or clamped.
- Timeouts on server reads (`ReadHeaderTimeout`), every outbound HTTP/DB/queue call and every job.
- Regex on input: length-bounded input and a linear-time engine (RE2) or reviewed patterns; never user-supplied patterns.
- GraphQL: depth and complexity limits; persisted queries for public clients.

### SEC-DOS-02 · MUST · Rate-limit public and expensive operations
- scope: @server, @iac
- verify: test:**/*.security.test.*, review
- refs: OWASP API Security Top 10 2023 API4; OWASP API Security Top 10 2023 API6; CWE-799
- tier: commercial
- tags: dos, rate-limit

Public endpoints, expensive operations (search, export, reports, LLM calls, email/SMS sends) and sensitive business flows (sign-up, checkout, invitations) are rate-limited by identity, tenant and IP, answering `429` with `Retry-After`.
- Counters live in shared storage (gateway, Redis) so limits hold across replicas.
- Costly async work goes through bounded queues with per-tenant concurrency caps.
- Business-flow abuse (scalping, mass sign-up) gets bot controls beyond plain rate limits.

## Supply chain

### SEC-SUPPLY-01 · MUST · Commit lockfiles and install from them
- scope: @deps, @ci
- verify: guard:deps-pinning, ci:install
- refs: NIST SSDF SP 800-218; SLSA v1.0; OWASP Top 10:2025 A03 Software Supply Chain Failures; CWE-1357
- tier: mvp
- tags: supply-chain

Every package manager's lockfile is committed (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `uv.lock`/`poetry.lock`, `go.sum`, `Cargo.lock`, `Gemfile.lock`, `gradle.lockfile`).
- CI and container builds install in frozen mode: `npm ci`, `pnpm install --frozen-lockfile`, `uv sync --locked`, `pip install --require-hashes -r requirements.txt`, `go mod verify`.
- Lockfiles change only together with an intended manifest change.
Exception: published libraries may exclude the lockfile from the package, but keep it in the repository.

### SEC-SUPPLY-02 · MUST · Never execute unpinned remote code
- scope: @ci, @iac, @deps, **/Dockerfile*, **/*.sh
- verify: guard:shell-safety, guard:docker-hardening, guard:deps-pinning
- refs: SLSA v1.0; NIST SSDF SP 800-218; CWE-494; CWE-829
- tier: commercial
- tags: supply-chain

No `curl … | sh`, `wget -O- | bash`, `iex (iwr …)` or `npx pkg@latest` in scripts, Dockerfiles, CI or setup docs.
- Download, verify the checksum or signature, then execute.
- Container base images are pinned by digest (`FROM node:22-slim@sha256:…`); tools by exact version.
- Direct dependencies use exact or tightly bounded versions: no `*`, `latest` or git branch references.
Exception: a vendor installer, pinned by version and verified by checksum, documented in the script.

### SEC-SUPPLY-03 · MUST · Harden CI pipelines
- scope: @ci
- verify: guard:ci-hardening
- refs: SLSA v1.0; NIST SSDF SP 800-218; OWASP Top 10 CI/CD Security Risks; CWE-829
- tier: commercial
- tags: supply-chain, ci

- Third-party actions/orbs are pinned to a full commit SHA (`uses: org/action@<40-hex> # v4.2.0`) and bumped by a bot.
- Default `permissions: contents: read`; widen per job only.
- Never use `pull_request_target` or `workflow_run` to check out and run untrusted PR code with secrets.
- Never interpolate untrusted context (`${{ github.event.pull_request.title }}`) into `run:`; pass it through `env:`.
- Cloud access uses OIDC federation, not long-lived keys; deploy jobs run behind protected environments.

### SEC-SUPPLY-04 · MUST · Review every dependency change
- scope: @deps
- verify: ci:dependency-review, review
- refs: NIST SSDF SP 800-218; OWASP Top 10:2025 A03 Software Supply Chain Failures; CWE-1104; CWE-1357
- tier: commercial
- tags: supply-chain, dependencies

Each added or upgraded dependency passes an automated CI check (dependency-review, OSV-Scanner, `npm audit`, `pip-audit`, `govulncheck`) that fails on known critical/high vulnerabilities and disallowed licenses.
- Before adding a package, confirm it exists and is the intended one (no typosquats or AI-hallucinated names), is maintained, and is worth its transitive weight; prefer the standard library.
- Disable install scripts for unknown publishers (`ignore-scripts`).
- Automated update PRs (Renovate/Dependabot) wait a cool-down period after brand-new releases.

### SEC-SUPPLY-05 · SHOULD · Ship an SBOM and signed provenance with every release
- scope: @ci
- verify: ci:sbom, ci:provenance
- refs: SLSA v1.0; NIST SSDF SP 800-218; CycloneDX; SPDX; Sigstore
- tier: critical
- tags: supply-chain, sbom

Release pipelines generate an SBOM (CycloneDX or SPDX) for each artifact and image, produce SLSA provenance from an isolated builder (Build L2 minimum, L3 for critical systems) and sign artifacts (Sigstore cosign, npm `--provenance`, PyPI trusted publishing).
- Deployment admission verifies signature and provenance (`cosign verify`, Kyverno/OPA policy).
- SBOMs are stored with the release and re-scanned when new CVEs appear.

## Security logging

### SEC-LOG-01 · MUST · Keep secrets and personal data out of logs
- scope: @all
- verify: guard:pii-logging, guard:secrets, test:**/*.logging.test.*
- refs: OWASP ASVS 5.0 V16; CWE-532; LGPD Lei 13.709/2018 Art. 46; GDPR Art. 32
- tier: mvp
- tags: logging, privacy

Logs, traces, metric labels, analytics events and error reports never contain passwords, tokens, API keys, session ids, card numbers, government ids (CPF, SSN), emails, phone numbers, addresses, health data or raw request/response bodies.
- Log opaque ids (`user_id`, `tenant_id`, `request_id`); redact at the logger with a key deny-list (`password`, `authorization`, `cookie`, `token`, `secret`) plus pattern scrubbers.
- Error trackers scrub before sending.
- Never log whole objects (`console.log(req)`, `logger.info(user)`).

### SEC-LOG-02 · MUST · Record security events with actor, target and outcome
- scope: @server
- verify: test:**/*.audit.test.*, review
- refs: OWASP ASVS 5.0 V16; OWASP Top 10:2025 A09 Security Logging and Alerting Failures; CWE-778; CWE-117
- tier: commercial
- tags: logging, detection

Emit structured (JSON) events for login success and failure, MFA changes, password resets, refresh-token reuse, authorization denials, role changes, admin actions, API-key creation and revocation, rate-limit trips and repeated validation failures.
- Fields: UTC timestamp, event type, actor id, tenant id, source IP, target, outcome, `request_id`/trace id.
- Structured fields only; never interpolate raw input into a log line (log injection).
- Ship to central storage with alerts for brute force, object-id probing and privilege escalation.

### SEC-LOG-03 · SHOULD · Make security logs tamper-evident and retained
- scope: @server, @iac
- verify: guard:iac-exposure, review
- refs: OWASP ASVS 5.0 V16; NIST SP 800-92
- tier: critical
- tags: logging, integrity

Security logs ship off-host in near real time to append-only storage (object lock/WORM, a dedicated logging account) that application identities can write but not modify or delete.
- Integrity: hash-chained or signed batches; alert on sequence gaps or stalled ingestion.
- Clocks are NTP-synchronized; timestamps stored in UTC.
- Retention follows policy or regulation (e.g. ≥ 12 months); access to the logs is itself audited.

## Coding-agent operations

### SEC-AGENT-OPS-01 · MUST · The coding agent never touches production
- scope: @all
- verify: hook:pre-tool, review
- refs: NIST SSDF SP 800-218; OWASP Top 10 for LLM Applications 2025 LLM06 Excessive Agency
- tier: mvp
- tags: agent, production

AI coding agents work only in local, ephemeral or explicitly non-production environments.
- No production credentials, kubeconfig contexts, cloud profiles, database URLs or SSH keys are reachable from the agent session.
- The agent never deploys, runs `terraform apply`, applies migrations or data fixes against production; those flow through PR → CI → reviewed pipeline.
- Destructive commands (`DROP`, `TRUNCATE`, `rm -rf`, `git push --force`, `terraform destroy`, `kubectl delete`) need explicit human approval via the command policy.
Exception: none — humans operate production.
