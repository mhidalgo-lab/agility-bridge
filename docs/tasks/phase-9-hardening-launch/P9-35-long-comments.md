---
id: P9-35
title: Show comments up to 4,000 characters in get_conversations
phase: 9
status: review
priority: medium
depends_on: [P9-34]
adr: ["0015"]
lessons: [L-038]
owner: "claude (agent)"
---

# P9-35 — Show comments up to 4,000 characters in `get_conversations`

## Goal
`get_conversations` cut each comment at 2,000 characters, with no way to read the rest. Across the latest 2,000
comments on a real instance (lengths only, checked 2026-12-16) the median was 85 characters, the 99th percentile 1,409,
10 comments (0.5%) were longer than 2,000 and none longer than 4,000. Raising the cap to ADR-0015's per-value maximum
returns every comment seen whole.

## Scope
- `get_conversations` shapes comment content with a 4,000-character cap (was 2,000). Longer comments are still cut and
  marked with `…`, with the shaper's note.

## Acceptance criteria
- [x] A comment of 3,500 characters comes back whole, and one of 5,000 is cut at 4,000 and marked
  (`test/tools/collaboration.test.ts`).
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Security notes
No change to scope, envelope or redaction: comment text is still untrusted data, cleaned, redacted and enveloped
(L-038). The block cap (24,000 characters) still bounds a page, which is cut at a row boundary with a cursor.

## Lessons applied
- L-038 — the comment text keeps going through the shaper and the envelope.

## Docs to update
- Changeset.

## Out of scope
- A way to read one comment past 4,000 characters (none seen on the instance).
