---
id: P9-42
title: Return pictures embedded in PDF attachments as image blocks
phase: 9
status: todo
priority: medium
depends_on: [P9-41]
adr: ["0019", "0020"]
lessons: [L-516]
owner: ""
---

# P9-42 — Return pictures embedded in PDF attachments as image blocks

## Goal
Slide decks exported to PDF are mostly pictures: `get_attachment` reads their text layer only, so a deck returns a few
hundred characters (live report, 2026-12-17). Word pictures already come back as image blocks (`image: N`, P9-38);
PDFs should work the same way. A Worker cannot render a page, so this is about the pictures embedded in the file, not
page screenshots.

## Scope (to refine before building)
- Find out what unpdf 3.1.0 offers to list and extract page images in a Worker without `nodejs_compat` (for example
  `extractImages`, which returns raw pixels), and what turning raw pixels into PNG costs in CPU and bundle size; or
  pass JPEG (`DCTDecode`) streams through as they are.
- The text gives `[image N]` markers per page, as Word does, and `image: N` returns that picture with image download
  on, with the checks of P9-24 (magic bytes, size within `imageMaxBytes` and the response cap, audited).
- Measure on an even sample of real PDFs (counts and timings only, L-516) before choosing limits.

## Acceptance criteria
- [ ] Refined scope and limits recorded here (ADR-0020 amended or a new ADR if the engine use changes).
- [ ] Pictures numbered in the text and returned by `image: N`; refused with image download off; tests for each check.
- [ ] Worker bundle, startup and CPU measured.
- [ ] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Security notes
THREAT_MODEL A8: more of PDF.js runs on attacker-supplied files (image decoding); bounded pictures, sizes and time.

## Out of scope
- OCR, rendering whole pages.
