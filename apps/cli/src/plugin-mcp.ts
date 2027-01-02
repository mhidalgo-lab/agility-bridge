// SPDX-License-Identifier: Apache-2.0
// The MCP entries of both plugins: the Claude Code plugin's `.mcp.json` (plugins/agility-bridge, P8-06) and the Agent
// Plugins `mcp.json` at the root. Import-free on purpose: the release script (`scripts/release.ts sync-version`) runs it
// under plain Node to check both files and to rewrite the version in the launcher.
//
// Neither entry starts npx itself: a client starts it in the open project, and npx runs what that folder brings along
// (THREAT_MODEL T36). Both start `launch.mjs`, which leaves that folder and then runs the pinned package.
// The Claude Code plugin prompts for the instance address and a sensitive token (`userConfig` in its manifest) and
// Claude Code substitutes them: nothing secret is ever written in the file.

export const PLUGIN_PATH = 'plugins/agility-bridge';

/** The launcher of both entries, relative to the repository root. It holds the only pinned package version of the two. */
export const PLUGIN_LAUNCHER = `${PLUGIN_PATH}/launch.mjs`;

const PINNED = /agility-bridge@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/;

/** The version the launcher starts, or `undefined`. */
export function launcherVersion(text: string): string | undefined {
  return PINNED.exec(text)?.[0].slice('agility-bridge@'.length);
}

export function writeLauncherVersion(text: string, version: string): string {
  const out = text.replace(PINNED, `agility-bridge@${version}`);
  if (launcherVersion(out) !== version)
    throw new Error(`${PLUGIN_LAUNCHER}: could not set the version to ${version}`);
  return out;
}

export function pluginMcpJson(): string {
  // Written out by hand in the shape the repository's formatter keeps, so a formatted file equals the generated one.
  return `{
  "mcpServers": {
    "agility": {
      "command": "node",
      "args": ["\${CLAUDE_PLUGIN_ROOT}/launch.mjs"],
      "env": {
        "AB_AGILITY_URL": "\${user_config.agility_url}",
        "AB_AGILITY_TOKEN": "\${user_config.agility_token}"
      }
    }
  }
}
`;
}

/** The Agent Plugins 1.0.0 manifest and MCP configuration at the repository root (P9-29). */
export const AGENT_PLUGIN_MANIFEST = 'plugin.json';
export const AGENT_PLUGIN_MCP = 'mcp.json';
export const AGENT_PLUGINS_SPEC_VERSION = '1.0.0';

/**
 * The root `mcp.json` (Agent Plugins 1.0.0). The spec has no user-input placeholders and forbids secrets in `env`
 * ("visible package data"), so the entry carries none: the client supplies `AB_AGILITY_URL` and `AB_AGILITY_TOKEN`
 * (or `AB_CONFIG`) the way it manages credentials, and the server only lists its tools until it has them. The settings
 * are described under the manifest's `extensions` entry.
 */
export function agentPluginMcpJson(): string {
  return `{
  "$schema": "https://agent-plugins.org/schemas/${AGENT_PLUGINS_SPEC_VERSION}/mcp.schema.json",
  "mcpServers": {
    "agility": {
      "type": "stdio",
      "command": "node",
      "args": ["\${PLUGIN_ROOT}/${PLUGIN_LAUNCHER}"]
    }
  }
}
`;
}
