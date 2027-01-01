# After 1.0

> Status: **ideas, not commitments** (2027-01-01). Nothing here is scheduled and nothing here blocks 1.0. What is left
> before 1.0 is in the [launch checklist](dev/launch-checklist.md); the [roadmap](ROADMAP.md) has the tasks.

An idea becomes work when a real user needs it. It then gets a task file ([how tasks work](tasks/README.md)), and an ADR
when it changes a decision or a [non-goal](ARCHITECTURE.md#1-goals-and-non-goals).

## Candidates, in suggested order

| # | Feature | What it gives you | Start with | Needs first |
|---|---|---|---|---|
| 1 | **One completeness contract** | Every tool says in the same fields what was read, what was left out and why, as of when, and how to get the rest. An agent no longer has to interpret notes. | The reports and history tools | An extension of the [output contract](adr/0015-tool-output-contract.md); added fields only, so clients keep working |
| 2 | **Flow and delivery measures** | Cycle time, throughput, ageing work and scope change, from recorded status changes | One team, one sprint range, read-only | Reading long histories (P6-43). A measure is refused, not guessed, when its data is incomplete |
| 3 | **Release readiness you configure** | Your own criteria (tests, dependencies, open defects by severity), each `met`, `not met` or `unknown` | Criteria on data the tools already read | Item 1. Today's `release_readiness` keeps its narrow meaning: is the backlog done? |
| 4 | **Reports that finish without the client** | A long report runs to the end when the client disconnects, and never runs twice | P8-36, already filed | The owner chooses the runner and creates its Cloudflare resources |
| 5 | **Access policy as code** | Compare the access you want with the access you have, see what would widen, and ask why a person cannot use a tool | A redacted, read-only comparison built on import/export | Secrets never enter the file; applying a change stays a separate, approved step |
| 6 | **Audit export** | Audit records sent continuously to your own log system, with delivery status and retention | One destination type, off by default | An adopter who needs it, and a threat-model entry for the new outbound path |
| 7 | **Links to code and releases** | From a work item to its pull requests, builds and deployments in GitHub or GitLab | Read-only status of links that already exist | An ADR: each system brings its own credentials and its own access limits |
| 8 | **Text from scanned documents (OCR)** | Text from scanned PDFs and screenshots, with the page it came from | A processor the operator chooses, off by default | Resource limits for hostile files, and explicit consent before a document leaves the server |
| 9 | **Agility OAuth2 sign-in** | Members connect without creating an access token | A check of what Agility's OAuth2 grants allow | Decision D-18 left this to be evaluated after 1.0; it supersedes part of [ADR-0014](adr/0014-supported-agility-installations.md) |

Smaller follow-ups already have tasks in the [roadmap](ROADMAP.md): pictures inside PDF files (P9-42), a date filter for
`standup_summary` (P6-55), sprint capacity (P6-50) and hour-based burndown (P6-49). They can land before or after 1.0.

## What stays out

These would change what agility-bridge is, so they need a new ADR and not just a task:

- A raw API passthrough, deleting assets, or changing many items at once.
- Writes without a person's approval as the default.
- A lasting copy or index of your Agility content.
- Webhooks and general background automation.
- A public service shared by unrelated organisations.
