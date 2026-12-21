---
name: privacy-review
description: >-
  Privacy review for changes that collect, store, process, log, export, share or delete personal
  data, or that add analytics, tracking, third-party SDKs, AI processing of user content, new data
  stores or cross-border transfers. Use before reporting such a change done, when designing a
  feature that touches user data, and when the human asks about LGPD, GDPR, CCPA/CPRA, HIPAA or
  data-subject requests.
---

# Privacy review

Privacy by design: collect less, keep it shorter, protect it, and be able to answer and erase it.
This skill gives engineering checks, not legal advice: flag legal questions to the human.
`H` means `node harness/bin/harness.mjs`.

## 1. Inventory what the change touches

1. `H rules-for <changed files>`; read every `PRIV-*`, `SEC-LOG-*` and compliance rule returned.
2. `H guard --changed` — the `pii-logging` guard catches obvious personal data in logs.
3. List each personal-data element the change reads or writes and classify it:

| Class | Examples |
| :--- | :--- |
| Identifiers | name, email, phone, national ID (CPF, SSN), device ID, IP address, cookie ID |
| Sensitive / special category | health, biometrics, ethnicity, religion, sexual orientation, union membership, precise location, children's data |
| Financial | card data, bank account, income, transactions |
| Content | messages, files, prompts, recordings created by the user |
| Derived | profiles, scores, inferences, embeddings of personal content |

Record new elements in the project's data inventory (where `docs/ARCHITECTURE.md` lists data
ownership, or the record of processing activities if the project keeps one).

## 2. Questions per element

- **Purpose and legal basis** — why is it needed, under which basis (consent, contract, legal
  obligation, legitimate interest…)? If the purpose is new, the human or the DPO must confirm it.
- **Minimization** — is every field needed for that purpose? Can it be optional, coarser
  (age range instead of birth date, city instead of coordinates), pseudonymized or aggregated?
- **Retention** — how long is it kept, and what deletes it (TTL, scheduled job, cascade)? "Forever"
  is not a retention period.
- **Access** — who and which services can read it? Least privilege, per-tenant isolation, admin
  access audited.
- **Protection** — encrypted in transit and at rest; field-level encryption or tokenization for
  sensitive and financial data; never in URLs, logs, analytics events, error trackers or LLM
  prompts unless explicitly designed and disclosed.
- **Sharing** — any processor or third party (SDK, analytics, email, LLM provider, support tool)?
  Is it disclosed, contracted, and what does it retain or train on? Cross-border transfer?
- **Data-subject rights** — can this data be exported (access/portability), corrected, and
  deleted, including in backups, search indexes, caches, data warehouses, logs and vector stores?
- **Consent and transparency** — if consent is the basis: recorded, granular, revocable, and
  enforced before collection (no tracking before consent).

## 3. Engineering checklist

- [ ] Logs, traces and metrics carry IDs, not personal data; error trackers scrub request bodies.
- [ ] Analytics events contain no direct identifiers unless disclosed and consented.
- [ ] New stores, queues, caches and indexes are listed with their retention and deletion path.
- [ ] Deletion propagates: soft delete is followed by hard delete or anonymization within the
      stated period; derived data (exports, embeddings, warehouse copies) is covered.
- [ ] Test fixtures and seeds use synthetic data, never production dumps.
- [ ] Non-production environments do not receive real personal data unless masked.
- [ ] Third-party SDKs are loaded only after consent where required, with data collection minimized.
- [ ] LLM features: personal data sent to a model is minimized or redacted, the provider's
      retention and training terms are known, and outputs are not stored longer than needed.

## 4. Report

```
[risk: high|medium|low] <title>
data: <elements and class>   ·   where: <file, store, flow>
issue: <what violates minimization, retention, protection, sharing or rights>
fix: <concrete change>   ·   needs human/DPO decision: <yes — what | no>
refs: <LGPD art. / GDPR art. / other — only articles you are sure of>
```

High-risk processing (large-scale sensitive data, systematic monitoring, profiling with
significant effects, new AI processing of personal data) needs a data protection impact
assessment: tell the human; do not decide it yourself.
