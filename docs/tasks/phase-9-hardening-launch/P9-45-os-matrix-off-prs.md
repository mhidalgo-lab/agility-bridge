---
id: P9-45
title: Run the macOS/Windows matrix outside pull requests
phase: 9
status: review
priority: medium
depends_on: []
adr: []
lessons: [L-104]
owner: "claude (agent)"
---

# P9-45 — Run the macOS/Windows matrix outside pull requests

## Goal
Stop the `SQLite and CLI (macos-latest, Node 24)` job from holding up pull requests. On 2026-12-23 it waited 18 and 16
minutes on one pull request and failed both times without starting, because GitHub had no macOS runner free; a job that
does start takes about a minute. It is not a required check, but it kept the pull request looking unfinished and failed.
Same setup as relic-bridge (its P8-123).

## Scope
- `ci.yml`: the `os` job runs only when `github.event_name != 'pull_request'`; the workflow gains a weekly `schedule` and
  `workflow_dispatch`, so pushes to `main`, the weekly run and manual runs cover macOS and Windows.
- `scripts/test/check-workflows.test.ts` asserts the triggers and the job condition.

## Acceptance criteria
- [x] Pull requests no longer start the macOS/Windows matrix; pushes to `main`, the weekly run and manual runs do.
- [x] A test fails if the condition or the triggers are removed.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
T18: no new permissions, actions or runners; the scheduled run uses the workflow's read-only token.

## Lessons applied
- L-104 — the CLI and `node:sqlite` stay tested on every OS the CLI supports, after the merge instead of before it.

## Docs to update
- `CONTRIBUTING.md`, `docs/security/repo-settings.md`.

## Out of scope
- Letting the CI run on `main` pass when macOS gets no runner: a job that fails there still fails that run.
