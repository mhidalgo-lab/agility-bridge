---
id: P9-41
title: Return attachment text in structured content for clients that show only that
phase: 9
status: done
priority: high
depends_on: [P9-39]
adr: ["0015"]
lessons: [L-018, L-038, L-325, L-517]
owner: "claude (agent)"
---

# P9-41 — Return attachment text in structured content for clients that show only that

## Goal
A live report (2026-12-17) after the attachments batch: `get_attachment` returned the size, the character count and
`nextOffset`, but no text, for text files and PDFs alike. Reproduced against production from Claude Code: a client that
shows the model only `structuredContent` when a result has it never sees the text block, and D-117 kept the text out
of `structuredContent`. Owner decision D-372 (supersedes D-117): carry the enveloped text there too.

## Scope
- `shapeOutput` returns each text block as enveloped, so a tool can put the exact same string in structured output.
- `get_attachment`: `structuredContent.content` is the enveloped slice (notice, markers and random id, the same string
  as the text block); the step is shortened so both copies fit `maxResponseBytes` less the room kept for the rest of
  the result, with a note, and `nextOffset` continues from there; an attachment with no text says so in a note.
- Output schema and description mention the structured copy; tool reference regenerated.

## Acceptance criteria
- [x] Structured `content` is the enveloped block, byte for byte the one in the text, and data cannot close the
  envelope in either copy (`packages/core/test/tools/collaboration.test.ts`).
- [x] A step of 100,000 three-byte characters is shortened to fit a 512 KiB response, says so, and the next step starts
  where it stopped.
- [x] An empty attachment says it has no text.
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.
- [x] After deploy (2026-12-17, main@11651d2): a text attachment, a PDF and a final 100,000-character step all return the text in `structuredContent.content` from a structured-only client.

## Security notes
THREAT_MODEL A8: the structured copy carries the same untrusted-data envelope as the text block (L-038), so a client
that forwards structured content keeps the markers; the doubled size is bounded by the response cap.

## Lessons applied
- L-018 — text and structured output together; L-517 — the structured copy is what some clients show.
- L-325 — superseded: the envelope, not the absence of text, is what protects the structured copy.

## Docs to update
- `docs/THREAT_MODEL.md` (A8), `docs/pending-decisions/phase-9.md` (D-372), `docs/LESSONS-LEARNED.md` (L-517), tool
  reference, changeset.

## Out of scope
- Pictures inside PDFs (P9-42).
