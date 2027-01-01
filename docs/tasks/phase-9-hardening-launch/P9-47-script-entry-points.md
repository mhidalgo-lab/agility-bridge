---
id: P9-47
title: Run the evaluation and performance scripts on Windows
phase: 9
status: review
priority: low
depends_on: []
adr: []
lessons: [L-104]
owner: "claude (agent)"
---

# P9-47 — Run the evaluation and performance scripts on Windows

## Goal
`pnpm eval:router`, `pnpm eval:llm` and `pnpm docs:perf` did nothing, without an error, on Windows or from a folder with
a space in its path: they compared `process.argv[1]` (a file path) with the path part of a URL. Found by an external
project review (2026-12-31).

## Scope
- The three scripts use `import.meta.main`, as others in `scripts/` do.
- A test refuses the old comparison in any script.

## Acceptance criteria
- [x] The three commands still start on Linux; importing the files runs nothing.
- [x] The test fails when one script goes back to the old comparison.
- [x] `pnpm lint && pnpm typecheck && pnpm test` pass.

## Security notes
None: development scripts only.

## Lessons applied
- L-104 — paths differ per operating system.

## Docs to update
- None.

## Out of scope
- Running the scripts in the Windows CI job.
