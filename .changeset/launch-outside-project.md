---
"agility-bridge": minor
---

Security: an open project folder could run its own program with your Agility access token. MCP clients start a local server
in the open project, and `npx` runs what that folder brings along (a package of the same name, `.npmrc`, and its own `npx`,
`node` or `sh` in `node_modules/.bin`). The Claude Code plugin and the Agent Plugins entry now leave that folder before
they start the server, and `client-config` prints entries that start the installed program. `doctor` warns about entries
that still use `npx` (except Claude Desktop, which has no open project).

**Change the entries you have by hand:** run `npm install -g agility-bridge`, then make `agility-bridge` the command and
remove `npx` and its arguments, or print the entry again with `agility-bridge client-config <client>`. For the Claude Code
plugin, updating the plugin is enough. `client-config --pin` now names the version in the install instruction instead of
the entry. With the plugin, give files named by `AB_CA_FILE` or `NODE_EXTRA_CA_CERTS` as full paths.
