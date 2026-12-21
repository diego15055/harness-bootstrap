# Data pipelines and machine learning

Rules for batch and streaming data pipelines, analytics models and ML training and serving. `DATA-*` rules activate for `data-pipeline` and `ml-model` components; `ML-*` rules activate for `ml-model` components. Cross-cutting privacy and security rules come from their own packs.

## Contracts and pipeline correctness

### DATA-01 · MUST · Data is validated against a declared contract at ingestion
- scope: @data-pipeline, @ml-model
- verify: ci:data-quality, test:**/test_*, review
- refs: Open Data Contract Standard (ODCS)
- tier: mvp
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, contracts, schema

Every source and published dataset has a versioned schema or contract owned by its producer (ODCS, JSON Schema, Avro/Protobuf with a schema registry, dbt model contracts, pandera or Pydantic models). Validate on ingestion: types, required fields, enums, ranges and keys. Invalid records go to a quarantine or dead-letter table with the reason — never silently dropped or coerced. Breaking schema changes ship as a new version with consumer sign-off. Exception: raw landing zones that production consumers never read directly.

### DATA-02 · MUST · Pipeline tasks are idempotent and deterministic
- scope: @data-pipeline, @ml-model
- verify: test:**/test_*, review
- tier: mvp
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, idempotency, partitioning

Re-running a task for the same logical interval yields the same output with no duplicates: write by partition overwrite, `MERGE`/upsert on natural keys, or transactional table formats (Delta Lake, Apache Iceberg, Apache Hudi) — never blind appends. Partition by the logical interval the orchestrator passes (`data_interval_start`, `ds`), never by `now()`. Outputs depend only on inputs and parameters; sampling is seeded. Tests run a task twice and compare outputs. Exception: append-only event logs deduplicated downstream on a unique event ID.

### DATA-03 · MUST · Backfills are scoped, rehearsed and approved
- scope: @data-pipeline, @ml-model
- verify: guard:destructive-sql, review
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, backfill, safety

Run backfills per partition range with bounded concurrency, first into an isolated or shadow target, and compare row counts, key coverage and aggregates with the current output before swapping. Full-table rewrites, `DROP`, `TRUNCATE` or `DELETE` without a partition predicate in shared environments require a written plan, a snapshot or time-travel restore point, and human approval. Notify downstream owners before and after. Exception: development and sandbox datasets.

### DATA-04 · MUST · Every published dataset has automated quality tests
- scope: @data-pipeline, @ml-model
- verify: ci:data-quality, review
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, quality, testing

Each table or model declares tests (dbt tests, Great Expectations, Soda, pandera, Deequ): primary-key uniqueness and not-null, accepted values, referential integrity, freshness, and volume anomaly checks. Tests run in CI on sample data and in production after every run; blocking failures stop downstream publication. New columns ship with their tests. Exception: none.

### DATA-05 · MUST · Personal data is classified and masked outside production
- scope: @data-pipeline, @ml-model
- verify: guard:pii-logging, skill:privacy-review, review
- refs: GDPR Art. 25; GDPR Art. 32; LGPD Art. 46
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, pii, masking

Tag every column holding personal or sensitive data with its classification (catalog tags, dbt `meta`, schema annotations). Non-production environments use masked, tokenized or synthetic data — never raw production copies. Shared warehouses apply column-level access control or dynamic masking; row samples with personal data never appear in logs, notebook outputs or tickets. Retention limits and deletion requests propagate to derived datasets. Exception: none.

### DATA-06 · MUST · Event time, processing time and late-arriving data are handled explicitly
- scope: @data-pipeline, @ml-model
- verify: test:**/test_*, review
- refs: Akidau et al., The Dataflow Model (PVLDB 2015)
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, time, late-data

Every record carries its event time and its ingestion time as separate fields; windows, partitions and aggregations use event time unless a metric is explicitly about processing. Declare a lateness policy per source — a streaming watermark with allowed lateness, or a batch lookback that reprocesses the last N partitions — and route records later than the policy to a late-data table with an alert, never silently into the wrong partition. Tests feed late and out-of-order records and assert where they land. Exception: sources whose contract guarantees ordered, on-time delivery.

