---
id: P9-46
title: Flag every omission in quality_scan and get_asset_history
phase: 9
status: review
priority: high
depends_on: []
adr: ["0015"]
lessons: [L-033, L-122]
owner: "claude (agent)"
---

# P9-46 — Flag every omission in quality_scan and get_asset_history

## Goal
An agent can tell a complete answer from a cut one by reading `partial` and `truncated`. An external project review
(2026-12-31) found three cases where it could not; each was reproduced before the fix.

## Scope
- `quality_scan`: the cut of the combined list (two types under 50 that exceed it together) sets `truncated` and
  `partial`; `scanned` and `levels` count every item scored, not the items listed.
- `quality_scan` reads text up to the limit of `get_work_item` (one shared constant), so a scan and `work_item_quality`
  give the same score; an item whose text was still cut is marked `textCut` and makes the scan partial.
- `get_asset_history`: versions not read or without a usable timestamp set `partial` and are counted in `versions`;
  `versions.total` is what Agility returned; the oldest version kept after a cut is a baseline, never "the first version".

## Acceptance criteria
- [x] 30 stories and 30 defects: 50 listed, `scanned` 60, `truncated` and `partial` set; 25 and 25 stay complete.
- [x] Open-question markers after 4,000 characters give the same score in both quality reports.
- [x] A version cut and a missing timestamp each set `partial` when every row fits.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
None: no new request, field or scope; the longer text goes through the same cleaning as before and is only scored.

## Lessons applied
- L-033 — no silent omissions: `partial` and `notes`.
- L-122 — only versions of the requested asset count.
- New: L-520.

## Docs to update
- `docs/reference/tool-catalogue.md`, `docs/LESSONS-LEARNED.md`.

## Out of scope
- One completeness contract for every tool: a later change to the output contract.
- Reading histories larger than the response cap (P6-43).
