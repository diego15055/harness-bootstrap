# Infrastructure, CI/CD and operations

Rules for infrastructure as code, CI/CD pipelines, container images, Kubernetes workloads and operational safety. IaC rules activate for `infra` components or Terraform/OpenTofu/Pulumi stacks; CI and container rules apply to every project but are served only for pipeline files and Dockerfiles through their scope; Kubernetes rules activate with `stack:kubernetes` or `stack:helm`.

## Infrastructure as code

### IAC-01 · MUST · The agent never applies infrastructure changes
- scope: @infra, @iac, **/*.tf
- verify: hook:pre-tool, review
- tier: mvp
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, agent-safety

Agents may write IaC and run `fmt`, `validate`, linters and `plan` against non-production with read-only credentials — never `terraform`/`tofu` `apply`, `destroy`, `import`, `state rm` or `state mv`, `pulumi up`/`destroy`, `cdk deploy`/`destroy`, `aws cloudformation deploy`, or `helm install`/`upgrade`/`uninstall` and `kubectl apply`/`delete` against shared clusters. The command policy (`harness/policy/commands.json`) denies these; applies run only from the pipeline (IAC-03). Exception: disposable local sandboxes (kind, k3d, LocalStack) explicitly allowlisted in the policy.

### IAC-02 · MUST · State is remote, locked, encrypted and never committed
- scope: @infra, @iac, **/*.tf
- verify: guard:secrets, review
- refs: Terraform documentation — Sensitive data in state
- tier: mvp
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, state

Use a remote backend with locking and encryption at rest (S3 with lockfile or DynamoDB locking, GCS, Azure Blob, HCP Terraform, Pulumi Cloud or a self-managed backend with a KMS secrets provider), versioning enabled, and access limited to the pipeline role and break-glass admins. Keep one state per environment and blast-radius unit. `*.tfstate*`, `.terraform/` and saved plan files are git-ignored — state contains secrets. Mark secret variables and outputs `sensitive = true`. Exception: none.

### IAC-03 · MUST · Changes ship through a reviewed plan applied only by the pipeline
- scope: @infra, @iac, @ci, **/*.tf
- verify: ci:iac-plan, review
- refs: NIST SP 800-53 Rev. 5 CM-3
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, change-control

Every PR publishes `plan` (or `pulumi preview`) output for each affected environment; reviewers approve the plan, not only the code. Apply runs only in CI/CD (Atlantis, HCP Terraform, Spacelift, or CI with protected environments and required reviewers) from the saved, reviewed plan, and fails if that plan is stale. No console ("ClickOps") changes outside documented break-glass procedures, which are codified within one business day. Exception: none.

### IAC-04 · MUST · IAM grants least privilege to each workload
- scope: @infra, @iac, **/*.tf
- verify: guard:iac-exposure, lint:checkov, review
- refs: NIST SP 800-53 Rev. 5 AC-6; CIS AWS Foundations Benchmark
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, iam, least-privilege

No `"Action": "*"`, no `"Resource": "*"` on write actions, no `*:*` roles, and no `AdministratorAccess`, `Owner` or `roles/owner` attached to workloads. Each workload gets its own role or identity with only the actions and resources it needs; prefer workload/managed identities over keys and never create long-lived user access keys. Cross-account trust is scoped by principal and conditions (source account, external ID, OIDC subject). Trim unused permissions with access analyzers. Exception: MFA-protected break-glass admin roles that alert on use.

### IAC-05 · MUST · No public exposure of admin ports or data stores
- scope: @infra, @iac, **/*.tf
- verify: guard:iac-exposure, lint:checkov, review
- refs: CIS AWS Foundations Benchmark; CIS Microsoft Azure Foundations Benchmark; CIS Google Cloud Platform Foundation Benchmark
- tier: mvp
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, network, exposure

Ingress from `0.0.0.0/0` or `::/0` is allowed only to load balancers and CDNs on ports 80/443. SSH, RDP, database, cache, queue, Kubernetes API and management ports are reachable only from private networks, bastions/SSM/IAP or VPN. Buckets, databases, snapshots and search clusters are private by default, with account-level public access blocks enabled. Exception: an intentionally public static-asset bucket behind a CDN, documented and tagged `public=true`.

### IAC-06 · MUST · Data is encrypted at rest and in transit
- scope: @infra, @iac, **/*.tf
- verify: guard:iac-exposure, lint:checkov, review
- refs: NIST SP 800-53 Rev. 5 SC-8; NIST SP 800-53 Rev. 5 SC-28
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, encryption