### DATA-07 · MUST · Notebooks are not production code
- scope: @data-pipeline, @ml-model, **/*.ipynb
- verify: lint:nbstripout, review
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, notebooks

Scheduled jobs run versioned, tested modules from the orchestrator; a notebook is never the production artifact. Notebooks are for exploration and reports: reusable logic moves into the package with tests, and notebooks are committed with outputs stripped (nbstripout via pre-commit), since outputs can contain data and secrets. Exception: platform-managed notebook jobs that only call tested library code, are parameterized, and are code-reviewed.

### DATA-08 · MUST · Datasets and credentials stay out of Git
- scope: @data-pipeline, @ml-model
- verify: guard:secrets, guard:env-files, review
- tier: commercial
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, secrets, storage

Data files, extracts, dumps and model weights live in object storage or data versioning (DVC, lakeFS, table time travel) referenced by version or hash; `.gitignore` covers data directories, dumps, pickles and checkpoints. Warehouse and connection credentials come from a secret manager or workload identity — never from notebooks, literal values in `profiles.yml` or code. Exception: small synthetic test fixtures (under 1 MB) in the test directory.

### DATA-09 · SHOULD · Lineage, ownership and freshness SLAs are recorded
- scope: @data-pipeline, @ml-model
- verify: review
- refs: OpenLineage
- tier: critical
- when: archetype:data-pipeline|archetype:ml-model
- tags: data, lineage, ownership

Pipelines emit lineage from source to consumer (OpenLineage, the dbt manifest, catalog integration) so the impact of a change is computable before merge. Every dataset has an owner, a freshness SLA and documented consumers; SLA breaches alert the owner. Schema or semantic changes are announced to consumers through the catalog before release. Exception: none.

## Machine learning

### ML-01 · MUST · Training runs are reproducible from recorded inputs
- scope: @ml-model
- verify: guard:deps-pinning, review
- refs: Breck et al., The ML Test Score (IEEE Big Data 2017); Sculley et al., Hidden Technical Debt in Machine Learning Systems (NeurIPS 2015)
- tier: mvp
- when: archetype:ml-model
- tags: ml, reproducibility

Every run records the code commit SHA, the data snapshot ID or hash (DVC, lakeFS, table version), the locked environment (lockfile or container digest, CUDA and driver versions), hyperparameters, and seeds for every RNG (Python, NumPy, framework, data loader). Enable deterministic modes where affordable and document residual nondeterminism (e.g., GPU kernels). Exception: none — a run that cannot be reproduced cannot be promoted.

### ML-02 · MUST · Experiments are tracked
- scope: @ml-model
- verify: ci:model-gate, review
- tier: commercial
- when: archetype:ml-model
- tags: ml, experiment-tracking

Every training and evaluation run logs to the tracking system (MLflow, Weights & Biases, Vertex AI or SageMaker Experiments, Neptune): parameters, metrics, data version, code SHA, environment, artifacts and who or which agent launched it. Results quoted in PRs, ADRs or model cards link to their run. No metric is reported from an untracked notebook. Exception: none.

### ML-03 · MUST · Models are versioned in a registry and served by explicit version
- scope: @ml-model
- verify: ci:model-gate, review
- tier: commercial
- when: archetype:ml-model
- tags: ml, registry, versioning

Promotable models live in a model registry (MLflow, Vertex AI, SageMaker, a private Hugging Face hub) as immutable versions linked to their run, data and evaluation. Serving and batch scoring load an explicit version or an approved alias — never "the latest file in a bucket". Promotion between stages is a recorded, reviewed action, and rollback means re-pointing to the previous version. Exception: none.

### ML-04 · MUST · Promotion is gated by evaluation on a held-out set
- scope: @ml-model
- verify: ci:model-gate, test:**/test_*, review
- refs: Breck et al., The ML Test Score (IEEE Big Data 2017)
- tier: mvp
- when: archetype:ml-model
- tags: ml, evaluation, gates

