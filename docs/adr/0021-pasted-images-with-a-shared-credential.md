# ADR-0021 — Pasted images are not fetched with a shared credential in a project-limited workspace

- **Status:** accepted (owner, 2027-01-01)
- **Date:** 2027-01-01
- **Amends:** [ADR-0019](0019-images-from-rich-text.md), point 2 (authorization by reference). The rest of it stands.
- **Related:** P9-49, D-373, [ADR-0008](0008-access-model.md), THREAT_MODEL A8, T3, L-521

## Context

ADR-0019 lets the text of an item in scope authorize the images it shows. Anyone who can edit that item in Agility can
write any image id into the text. With a personal credential that is harmless: Agility serves only what the member could
open anyway. A shared credential may read more projects than the workspace allows, and then the text could widen the
workspace's scope, which no input may do (T3). Agility gives no reliable way to check: the `EmbeddedImages` relation is
empty for about half of the items with images, and looking an image up by its id returns nothing ([RESEARCH](../RESEARCH.md), 2026-11-14).
Whether Agility itself refuses the image to a member without access to its project is *unverified*.

## Decision

1. `get_embedded_image` refuses an image that is fetched by an id from the text (`embedded.img`, `downloadblob.img`) when
   the credential is shared and the request is limited to some projects. It refuses before requesting the image.
2. An administrator can accept the risk per workspace with the limit `sharedCredentialImages` (off by default; a grant can
   only turn it off). It is right when the shared member sees no project outside the workspace.
3. Not affected: personal credentials, images attached to comments (Agility ties them to the comment), image attachments
   (tied to their asset) and `data:` images (part of the text).

## Alternatives

- Checking ownership through `EmbeddedImages` and refusing the rest: would refuse about half of the legitimate images.
- Comparing the projects the credential reached when it was last validated: goes stale when the member gains a project.
- Documenting the risk only: leaves a scope boundary that depends on reading the documentation.

## Consequences

- An existing workspace with a shared credential loses pasted images after the upgrade until an administrator turns
  *Pasted images with a shared credential* on. The refusal names the setting.
- Before accepting it, give the shared Agility member access only to the workspace's projects.
