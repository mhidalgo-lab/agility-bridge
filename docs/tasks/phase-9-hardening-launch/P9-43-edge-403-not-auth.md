---
id: P9-43
title: Tell an edge 403 from an Agility permission refusal
phase: 9
status: review
priority: high
depends_on: []
adr: ["0015"]
lessons: [L-518]
owner: ""
---

# P9-43 — Tell an edge 403 from an Agility permission refusal

## Goal
The Agility client maps every HTTP 403 to `AB_AGILITY_AUTH` (`packages/core/src/agility/client.ts`, `case 403`), and
credential validation treats that code as `invalid`, not transient (`packages/auth/src/access/validate.ts`). On
2026-12-18 a Digital.ai-hosted instance started answering every non-browser client with a bare HTML `403 Forbidden`
from its AWS load balancer (`server: awselb/2.0`), whatever the path, token or User-Agent; a browser on the same IP
still worked. The server then marked a working shared credential `invalid`, every device token and OAuth device of its
grants was refused (`credential_unvalidated`), and the panel told the owner to replace a token that was fine. Replacing
it with a brand-new token failed the same way. A 403 that did not come from Agility must read as "Agility is not
reachable from here", never as "your token is bad".

## Scope
- In the client, a 403 whose body is an HTML page (reuse `looksLikeHtml`) or that otherwise does not look like an
  Agility API answer becomes `AB_AGILITY_UNAVAILABLE` (or a new specific code, e.g. blocked by the instance's network
  edge; decide and record it) with a hint that names a firewall, WAF or IP allowlist; Agility's own 403 (non-HTML)
  keeps `AB_AGILITY_AUTH`. Confirm on a live instance what Agility's own permission 403 looks like (content type,
  body shape) and record it in `docs/RESEARCH.md`; mark it *unverified* if no instance is at hand.
- Validation keeps the previous status for the edge case (it is in `TRANSIENT`, or handled the same way), so a
  credential is never marked `invalid` by a block in front of Agility.
- The panel and `credential check` show the new message, so an owner is not sent to replace a working token.
- Consider whether a WAF challenge (AWS WAF answers 202 with a challenge, or 405) needs the same treatment.

## Acceptance criteria
- [x] HTML 403 → not `AB_AGILITY_AUTH`, not retried, clear hint; Agility's own 403 unchanged (unit tests for both).
- [x] Validation against an HTML 403 leaves a `valid` credential `valid` (test); the check result records
  `AB_AGILITY_UNAVAILABLE`, not `AB_AGILITY_AUTH`, so the panel no longer sends the owner to replace the token.
- [x] Tool results for the edge case carry the new code and hint (output contract, ADR-0015).
- [x] Error-code reference and troubleshooting docs updated; `pnpm lint && pnpm typecheck && pnpm test` are green.
- [x] New lesson added to `docs/LESSONS-LEARNED.md` (section T, Agility platform behaviours).

## Security notes
No access widens: a blocked instance still serves no data. THREAT_MODEL T15 (credential state) wording checked: a
transient upstream refusal must not flip state. The HTML body stays untrusted and is not echoed (L-333).

## Decisions
- Reuse `AB_AGILITY_UNAVAILABLE` rather than a new code: it is already transient for validation and does not start the
  revalidation streak (`revalidateOnAuthErrors`), and clients need no new code. The message and hint name the edge.
- Not retried: a block does not clear in milliseconds, and retries would only add load.
- A WAF challenge (202 or 405 with a page) is left as it is: 405 already maps to `AB_AGILITY_ERROR`, and nothing was
  observed. 401 pages are left out too (Agility's own 401 is a 24-byte JSON).
- The panel shows the stored code only, so it cannot yet tell an edge block from an outage; a distinct code or a stored
  reason would, and is left for a follow-up if wanted.

## Lessons applied
- L-518 — classify by who answered before reading the status.
- L-160 — Cloudflare's 526 already gets its own mapping; edge answers deserve the same care.

## Docs to update
- `docs/reference/` error codes, the troubleshooting guide, `docs/RESEARCH.md`, `docs/LESSONS-LEARNED.md`.

## Out of scope
- Working around a block (fixed egress IPs, proxies); that is a deployment choice for the owner.
