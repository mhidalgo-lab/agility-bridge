---
id: P9-49
title: Refuse pasted images with a shared credential unless the workspace accepts them
phase: 9
status: review
priority: high
depends_on: []
adr: ["0019", "0021"]
lessons: [L-506, L-121]
owner: "claude (agent)"
---

# P9-49 — Refuse pasted images with a shared credential unless the workspace accepts them

## Goal
The text of an item cannot make the bridge return an image from a project the workspace excludes.

## Scope
- `get_embedded_image` refuses `embedded.img` and `downloadblob.img` sources before the request when the credential is
  shared and the request is limited to projects.
- Workspace limit `sharedCredentialImages`, off by default, which a grant can only turn off; shown in the admin panel.

## Acceptance criteria
- [x] Shared credential and project limit: refused, no image request (core and HTTP tests).
- [x] Accepted by the workspace, personal credential, no project limit, comment image: unchanged.
- [x] The switch does not turn image download on, and a grant cannot turn the switch on.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
T3, A8: closes a way for text in scope to widen the workspace's projects.

## Lessons applied
- L-506 — narrowed by L-521.
- L-121 — negative tests that fail without the guard.

## Docs to update
- ADR-0021, `docs/THREAT_MODEL.md` (A8), `docs/pending-decisions/phase-9.md` (D-373), `docs/LESSONS-LEARNED.md` (L-521),
  `docs/guide/admin-panel.md`, `docs/reference/tool-catalogue.md`.

## Out of scope
- Testing whether Agility refuses such an image itself: needs a tenant with a limited member.
