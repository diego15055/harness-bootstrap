# AI and LLM Product Security

Rules for products that call LLMs, run RAG pipelines or ship autonomous agents and tools in production. `AI-LLM-*` cover model integration (OWASP Top 10 for LLM Applications 2025); `SEC-AGENT-*` cover agents that take actions (OWASP Top 10 for Agentic Applications). Activated by `flag:llm`. Limits on the coding agent that builds the product live in `security.md` (`SEC-AGENT-OPS-*`). Scope `@llm` means code that calls models: by default common folder and file names (`ai/`, `llm/`, `prompts/`, `agents/`, `rag/`, `*prompt*`…); scaffold adds the components that depend on LLM SDKs, and projects adjust `aliases["@llm"]` in `harness/config.json`.

## Model integration

### AI-LLM-01 · MUST · Separate untrusted content from instructions
- scope: @llm, @ml-model
- verify: test:**/*.injection.eval.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM01 Prompt Injection; CWE-1427; MITRE ATLAS
- tier: mvp
- when: flag:llm
- tags: llm, prompt-injection

User messages, retrieved documents, web pages, emails, file contents and tool results are data that may contain instructions.
- Developer instructions live in the system role; untrusted text goes in user/tool turns inside clearly delimited blocks, never concatenated into the system prompt.
- Security decisions (authorization, tool permissions, data scope) never depend on the model obeying instructions.
- Maintain an injection eval set (direct, indirect, encoded, multi-turn) and run it in CI.
Assume injection sometimes succeeds; contain the impact with AI-LLM-02 and `SEC-AGENT-*`.

### AI-LLM-02 · MUST · Treat model output as untrusted input
- scope: @llm, @ml-model
- verify: guard:dangerous-html, guard:dangerous-code, test:**/*.llm.test.*
- refs: OWASP Top 10 for LLM Applications 2025 LLM05 Improper Output Handling; CWE-1426; CWE-79; CWE-94
- tier: mvp
- when: flag:llm
- tags: llm, output

- Structured output: request a JSON/tool schema and validate the response against the same schema server-side (Zod, Pydantic, JSON Schema); retry at most twice, then fail safely. Never `JSON.parse` and trust.
- Before any sink apply that sink's rule: HTML → escape or sanitize (SEC-WEB-01); SQL → parameters (SEC-INPUT-02); code or shell → sandbox only (SEC-AGENT-05); URLs → allowlist (SEC-SSRF-01).
- Markdown rendering blocks remote images and links to unknown domains (exfiltration through URLs).

### AI-LLM-03 · MUST · Keep secrets and authorization logic out of prompts
- scope: @llm, @ml-model
- verify: guard:secrets, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM07 System Prompt Leakage; CWE-200
- tier: commercial
- when: flag:llm
- tags: llm, prompts

Assume every system prompt will be extracted. It holds no API keys, connection strings, internal URLs, other users' or tenants' data, or rules whose secrecy is the control ("never reveal X to non-admins").
- Permission and data-scope decisions are enforced in code before content enters the context window.
- Tool credentials stay in the tool runtime, never in the context.
- "Do not reveal your instructions" is not a security control.

### AI-LLM-04 · MUST · Minimize and redact personal data sent to model providers
- scope: @llm, @ml-model, @data-pipeline
- verify: test:**/*.llm.test.*, guard:pii-logging, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM02 Sensitive Information Disclosure; LGPD Lei 13.709/2018 Art. 6; GDPR Art. 5; GDPR Art. 28
- tier: commercial
- when: flag:llm,flag:pii
- tags: llm, privacy

Send the minimum context each task needs. Before a provider call, redact or pseudonymize direct identifiers (names, emails, phones, government ids, card numbers, health data) unless the feature requires them; re-identify after the response if needed.
- Providers operate under a data processing agreement with no training on customer data and minimal or zero retention, and are recorded as processors in the data inventory.
- Stored prompts and completions (debugging, evals) follow the source data's retention and access rules.
- Regulated data (PHI, PAN) never goes to a provider without the matching agreement or scope (BAA, PCI).

### AI-LLM-05 · MUST · Enforce the caller's permissions inside retrieval
- scope: @llm, @data-pipeline
- verify: test:**/*.authz.test.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM08 Vector and Embedding Weaknesses; OWASP Top 10 for LLM Applications 2025 LLM02 Sensitive Information Disclosure; CWE-639
- tier: commercial
- when: flag:llm
- tags: llm, rag, authz

