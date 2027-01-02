---
id: P9-50
title: Never start the server with npx in the open project
phase: 9
status: review
priority: high
depends_on: []
adr: ["0016"]
lessons: [L-133]
owner: "claude (agent)"
---

# P9-50 — Never start the server with npx in the open project

## Goal
A project that somebody else wrote cannot run its own program with the user's Agility token.

## Scope
- Both plugin entries start `plugins/agility-bridge/launch.mjs`, which leaves the open folder before it runs the pinned
  package.
- `client-config` snippets, install links and docs start the installed program (`npm install -g agility-bridge`).
- `doctor` warns about client entries that run npx or a relative of it, except Claude Desktop.

## Acceptance criteria
- [x] Planted `npx`, `node` and `sh` in the open folder do not run through either plugin entry (test, not on Windows).
- [x] No snippet or install link starts npx.
- [x] `doctor` warns about npx entries.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
T36.

## Lessons applied
- L-133 — documented commands still run.

## Docs to update
- README files, `docs/guide/`, `docs/THREAT_MODEL.md`, a changeset.

## Out of scope
- The MCP Registry entry (`server.json`): a client that builds an entry from it decides how to start the package.
- A check of the clients and of Windows by hand.