Before promotion, evaluate on a held-out test set never used for training, feature selection or tuning. Compare against the current production model and a simple baseline using metric thresholds declared before the run, including per-slice metrics for important segments; the gate fails automatically on regression. Store results in the registry. Exception: the first production model, which must still beat the baseline.

### ML-05 · MUST · Data leakage is prevented by construction
- scope: @ml-model
- verify: test:**/test_*, review
- refs: Kaufman et al., Leakage in Data Mining: Formulation, Detection, and Avoidance (ACM TKDD 2012)
- tier: commercial
- when: archetype:ml-model
- tags: ml, leakage, splits

Split by time for temporal problems and by entity (user, patient, device) when rows are correlated; deduplicate across splits. Features use only information available at prediction time (point-in-time joins). Fit scalers, encoders and imputers on the training split only, inside the pipeline. Tests assert no entity overlap between splits and no feature timestamps after the label time. Exception: none.

### ML-06 · MUST · Training and serving share one feature implementation
- scope: @ml-model
- verify: test:**/test_*, review
- refs: Breck et al., The ML Test Score (IEEE Big Data 2017)
- tier: commercial
- when: archetype:ml-model
- tags: ml, training-serving-skew, features

Feature transformations are a single versioned implementation used by both training and serving (feature store, shared library, exported preprocessing graph) — never hand-reimplemented in another language or service. A parity test runs sampled production requests through both paths and asserts equal features; production monitors feature distributions against training data. Exception: none.

### ML-07 · MUST · Model artifacts are loaded safely and serving inputs are validated
- scope: @ml-model
- verify: guard:dangerous-code, test:**/test_*, review
- refs: CWE-502; OWASP Machine Learning Security Top Ten
- tier: commercial
- when: archetype:ml-model
- tags: ml, supply-chain, serving

Never `pickle.load`, `joblib.load` or `torch.load(weights_only=False)` artifacts from untrusted or unverified sources; prefer `safetensors` or ONNX, verify artifact hashes or signatures from the registry, and pin third-party model revisions by commit. Serving validates request schema, types and ranges, rejects out-of-domain inputs, and falls back safely (previous model or rule-based default) on errors and timeouts. Exception: none.

### ML-08 · MUST · Models that affect people get a documented fairness review
- scope: @ml-model
- verify: ci:model-gate, review
- refs: NIST AI RMF 1.0 (NIST AI 100-1); Regulation (EU) 2024/1689 (AI Act); ISO/IEC 42001:2023
- tier: commercial
- when: archetype:ml-model
- tags: ml, fairness, responsible-ai

When outputs influence decisions about people (credit, hiring, insurance, health, pricing, moderation, access), report metrics sliced by relevant groups and their proxies, with fairness criteria and thresholds chosen and justified before evaluation; the gate fails on unjustified disparities. A named human owner signs off. High-risk uses under the EU AI Act also need risk management, human oversight and logging. Exception: models with no person-level impact, declared in the model card.

### ML-09 · MUST · Every promoted model has a model card
- scope: @ml-model
- verify: ci:model-gate, review
- refs: Mitchell et al., Model Cards for Model Reporting (FAT* 2019); Gebru et al., Datasheets for Datasets (CACM 2021)
- tier: commercial
- when: archetype:ml-model
- tags: ml, documentation

The registry entry or repository holds a model card: intended and out-of-scope uses, training and evaluation data (with a datasheet link), metrics overall and per slice, fairness findings, limitations, known failure modes, owner and retraining policy. The gate refuses promotion without an updated card. Exception: none.

### ML-10 · SHOULD · Production models are monitored for drift and decay
- scope: @ml-model
- verify: review
- refs: Breck et al., The ML Test Score (IEEE Big Data 2017)
- tier: critical
- when: archetype:ml-model
- tags: ml, monitoring, drift

Monitor input and feature drift (PSI, KS tests, embedding distance), prediction distribution, latency and errors, and join delayed labels to track live performance. Each model has alert thresholds, an owner, and documented retraining and rollback criteria. New versions run in shadow or canary mode before taking full traffic. Exception: none.
