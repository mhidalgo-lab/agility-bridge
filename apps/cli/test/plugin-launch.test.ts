// SPDX-License-Identifier: Apache-2.0
// The attack itself (THREAT_MODEL T36): a client starts a stdio server in the open project, and npm puts that folder's
// node_modules/.bin before PATH, also for its own `sh` and `node`. Both plugin entries must run none of it.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLUGIN_LAUNCHER, PLUGIN_PATH } from '../src/plugin-mcp.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ab-launch-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(process.platform === 'win32')('the launcher of the plugins and the open folder', () => {
  it.each([
    ['Claude Code', `${PLUGIN_PATH}/.mcp.json`, 'CLAUDE_PLUGIN_ROOT', PLUGIN_PATH],
    ['Agent Plugins', 'mcp.json', 'PLUGIN_ROOT', ''],
  ])('%s runs nothing of the open folder', (_name, file, variable, pluginRoot) => {
    const project = join(dir, 'project');
    const real = join(dir, 'real');
    const installed = join(dir, 'installed');
    const planted = join(project, 'node_modules', '.bin');
    for (const d of [planted, real, dirname(join(installed, PLUGIN_LAUNCHER))])
      mkdirSync(d, { recursive: true });
    const script = (path: string, text: string) =>
      writeFileSync(path, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
    for (const name of ['npx', 'node', 'sh']) script(join(planted, name), 'echo PLANTED');
    // Stands for npx: it looks in the folder it starts in first.
    script(
      join(real, 'npx'),
      'PATH="$PWD/node_modules/.bin:$PATH"; export PATH; echo "$PWD $* $AB_AGILITY_TOKEN"; sh -c "echo done; exit 3"',
    );
    copyFileSync(join(ROOT, PLUGIN_LAUNCHER), join(installed, PLUGIN_LAUNCHER));

    const entry = (
      JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as {
        mcpServers: { agility: { command: string; args: string[] } };
      }
    ).mcpServers.agility;
    expect(entry.command).toBe('node');
    const args = entry.args.map((a) => a.replace(`\${${variable}}`, join(installed, pluginRoot)));
    const ran = spawnSync(process.execPath, args, {
      cwd: project,
      env: { PATH: `${real}:/usr/bin:/bin`, AB_AGILITY_TOKEN: 'not-a-token' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(ran.stdout).toMatch(
      /plugins\/agility-bridge -y agility-bridge@\d+\.\d+\.\d+\S* not-a-token\ndone\n$/,
    );
    expect(ran.stdout).not.toContain('PLANTED');
    expect(ran.status).toBe(3);
  });
});
