---
id: P9-48
title: Describe what is built, and what may come after 1.0
phase: 9
status: review
priority: medium
depends_on: []
adr: ["0001"]
lessons: [L-133, L-155]
owner: "claude (agent)"
---

# P9-48 — Describe what is built, and what may come after 1.0

## Goal
A reader can tell what is available, what is built but not verified live, and what is only an idea. An external project
review (2026-12-31) found a roadmap status of v0.6.0, an architecture page saying nothing was implemented, "Planned
features" in the README for shipped ones, and a tool count without the image tool.

## Scope
- README, ROADMAP, ARCHITECTURE and the tool catalogue describe the current state; the version is linked, not repeated.
- A test compares the catalogue's groups and counts with the registry.
- `docs/FUTURE.md`: candidate features after 1.0, what each needs first, and what stays out.

## Acceptance criteria
- [x] No top-level page calls a shipped feature planned, and the README says writes are not verified live.
- [x] The catalogue test fails when a tool or a count is missing.
- [x] The post-1.0 page is linked from the README and the roadmap and listed on the site.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
None: documentation and a test.

## Lessons applied
- L-133 — documentation that is checked does not drift.
- L-155 — the 40-tool cap is counted on the real registry.

## Docs to update
- `README.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/reference/tool-catalogue.md`, `docs/FUTURE.md`.

## Out of scope
- Task files for the post-1.0 candidates; each is written when it is chosen.
- The README status block for 1.0 (P9-08).
