---
id: P9-44
title: Release through the workflow the bridge servers share
phase: 9
status: review
priority: medium
depends_on: []
adr: []
lessons: [L-127, L-499]
owner: "claude (agent)"
---

# P9-44 — Release through the workflow the bridge servers share

## Goal
Each bridge server had its own release pipeline, with different steps to remember; one of them lost two Docker images
that way. All of them now use `mhidalgo-lab/bridge-release`, so a release is the same three actions everywhere and ends
in one run.

## Scope
- `release.yml` calls the shared workflow, pinned by commit; `ci.yml` builds pull requests with the same shared build.
- `scripts/release.ts` keeps `sync-version` and `check-changesets`; the rest of its logic, and its tests, are in the
  shared repository.
- `pnpm release:check` and `pnpm smoke:docker`, which the shared workflow calls.

## Acceptance criteria
- [x] `release.yml` only calls the shared workflow, from `main` and `release/*`, behind `AB_RELEASE_ENABLED`
  (`release.test.ts`).
- [x] The check *Docker image (build, smoke test, scan)*, required by both rulesets, still reports, and fails when the
  shared build does not succeed (`release.test.ts`).
- [x] Backports keep their rules: own minor only, dist-tag `release-x.y`, never `latest`, not in the MCP Registry (tests in
  the shared repository).
- [x] The verification guide says who signs and which flag that needs.

## Security notes
T18: see THREAT_MODEL section 8n. No new secret or setting; npm's trusted publisher still names `release.yml`.

## Lessons applied
- L-127 — build and publish stay in separate jobs.
- L-499 — a release branch runs its own copy of the pipeline: the backport steps list the files to carry forward.

## Docs to update
- `docs/dev/releasing.md`, `docs/dev/verification.md`, `docs/guide/verify-release.md`, `docs/guide/registry-listing.md`,
  `docs/THREAT_MODEL.md`, `docs/security/call-for-reviewers.md`.

## Out of scope
- Releasing: the first release through the shared workflow is the owner's.