Enable encryption at rest on every volume, database, bucket, queue, snapshot and backup — with customer-managed KMS keys and rotation at critical tier. Enforce TLS 1.2+ on every endpoint and on internal traffic where the platform supports it (deny non-TLS requests by policy, `require_ssl`, minimum TLS version settings). Never disable encryption to simplify a migration. Exception: none.

### IAC-07 · MUST · Every resource is tagged with owner, environment and system
- scope: @infra, @iac, **/*.tf
- verify: lint:tflint, lint:checkov, review
- refs: NIST SP 800-53 Rev. 5 CM-8
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, tagging, ownership

Apply mandatory tags/labels — `owner`, `environment`, `system`, `cost-center`, `data-classification` — through provider default tags or a shared module, and fail CI when they are missing. Untagged resources found by drift or cost reports are treated as incidents and assigned an owner. Exception: resource types that do not support tags, listed in the module README.

### IAC-08 · MUST · Tool, provider and module versions are pinned
- scope: @infra, @iac, **/*.tf
- verify: guard:deps-pinning, lint:tflint, review
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, supply-chain, pinning

Pin Terraform/OpenTofu and providers with `required_version` and `required_providers`, and commit `.terraform.lock.hcl`. Reference modules by exact registry version or full commit SHA (`?ref=<sha>`), never a branch. Pulumi and CDK commit lockfiles with exact package versions. Upgrades arrive as Renovate/Dependabot PRs that include a plan. Exception: none.

### IAC-09 · MUST · Stateful resources are protected from accidental destruction
- scope: @infra, @iac, **/*.tf
- verify: ci:iac-plan, review
- tier: commercial
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, data-protection

Databases, buckets with data, KMS keys, DNS zones and state backends set deletion protection (`deletion_protection`, `prevent_destroy`, retain policies, resource locks). CI flags any plan that destroys or replaces a stateful resource and requires explicit human approval plus a confirmed, recent backup. Exception: ephemeral preview environments.

### IAC-10 · SHOULD · Drift is detected on a schedule and resolved in code
- scope: @infra, @iac, **/*.tf
- verify: ci:drift, review
- tier: critical
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, drift

A scheduled job runs `plan -detailed-exitcode` (or `pulumi preview --expect-no-changes`) against every environment and alerts the owner on drift. Drift is resolved by codifying or reverting the change — never silenced with `ignore_changes` unless the attribute is legitimately managed elsewhere and documented as such. Exception: none.

