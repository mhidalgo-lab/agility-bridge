---
id: P9-37
title: Return HTML attachments as text
phase: 9
status: review
priority: medium
depends_on: [P9-36]
adr: ["0015"]
lessons: [L-038, L-281]
owner: "claude (agent)"
---

# P9-37 — Return HTML attachments as text

## Goal
About 8% of the latest 5,000 attachments on a real instance are HTML (types counted 2026-12-16), refused today because
HTML is an active type. Most are generated reports of about 800 KB, nearly all script and style, with a few thousand
characters of readable text near the end. The rich-text converter already turns HTML into safe text for descriptions;
used on the whole page, it returns that text.

## Scope
- `get_attachment` reads `text/html` and `application/xhtml+xml` attachments when attachment download is on: decoded as
  UTF-8, converted with the rich-text converter read whole (not cut at its 64K-character rich-text input cap), then
  sliced, cleaned, redacted and enveloped like any attachment text. `characters` and offsets count the converted text;
  `convertedFrom: html` says so.
- A note says when a page has almost no text outside its scripts (under 200 characters and under 1/50 of the page): it
  builds its content with JavaScript, which is never run.
- The client accepts an HTML response only when the caller asked for HTML; elsewhere an HTML answer is still the wrong
  instance.
- `list_attachments` marks HTML attachments readable.

## Acceptance criteria
- [x] An HTML attachment comes back as converted text without scripts, styles, attributes or tags; tables and headings
  convert as in rich text (`test/tools/collaboration.test.ts`).
- [x] A script-built page gets the note; a page whose text starts after 64K characters is read to its end.
- [x] An SVG attachment is still refused when listed; a text attachment answered with HTML is still the wrong instance.
- [x] Live: real HTML attachments return 1,000 to 10,000 characters of text (checked by hand, counts only).
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Notes
- Live (2026-12-16, counts only): 8 of the latest 400 HTML attachments, sampled evenly, returned 1,089 to 9,762
  characters; none was script-only. Cut at the rich-text cap (64K characters), the big ones gave no text at all.

## Security notes
THREAT_MODEL A8 (updated): HTML is converted, never returned as HTML; no new switch, since the conversion is the one
already applied to every description and comment. The converter is linear in its input; the input is bounded by
`attachmentMaxBytes`.

## Lessons applied
- L-038 — the converted text goes through the shaper and envelope.
- L-281 — type checked on the metadata and on the response, size counted on the stream.

## Docs to update
- `docs/THREAT_MODEL.md` (A8), `docs/reference/tool-catalogue.md`, `docs/guide/configuration.md`, changeset.

## Out of scope
- Running scripts or decoding data a page embeds for its scripts.
