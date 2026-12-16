---
id: P9-39
title: Read PDF attachments by their text layer
phase: 9
status: review
priority: high
depends_on: [P9-38]
adr: ["0015", "0020"]
lessons: [L-038, L-281, L-516]
owner: "claude (agent)"
---

# P9-39 — Read PDF attachments by their text layer

## Goal
PDFs are 4% of the latest 5,000 attachments on a real instance (types counted 2026-12-16) and `get_attachment` refused
them. Owner decision (2026-12-16): read them too, as the last step of the attachments batch.

## Scope
- `packages/core/src/convert/pdf.ts`: `pdfText` with unpdf 3.1.0 (pinned; serverless PDF.js): `%PDF-` header check,
  eval, font faces, XFA and WebAssembly off, `getTextContent` page by page (`## Page N`), at most 300 pages in
  15 seconds, the document destroyed after; password-protected, damaged and non-PDF files refused in our own words.
- `get_attachment` reads `application/pdf` with attachment download on; notes say only the text layer is read, when a
  PDF has none (scanned) and when pages were left out; `list_attachments` marks PDFs readable.
- unpdf added to `packages/core` and to the published CLI's dependencies.
- A workerd test of the converters (PDF, password, Word, ZIP bomb) through a probe Worker built by the Worker tests'
  setup.

## Acceptance criteria
- [x] Text of every page under a page heading; page cap with the count; caller bytes stay usable; not a PDF, damaged
  and password-protected refused without file text; time limit; no console output
  (`packages/core/test/convert/pdf.test.ts`).
- [x] Through the tool: text and notes, readable in the list, a scanned PDF explained, a locked PDF refused
  (`packages/core/test/tools/collaboration.test.ts`).
- [x] In workerd without `nodejs_compat`: PDF text, the password refusal, Word text and the ZIP bomb cap
  (`apps/worker/test/convert-workerd.test.ts`).
- [x] Live (counts and timings only): 10 PDFs sampled evenly (9 KiB to 2.5 MiB) return 378 to 52,000 characters; the
  largest converts in 366 ms with the event loop blocked at most 39 ms.
- [x] Worker bundle and startup measured: gzip 743 to 1,243 KiB, startup about 160 to 185 ms locally.
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Security notes
THREAT_MODEL A8 (P9-39 paragraph) and ADR-0020: a pinned PDF engine on attacker-supplied files, configured down to text
extraction; no eval path in the build; bounded pages and time; refusals in our own words; nothing written to stdout.

## Lessons applied
- L-038 — extracted text goes through the shaper and envelope.
- L-281 — the stored type and the header are both checked; sizes counted on the stream.
- L-516 — the engine was measured on real files (timings and counts) before the limits were chosen.

## Docs to update
- `docs/THREAT_MODEL.md` (A8), `docs/RESEARCH.md`, `docs/ARCHITECTURE.md`, `docs/reference/tool-catalogue.md`,
  `docs/guide/configuration.md`, tool reference, changeset.

## Out of scope
- OCR of scanned pages, PDF pictures, forms and annotations; the request timeout for slow downloads of large files.
