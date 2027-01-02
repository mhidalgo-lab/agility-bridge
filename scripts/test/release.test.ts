// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  changesetPackages,
  classifyChangesets,
  pendingChangesets,
  pluginManifestVersion,
  readVersionConst,
  SEMVER_RE,
  versionablePackages,
  writePluginManifestVersion,
  writeVersionConst,
} from '../release.ts';

describe('pendingChangesets', () => {
  it('ignores the changeset README and config', () => {
    expect(pendingChangesets(['README.md', 'config.json', 'brave-cats.md'])).toEqual(['brave-cats.md']);
    expect(pendingChangesets(['README.md', 'config.json'])).toEqual([]);
  });
});

describe('changesets changesets cannot consume (P8-84)', () => {
  const versionable = new Set(['agility-bridge']);
  const ok = { file: 'ok.md', text: '---\n"agility-bridge": minor\n---\n\nNew tool.\n' };
  const privateOne = { file: 'core.md', text: "---\n'@agility-bridge/core': patch\n---\n\nFix.\n" };
  const ignored = { file: 'worker.md', text: '---\n"@agility-bridge/worker": patch\n---\n' };
  const broken = { file: 'broken.md', text: 'no front matter\n' };

  it('reads the package names of the front matter', () => {
    expect(changesetPackages(ok.text)).toEqual(['agility-bridge']);
    expect(changesetPackages('---\r\nagility-bridge: patch\r\n"a": major\r\n---\r\n')).toEqual([
      'agility-bridge',
      'a',
    ]);
    expect(changesetPackages('---\n---\n\nEmpty changeset.\n')).toEqual([]);
    expect(changesetPackages(broken.text)).toBeUndefined();
    expect(changesetPackages('---\nagility-bridge: huge\n---\n')).toBeUndefined();
    expect(changesetPackages('---\nagility-bridge: patch\n')).toBeUndefined();
  });

  it('refuses a private or ignored package and names the published one', () => {
    const { consumable, problems } = classifyChangesets([ok, privateOne, ignored, broken], versionable);
    expect(consumable).toEqual(['ok.md']);
    expect(problems.map((p) => p.file)).toEqual(['core.md', 'worker.md', 'broken.md']);
    expect(problems[0]?.message).toMatch(/"@agility-bridge\/core".*use "agility-bridge" instead/);
    expect(problems[2]?.message).toMatch(/front matter/);
  });

  it('only agility-bridge is versionable in this workspace (private packages and the ignored worker are not)', () => {
    const root = new URL('../..', import.meta.url).pathname;
    expect([...versionablePackages(root)]).toEqual(['agility-bridge']);
  });

  it('versionablePackages honours private, ignore and a missing package.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'rb-changesets-'));
    const pkg = (dir: string, body: object): void => {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, 'package.json'), JSON.stringify(body));
    };
    mkdirSync(join(root, '.changeset'));
    writeFileSync(join(root, '.changeset/config.json'), JSON.stringify({ ignore: ['ignored-app'] }));
    pkg('apps/cli', { name: 'pub' });
    pkg('apps/worker', { name: 'ignored-app' });
    pkg('packages/core', { name: '@x/core', private: true });
    mkdirSync(join(root, 'packages/empty'));
    pkg('site', { name: 'site', private: true });
    expect([...versionablePackages(root)]).toEqual(['pub']);
  });

  it('the check-changesets command passes on this repository', () => {
    const run = spawnSync(process.execPath, ['scripts/release.ts', 'check-changesets'], {
      cwd: new URL('../..', import.meta.url).pathname,
      encoding: 'utf8',
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});

describe('version constant', () => {
  const source = "// x\nexport const VERSION = '0.0.0';\nexport const OTHER = 1;\n";

  it('reads and rewrites only the VERSION constant', () => {
    expect(readVersionConst(source)).toBe('0.0.0');
    const next = writeVersionConst(source, '0.1.0');
    expect(readVersionConst(next)).toBe('0.1.0');
    expect(next).toContain('export const OTHER = 1;');
  });

  it('refuses non-SemVer input (it ends up in tags and workflow outputs)', () => {
    expect(() => writeVersionConst(source, "0.1.0'; evil()")).toThrow(/SemVer/);
    expect(() => writeVersionConst('no constant here', '0.1.0')).toThrow(/VERSION/);
    expect(SEMVER_RE.test('1.2.3-rc.1')).toBe(true);
    expect(SEMVER_RE.test('1.2.3\nmode=publish')).toBe(false);
  });
});

interface Step {
  id?: string;
  name?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  uses?: string;
  run?: string;
  if?: string;
}
interface Job {
  permissions?: Record<string, string>;
  steps?: Step[];
  needs?: string | string[];
  environment?: { name?: string } | string;
  if?: string;
  outputs?: Record<string, string>;
  env?: Record<string, string>;
}

describe('the release workflows (THREAT_MODEL T18, P9-44)', () => {
  interface Job {
    name?: string;
    uses?: string;
    needs?: string;
    if?: string;
    permissions?: Record<string, string>;
    with?: Record<string, unknown>;
    steps?: { run?: string; env?: Record<string, string> }[];
  }
  const load = (file: string) =>
    parse(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8')) as {
      on: Record<string, { branches?: string[] }>;
      permissions: Record<string, string>;
      jobs: Record<string, Job>;
    };
  const SHARED = /^mhidalgo-lab\/bridge-release\/\.github\/workflows\/(release|build)\.yml@([0-9a-f]{40})$/;

  it('release.yml only calls the shared workflow, from main and release/*, behind the opt-in variable', () => {
    const { on, permissions, jobs } = load('release.yml');
    expect(Object.keys(on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(on['push']?.branches).toEqual(['main', 'release/*']);
    expect(permissions).toEqual({});
    expect(Object.keys(jobs)).toEqual(['release']);
    expect(SHARED.exec(jobs['release']?.uses ?? '')?.[1]).toBe('release');
    expect(jobs['release']?.with).toMatchObject({
      package: 'agility-bridge',
      enabled: "${{ vars.AB_RELEASE_ENABLED == 'true' }}",
    });
  });

  it('pull requests build what a release builds, at the same commit of the shared workflow, read-only', () => {
    const build = load('ci.yml').jobs['release-build'];
    const release = load('release.yml').jobs['release'];
    expect(SHARED.exec(build?.uses ?? '')?.[1]).toBe('build');
    expect(SHARED.exec(build?.uses ?? '')?.[2]).toBe(SHARED.exec(release?.uses ?? '')?.[2]);
    expect(build?.permissions).toEqual({ contents: 'read' });
    expect(build?.with?.['fail-on-vulnerabilities']).toBeUndefined(); // the default: fail
  });

  it('the required image check runs even when the release build failed, and then fails', () => {
    const job = load('ci.yml').jobs['docker'];
    expect(job?.name).toBe('Docker image (build, smoke test, scan)'); // named in the rulesets
    expect(job?.needs).toBe('release-build');
    expect(job?.if).toBe('${{ !cancelled() }}');
    const gate = job?.steps?.find((s) => s.run !== undefined);
    expect(gate?.env?.['RESULT']).toBe('${{ needs.release-build.result }}');
    expect(gate?.run).toBe('test "$RESULT" = success');
  });

  it('the scripts the shared workflow calls exist, and the release check misses nothing', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['version-packages']).toBe('changeset version && node scripts/release.ts sync-version');
    expect(scripts['lint']).toContain('release.ts sync-version --check');
    expect(scripts['lint']).toContain('release.ts check-changesets');
    expect(scripts['smoke:docker']).toContain('scripts/docker-smoke.ts');
    for (const s of ['lint', 'typecheck', 'test', 'build', 'check:package'])
      expect(scripts['release:check']).toContain(`pnpm ${s}`);
  });
});

describe('the Claude Code plugin version (P8-06)', () => {
  const manifest = '{\n  "name": "agility-bridge",\n  "version": "0.7.0",\n  "description": "x"\n}\n';
  it('rewrites only the version', () => {
    const out = writePluginManifestVersion(manifest, '0.8.1');
    expect(pluginManifestVersion(out)).toBe('0.8.1');
    expect(out).toBe(manifest.replace('0.7.0', '0.8.1'));
  });
  it('refuses a manifest without a version and a version that is not SemVer', () => {
    expect(() => writePluginManifestVersion('{"name":"x"}', '0.8.0')).toThrow(/no version/);
    expect(() => writePluginManifestVersion(manifest, 'latest')).toThrow(/SemVer/);
  });
});

describe('sync-version and the Agent Plugins manifest (P9-29)', () => {
  const repo = new URL('../..', import.meta.url).pathname;
  const FILES = [
    'scripts/release.ts',
    'apps/cli/src/plugin-mcp.ts',
    'apps/cli/package.json',
    'packages/core/src/version.ts',
    'server.json',
    'plugins/agility-bridge/.claude-plugin/plugin.json',
    'plugins/agility-bridge/.mcp.json',
    'plugins/agility-bridge/launch.mjs',
    'plugin.json',
    'mcp.json',
  ];
  function copy(): string {
    const root = mkdtempSync(join(tmpdir(), 'rb-sync-'));
    for (const f of FILES) {
      mkdirSync(join(root, dirname(f)), { recursive: true });
      writeFileSync(join(root, f), readFileSync(join(repo, f), 'utf8'));
    }
    return root;
  }
  const sync = (root: string, ...args: string[]) =>
    spawnSync(process.execPath, ['scripts/release.ts', 'sync-version', ...args], {
      cwd: root,
      encoding: 'utf8',
    });

  it('--check fails when plugin.json or mcp.json lag behind, and sync-version brings both along', () => {
    const root = copy();
    expect(sync(root, '--check').status).toBe(0);
    const pkgFile = join(root, 'apps/cli/package.json');
    const cli = JSON.parse(readFileSync(pkgFile, 'utf8')) as { version: string };
    writeFileSync(pkgFile, JSON.stringify({ ...cli, version: '9.9.9' }));
    expect(sync(root).status).toBe(0);
    expect(sync(root, '--check').status).toBe(0);
    expect(JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'))).toMatchObject({ version: '9.9.9' });
    const launcher = join(root, 'plugins/agility-bridge/launch.mjs');
    expect(readFileSync(launcher, 'utf8')).toContain("spawn('npx -y agility-bridge@9.9.9'");

    writeFileSync(
      join(root, 'plugin.json'),
      readFileSync(join(root, 'plugin.json'), 'utf8').replace('"version": "9.9.9"', '"version": "9.9.8"'),
    );
    const stale = sync(root, '--check');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toMatch(/plugin\.json has version '9\.9\.8'/);
  });

  it('--check fails when the launcher pins another package version, or mcp.json was edited', () => {
    const root = copy();
    const launcher = join(root, 'plugins/agility-bridge/launch.mjs');
    const original = readFileSync(launcher, 'utf8');
    writeFileSync(launcher, original.replace(/agility-bridge@[0-9.]+/, 'agility-bridge@0.0.1'));
    const stale = sync(root, '--check');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toMatch(/launch\.mjs does not pin/);

    writeFileSync(launcher, original);
    writeFileSync(
      join(root, 'mcp.json'),
      readFileSync(join(root, 'mcp.json'), 'utf8').replace('"node"', '"npx"'),
    );
    const edited = sync(root, '--check');
    expect(edited.status).toBe(1);
    expect(edited.stderr).toMatch(/✗ mcp\.json was edited by hand/);
  });
});
