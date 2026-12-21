# Progress log

Append-only handoff log between sessions and agents (CORE-08, DOC-04). Newest entry last;
`harness status` reads the last `## ` entry. Never edit earlier entries; never record secrets.
Format: skill `session-handoff`.

## {{date}} · harness-bootstrap · Harness installed ({{mode}})
- **Plan:** none
- **Changed:** harness/ (engine, config, rules, skills, policy), AGENTS.md, docs/, .githooks/, CI, agent adapters
- **Verify:** {{progress.verify}}
- **Decisions:** ADR-0001 (adopt the agent harness, tier `{{project.tier}}`)
- **Open:** {{progress.open}}
- **Next:** {{progress.next}}
