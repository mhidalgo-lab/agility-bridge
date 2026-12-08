---
id: P9-31
title: Publish to the MCP Registry from the release workflow (GitHub OIDC)
phase: 9
status: review
priority: medium
depends_on: []
lessons: [L-127, L-128, L-130, L-131, L-499, L-513]
owner: "claude (agent)"
---

# P9-31 — Publish to the MCP Registry from the release workflow (GitHub OIDC)

## Goal
Every release lists its version in the [MCP Registry](https://registry.modelcontextprotocol.io) without a maintainer
step and without a long-lived token. Today publishing is manual, and the documented browser login cannot publish the
organization namespace `io.github.mhidalgo-lab/*` at all (L-513); the manual path needs a personal access token with
`read:org`. GitHub Actions OIDC (`mcp-publisher login github-oidc`) proves the organization from the workflow's identity
and needs no secret.

## Scope
- A `registry` job in `.github/workflows/release.yml`, separate from `publish` and `image` (L-127). It runs on `main` in
  the run that sees the version live on npm (mode `release`, like `image`; in mode `publish` the version is only staged
  and the registry would refuse it), behind the same `release` environment approval, with only `id-token: write` (the
  artifact download needs no `contents` scope, as in `image`).
- `mcp-publisher` pinned to an exact release (a Renovate-tracked variable, as `ACTIONLINT_VERSION` is) and verified
  before it runs: the release archive's Sigstore bundle checked with `cosign verify-blob` against the registry's
  release workflow identity, or a pinned SHA-256 (L-130).
- Before publishing: `server.json` and the release version agree, `mcp-publisher validate` passes, and the version is not
  already listed (`GET /v0/servers?search=…`); an already listed version is a notice and a success, never a second
  publish (L-128: reruns are safe).
- Backports (`release/x.y`, L-499): decide and document whether an older line's patch is published to the registry and
  how the registry orders it against a higher version; until decided, the job runs only on `main`.
- harden-runner with `egress-policy: block` and the endpoints the job needs (the registry API, the publisher's release
  download, the OIDC token endpoint), as the other release jobs do.
- `scripts/check-workflows.ts` keeps passing (the job's scopes are on its allowlist, actions pinned by SHA).

## Acceptance criteria
- [x] The job is skipped on pull requests, on `release/*`, on runs that publish nothing, and without
      `AB_RELEASE_ENABLED`; in a run where the version is only staged it publishes nothing (it stops at the npm check
      with a notice, as `image` does, so a *Re-run failed jobs* that reuses mode `publish` after the approval still
      lists it).
- [x] A rerun after a successful publish reports the version as already listed and succeeds without publishing.
- [x] A `server.json` whose version differs from the release version fails the job before any login.
- [x] A tampered or unverifiable `mcp-publisher` archive fails the job before it runs.
- [x] The job holds no token or secret; it authenticates with `login github-oidc` only.
- [x] The job's checks can be run without publishing: `docs/dev/releasing.md` (*Dry run*) gives the `validate` and
      already-listed commands (both run on 2026-12-08), and `scripts/test/release.test.ts` runs the job's `server.json`
      and already-listed steps against stubs. (Refined from "a fork or a `workflow_dispatch` input": the job needs the
      build artifact of a release run, so a dispatch input would have to fake a release.)
- [ ] After the first real run: the listing shows the version
      (`curl "https://registry.modelcontextprotocol.io/v0/servers?search=agility-bridge"`), recorded with the date in
      `docs/guide/registry-listing.md` (*Verification still to record*).

## Notes
- `scripts/check-workflows.ts` required `sha256sum -c --strict` in any step using `curl`; the already-listed check is a
  status probe whose body goes to `-o /dev/null`, so the rule now exempts exactly that shape (one `curl`, `-o
  /dev/null`, no `-O`, no redirect), with tests. Every other download still needs the checksum.
- Version 0.9.0 was released before this job: the owner listed it by hand on 2026-12-08 (`docs/guide/registry-listing.md`),
  so the first release after the merge is the job's first real run (last acceptance criterion).

## Security notes
THREAT_MODEL T18 (malicious dependency, action or artifact): a new binary runs in a release job holding `id-token:
write`. Mitigations: exact pin plus Sigstore or checksum verification before execution, its own job with no other write
scope, the `release` approval, blocked egress. The OIDC token is bound to the registry's audience by `mcp-publisher`.
T18 is updated in the same PR. No user data and no Agility credential is involved.

## Lessons applied
- L-127 — the registry publish is its own job, not a step of `publish` or `image`.
- L-128 — idempotent: an already listed version is skipped, never re-published.
- L-130 — the publisher binary is pinned and verified before it runs.
- L-131 — the job sits behind the same `release` approval and branch conditions as the other publishing jobs.
- L-499 — backports decide explicitly; the job does not silently run on `release/*`.
- L-513 — OIDC, not the browser login, proves the organization namespace.

## Docs to update
- `docs/dev/releasing.md` (flow step for the registry, reruns table, egress list).
- `docs/guide/registry-listing.md` (the manual token path becomes the fallback).
- `docs/THREAT_MODEL.md` T18.
- `docs/RESEARCH.md` §6 if the live run teaches something new (date and source).

## Out of scope
- Publishing relic-bridge (its own repository; it can mirror this job).
- A `remotes` entry for hosted deployments (every deployment has its own URL).
- Plugin marketplaces and Anthropic's directory (owner submissions, `docs/guide/registry-listing.md`).
