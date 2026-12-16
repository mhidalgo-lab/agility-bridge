# ADR-0020 — Attachments in HTML, Office and PDF formats are converted to text on the server

- **Status:** accepted (owner, 2026-12-16, go-ahead for P9-36 … P9-39 after the P9-34 analysis)
- **Date:** 2026-12-16
- **Extends:** [ADR-0015](0015-tool-output-contract.md) (output contract) and [ADR-0019](0019-images-from-rich-text.md)
  (image blocks). Neither is edited; this record says what is added to `get_attachment`.
- **Related:** P6-04, D-08, P9-34, P9-36, P9-37, P9-38, P9-39, THREAT_MODEL A1, A8, L-281, L-516

## Context

`get_attachment` (P6-04) returned plain text types only: `text/plain`, `text/markdown`, `text/csv`, `application/json`.
On a real instance (types counted 2026-12-16, latest 5,000 attachments) those are about 2% of attachments. The rest:
images 50% (P9-36 returns them as image blocks), Word 25%, HTML 8%, ZIP and unknown binaries 7%, PDF 4%, video 2%,
Excel 2%. Sizes (byte counts of 30 samples each): Word median about 1 MiB, largest 3.7 MiB; PDF median 190 KiB, largest
3.7 MiB; Excel median 24 KiB. Large Word files are mostly screenshot containers: 2 to 10 pictures and almost no text.
The large HTML files are generated reports, nearly all script and style, with their text near the end.

## Decision

1. **Text only, extracted on the server.** HTML, Word (`.docx`), Excel (`.xlsx`) and PDF attachments are converted to
   plain text on the server and returned like any attachment text: sliced by `offset_characters` / `max_characters`,
   cleaned, redacted and inside the untrusted-data envelope. A file is never returned as a file, a resource, a link or
   HTML. Each step downloads and converts again; nothing is cached.
2. **Converters.**
   - HTML: the rich-text converter of descriptions (scripts, styles, comments, objects and attributes dropped), read
     whole (P9-37).
   - Word and Excel: a ZIP reader written on web-standard APIs (`DecompressionStream('deflate-raw')`, available on
     Workers and Node) and a small XML tokenizer, no new dependency. Word gives paragraphs, headings, list items, tables
     as `| a | b |` rows and `[image N]` markers; Excel gives one CSV block per sheet with shared and inline strings
     resolved, values as stored (P9-38). Relationship targets outside the archive, or outside `word/media/` and `xl/`,
     are never read; macros, embedded objects, headers, comments and tracked deletions are not read.
   - PDF: text extraction with `unpdf` (a serverless build of PDF.js), with evaluation turned off, no fonts or images
     decoded, page and time limits (P9-39).
3. **Bounds.** The download is capped by `attachmentMaxBytes`, whose default becomes 8 MiB (the policy maximum; a
   workspace or grant can lower it). A ZIP has at most 5,000 entries; one part inflates to at most 16 MiB and one file to
   at most 32 MiB in all, counted on the output stream whatever the archive declares; encrypted, multi-part and Zip64
   archives are refused. A refusal says why in our own words, never in text taken from the file.
4. **Pictures in a Word file** are returned one at a time as image blocks (`get_attachment` with `image: N`, the
   `[image N]` of the text) only when the workspace also allows image download, with ADR-0019's checks (magic bytes,
   allowed image types, size within the image cap).
5. **Switches.** The converters follow `attachmentDownload` (off by default, a grant can only turn it off): converting a
   format adds no data the caller could not already ask for, only a way to read it. Images, inside Word files or not,
   also need `imageDownload`.

## Alternatives considered

- **Pass the file through** as an MCP embedded resource and let the client read it. Rejected: client support for PDF or
  Office resources is unverified, and it would hand unparsed hostile files to every client.
- **A link to the file.** Rejected: A8 forbids fetching through a public link, and the link would carry access.
- **A switch per format.** Rejected for now: no deployment has asked for it, and every switch is a grant and admin-UI
  surface. Revisit if one does.
- **A general-purpose ZIP or Office library.** Rejected for Word and Excel: the parts read are few and simple, and a
  small reader keeps the bounds in our hands. PDF is different: its format is too large to read safely by hand, so a
  maintained engine is used, configured down to text extraction.

## Consequences

- About 40% of attachments become readable as text, and the pictures of Word files as images; together with P9-36,
  about 90%.
- The server now parses attacker-supplied binary formats. The parsers run on bounded input, return text only, and stay
  inside the per-call budget and the Worker's CPU limit; a damaged file is refused, never partly trusted.
- Spreadsheet values are shown as stored: dates as serial numbers, formulas by their last computed value. A note says
  so.
- `.doc`, `.xls`, `.pptx`, ZIP archives and video stay unreadable.
