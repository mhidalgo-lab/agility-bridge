---
"agility-bridge": minor
---

`get_attachment` (P9-39) now reads PDF attachments by their text layer, page by page, with unpdf (a serverless build of PDF.js, eval off, at most 300 pages in 15 seconds). Scanned PDFs have no text layer and say so; password-protected ones are refused. See ADR-0020.
