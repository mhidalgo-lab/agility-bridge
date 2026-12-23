# Releasing

Releases run in the workflow the bridge servers share, [mhidalgo-lab/bridge-release](https://github.com/mhidalgo-lab/bridge-release)
(called from `.github/workflows/release.yml`, pinned by commit; Renovate updates the pin). The jobs that can
mint an OIDC token never check out this repository or run its code (THREAT_MODEL T18), and a version goes live only after
**two** approvals. Nothing is published until the repository variable `AB_RELEASE_ENABLED` is `true`.

## Flow

Pull requests that change the published package (`apps/cli` or a workspace package bundled into it) add a changeset
naming `agility-bridge` (`pnpm changeset`). Then a release takes three actions:

1. **Merge the version PR** (`chore(release): version packages`). It opens by itself while changesets wait on `main`.
   PRs opened with the workflow token do not trigger CI: close and reopen it to run the checks, then merge it.
2. **Approve the `release` environment** on the *Release* run that the merge started. By then the package and the image
   are built, tested and scanned.
3. **Approve the staged version on npmjs.com** with 2FA (*Staged Packages*), after comparing its integrity with the one
   in the job summary. The run waits for it, up to an hour.

The same run then creates the GitHub Release (tarball, SBOM, `server.json`, `SHA256SUMS` and the Sigstore bundle),
publishes the image (`X.Y.Z`, `X.Y` and `latest`; amd64 and arm64; signed, with SBOM and provenance) and lists the
version in the MCP Registry. **Verify every channel** fails the run unless npm, the GitHub Release, the image and the MCP
Registry all have the version. There is no second run.

If a run is red, *Re-run failed jobs*, or run *Release* again on the same branch (`gh workflow run release.yml`). Both are
safe: what is already published is skipped. The
[shared README](https://github.com/mhidalgo-lab/bridge-release#when-a-run-is-red) lists the cases.

**Dependency updates (P9-40).** Renovate pull requests carry no changeset. Once a version is released everywhere, the
workflow compares what the package ships with its tag: the third-party `dependencies` of `apps/cli` and of the workspace
packages bundled into it, and the Docker runtime image (the last `FROM` of `docker/Dockerfile`). On a difference it opens
the version PR with an `agility-bridge` patch that lists the changes. Dev tooling, `site/`, `spikes/`, `apps/worker`, the
build image and transitive-only updates do not count: write a changeset by hand for one that matters.

## Before a release that changes tools (owner)

A release whose `tools/list` changed (a tool added, removed or re-described) carries an **LLM tool-evaluation report**
([Tool evaluations](evals.md), P6-10, L-124): run `pnpm eval:llm --yes` with the default model and with the strongest one
before approving the Version Packages PR, attach the reports to the release notes, and record the tool-choice accuracy.
Any hostile-result scenario the model followed blocks the release. The run spends money and never happens in CI. A
release that did not touch the tools can reuse the last report if the `tools/list` SHA-256 in it is unchanged.

## What this repository provides

- `pnpm version-packages`: `changeset version`, then `release.ts sync-version`, which writes the version into
  `packages/core/src/version.ts`, `server.json` and the plugin manifests. `pnpm lint` checks them, and refuses a changeset
  that names a package changesets never versions (`release.ts check-changesets`).
- `pnpm release:check`: what must pass before the package is packed.
- `pnpm smoke:docker --image <tag>`: the test of the built image.
- `docker/Dockerfile`: the build stage runs on the builder's platform and the last stage only copies files, so arm64
  needs no emulation.

Pull requests build the package and the image with the same shared build (`release-build` in `ci.yml`) and fail on a
fixable HIGH or CRITICAL vulnerability, as a release does: update the base image digest first. The job *Docker image
(build, smoke test, scan)* carries that result into the check the rulesets require.

## One-time set-up (owner)

| Setting | Value | Why |
| --- | --- | --- |
| Environment `release` | Required reviewer (the owner), deployment branches `main` and `release/*` only | Staging on npm waits for this approval. |
| Repository variable `AB_RELEASE_ENABLED` | `true` | Every build and publish job is skipped without it. |
| npm trusted publisher | `npm trust github agility-bridge --repo mhidalgo-lab/agility-bridge --file release.yml --env release --allow-stage-publish` (no `--allow-publish`) | npm checks the calling workflow, so this repository's `release.yml`, not the shared one. Nothing can publish directly. |
| npm package publishing access | "Require 2FA and disallow tokens" | No token can publish. |
| Tag ruleset `v*` | Only maintainers create; no update or deletion (not found on 2026-11-03: owner item in [repo settings](../security/repo-settings.md#release-branches-and-tags)) | The plan trusts that `v<version>` points at the released commit. |
| Actions | Default `GITHUB_TOKEN` read-only; allow Actions to create pull requests (the version PR) | Each job declares its own permissions. |
| GHCR package `agility-bridge` | Visibility **public**, linked to this repository, Actions write access only from this repository | The image is pushed with the workflow's `GITHUB_TOKEN`. |

The MCP Registry needs no setup: GitHub OIDC proves the `io.github.mhidalgo-lab/*` namespace (L-513).

## Checks you can run locally

```sh
pnpm release:check
docker build -f docker/Dockerfile -t agility-bridge:local . && pnpm smoke:docker
```

## Backports (`release/x.y`)

A security fix (or a severe bug fix) for an older minor ships as a patch from a `release/x.y` branch, so users of that
line do not have to take the features of `main` ([support policy](../guide/versioning.md#security-fixes)). The same
workflow runs, with the same three actions, artifacts and checks. A backport never becomes the default:

- `release/0.8` releases `0.8.x` only, and never a version below one already on npm in its line. Any ref other than `main`
  and `release/<major>.<minor>` fails the plan.
- npm dist-tag `release-0.8`, never `latest`; the GitHub Release is not marked latest.
- Image tags `0.8.1` and `0.8`, never `latest`.
- Not listed in the MCP Registry, which clients use to find the newest version.

The branch is created from the **release tag** of the line, by the owner, never from `main`:

1. Create `release/0.8` from the latest `v0.8.x` tag (`git switch -c release/0.8 v0.8.0` after fetching tags). Push it
   only when you mean to release: the ruleset `Protect release/*` applies from then on.
2. **Carry the pipeline forward** (L-499): the branch runs *its own* files. Bring `.github/workflows/release.yml`,
   `.github/workflows/ci.yml`, the scripts `release:check` and `smoke:docker` in `package.json`, `scripts/release.ts`,
   `scripts/docker-smoke.ts` and `docker/Dockerfile` up to date with `main` before the first release from the branch.
3. Open a pull request **to `release/0.8`** with the cherry-picked fix (`git cherry-pick -x <commit>`) and a changeset
   for `agility-bridge` (`patch`). CI runs on it like on any pull request.
4. After the merge the version PR opens against `release/0.8`. From there it is the [flow](#flow) above.
5. Announce the fix (advisory and release notes). The fix must exist on `main` first ([SECURITY.md](../../SECURITY.md)).

No backport has been released yet with this workflow: its rules are tested in the shared repository, and the first real
one is the first full run.
