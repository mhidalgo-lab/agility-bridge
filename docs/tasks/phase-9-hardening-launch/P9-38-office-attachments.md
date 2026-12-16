---
id: P9-38
title: Read Word and Excel attachments as text, and the pictures of Word files
phase: 9
status: review
priority: high
depends_on: [P9-37]
adr: ["0015", "0019", "0020"]
lessons: [L-038, L-281, L-516]
owner: "claude (agent)"
---

# P9-38 — Read Word and Excel attachments as text, and the pictures of Word files

## Goal
Word files are 25% of the latest 5,000 attachments on a real instance and Excel files 2% (types counted 2026-12-16);
`get_attachment` refused both. Large Word files turned out to be screenshot containers, so their pictures matter as
much as their text.

## Scope
- [ADR-0020](../../adr/0020-attachment-formats-converted-to-text.md): binary formats are converted to text on the
  server, never returned as files.
- `packages/core/src/convert/zip.ts`: a bounded ZIP reader on web-standard APIs (central directory, stored and deflated
  entries through `DecompressionStream('deflate-raw')`, output counted against the cap; encrypted, multi-part and
  Zip64 refused).
- `packages/core/src/convert/office.ts`: `.docx` to paragraphs, headings, list items, `| a | b |` table rows and
  `[image N]` markers; `.xlsx` to one CSV block per sheet with shared and inline strings, booleans and stored values;
  relationship targets only inside the archive.
- `get_attachment` reads both kinds with attachment download on; a note says spreadsheet values are shown as stored;
  `image: N` returns picture N of a Word file as an image block when image download is on too (image types and magic
  bytes checked, image cap).
- The default `attachmentMaxBytes` becomes 8 MiB (policy maximum) in core, stdio and the docs; the admin label says
  "Largest attachment read".

## Acceptance criteria
- [x] ZIP reader: stored and deflated entries; a ZIP bomb stops at the cap; not a ZIP, cut short, encrypted, too many
  entries, damaged data, Zip64 refused (`test/convert/office.test.ts`).
- [x] Word: headings, lists, tabs, breaks, tables, entities, tracked deletions and field codes left out; pictures
  numbered in reading order, external and escaping targets not read.
- [x] Excel: shared, inline, boolean and numeric cells, gaps, hidden sheets, CSV quoting; external and escaping
  relationship targets not read.
- [x] Through the tool: Word and Excel text, a damaged file refused in our own words, a picture by number only with
  image download, an SVG picture refused, a missing number explained (`test/tools/collaboration.test.ts`).
- [x] Live (counts only): 10 Word files sampled evenly return 19 to 46,000 characters; the 6 screenshot containers list
  2 to 10 pictures and return picture 1 as PNG (107 to 326 KiB); 10 Excel files return 1,400 to 30,000 characters.
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green (core, CLI and admin UI suites locally; full suite in CI).

## Security notes
THREAT_MODEL A8 (updated) and ADR-0020: bounded parsing of attacker-supplied archives, text output only, fixed part
names, no external references; pictures behind `imageDownload`. The larger default download cap changes memory and
bandwidth per call, not what is returned.

## Lessons applied
- L-038 — converted text goes through the shaper and envelope.
- L-281 — sizes counted on the stream (and on the inflated output), types checked twice, magic bytes for pictures.
- L-516 (new) — the converter was measured on real files before deciding what to return.

## Docs to update
- `docs/adr/0020-attachment-formats-converted-to-text.md` (new), `docs/THREAT_MODEL.md` (A8), `docs/RESEARCH.md`,
  `docs/reference/tool-catalogue.md`, `docs/guide/configuration.md`, `docs/LESSONS-LEARNED.md` (L-516), tool reference,
  changeset.

## Out of scope
- `.doc`, `.xls`, `.pptx`, ZIP archives, dates and number formats in spreadsheets, Word headers, footnotes and comments.
- PDF (P9-39).
