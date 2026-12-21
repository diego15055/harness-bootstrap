# Compliance

Regulatory obligations translated into verifiable engineering invariants for LGPD, GDPR, PCI DSS, HIPAA, SOC 2 and ISO/IEC 27001. Each rule activates only when the project declares the matching `compliance:<id>`; `PRIV-*` rules are shared privacy-engineering mechanics for LGPD and GDPR. These rules make compliance checkable in code and CI — they do not replace legal counsel, a DPO/encarregado or a QSA.

## Privacy engineering (LGPD and GDPR)

### PRIV-01 · MUST · Update the personal-data inventory with every schema change
- scope: @migrations, @docs, @data-pipeline
- verify: ci:data-inventory, review
- refs: LGPD Lei 13.709/2018 Art. 37; GDPR Art. 30
- tier: mvp
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, inventory

A machine-readable inventory (e.g. `docs/privacy/data-inventory.yaml`) lists every personal-data field: store and table.column, category (identifier, contact, financial, sensitive), purpose, legal basis, retention, processors and transfer region.
- Migrations, event schemas and integrations that add personal data update the inventory in the same pull request.
- CI fails when a column named or tagged as personal data (`email`, `cpf`, `phone`, `birth_date`) is missing from the inventory.
The inventory feeds the GDPR Art. 30 record and the LGPD Art. 37 record of processing.

### PRIV-02 · MUST · Record a legal basis per purpose and treat consent as data
- scope: @server, @docs
- verify: test:**/*.privacy.test.*, review
- refs: LGPD Lei 13.709/2018 Arts. 7, 8, 11; GDPR Arts. 6, 7, 9
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, consent

Each processing purpose in the inventory names its legal basis; sensitive data (health, biometric, genetic, ethnic origin, religion, political opinion, union membership, sex life) uses only the bases allowed for it (LGPD Art. 11, GDPR Art. 9).
- When the basis is consent: granular per purpose, never pre-ticked, stored with subject, purpose, policy version, timestamp and channel; withdrawing is as easy as granting and stops processing promptly.
- Consent-based code paths check the current consent state at run time, not a cached boolean from sign-up.

### PRIV-03 · MUST · Collect only fields mapped to a purpose
- scope: @server, @ui, @migrations
- verify: ci:data-inventory, review
- refs: LGPD Lei 13.709/2018 Art. 6; GDPR Art. 5; GDPR Art. 25
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, minimization

A new personal-data field needs a purpose in the inventory: no "might be useful later" columns, full-body request logging, or SDKs that collect more than the feature needs.
- Defaults are the most protective option (tracking off, minimal visibility, optional fields optional).
- Prefer derived or coarse values (age band over birth date, city over street address) and pseudonymous ids in analytics.
- Analytics and marketing SDKs load only after consent when consent is their basis.

### PRIV-04 · MUST · Enforce retention with automated deletion or anonymization
- scope: @server, @migrations, @data-pipeline
- verify: test:**/*.retention.test.*, review
- refs: LGPD Lei 13.709/2018 Arts. 15, 16; GDPR Art. 5; GDPR Art. 17
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, retention

Every personal-data category has a retention period in the inventory and a scheduled job that deletes or irreversibly anonymizes expired records — including replicas, search indexes, caches, object storage, analytics exports and logs.
- Jobs are idempotent, batched, log counts (never contents) and have a test that seeds expired and unexpired rows.
- Backups expire within a documented window; restoring a backup re-applies pending deletions.
- Legal holds are explicit flags with reason, owner and review date, never silent indefinite retention.

