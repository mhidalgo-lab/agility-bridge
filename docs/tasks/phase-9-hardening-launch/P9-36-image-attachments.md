---
id: P9-36
title: Return image attachments as image blocks
phase: 9
status: review
priority: high
depends_on: [P9-34]
adr: ["0015", "0019"]
lessons: [L-038, L-281]
owner: "claude (agent)"
---

# P9-36 — Return image attachments as image blocks

## Goal
After P9-34, `get_attachment` reads text attachments only, about 2% of the latest 5,000 attachments on a real instance
(types counted 2026-12-16). Half of them are images (PNG 47%, JPEG 2%). `get_embedded_image` already returns pasted and
comment images as image blocks with type, magic-byte, size and audit checks; image attachments can reuse them.

## Scope
- `get_attachment` returns a PNG, JPEG, GIF or WebP attachment as an MCP image block when the workspace allows both
  attachment and image download. Same scope checks as for text (asset in scope, row is the attachment asked for on that
  asset); response type checked against the image types, bytes must say the same type, size within the image cap
  (`imageMaxBytes`, and the image must fit one response once base64-encoded); audited like any download.
- With image download off, an image attachment is refused on the metadata, before any content request, with a hint.
- `offset_characters` on an image is an input error (an image is returned whole).
- `list_attachments` marks image attachments `readable` only when image download is on too; the note lists the image
  types then.
- The handler picks a reader per stored type (text or image), so later readers (HTML, Office, PDF) plug in the same way.

## Acceptance criteria
- [x] An image attachment comes back as an image block with a text summary and the untrusted-picture note, and is
  audited (`test/tools/collaboration.test.ts`).
- [x] Refused with no content request when image download is off; refused with no image when the bytes are not the
  declared type, when the response type is not an image type, past the image cap, and with an offset.
- [x] `list_attachments` marks image attachments readable only with both switches.
- [x] Live: a PNG attachment on a work item comes back as a `image/png` block (`live/collaboration.live.test.ts`).
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Notes
- Live sizes (40 latest PNG attachments, bytes only): median about 112 KiB, largest about 280 KiB, all within today's
  image cap (about 372 KiB with the default 512 KiB response cap).
- Live types: `attachment.img/<id>` answers `image/png` and `image/jpeg` for attachments stored with those types.

## Security notes
THREAT_MODEL A8 (updated): two switches, each of which a grant can only turn off; same checks as P9-24's images. The
picture is attacker-controlled content (A1), returned with the untrusted-data note, never with a URL.

## Lessons applied
- L-038 — the summary and the note go through the shaper and envelope; the picture carries the untrusted note.
- L-281 — the type is checked on the metadata and on the response (and the bytes must agree), the size on the stream.

## Docs to update
- `docs/THREAT_MODEL.md` (A8), `docs/reference/tool-catalogue.md`, `docs/guide/configuration.md`, generated tool
  reference, changeset.

## Out of scope
- BMP and other image types (a handful on the instance), resizing large images.
