---
"agility-bridge": patch
---

Attachments and long work-item text (P9-34): `get_attachment` now downloads from `attachment.img/<id>`. The previous path answered 404 on Agility, so no attachment could be read. The download cap is now the workspace's `attachmentMaxBytes` instead of the response cap, so a text file larger than one response is read in steps. `list_attachments` marks each attachment `readable` when downloads are on. `get_work_item` shows the description and acceptance criteria as text blocks of up to 20,000 characters each (it was 4,000), and says when one is cut. Rich-text tables render as one `| a | b |` line per row, and empty headings are dropped.