### IAC-11 · MUST · Audit logging is enabled, centralized and tamper-resistant
- scope: @infra, @iac, **/*.tf
- verify: guard:iac-exposure, lint:checkov, review
- refs: NIST SP 800-53 Rev. 5 AU-2; NIST SP 800-53 Rev. 5 AU-9; CIS AWS Foundations Benchmark
- tier: critical
- when: archetype:infra|stack:terraform|stack:opentofu|stack:pulumi
- tags: iac, audit, logging

Enable control-plane audit logs in every account, project and subscription (organization CloudTrail, Azure Activity Log, GCP Cloud Audit Logs including Data Access for sensitive stores), plus flow and access logs for sensitive networks and buckets. Ship them to a separate log-archive account with retention per policy, immutability (object lock) and restricted deletion. Alert on root or break-glass use and on any attempt to disable audit logging. Exception: none.

## CI/CD pipelines

### CI-01 · MUST · The pipeline is the source of truth for merge gates
- scope: @ci
- verify: ci:verify, review
- tier: commercial
- tags: ci, gates

Every gate the harness defines — `harness verify` (check, guards, lint, typecheck, tests, build) — runs in CI on every PR and is a required status check. Local hooks are a convenience and may be skipped; CI may not. A green local run never substitutes for a red pipeline, and a red pipeline is never merged around. Exception: none.

### CI-02 · MUST · Third-party actions and CI images are pinned to immutable references
- scope: @ci
- verify: guard:ci-hardening, lint:zizmor, review
- refs: GitHub Docs — Security hardening for GitHub Actions; OpenSSF Scorecard (Pinned-Dependencies)
- tier: mvp
- tags: ci, supply-chain, pinning

Reference actions by full 40-character commit SHA with a version comment (`uses: actions/checkout@<sha> # vX.Y.Z`), container images by digest, and GitLab includes or CircleCI orbs by exact version or SHA. Never `@main`, `@master`, a floating major tag like `@v4`, or `:latest`. Renovate or Dependabot proposes updates. Exception: actions owned by your own organization may be pinned to a protected release tag.

### CI-03 · MUST · Workflow tokens have minimal permissions
- scope: @ci
- verify: guard:ci-hardening, lint:zizmor, review
- refs: OpenSSF Scorecard (Token-Permissions); GitHub Docs — Automatic token authentication
- tier: mvp
- tags: ci, least-privilege

Declare `permissions: {}` or `contents: read` at the workflow top level and grant write scopes (`contents: write`, `packages: write`, `id-token: write`, `pull-requests: write`) only on the job that needs them. Set the repository and organization default token to read-only. On other CI systems, use scoped job tokens (GitLab job token allowlist) and never admin-scoped personal access tokens. Exception: none.

### CI-04 · MUST · Untrusted pull request code never runs with secrets or write tokens
- scope: @ci
- verify: guard:ci-hardening, lint:zizmor, review
- refs: GitHub Security Lab — Keeping your GitHub Actions and workflows secure Part 1: Preventing pwn requests; OpenSSF Scorecard (Dangerous-Workflow)
- tier: commercial
- tags: ci, pwn-request

Never combine `pull_request_target` or `workflow_run` with checking out, installing, building or executing the PR's code. Run untrusted code under `pull_request` (no secrets, read-only token); if a privileged follow-up is needed (labels, comments), pass data as artifacts and treat it as untrusted input. Fork PRs never reach self-hosted runners. Exception: `pull_request_target` workflows that only label or comment and never check out PR code.

### CI-05 · MUST · Event data is never interpolated into scripts
- scope: @ci
- verify: guard:ci-hardening, lint:zizmor, lint:actionlint
- refs: GitHub Security Lab — Keeping your GitHub Actions and workflows secure Part 2: Untrusted input; CWE-78
- tier: commercial
- tags: ci, injection

Never place attacker-controllable expressions — `${{ github.event.issue.title }}`, pull request title, body or `head.ref`, comment bodies, commit messages, `github.head_ref` — directly in `run:`, `actions/github-script` `script:` or any shell. Pass them through `env:` and reference them as quoted shell variables (`"$PR_TITLE"`). Apply the same rule to GitLab predefined variables carrying commit messages or merge request titles. Exception: none.

### CI-06 · MUST · CI authenticates to clouds and registries with OIDC, not long-lived keys
- scope: @ci
- verify: guard:secrets, review
- refs: GitHub Docs — About security hardening with OpenID Connect
- tier: commercial
- tags: ci, oidc, secrets

Use workload identity federation (CI OIDC → AWS IAM role, GCP Workload Identity Federation, Azure federated credentials; trusted publishing for npm and PyPI) instead of stored access keys. Trust policies restrict the token subject and audience to this repository and to protected branches or environments — never the whole organization or a wildcard. Delete legacy static keys once OIDC works. Exception: providers without OIDC support use short-lived, scoped, rotated secrets in environment-protected stores.

### CI-07 · MUST · Default branches are protected and governance paths have owners
- scope: @ci
- verify: review
- refs: OpenSSF Scorecard (Branch-Protection); OpenSSF Scorecard (Code-Review)
- tier: commercial
- tags: ci, governance, branch-protection

Default and release branches require pull requests, at least one approval from someone other than the author (two at critical tier), passing required checks and up-to-date branches, and block force-push and deletion — administrators included. `CODEOWNERS` assigns human owners to `harness/`, CI configuration, IaC and migrations, with code-owner review required. Production deploy environments require approval. Exception: none.

### CI-08 · SHOULD · Release artifacts carry provenance, signatures and an SBOM
- scope: @ci
- verify: ci:provenance, ci:sbom, review
- refs: SLSA v1.0 (Build L3); NTIA — The Minimum Elements For a Software Bill of Materials; CycloneDX; SPDX
- tier: critical
- tags: ci, supply-chain, slsa

Build release artifacts only in CI, on ephemeral isolated runners, from a tagged commit. Generate SLSA provenance (GitHub artifact attestations, `slsa-github-generator`, GitLab provenance) and sign images and packages with Sigstore (cosign keyless) or Notation. Produce a CycloneDX or SPDX SBOM per artifact and store it with the release. Deployments and admission controllers verify signature and provenance before running anything. Exception: none.

## Containers

### CTR-01 · MUST · Containers run as a non-root user
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*
- verify: guard:docker-hardening, lint:hadolint, review
- refs: CIS Docker Benchmark; NIST SP 800-190
- tier: mvp
- tags: containers, least-privilege

The final stage sets `USER` to a non-root numeric UID (e.g., `USER 10001:10001`, or the distroless `nonroot` user), and files the app writes are owned by that user. Listen on ports ≥ 1024. Exception: init or tooling images that genuinely need root, documented and never exposed to traffic.

### CTR-02 · MUST · Base images and build inputs are pinned and verified
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*
- verify: guard:docker-hardening, guard:deps-pinning, lint:hadolint
- refs: NIST SP 800-190; SLSA v1.0
- tier: commercial
- tags: containers, supply-chain, pinning

Reference base images by tag and digest (`FROM node:22-slim@sha256:…`) from trusted registries, updated by Renovate or Dependabot. Use `COPY`, not `ADD`, for local files; downloads in `RUN` pin the version and verify a checksum or signature — no `curl | sh`. Install language dependencies from lockfiles (`npm ci`, `pip install --require-hashes`, `go mod download`). Exception: none.

### CTR-03 · SHOULD · Runtime images are minimal and built in multiple stages
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*, **/.dockerignore
- verify: guard:docker-hardening, ci:image-scan, review
- refs: NIST SP 800-190
- tier: critical
- tags: containers, attack-surface

