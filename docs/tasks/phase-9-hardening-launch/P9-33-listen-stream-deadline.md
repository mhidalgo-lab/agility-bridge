---
id: P9-33
title: Close subscriptions/listen streams cleanly at the exchange deadline
phase: 9
status: done
priority: medium
depends_on: []
lessons: [L-015, L-514]
owner: "claude (agent)"
---

# P9-33 — Close `subscriptions/listen` streams cleanly at the exchange deadline

## Goal
The production Worker's Workers Observability listed a `deadline` exception as its top issue: 20,303 occurrences
between 2026-11-19 and 2026-12-15, still about 800 a day. Every occurrence was a `POST /w/<slug>/mcp` whose access log
says `method: subscriptions/listen`, cut exactly 180 s after it started. The SDK keeps a listen stream open while it
honours part of the client's filter (prompts and resources announce list changes), and `withDeadline` in
`packages/http-app/src/app.ts` ended it with `controller.error(new Error('deadline'))`. Workers reports that as an
unhandled exception, the server logged a warning and sent a 504 span, and the client reconnected: noise that hides real
failures. A listen stream has no answer to truncate, so it should end without an error.

## Scope
- `withDeadline` takes how to end the stream at the deadline: `'error'` (default, unchanged for every other response)
  or `'close'`.
- The MCP route closes a `listen` request's stream cleanly at the deadline, logs it at debug (`listen stream closed at
  the deadline`) and reports the span with the response's own status instead of 504.
- `withDeadline` ends an exchange once: the read pending at the cut settles afterwards and used to call `onEnd` (and send
  the span) a second time.

## Acceptance criteria
- [x] A listen stream kept open by the SDK (prompts and resources list changes) ends without an error at the deadline,
  with no `response stream hit the deadline` warning (`test/app.test.ts`).
- [x] Any other stream still fails with `deadline`, and `onEnd` runs once per exchange in both modes
  (`test/app.test.ts`).
- [x] `pnpm lint && pnpm typecheck && pnpm test` are green.

## Notes
- Found from the production Worker's Observability issues on 2026-12-15; the deployment was current (0.9.0), so it was
  not a stale deploy.
- Verified in production on 2026-12-15 after the homelab CI deployed main@c476d51 (22:15 UTC): a listen stream opened
  at 22:17:42 closed at the deadline at 22:20:42 without a `deadline` exception or warning, and the client reconnected
  in the same second.
- The same issue list shows `HTTP 503` on `/oauth/token` about every 30 minutes: the github.com client metadata
  document behind Copilot's OAuth client could not be fetched (`oauth client refused`, reason `unavailable` /
  `http_status`). That is an upstream failure, already answered with `503` and `Retry-After`; no change here.

## Security notes
No change to authentication, authorization or limits. The deadline still bounds every exchange, listen streams
included (THREAT_MODEL T20); only the way a listen stream ends changes. A listen stream is still not counted by the rate
limits (L-015).

## Lessons applied
- L-015 (listen streams are classified as `listen`, which this change keys on).
- L-514 (new).

## Docs to update
- `docs/ARCHITECTURE.md` (request pipeline, deadline).
- `docs/security/logging.md` (the new debug line).
- `docs/LESSONS-LEARNED.md` (L-514).

## Out of scope
- Not advertising prompt and resource `listChanged` on the per-request HTTP server, which would end listen streams at
  once: clients might then re-listen in a tight loop, which needs checking per client first.
- Marking the existing Observability issue resolved (owner, in the dashboard, after the deploy).
