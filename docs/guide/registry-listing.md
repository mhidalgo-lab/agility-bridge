# Listing agility-bridge in the MCP Registry and plugin marketplaces

> For maintainers. Everything here is **prepared and checked offline**; publishing is a step only the owner takes, with
> their own accounts. The one exception is the MCP Registry: from P9-31 the release workflow lists each release
> itself, behind the same `release` approval as the npm publish. Marketplaces are still the owner's step.

## What is in the repository

| File | What it is | Kept in step by |
|---|---|---|
| `server.json` | The [MCP Registry](https://registry.modelcontextprotocol.io) entry: the npm package, stdio, the settings (`AB_AGILITY_TOKEN` marked secret) | `release.ts sync-version` (versions), a test (name, settings, secrets) |
| `apps/cli/package.json` `mcpName` | The registry name `io.github.mhidalgo-lab/agility-bridge`, which the registry checks against the package on npm | a test compares it with `server.json` |
| `plugins/agility-bridge/` | The Claude Code plugin: manifest, `.mcp.json`, four commands, two skills | `release.ts sync-version` (manifest version, pinned package), a test of every file |
| `.claude-plugin/marketplace.json` | Makes the repository a Claude Code marketplace: `/plugin marketplace add mhidalgo-lab/agility-bridge` | a test (the source exists) |

`pnpm lint` fails when the CLI version, `server.json`, the plugin manifest or the plugin's pinned package disagree; run
`node scripts/release.ts sync-version` to fix them (the release workflow's *Version Packages* PR does this itself).

## Publishing to the MCP Registry

**Automatic (P9-31).** The `registry` job of `release.yml` lists every release from `main` once the version is live on
npm: it signs in with GitHub OIDC (no token), skips a version that is already listed and lists nothing from a backport
branch ([releasing, step 8](../dev/releasing.md#flow)). Nothing to do but approve the `release` environment as usual.

**By hand (owner)**, if the job cannot run (0.9.0, released before P9-31, was listed this way):

1. Release the npm package first: the registry validates that the version named in `server.json` exists on npm and
   that the package's `mcpName` matches.
2. Install `mcp-publisher` (see the registry's quickstart) and sign in as an **Owner** of the `mhidalgo-lab`
   organization, with a personal access token:
   `mcp-publisher login github --token <token>` (type it in your own terminal, never in a chat or a file). Classic
   token: the `read:org` scope only; fine-grained token: resource owner `mhidalgo-lab`, *Organization permissions →
   Members → Read-only*, no repository access. Revoke it after publishing.
   The plain `mcp-publisher login github` (browser) is **not enough**: it cannot read organization roles, so it grants
   only `io.github.<your-user>/*` and the publish of `io.github.mhidalgo-lab/agility-bridge` is refused (L-513). Do not
   rename the server to the personal namespace instead: `mcpName` in the published npm package fixes the name.
3. From the repository root: `mcp-publisher validate`, then `mcp-publisher publish`.
4. Check the listing: `curl "https://registry.modelcontextprotocol.io/v0/servers?search=agility-bridge"`.

The registry takes a new version, not an edit of an old one, so a version is published once; the workflow skips a
version you already published by hand.

0.9.0 was listed by hand on 2026-12-08 (`mcp-publisher` 1.8.23, token sign-in): `GET
/v0.1/servers/io.github.mhidalgo-lab%2Fagility-bridge/versions/0.9.0` answers `200`, the entry is `active` and latest,
and matches `server.json` except that the registry drops `"isRequired": false` (the default).

## Listing the plugin (owner)

- **Straight from this repository** (works as soon as the files are on `main`): people run
  `/plugin marketplace add mhidalgo-lab/agility-bridge`, then `/plugin install agility-bridge@agility-bridge`.
  Run `claude plugin validate plugins/agility-bridge` and `claude plugin validate .` once with a real Claude Code first.
- **Anthropic's directory or another marketplace**: submitted by the owner through that marketplace's own process. The
  plugin manifest has the fields such a listing reads from `plugin.json` (`homepage`, `repository`, `license`); an
  `icon`, a `supportUrl` and a `privacyPolicyUrl` are not set and are the owner's to choose.

## Other directories (owner)

agility-bridge is also listed on [M8ven](https://m8ven.ai/mcp/mhidalgo-lab/agility-bridge) and
[mcprush](https://mcprush.com/to/agility-bridge-mcp). The owner manages both listings through the directories' own
accounts; their score badges are in the README. The scores are computed by the directories, not by this repository.

## Verification still to record

Each of these needs the real client and its version, and is recorded in the
[compatibility matrix](../reference/client-compatibility.md) when done:

- VS Code: the `vscode:mcp/install` link and the web redirect (the token prompt appears; the server lists its tools).
- Cursor: the `cursor://` link (the dialog shows the entry; the placeholder is replaced).
- Claude Code: the plugin installs from the marketplace file, prompts for its two settings, `/mcp` shows the server,
  and each command runs.
- `claude mcp add …` from `agility-bridge client-config claude-code`.
- The MCP Registry entry validates and the listing appears.

Clients cache tool lists (L-027): after any of these, reconnect the server before judging what it offers.