Build in one stage, run in another: the final image holds the app, its runtime and CA certificates only — distroless, Chainguard/Wolfi, `-slim`, Alpine or `scratch`. No compilers, package managers, shells or debugging tools in production images where the stack allows it. `.dockerignore` excludes `.git`, `.env*`, tests, local build output and credentials. Exception: runtimes that require a shell, documented in the Dockerfile.

### CTR-04 · MUST · No secrets in image layers, build args or environment defaults
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*
- verify: guard:docker-hardening, guard:secrets, review
- refs: CIS Docker Benchmark; NIST SP 800-190
- tier: mvp
- tags: containers, secrets

Never `COPY` `.env` files, keys or credentials; never pass secrets through `ARG` or `ENV` (they persist in image history and metadata); never delete a secret in a later layer expecting it to disappear. Use BuildKit secret mounts (`RUN --mount=type=secret,id=npmrc`) for build-time credentials and inject runtime secrets from the orchestrator or a secret manager. Exception: none.

### CTR-05 · SHOULD · Containers report health and shut down gracefully
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*
- verify: guard:docker-hardening, review
- tier: critical
- tags: containers, health, signals

Define `HEALTHCHECK` (or orchestrator probes, K8S-02) that reflects real readiness. Use exec-form `ENTRYPOINT`/`CMD` (`["node", "server.js"]`) so the application itself receives `SIGTERM` and can drain; never wrap it in a shell that swallows signals. Add an init (`tini`, `--init`) when the process spawns children, and keep the image's stop timeout above the application's drain deadline. Log to stdout/stderr, not files. Exception: one-shot job images need no healthcheck.

### CTR-06 · SHOULD · Containers run with a read-only root filesystem and no extra privileges
- scope: **/docker-compose*.yml, **/docker-compose*.yaml, **/compose.yml, **/compose.yaml, @iac
- verify: review
- refs: CIS Docker Benchmark; NIST SP 800-190
- tier: critical
- tags: containers, runtime-hardening

Run deployed containers with a read-only root filesystem (`read_only: true`) plus `tmpfs` for scratch paths, drop all capabilities and add back only what is required, set `no-new-privileges`, and never use `privileged: true`, host network or PID namespaces, or a mounted Docker socket. Kubernetes equivalents are in K8S-03. Exception: local development stacks that are never deployed.

### CTR-07 · MUST · Images are scanned in CI and rebuilt regularly
- scope: **/Dockerfile*, **/*.Dockerfile, **/*.dockerfile, **/Containerfile*, @ci
- verify: ci:image-scan, review
- refs: NIST SP 800-190
- tier: commercial
- tags: containers, vulnerabilities

CI scans every image (Trivy, Grype, Docker Scout or registry scanning) and fails on critical or high vulnerabilities that have a fix available; accepted risks go to a time-boxed, owner-signed ignore list with expiry. Images are rebuilt at least weekly or whenever the base image updates, even without code changes, and running images are re-scanned. Exception: none.

## Kubernetes

### K8S-01 · MUST · Every container declares resource requests and a memory limit
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: lint:kube-linter, review
- refs: Kubernetes documentation — Resource Management for Pods and Containers
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, resources

