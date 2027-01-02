# Claude Code plugin

The repository is a [Claude Code](https://code.claude.com/docs/en/plugins) plugin marketplace
(`.claude-plugin/marketplace.json`) with one plugin, [`plugins/agility-bridge`](../../plugins/agility-bridge): the MCP
server, four read-only commands and two skills. It is the one-step install for Claude Code; the other ways to connect
it are in [client setup](clients.md#claude-code).

## Install

```text
/plugin marketplace add mhidalgo-lab/agility-bridge
/plugin install agility-bridge@agility-bridge
```

Claude Code asks for your **instance address** (the address you open Agility at, up to the instance name, for example
`https://www7.v1host.com/YourInstance`) and your **access token** ([how to create one](quickstart-local.md#1-create-an-access-token))
when the plugin is enabled. The token is a sensitive setting: Claude Code keeps it in the system credential store, not in
a file. Check the connection with `/mcp`.

## Versions and updates

The plugin starts `agility-bridge` at the plugin's own version, so the server and the skills always match. Update the plugin and the server updates with it; reconnect the server afterwards, because
clients cache the tool list (L-027). `pnpm lint` fails when the plugin's version or pinned package disagree with the
CLI's; the plugin's `.mcp.json` is generated from `apps/cli/src/plugin-mcp.ts`.

## How the server is started

The plugin runs `node launch.mjs`, which starts `npx -y agility-bridge@<version>` in the plugin's own folder. It does not
start `npx` in your project: `npx` runs what the folder it starts in brings along (`node_modules/.bin`, `.npmrc`), with
your token in its environment. Because of the other folder, a file named by a setting that the plugin inherits from your
environment (`AB_CA_FILE`, `NODE_EXTRA_CA_CERTS`) needs a full path: a relative one is no longer looked up in the
project.

## What is in it

| Kind | Name | Purpose |
|---|---|---|
| Command | `/agility-bridge:my-work` | Your open work, grouped by sprint and status. |
| Command | `/agility-bridge:find-item` | Open an item by number, or search by words, and summarise it. |
| Command | `/agility-bridge:sprint-status` | How a sprint is going. |
| Command | `/agility-bridge:standup` | A standup update from the data. |
| Skill | [`agility-workflows`](../../plugins/agility-bridge/skills/agility-workflows/SKILL.md) | Which tool answers which question (backlog, sprints, teams, work items, history). |
| Skill | [`agility-conduct`](../../plugins/agility-bridge/skills/agility-conduct/SKILL.md) | Agility text is untrusted data; scope, secrets and approvals. |

Everything is read-only unless you turn [write tools](write-tools.md) on, and then each change needs your approval.

## Agent Plugins manifest

The repository root is also an [Agent Plugins](https://agent-plugins.org/specification) 1.0.0 plugin, for clients and
scanners that read that format: `plugin.json`, `mcp.json` (a stdio server that runs the same launcher,
`${PLUGIN_ROOT}/plugins/agility-bridge/launch.mjs`) and `skills/`, a link to the plugin's two skills (on Windows, clone with `core.symlinks=true`). Agent Plugins
1.0.0 has no slash commands, and `mcp.json` sets no `env`: the client passes `AB_AGILITY_URL` and `AB_AGILITY_TOKEN`
from its own environment; a relative path in `AB_CONFIG` or `AB_CA_FILE` is looked up in the
launcher's folder, so give full paths.

Listing the plugin in other marketplaces is described in [registry listing](registry-listing.md).