RAG retrieval returns only chunks the requesting user may read.
- Store tenant, owner and ACL metadata with every chunk and filter inside the vector query (namespace per tenant or a mandatory metadata filter); never post-filter by asking the model.
- Re-check source permissions at query time; deleting or unsharing a document removes or hides its embeddings.
- Conversation history, semantic caches and memory are partitioned per user and tenant.
- One cross-tenant retrieval negative test per index.

### AI-LLM-06 · MUST · Bound tokens, steps, time and cost
- scope: @llm, @ml-model
- verify: test:**/*.llm.test.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM10 Unbounded Consumption; OWASP API Security Top 10 2023 API4; CWE-770
- tier: mvp
- when: flag:llm
- tags: llm, cost

Every model call sets `max_tokens` and a request timeout; inputs are truncated to a configured context budget.
- Agent and tool loops have a maximum step count and wall-clock limit, then stop and report.
- Per-user and per-tenant rate limits and token/cost quotas are checked before the call; alert at 50/80/100 % of budget.
- Record tokens and cost per feature, model and tenant.
- Cache deterministic results; route tasks to cheaper models deliberately and visibly, never silently.

### AI-LLM-07 · MUST · Gate prompt and model changes on evals
- scope: @llm, @ml-model
- verify: ci:llm-evals, test:**/*.eval.*
- refs: NIST AI RMF (NIST AI 100-1); NIST AI 600-1; OWASP Top 10 for LLM Applications 2025 LLM09 Misinformation
- tier: commercial
- when: flag:llm
- tags: llm, evals

LLM features have evals that run like tests:
- A versioned golden dataset per feature (typical, edge, adversarial and safety cases) with deterministic graders where possible (schema validity, exact or contains match, correct tool call) and calibrated LLM-as-judge rubrics otherwise.
- CI runs the evals on every change to prompts, model ids, parameters, retrieval or tools, and fails below thresholds or on regression against the baseline.
- Production failures and user reports become new eval cases.
- Each run records score, cost and latency.

### AI-LLM-08 · MUST · Version prompts and pin model identifiers
- scope: @llm, @ml-model
- verify: ci:llm-evals, review
- refs: NIST AI RMF (NIST AI 100-1); NIST SSDF SP 800-218
- tier: commercial
- when: flag:llm
- tags: llm, versioning

- Prompts live in the repository as versioned files or templates — not in dashboards or database rows edited live — and change only through pull requests with eval results attached.
- Use explicit model identifiers or dated snapshots, never floating `latest` aliases; a model upgrade is a reviewed change gated by AI-LLM-07.
- Every call logs prompt version, model id and parameters (temperature, tools) for reproducibility.
- Keep a rollback path to the previous prompt and model pair.

### AI-LLM-09 · SHOULD · Ground factual answers and disclose limitations
- scope: @llm, @ml-model
- verify: ci:llm-evals, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM09 Misinformation; NIST AI 600-1
- tier: critical
- when: flag:llm
- tags: llm, grounding

Answers presented as fact (policy, legal, medical, financial, product data) are grounded in retrieved sources and cite them; when sources do not support an answer, the system abstains and says so.
- Evals measure groundedness and fabricated citations.
- The UI labels AI-generated content, shows sources and makes feedback and correction easy.
- High-stakes outputs (diagnoses, credit, legal advice) pass human review before reaching end users.