Set CPU and memory `requests` on every container, including init containers and sidecars, from measured usage, plus a memory `limit` (usually equal to the request). Decide CPU limits by policy and enforce namespace defaults with `LimitRange` and `ResourceQuota`. Make runtimes respect container limits (`-XX:MaxRAMPercentage`, `--max-old-space-size`, `GOMEMLIMIT`). Exception: none.

### K8S-02 · MUST · Long-running containers declare readiness, liveness and startup probes wired correctly
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: lint:kube-linter, review
- refs: Kubernetes documentation — Configure Liveness, Readiness and Startup Probes
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, probes

Every long-running container declares a `readinessProbe` pointed at the readiness endpoint (gates traffic) and a `livenessProbe` pointed at the liveness endpoint, which checks no downstream dependencies — never the same dependency-checking URL for both, which turns a database blip into cascading restarts. Use a `startupProbe` for slow boots instead of a long `initialDelaySeconds`, and set `timeoutSeconds`, `periodSeconds` and `failureThreshold` deliberately rather than by default. Exception: Jobs and CronJobs, which need no probes.

### K8S-03 · MUST · Workloads meet the Pod Security Standards restricted profile
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: lint:kube-linter, ci:k8s-policy, review
- refs: Kubernetes Pod Security Standards (Restricted); NSA/CISA Kubernetes Hardening Guidance; CIS Kubernetes Benchmark
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, pod-security

Application namespaces carry `pod-security.kubernetes.io/enforce: restricted`. Pods set `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]` and `seccompProfile.type: RuntimeDefault`, and additionally `readOnlyRootFilesystem: true` with `emptyDir` for scratch space. Forbidden: `privileged`, `hostNetwork`, `hostPID`, `hostIPC`, `hostPath` volumes and host ports. Exception: system namespaces (CNI, CSI, node agents) at `baseline` or `privileged`, isolated and documented.

### K8S-04 · MUST · Network traffic is default-deny with explicit allows
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: ci:k8s-policy, review
- refs: Kubernetes documentation — Network Policies; NSA/CISA Kubernetes Hardening Guidance
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, network

