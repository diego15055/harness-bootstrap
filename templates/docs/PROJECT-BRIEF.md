# Project brief — {{project.name}}

> Kept by the agent during the harness-bootstrap interview; resumable at any time. Each answer
> records its origin: `user` (stated by a human), `detected` (evidence from the repository) or
> `assumed` (agent default the human accepted). Never record secrets here.

## Summary

{{project.summary}}

- **Mode:** {{mode}} · **Tier:** {{project.tier}} · **Languages:** code `{{project.languages.code}}`, docs `{{project.languages.docs}}`, conversation `{{project.languages.conversation}}`

## Interview answers

| id | question | answer | origin |
| :--- | :--- | :--- | :--- |
{{brief.answersTable}}

## Derived plan (approved at gate G1)

- **v1 scope (in):** {{brief.scopeIn}}
- **Out of scope (explicit brake — CORE-01, DOM-04):** {{brief.scopeOut}}
- **Business invariants → `DOM-*` rules:** {{brief.invariants}}
- **Components:** {{brief.components}}
- **Flags:** {{brief.flags}}
- **Agents:** {{brief.agents}}
- **Approved by:** {{brief.approvedBy}}