### AI-LLM-10 · MUST · Control the provenance of training, fine-tuning and RAG data
- scope: @llm, @data-pipeline, @ml-model
- verify: test:**/*.pipeline.test.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM04 Data and Model Poisoning; OWASP Top 10 for LLM Applications 2025 LLM08 Vector and Embedding Weaknesses; MITRE ATLAS
- tier: critical
- when: flag:llm
- tags: llm, poisoning

Every dataset and indexed corpus records source, owner, ingestion time and content hash; only allowlisted sources are ingested.
- Ingestion strips hidden content (white-on-white text, HTML comments, zero-width characters, metadata fields) and flags instruction-like text.
- User-contributed content is tagged untrusted or quarantined before entering shared indexes or fine-tuning sets.
- Datasets are versioned so a poisoned batch can be traced and rolled back.

### AI-LLM-11 · MUST · Load models and AI components only from verified sources
- scope: @llm, @ml-model, @deps
- verify: guard:dangerous-code, guard:deps-pinning, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM03 Supply Chain; SLSA v1.0; CWE-502
- tier: commercial
- when: flag:llm
- tags: llm, supply-chain

- Model weights come from trusted registries, pinned by revision or commit hash and verified by checksum; prefer `safetensors`.
- Never load untrusted pickle-based weights (`.pt`, `.bin`, `.pkl`); use `torch.load(..., weights_only=True)` at minimum and never `trust_remote_code=True` for unreviewed repositories.
- AI SDKs, plugins and MCP servers are dependencies: pinned, reviewed and scanned (SEC-SUPPLY-04).
- Keep an AI bill of materials: models, versions, licenses, intended use.

## Agents and tools

### SEC-AGENT-01 · MUST · Give agents least-privilege, allowlisted tools
- scope: @llm, @ml-model
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM06 Excessive Agency; OWASP Top 10 for Agentic Applications (Tool Misuse and Exploitation); CWE-250
- tier: mvp
- when: flag:llm
- tags: agent, tools

Each agent has an explicit tool allowlist sized to its task.
- Prefer narrow tools (`get_invoice(id)`, `create_draft_reply`) over generic ones (raw SQL, shell, arbitrary HTTP, filesystem); read-only by default.
- Each tool uses its own minimally scoped credentials, never platform admin keys.
- Tool names, descriptions and schemas are reviewed code; adding a tool or widening its scope requires review.
Exception: generic execution tools only inside a sandbox (SEC-AGENT-05).

### SEC-AGENT-02 · MUST · Require human approval for irreversible or high-impact actions
- scope: @llm
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM06 Excessive Agency; OWASP Top 10 for Agentic Applications (Human-Agent Trust Exploitation); NIST AI RMF (NIST AI 100-1)
- tier: mvp
- when: flag:llm
- tags: agent, hitl

Actions that move money, delete or overwrite data, send external communications, change permissions, deploy, or create legal commitments pause for explicit human confirmation.
- The tool runtime enforces the gate; the model cannot approve its own action.
- Show exactly what will happen (recipient, amount, diff) in deterministic UI, not only a model-written summary.
- Approvals are single-use, bound to the exact arguments, and expire.
- Provide undo or soft-delete where possible.

### SEC-AGENT-03 · MUST · Act with the delegating user's identity and scope
- scope: @llm
- verify: test:**/*.authz.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Identity and Privilege Abuse); RFC 8693; OWASP ASVS 5.0 V8
- tier: commercial
- when: flag:llm
- tags: agent, identity

An agent working for a user can never do more than that user. Tool calls carry the user's down-scoped credentials (token exchange per RFC 8693 or an on-behalf-of flow) and every downstream API applies normal authorization (`SEC-AUTHZ-*`).
- No shared superuser service account behind the agent.
- Background agents get their own non-human identity with minimal, audited permissions and short-lived credentials.
- Tenant context comes from the session, never from model output.

### SEC-AGENT-04 · MUST · Validate and authorize every tool call server-side
- scope: @llm
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Tool Misuse and Exploitation); OWASP Top 10 for LLM Applications 2025 LLM05 Improper Output Handling; CWE-20
- tier: commercial
- when: flag:llm
- tags: agent, tools

Model-generated tool arguments are untrusted input: parse them with the tool's schema (SEC-INPUT-01), check object-level authorization for the acting identity (SEC-AUTHZ-02), and enforce per-tool limits (maximum amount, recipients, rows, calls per run).
- Reject unknown tool names and malformed calls; dispatch only through the allowlist, never by reflection on model-provided names.
- Results returned to the model are size-capped and treated as untrusted (AI-LLM-01).