Every application namespace has a default-deny ingress and egress `NetworkPolicy` (or the CNI's equivalent policy), plus explicit policies for each required flow, DNS and allowed egress destinations. Confirm that the cluster's CNI actually enforces NetworkPolicy. Exception: none.

### K8S-05 · MUST · Secrets come from an external secret manager
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: guard:secrets, review
- refs: Kubernetes documentation — Good practices for Kubernetes Secrets
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, secrets

Never commit `Secret` manifests with real values (base64 is encoding, not encryption) or put secrets in ConfigMaps, Helm values or literal env vars. Sync from a secret manager (External Secrets Operator, Secrets Store CSI Driver, Vault Agent) or commit only encrypted material (Sealed Secrets, SOPS). Enable etcd encryption at rest and restrict `get`/`list` on Secrets through RBAC. Exception: none.

### K8S-06 · MUST · Each workload has its own least-privilege identity
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: lint:kube-linter, review
- refs: Kubernetes documentation — Role Based Access Control Good Practices
- tier: commercial
- when: stack:kubernetes|stack:helm
- tags: kubernetes, rbac, identity

Each workload has a dedicated `ServiceAccount` with `automountServiceAccountToken: false` unless it calls the Kubernetes API. RBAC uses namespaced `Role`s with explicit verbs and resources — no `cluster-admin` bindings for applications, no `*` verbs or resources, no `escalate`, `bind` or `impersonate`. Cloud access goes through workload identity (EKS Pod Identity or IRSA, GKE Workload Identity, Azure Workload Identity), never mounted keys. Exception: platform operators, reviewed by the platform owner.

### K8S-07 · SHOULD · Workloads survive disruption and roll out without losing capacity
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: lint:kube-linter, review
- tier: critical
- when: stack:kubernetes|stack:helm
- tags: kubernetes, availability

Production workloads run at least two replicas spread across zones (`topologySpreadConstraints`), with a `PodDisruptionBudget`, a rolling-update strategy that keeps capacity, and a `preStop` hook plus `terminationGracePeriodSeconds` long enough to drain connections. Images are referenced by digest. Exception: singleton controllers using leader election.

### K8S-08 · SHOULD · Admission control enforces cluster policy
- scope: @iac, **/k8s/**, **/kubernetes/**, **/charts/**, **/helm/**, **/manifests/**, **/kustomization.yaml
- verify: ci:k8s-policy, review
- refs: NSA/CISA Kubernetes Hardening Guidance; CIS Kubernetes Benchmark
- tier: critical
- when: stack:kubernetes|stack:helm
- tags: kubernetes, admission, policy-as-code

An admission policy engine (ValidatingAdmissionPolicy, Kyverno or OPA Gatekeeper) enforces the rules of this section at deploy time: registry allowlist, image signature verification, required labels, resource requests, and the restricted security context. The same policies run in CI against rendered manifests (`helm template`, `kustomize build`) so violations fail before merge. Exception: system namespaces, with explicit, reviewed policy exemptions.

## Operations

### OPS-01 · MUST · Environments are isolated from each other
- scope: @infra, @iac, @ci
- verify: review
- tier: commercial
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:web-frontend|archetype:data-pipeline|archetype:ml-model
- tags: ops, environments

Production, staging and development live in separate accounts, projects or subscriptions (or clusters), with separate state, credentials, secrets, networks and identity-provider clients. No credential works in more than one environment, and no network path leads from lower environments into production. Production data is never copied to lower environments unless irreversibly masked or replaced by synthetic data. Exception: shared organization-level services (DNS, log archive, registry) with read-only cross-environment access.

### OPS-02 · MUST · Every deploy is reversible with a known rollback path
- scope: @ci, @infra, @iac, @migrations
- verify: review
- refs: Google — Site Reliability Engineering (O'Reilly, 2016)
- tier: commercial
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:web-frontend|archetype:data-pipeline|archetype:ml-model
- tags: ops, deploy, rollback

Deploy immutable, versioned artifacts so rollback means redeploying the previous version. Schema and contract changes stay backward compatible for at least one release (expand → migrate → contract), so code can roll back without rolling back data. Each deploy PR states the rollback step and the signal that triggers it; automate rollback on failed health checks where the platform supports it. Exception: irreversible data migrations, which need an ADR, a verified backup and a human-run plan.

### OPS-03 · SHOULD · Risky changes ship dark behind feature flags
- scope: @all
- verify: review
- tier: critical
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:web-frontend|archetype:data-pipeline|archetype:ml-model
- tags: ops, feature-flags, progressive-delivery

Changes to payments, authentication, data models, pricing or high-traffic paths deploy behind a flag (an OpenFeature-compatible provider or configuration) that defaults off, roll out progressively (internal → percentage → everyone), and keep a kill switch that works without a deploy. Every flag has an owner and a removal date; stale flags are deleted. Exception: changes protected by automated canary analysis with automatic rollback.

### OPS-04 · MUST · Systems of record have automated, isolated backups
- scope: @infra, @iac, **/*.tf
- verify: lint:checkov, review
- refs: NIST SP 800-53 Rev. 5 CP-9
- tier: commercial
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:data-pipeline
- tags: ops, backup

Every system of record has automated, encrypted backups with point-in-time recovery where supported, copied to a separate account or region with immutability (object lock, vault lock), so a compromised production credential cannot delete them. RPO and retention are defined per data store and recorded next to its IaC. Exception: data that is fully reproducible from another backed-up source, documented as such.

### OPS-05 · MUST · Restores are tested on a schedule against RPO and RTO targets
- scope: @infra, @iac, @docs
- verify: ci:restore-test, review
- refs: NIST SP 800-53 Rev. 5 CP-4; NIST SP 800-53 Rev. 5 CP-10
- tier: critical
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:data-pipeline
- tags: ops, backup, disaster-recovery

At least quarterly, restore each system of record into an isolated environment, time it against the RTO, verify data integrity with checks (row counts, checksums, application smoke tests), and record the result in `docs/`. A backup that has never been restored does not count. Failed or slow restores open an incident-level follow-up. Exception: none.

### OPS-06 · SHOULD · Incidents follow a defined response and end in a blameless postmortem that hardens the harness
- scope: @docs
- verify: review
- refs: Google — Site Reliability Engineering (O'Reilly, 2016); NIST SP 800-61
- tier: critical
- when: archetype:infra|archetype:backend-service|archetype:worker|archetype:web-frontend|archetype:data-pipeline|archetype:ml-model
- tags: ops, incidents, postmortems

Severity levels, on-call and incident-commander roles, communication channels and the security-incident path are documented in `docs/runbooks/incident-response.md`. Every high-severity incident gets a blameless postmortem within five business days: timeline, impact, root and contributing causes, and owned action items. Each action item that prevents recurrence lands as a guard, test or rule in the harness (`harness new guard|rule`), not only as a ticket. Exception: none.
