---
'agility-bridge': minor
---

Security: `get_embedded_image` no longer fetches an image pasted into a description or acceptance criteria when the
workspace is limited to some Agility projects and uses a **shared** credential. The text of an item could name an image of
a project outside the workspace. **After upgrading**, turn on *Pasted images with a shared credential* in the workspace's
limits (`sharedCredentialImages`) to keep these images, if the shared Agility member sees no project outside the workspace.
Personal credentials, local stdio and images attached to comments are not affected.