### PRIV-05 · MUST · Implement data subject rights as tested operations
- scope: @server, @data-pipeline
- verify: test:**/*.dsr.test.*, review
- refs: LGPD Lei 13.709/2018 Arts. 18, 19; GDPR Arts. 12, 15, 16, 17, 18, 20, 21
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, dsr

Provide authenticated, audited operations for: confirmation and access (full export), rectification, deletion or anonymization, portability (machine-readable JSON/CSV), objection or restriction, and consent withdrawal.
- Drive them from the data inventory so new fields are covered automatically; propagate deletion to processors through their APIs.
- Verify the requester's identity; an export never includes another person's data.
- Track each request against its deadline: LGPD Art. 19 (simplified reply immediately, full statement within 15 days); GDPR Art. 12(3) (one month, extendable).

### PRIV-06 · MUST · Encrypt sensitive categories at rest and restrict decryption
- scope: @server, @migrations, @iac
- verify: guard:iac-exposure, test:**/*.privacy.test.*, review
- refs: LGPD Lei 13.709/2018 Arts. 11, 46; GDPR Arts. 9, 32; HIPAA Security Rule 45 CFR 164.312(a)(2)(iv)
- tier: commercial
- when: compliance:lgpd|compliance:gdpr|compliance:hipaa
- tags: privacy, encryption

