# Architecture — {{project.name}}

> The system **as it is now**. Plans and ADRs hold the future. Any change to components,
> dependencies, datastores, data ownership, trust boundaries or integrations updates this file and
> `harness/config.json` in the same change (DOC-03). Diagrams are text so they diff.

## Purpose

{{project.summary}}

## Components

| Component | Path | Archetype | Stack | May depend on |
| :--- | :--- | :--- | :--- | :--- |
{{architecture.componentsTable}}

## Dependency direction

```mermaid
flowchart LR
{{architecture.mermaid}}
```

`dependsOn` and `layers` in `harness/config.json` are the source of truth; the `boundaries` and
`layers` guards enforce them on every edit, commit and CI run. A new edge needs an ADR.
{{architecture.layers}}

## Trust boundaries

| Boundary | Who or what crosses it | Authentication | Authorization | Validation and limits |
| :--- | :--- | :--- | :--- | :--- |
| TODO(harness): e.g. Internet → api | browser, partner systems | OIDC access token | per-object, tenant from token | schema, size, rate limit |

## Data ownership

| Data | Owner component | Store | Classification | Retention and deletion |
| :--- | :--- | :--- | :--- | :--- |
| TODO(harness): e.g. accounts | api | postgres `accounts` | personal | until account deletion + 30 days |

Classification: public · internal · confidential · personal · sensitive (special category, financial, health, credentials).

## External integrations

| System | Direction | Protocol | Timeout and failure mode | Owner |
| :--- | :--- | :--- | :--- | :--- |
| TODO(harness) | | | | |

## Invariants

Business rules that must always hold (each becomes a `DOM-*` rule with a test):

- TODO(harness): e.g. "A repair starts only after the customer approves its quote."

## Decisions

Architecture decisions live in [`docs/adr/`](adr/). Start with
[ADR-0001](adr/0001-adopt-agent-harness.md).
