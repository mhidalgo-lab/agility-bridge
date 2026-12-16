---
"agility-bridge": minor
---

`get_attachment` (P9-38) now reads Word (`.docx`) and Excel (`.xlsx`) attachments as text: Word with headings, lists, tables and `[image N]` markers, Excel as CSV per sheet. With image download on, `image: N` returns picture N of a Word file as an image block. The default attachment size cap is now 8 MiB (was 1 MiB), because Word files are often larger than 1 MiB. See ADR-0020.