Volumes, databases, backups and object stores are encrypted at rest with provider KMS keys. Sensitive categories (health/PHI, biometrics, government ids, financial data, children's data) also get application- or column-level envelope encryption (SEC-CRYPTO-04) so database admins and backups never see plaintext.
- Fields needing equality lookups use keyed hashes (HMAC) instead of plaintext indexes.
- Only the services and roles that need plaintext can decrypt, and every decryption path is logged.

### PRIV-07 · MUST · Complete a DPIA/RIPD before high-risk processing ships
- scope: @docs, @server, @data-pipeline
- verify: skill:privacy-review, review
- refs: LGPD Lei 13.709/2018 Arts. 20, 38; GDPR Arts. 22, 35
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, dpia

A feature that introduces sensitive data, large-scale processing, systematic monitoring, profiling, automated decisions with significant effects, children's data, new technology (including AI/LLM on personal data) or new dataset combinations needs a DPIA/RIPD in `docs/privacy/` before merging to the main branch.
- The pull request links the assessment; mitigations become plan tasks.
- Automated decisions offer human review on request (LGPD Art. 20, GDPR Art. 22).

### PRIV-08 · MUST · Record and justify every cross-border transfer
- scope: @iac, @docs, @deps
- verify: ci:data-inventory, review
- refs: LGPD Lei 13.709/2018 Arts. 33, 34, 35, 36; Resolução CD/ANPD nº 19/2024; GDPR Arts. 44, 45, 46, 49
- tier: commercial
- when: compliance:lgpd|compliance:gdpr
- tags: privacy, transfer

Every region, cloud service and vendor that stores or processes personal data appears in the inventory with its country and transfer mechanism (adequacy decision, standard contractual clauses, specific consent or another legal ground).
- Adding a vendor or region — LLM APIs, analytics, CDNs and error trackers included — updates the inventory in the same pull request.
- Data-residency requirements are enforced in IaC (region pinning, storage location policies), not by convention.

### PRIV-09 · MUST · Keep production personal data out of non-production environments
- scope: @all
- verify: hook:pre-tool, review
- refs: LGPD Lei 13.709/2018 Art. 46; GDPR Arts. 25, 32; PCI DSS v4.0.1 Req. 6.5; ISO/IEC 27001:2022 Annex A 8.31; ISO/IEC 27001:2022 Annex A 8.33
- tier: commercial
- when: compliance:lgpd|compliance:gdpr|compliance:pci|compliance:hipaa|compliance:soc2|compliance:iso27001
- tags: privacy, environments

Development, test, staging, preview and CI environments use synthetic or irreversibly anonymized data; production dumps are never restored there and fixtures never contain real people, cards or patients.
- Seed generators live in the repository; anonymization pipelines are reviewed and tested for re-identification risk.
- Live card numbers are never used outside production; test accounts and data are removed before go-live.
- The coding agent never requests, downloads or loads production data.

## LGPD (Brazil)

### LGPD-01 · MUST · Be ready to notify ANPD and data subjects within 3 business days
- scope: @docs
- verify: review
- refs: LGPD Lei 13.709/2018 Art. 48; Resolução CD/ANPD nº 15/2024
- tier: commercial
- when: compliance:lgpd
- tags: lgpd, incident

An incident runbook (`docs/runbooks/privacy-incident.md`) defines detection sources, risk triage (relevant risk or harm to titulares), evidence preservation, the encarregado's role, and templates to notify ANPD and affected titulares within 3 business days of awareness, with the content Art. 48 §1 requires.
- Security events (SEC-LOG-02) and the data inventory (PRIV-01) must answer "which data, which titulares, since when" within hours.
- Keep a register of every incident, including those not notified, with the rationale.

### LGPD-02 · MUST · Publish the encarregado channel and route requests to DSR operations
- scope: @ui, @docs
- verify: test:**/*.dsr.test.*, review
- refs: LGPD Lei 13.709/2018 Arts. 9, 18, 41
- tier: commercial
- when: compliance:lgpd
- tags: lgpd, dpo

The product discloses the encarregado's identity and contact (privacy page, app settings) and offers an in-product channel for titulares' requests.
- Each request gets a protocol number, identity check, deadline and recorded outcome, and is fulfilled through the PRIV-05 operations.
- The privacy notice is in Portuguese, plain language, and lists purposes, legal bases, sharing and retention taken from the inventory (Art. 9).

## GDPR (EU/EEA)

### GDPR-01 · MUST · Be ready to notify the supervisory authority within 72 hours
- scope: @docs
- verify: review
- refs: GDPR Arts. 33, 34
- tier: commercial
- when: compliance:gdpr
- tags: gdpr, incident

A breach runbook defines detection, risk assessment, documentation of every breach (Art. 33(5)), notification of the lead supervisory authority within 72 hours of awareness unless the breach is unlikely to result in risk, and communication to data subjects without undue delay when the risk is high (Art. 34).
- Processors must notify the controller without undue delay — in the contract and through an alert path that reaches on-call.
- Rehearse with a tabletop exercise at least yearly.

### GDPR-02 · MUST · Sign an Art. 28 agreement before personal data reaches a processor
- scope: @deps, @iac, @docs
- verify: ci:data-inventory, review
- refs: GDPR Art. 28; GDPR Art. 30
- tier: commercial
- when: compliance:gdpr
- tags: gdpr, processors

No personal data flows to a vendor (cloud, email/SMS, analytics, error tracking, support desk, LLM provider) until a data processing agreement meeting Art. 28(3) exists and the vendor and its sub-processors are listed in the inventory.
- Review blocks new SDKs or integrations that transmit personal data until the agreement is recorded.
- Configure vendors for EU data residency and minimal retention where offered.

## PCI DSS

### PCI-01 · MUST · Keep cardholder data out of our systems through provider tokenization
- scope: @all
- verify: test:**/*.pci.test.*, review
- refs: PCI DSS v4.0.1 Req. 3; PCI DSS v4.0.1 Req. 12.5.2
- tier: mvp
- when: compliance:pci
- tags: pci, scope

Card numbers (PAN), CVV and PINs never reach our servers, logs, analytics or databases. Cards are captured by the payment provider's hosted fields, iframe, redirect or mobile SDK, which return a token; we store only the token, brand, last four digits and expiry.
- No custom card inputs posting to our backend; no card data in support tools or LLM prompts.
- Keep the integration eligible for the smallest self-assessment scope (SAQ A or A-EP); any change that could pull PAN into scope needs security review and an ADR.

### PCI-02 · MUST · Never store sensitive authentication data; mask any displayed PAN
- scope: @all
- verify: guard:pii-logging, test:**/*.pci.test.*
- refs: PCI DSS v4.0.1 Req. 3.3; PCI DSS v4.0.1 Req. 3.4.1; CWE-312
- tier: mvp
- when: compliance:pci
- tags: pci, sad

CVV/CVC, full track data and PINs are never stored after authorization — not in databases, logs, queues, caches, crash dumps or backups — even encrypted.
- Displayed PANs show at most the BIN (first six) and last four digits.
- Logger and error-tracker scrubbers include a Luhn-validated PAN pattern; a test asserts that a PAN sent in a request is redacted everywhere.
- Storing full PAN is out of bounds for this rule; it requires a separate, QSA-reviewed design.

### PCI-03 · MUST · Authorize and monitor every script on payment pages
- scope: @web-frontend
- verify: guard:csp-unsafe, test:**/*.headers.test.*, review
- refs: PCI DSS v4.0.1 Req. 6.4.3; PCI DSS v4.0.1 Req. 11.6.1
- tier: commercial
- when: compliance:pci
- tags: pci, skimming

Pages that host or embed the payment form keep an inventory of every script with its business justification and authorization, and enforce script integrity (strict CSP with nonces or hashes, SRI for third-party scripts).
- A change- and tamper-detection mechanism (CSP violation reports, script monitoring) alerts on unauthorized changes to scripts and security-relevant HTTP headers.
- No tag managers, chat widgets or A/B testing tools on payment pages.

## HIPAA

### HIPAA-01 · MUST · Log every access to PHI
- scope: @server
- verify: test:**/*.audit.test.*, review
- refs: HIPAA Security Rule 45 CFR 164.312(b)
- tier: mvp
- when: compliance:hipaa
- tags: hipaa, audit

Every create, read, update, delete, export and print of protected health information records: user id, role, patient or record id, action, resource or fields accessed, UTC timestamp, source, context or reason when captured, and outcome.
- Reads count — search results, list views, API access and support-tool access included.
- Access records are immutable (AUDIT-02), kept apart from PHI-free application logs, reviewed regularly for anomalies and retained per the organization's HIPAA retention policy.

### HIPAA-02 · MUST · Enforce unique users, emergency access and automatic logoff
- scope: @server, @ui
- verify: test:**/*.auth.test.*, review
- refs: HIPAA Security Rule 45 CFR 164.312(a)(1); 45 CFR 164.312(a)(2)(i); 45 CFR 164.312(a)(2)(ii); 45 CFR 164.312(a)(2)(iii); 45 CFR 164.312(d); 45 CFR 164.502(b)
- tier: commercial
- when: compliance:hipaa
- tags: hipaa, access

- Every person accessing PHI has a unique, authenticated identity; no shared or generic accounts.
- Sessions that display PHI log off after inactivity and clear PHI from the screen.
- A break-glass emergency-access procedure exists: time-limited, requires a reason, alerts security and is fully audited.
- Roles grant the minimum necessary PHI for the job (45 CFR 164.502(b)).

### HIPAA-03 · MUST · Send PHI only to vendors under a Business Associate Agreement
- scope: @server, @deps, @iac
- verify: ci:data-inventory, review
- refs: 45 CFR 164.308(b)(1); 45 CFR 164.314(a); 45 CFR 164.502(e); 45 CFR 164.312(e)(1)
- tier: commercial
- when: compliance:hipaa
- tags: hipaa, vendors

PHI flows only to services covered by a signed BAA and configured in their HIPAA-eligible mode or region: cloud services, email/SMS, error tracking, logging, analytics, support desks, LLM providers.
- Services without a BAA receive PHI-free payloads only (scrubbed logs, opaque ids).
- The data inventory records each vendor's BAA status; review blocks integrations without one.
- PHI in transit always uses TLS (SEC-CRYPTO-03).

## SOC 2 and ISO/IEC 27001

### SOC2-01 · MUST · Ship every production change through reviewed, evidenced change management
- scope: @all
- verify: ci:change-evidence, review
- refs: AICPA Trust Services Criteria CC8.1; ISO/IEC 27001:2022 Annex A 8.32
- tier: mvp
- when: compliance:soc2|compliance:iso27001
- tags: soc2, change-management

Every change reaching production is a pull request linked to a ticket, approved by at least one reviewer other than the author, with required CI checks green, and deployed by the pipeline — never by hand.
- Branch protection on the default branch: no direct or force pushes, admins included.
- Keep PR, review, CI and deployment records for the audit window (≥ 12 months).
- Emergency changes follow a documented path and get retroactive review within one business day.
- AI-authored changes are labeled and reviewed like any other change.

### SOC2-02 · MUST · Grant production access by role and review it periodically
- scope: @iac, @ci
- verify: guard:iac-exposure, review
- refs: AICPA Trust Services Criteria CC6.1; AICPA Trust Services Criteria CC6.2; AICPA Trust Services Criteria CC6.3; ISO/IEC 27001:2022 Annex A 5.15; ISO/IEC 27001:2022 Annex A 8.2
- tier: commercial
- when: compliance:soc2|compliance:iso27001
- tags: soc2, access

Access to production systems, data and cloud consoles is granted through roles defined in IaC or the IdP: least privilege, SSO with MFA, no shared accounts.
- Standing admin access is replaced by just-in-time, time-boxed elevation with approval and audit.
- Access is reviewed at least quarterly and revoked within one business day of a role change or offboarding; evidence is retained.
- Service accounts have an owner and scoped, rotated credentials.

### SOC2-03 · MUST · Triage vulnerability findings within defined SLAs
- scope: @ci, @deps
- verify: ci:dependency-review, ci:sast, review
- refs: AICPA Trust Services Criteria CC7.1; ISO/IEC 27001:2022 Annex A 8.8
- tier: commercial
- when: compliance:soc2|compliance:iso27001
- tags: soc2, vulnerability-management

SCA, SAST, container and IaC scanners run on every pull request and on a schedule against the default branch; findings become tickets with severity-based remediation SLAs (e.g. critical 7 days, high 30, medium 90).
- Exceptions are time-boxed, risk-accepted by a named owner and recorded.
- A periodic evidence export (open and closed findings, SLA adherence) is retained for audit.

## Audit trail

### AUDIT-01 · MUST · Record an audit trail for privileged and data-changing actions
- scope: @server
- verify: test:**/*.audit.test.*, review
- refs: PCI DSS v4.0.1 Req. 10.2; HIPAA Security Rule 45 CFR 164.312(b); AICPA Trust Services Criteria CC7.2; ISO/IEC 27001:2022 Annex A 8.15
- tier: mvp
- when: compliance:soc2|compliance:iso27001|compliance:pci|compliance:hipaa
- tags: audit

Administrative actions, permission and configuration changes, data exports and changes to regulated records write an audit event: actor (and on-behalf-of), tenant, action, target type and id, before/after values or their hashes for sensitive fields, UTC timestamp from synchronized clocks, source IP, request id, outcome.
- Write it in the same transaction as the change (or through an outbox) so no change escapes the trail.
- Append-only from the application: no update or delete path for audit rows.
- Auditors can query it without production shell access.

### AUDIT-02 · MUST · Protect audit records from tampering and retain them
- scope: @server, @iac
- verify: guard:iac-exposure, review
- refs: PCI DSS v4.0.1 Req. 10.3; PCI DSS v4.0.1 Req. 10.5.1; ISO/IEC 27001:2022 Annex A 8.15; AICPA Trust Services Criteria CC7.2
- tier: commercial
- when: compliance:soc2|compliance:iso27001|compliance:pci|compliance:hipaa
- tags: audit, integrity

Audit records live where the application cannot modify or delete them: a separate database role with `INSERT`-only grants, object-lock/WORM buckets, or a managed audit service.
- Integrity is verifiable (hash chain or signed batches); gaps and verification failures raise alerts.
- Retention meets the strictest active framework (PCI DSS: at least 12 months, the latest 3 months immediately available).
- Access to audit data is itself logged and limited to security and compliance roles.
