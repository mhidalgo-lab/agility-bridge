---
id: P9-34
title: Fix attachment downloads and read long work-item text in full
phase: 9
status: done
priority: high
depends_on: []
adr: ["0015"]
lessons: [L-038, L-333, L-515]
owner: "claude (agent)"
---

# P9-34 — Fix attachment downloads and read long work-item text in full

## Goal
A user of the production Worker reported that attachments on a work item could not be downloaded and that some text
bodies came back cut. A live check on 2026-12-15 (read-only token, no data recorded here) confirmed four causes:

1. `get_attachment` asks Agility for `attachments.img/<id>`, which answers `404` on the instance; the content endpoint is
   `attachment.img/<id>` (`200 text/plain` for the same id). Every text attachment failed with `AB_NOT_FOUND`. The
   path was taken from the developer library and marked *unverified* in `docs/RESEARCH.md` (P6-19).
2. The download is capped at `min(attachmentMaxBytes, maxResponseBytes)`. The reported attachment was a text file of
   about 530 KiB, above the 512 KiB response cap, so it would have been refused even with the right path, although the
   tool only ever returns a slice of at most 100,000 characters. The instance has no `ContentLength` on `Attachment`,
   so the early size check and the size column in `list_attachments` never apply there.
3. `list_attachments` does not say which attachments `get_attachment` can read: a PDF on the same epic is refused only
   after a second call.
4. `get_work_item` cuts its description and acceptance criteria at 4,000 characters (the per-value cap) with no way to
   read the rest, against ADR-0015 ("cuts end with a notice that says how to get the rest"). Rich-text tables also
   render badly: each cell becomes its own paragraph followed by a stray ` | `, which wastes the cap and hides the
   table's shape; an empty heading renders as a bare `##`.

## Scope
- The attachment content request uses `attachment.img/<id>`.
- `get_attachment` reads up to `attachmentMaxBytes` (the workspace setting, at most 8 MiB by policy), no longer clamped
  by `maxResponseBytes`: the text returned per step stays bounded by `max_characters` (at most 100,000) and the data
  block cap.
- `list_attachments` marks each row `readable: true|false` when the workspace allows download (type in the allowed
  list), and says in a note that the others cannot be read through the server.
- `get_work_item` shows the description and acceptance criteria as text blocks (as `get_attachment` does) up to 20,000
  characters each, within ADR-0015's data block cap; a longer text is cut with `partial: true` and a note naming the
  field and saying to open the item in Agility.
- Rich text: table rows render as `| a | b |` lines with paragraph and line breaks inside a cell collapsed to spaces;
  empty headings are dropped.

## Acceptance criteria
- [x] The client requests `attachment.img/<id>` (`packages/core` client test), and `get_attachment` returns a text
  attachment larger than `maxResponseBytes` but within `attachmentMaxBytes`, in slices (tool test).
- [x] An attachment over `attachmentMaxBytes` is still refused, on the stream and on a declared size; type, scope,
  budget and audit checks are unchanged (existing negative tests still pass).
- [x] `list_attachments` marks rows readable or not, and says nothing about readability when download is off.
- [x] `get_work_item` returns a 10,000-character description whole, and cuts a longer-than-20,000 one with
  `partial: true` and a note (tool tests); `structuredContent` carries the same shown text.
- [x] Tables and empty headings convert as described (`text.ts` tests).
- [x] Live: the reported attachment downloads through the server, and a long description comes back whole (checked by
  hand, nothing recorded).
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green; generated references refreshed.

## Notes
- Live check on 2026-12-15 with the server code, against the reported items (only shapes recorded): the text
  attachment (about 530 KiB) lists as `readable` and reads in steps of 100,000 characters to its end; a PDF on another
  item of the same epic lists as `readable: false` with the note; the epic's description (HTML tables) comes back whole,
  one line per table row, not partial. A report of a cut epic description turned out to be an empty trailing heading
  stored in Agility, rendered as a bare `##`; the converter now drops it.
- Verified in production on 2026-12-16 after the homelab CI deployed main@2f37659 (14:12 UTC): through the production
  server the reported text attachment reads to its last character, and a PDF lists as `readable: false` with the note.
- This answers P6-19's endpoint question (spelling, response type, no `Content-Length` attribute, no range support);
  P6-19 itself (a sandbox run with synthetic uploads) is left as it is.

## Security notes
THREAT_MODEL A8: the download cap is the workspace's `attachmentMaxBytes` (policy maximum 8 MiB) instead of the
response cap; the stream is still cut at that size before decoding, and what reaches the caller is still a bounded,
cleaned, redacted and enveloped slice. The endpoint is now verified on a real instance. Work-item text is still
Agility-originated untrusted data and goes through the same shaper and envelope (L-038); only its length cap changes,
within ADR-0015's data block cap.

## Lessons applied
- L-038 — every output path (text blocks and `structuredContent`) goes through the shaper and envelope.
- L-333 — Agility error bodies stay out of the result.
- L-515 (new) — an *unverified* endpoint in RESEARCH.md is checked live before the tool that uses it is called done.

## Docs to update
- `docs/RESEARCH.md` (attachment endpoint verified, no `ContentLength` on the instance).
- `docs/THREAT_MODEL.md` (A8).
- `docs/reference/tools.md` (generated) and `docs/guide` pages that describe attachment limits, if any.
- `docs/LESSONS-LEARNED.md` (L-515).
- Changeset (published package changes).

## Out of scope
- Reading PDFs or other binary attachments (text extraction or returning them as resources): needs a decision on A8.
- Long comments in `get_conversations` (cut at 2,000 characters) and the 300-character cap of list tools, which point
  to `get_work_item` for the full text.
