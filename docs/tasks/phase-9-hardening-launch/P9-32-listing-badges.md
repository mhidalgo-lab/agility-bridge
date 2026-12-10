---
id: P9-32
title: README badges for the M8ven and mcprush listings
phase: 9
status: review
priority: low
depends_on: []
lessons: []
owner: "claude (agent)"
---

# P9-32 — README badges for the M8ven and mcprush listings

## Goal
The owner listed agility-bridge on [M8ven](https://m8ven.ai/mcp/mhidalgo-lab/agility-bridge) and
[mcprush](https://mcprush.com/to/agility-bridge-mcp). The README's badge row links to both listings, next to the npm,
CI, OpenSSF and license badges.

## Scope
- Add the M8ven score badge and the mcprush score badge (the small shield, as the listings provide it) to the README
  badge row.
- Mention both directories in `docs/guide/registry-listing.md` as owner-managed listings.

## Acceptance criteria
- [x] Both badge images answer `200` with `image/svg+xml` (checked 2026-12-10) and link to the listing pages.
- [x] The mcprush *card* badge (380×200) is not used: it does not fit a row of 20 px shields.
- [x] `docs/guide/registry-listing.md` names the two directories and says they are managed by the owner.

## Notes
- On 2026-12-10 the M8ven badge read "C · Emerging" for commit `cbe7ec6` (analysed 2026-11-28); mcprush read
  "security A". Both are computed by the directories, not by this repository.

## Security notes
No code change. The badges are third-party images loaded by whoever views the README (as the existing shields are);
no data from this repository is sent to them.

## Lessons applied
None.

## Docs to update
- `README.md` (badge row).
- `docs/guide/registry-listing.md`.

## Out of scope
- Improving the M8ven grade (a separate task if the owner wants one).
- Listing on other directories.
