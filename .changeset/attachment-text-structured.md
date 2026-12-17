---
'agility-bridge': patch
---

`get_attachment` now returns the text in `structuredContent.content` as well, inside the same untrusted-data envelope as
the text block. Clients that show only structured content (Claude Code among them) received the attachment's details
and no text. A step is shortened, with a note, when both copies would not fit the response limit, and an attachment
with no text says so.
