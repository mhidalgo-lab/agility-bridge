---
"agility-bridge": minor
---

`get_attachment` (P9-36) now returns PNG, JPEG, GIF and WebP attachments as image blocks when the workspace allows image download as well as attachment download, with the same checks as `get_embedded_image`. `list_attachments` marks them `readable` in that case.
