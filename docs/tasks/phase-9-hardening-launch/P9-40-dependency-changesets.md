---
id: P9-40
title: Release the runtime dependency updates Renovate merges without a changeset
phase: 9
status: review
priority: medium
depends_on: []
adr: []
lessons: [L-510]
owner: "claude (agent)"
---

# P9-40 — Release the runtime dependency updates Renovate merges without a changeset

## Goal
Renovate pull requests carry no changeset, so after they merge the release `plan` stays in mode `none` and no version
PR opens: runtime dependency updates (and a new Docker base image, which only ships with a release) wait on `main`
until someone writes a changeset by hand. The release workflow should notice them and open the version PR itself, with
release notes that list them. Ported from relic-bridge (P8-130, mhidalgo-lab/relic-bridge#436).

Renovate cannot add the changeset: the Mend-hosted app does not run `postUpgradeTasks` commands on this plan, and a
workflow that pushed a changeset onto Renovate's branches would push with the workflow token, which starts no
workflows (the required checks would never run on the new head), and Renovate stops updating branches others edited.

## Scope
- `scripts/release.ts`: what the published package ships — the third-party `dependencies` of `apps/cli` and of the
  workspace packages bundled into it (its `workspace:` dependencies, dev or not, and theirs, transitively) and the
  runtime base image of `docker/Dockerfile` (`RUNTIME_IMAGE`) — compared between the release tag `v<version>` (read
  through the contents API with the read-only token, as `plan` already reads the tag) and the checkout.
- `plan`: when it would say `none` (the version is on npm and has its GitHub Release) and that comparison finds a
  change, it says `version` and prints a notice naming the changes.
- New command `release.ts dependency-changeset`: writes `.changeset/dependency-updates.md` (`agility-bridge`: patch)
  listing each change (`name` from → to, `(bundled)` for code inside the package, the base image digest); writes
  nothing when there is no change. The `version` job runs it before `pnpm version-packages`, so the changeset is
  consumed in the same run and never lands on `main` as a file; with other pending changesets it is added to them.
- Names, versions and image references are checked against strict patterns before they reach the changelog.

## Acceptance criteria
- [x] The shipped set is the CLI's own dependencies plus the bundled workspace packages' dependencies; dev tooling
  (tsdown, vitest, …), `site/`, `spikes/` and `apps/worker` are not in it (`release.test.ts`, on this repository).
- [x] Changed, added and removed dependencies and a changed runtime image are found; an unchanged tree finds none;
  without the CLI manifest at the tag (no such tag) there is no baseline and nothing is reported (unit tests; a dry run
  against `v0.9.0` lists exactly the runtime updates released in 0.10.0, and against `v0.10.0` none).
- [x] `decidePlan` is unchanged; `plan` moves from `none` to `version` only on a dependency change (unit test of the
  decision helper).
- [x] The changeset text names `agility-bridge` only (passes `check-changesets`) and refuses a name, version or image
  reference outside the strict patterns.
- [x] `release.yml`: the `version` job runs `release.ts dependency-changeset` with `GH_TOKEN` from `github.token`
  through `env:`, before the changesets action; no job gains a permission (workflow test).
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
T18: no new permission and no new job. `plan` and the `version` job already hold a token that reads the repository;
the new reads are `GET /contents/<path>?ref=v<version>` of files that are public in the repository. The values that
reach the changelog and the GitHub Release notes come from manifests on `main` and the release tag (reviewed code),
and are still checked against strict patterns. A release still needs the version PR to be merged and the two
approvals (GitHub `release` environment, npm 2FA); nothing is published automatically. Residual: a change to a
transitive dependency only (lock file maintenance) does not open a version PR.

## Lessons applied
- L-510 — the new step runs only on `main`, where no pull request check sees it fail: the workflow test pins its place
  and token, the unit tests run every helper, and the changeset it writes passes `classifyChangesets`.

## Docs to update
- `docs/dev/releasing.md` (Flow), `.changeset/README.md`, `docs/THREAT_MODEL.md` (T18), `scripts/release.ts` header,
  `docs/RESEARCH.md` (Renovate on the Mend-hosted app).

## Out of scope
- Transitive dependency changes in `pnpm-lock.yaml`. The build image (`BUILD_IMAGE`), which does not ship.
- Publishing without the version PR or the approvals.