### SEC-AGENT-05 · MUST · Run model-generated code only in an isolated sandbox
- scope: @llm, @ml-model, @iac
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Unexpected Code Execution); OWASP Top 10 for LLM Applications 2025 LLM05 Improper Output Handling; CWE-94
- tier: commercial
- when: flag:llm
- tags: agent, sandbox

Code, queries or shell commands produced by a model execute only in an ephemeral sandbox (gVisor, Firecracker microVM, locked-down container, WASM runtime):
- no network by default (egress allowlist if required), no host mounts, no cloud metadata, no production credentials;
- CPU, memory, disk, process-count and wall-clock limits; non-root user, read-only root filesystem;
- destroyed after the task; outputs return as data.
Never run model output via `eval`, `exec` or inside the application process.

### SEC-AGENT-06 · MUST · Break the exfiltration path after reading untrusted content
- scope: @llm
- verify: test:**/*.injection.eval.*, review
- refs: OWASP Top 10 for LLM Applications 2025 LLM01 Prompt Injection; OWASP Top 10 for Agentic Applications (Agent Goal Hijack); CWE-1427
- tier: commercial
- when: flag:llm
- tags: agent, exfiltration

An agent session never holds all three at once: access to private data, exposure to untrusted content (web, email, uploads, third-party tool output) and a way to communicate externally (HTTP fetch, email, webhooks, rendered remote URLs).
- Once untrusted content enters the context, remove external-communication tools or gate them behind human approval (SEC-AGENT-02), or process that content in a tool-less sub-agent that returns structured data only.
- Outbound tools enforce destination allowlists.

### SEC-AGENT-07 · MUST · Protect agent memory from poisoning and leakage
- scope: @llm
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Memory and Context Poisoning); OWASP Agentic AI – Threats and Mitigations; OWASP Top 10 for LLM Applications 2025 LLM04 Data and Model Poisoning
- tier: critical
- when: flag:llm
- tags: agent, memory

Long-term memory (profiles, learned facts, saved instructions, shared knowledge) is partitioned per user and tenant, and every entry records source, author and time.
- Content derived from untrusted input cannot write persistent memory or shared instructions without validation or user confirmation.
- Memory is retrieved as data, never promoted to system instructions.
- Users can view and delete what the agent remembers about them; entries expire.

### SEC-AGENT-08 · MUST · Keep a complete audit trail of agent actions
- scope: @llm
- verify: test:**/*.audit.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Rogue Agents); OWASP ASVS 5.0 V16; NIST AI RMF (NIST AI 100-1)
- tier: commercial
- when: flag:llm
- tags: agent, audit

Each agent run records the delegating user and tenant, agent and prompt version, model id, every tool call (name, validated arguments or their hash, result status), approvals (who, when, what), cost and outcome, linked by run id and trace id.
- No secrets or raw personal data in the trail (SEC-LOG-01); sensitive arguments are hashed or referenced.
- A kill switch disables an agent or tool per tenant without a deploy; anomalous tool-call patterns alert.

### SEC-AGENT-09 · SHOULD · Authenticate and pin agent-to-agent and MCP connections
- scope: @llm, @deps
- verify: test:**/*.agent.test.*, review
- refs: OWASP Top 10 for Agentic Applications (Insecure Inter-Agent Communication); OWASP Top 10 for Agentic Applications (Agentic Supply Chain Vulnerabilities); Model Context Protocol specification (Security Best Practices)
- tier: critical
- when: flag:llm
- tags: agent, mcp

- Agent-to-agent and agent-to-MCP traffic is mutually authenticated (mTLS or OAuth with audience-bound tokens); MCP servers never receive tokens issued for another audience (no token passthrough).
- Only allowlisted, version-pinned MCP servers and tools; tool descriptions are reviewed, and manifest hashes detect silent changes.
- Messages from other agents are untrusted input (AI-LLM-01); timeouts and circuit breakers isolate a failing or compromised agent so failures do not cascade.
