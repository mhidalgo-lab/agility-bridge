---
id: P9-30
title: Organise the documentation site like relic-bridge's
phase: 9
status: review
priority: medium
depends_on: [P9-04]
adr: []
lessons: [L-133, L-135]
owner: "claude (agent)"
---

# P9-30 — Organise the documentation site like relic-bridge's

## Goal
The site at <https://mhidalgo-lab.github.io/agility-bridge/> follows the layout of the sibling project's site
(<https://mhidalgo-lab.github.io/relic-bridge/>), so a reader of one finds their way in the other. Today the guide is
one flat, alphabetical list of 34 pages.

## Scope
- Sidebar: the guide in task groups (*Get started, Run a server, Access and security, OAuth and phones, Features*), with
  a *More guides* fallback for any page no group names; *Reference* open; *Design* (architecture, threat model,
  research); *Decisions (ADRs)* and *Contributing and internals* folded.
- Owner decisions (2026-12-02): keep publishing `security/` and the project records, folded at the bottom (*Security
  evidence*, *Project*); move the three design documents to `/design/…`; keep the disclaimer footer and add the
  "built from `main`" banner on every page.
- Home page: Starlight splash with hero actions and four cards (`site/landing.mdx`).
- New guide pages: `security-basics.md`, and `claude-code-plugin.md` (moved out of `clients.md`, which keeps a link).
- Site settings as on relic-bridge: `trailingSlash: 'always'`, `telemetry: false`, `lastUpdated: false`. The stricter
  sync script and link validator of P9-04 stay.

## Acceptance criteria
- [x] The sidebar shows the groups above; every page of `docs/guide/` is listed (fallback group).
- [x] `ARCHITECTURE.md`, `THREAT_MODEL.md` and `RESEARCH.md` are served at `/design/architecture/`,
      `/design/threat-model/` and `/design/research/`; links to them are rewritten (unit tests).
- [x] The landing page's links and hero actions carry the base path (unit test); the banner and the footer are on every
      page.
- [x] `pnpm --dir site build` passes with every internal link and anchor valid; `pnpm docs:links` passes.
- [x] `docs/dev/docs-site.md` describes the new layout.

## Security notes
None: static pages built from the same sources; no new workflow permissions. The new security-basics page restates
existing controls (T23 secrets never as arguments, ADR-0013 writes, ADR-0015 untrusted data) without changing them.

## Lessons applied
- L-133 — the documented build and preview commands were run.
- L-135 — the site is a release artifact: links are checked in the build.

## Docs to update
- `docs/dev/docs-site.md`, `docs/guide/clients.md`, `docs/ROADMAP.md`.

## Out of scope
- Redirects from the old `/architecture/`, `/threat_model/` and `/research/` addresses (GitHub Pages has no redirects;
  only the site root is linked from the repository).
