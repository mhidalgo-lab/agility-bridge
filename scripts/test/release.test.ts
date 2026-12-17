// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  changesetPackages,
  changesetReport,
  classifyChangesets,
  DEPENDENCY_CHANGESET,
  type DependencyChange,
  decideMode,
  decidePlan,
  dependencyChanges,
  dependencyChangesetText,
  extractNotes,
  IMAGE_REPOSITORY,
  imageTags,
  type Manifest,
  newerInLine,
  pendingChangesets,
  pluginManifestVersion,
  type ReleaseState,
  readAtRef,
  readVersionConst,
  releaseRef,
  resolveTagCommit,
  runtimeImage,
  SEMVER_RE,
  shippedDependencies,
  shippedDirs,
  versionablePackages,
  withDependencyChanges,
  writePluginManifestVersion,
  writeVersionConst,
} from '../release.ts';
import { evalGuard } from './gha-expr.ts';

describe('pendingChangesets / decideMode', () => {
  it('ignores the changeset README and config', () => {
    expect(pendingChangesets(['README.md', 'config.json', 'brave-cats.md'])).toEqual(['brave-cats.md']);
    expect(pendingChangesets(['README.md', 'config.json'])).toEqual([]);
  });

  it('versions first, then publishes only unpublished versions', () => {
    expect(decideMode(2, false)).toBe('version');
    expect(decideMode(1, true)).toBe('version');
    expect(decideMode(0, false)).toBe('publish');
    expect(decideMode(0, true)).toBe('none');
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

  it('plan warns about each one, and fails when no pending changeset can be consumed', () => {
    expect(changesetReport([], versionable)).toEqual({ warnings: [] });
    expect(changesetReport([ok], versionable)).toEqual({ warnings: [] });
    const mixed = changesetReport([ok, privateOne], versionable);
    expect(mixed.error).toBeUndefined();
    expect(mixed.warnings).toEqual([
      expect.stringMatching(/^\.changeset\/core\.md names "@agility-bridge\/core"/),
    ]);
    const stuck = changesetReport([privateOne, ignored], versionable);
    expect(stuck.warnings).toHaveLength(2);
    expect(stuck.error).toMatch(/2 pending changeset\(s\) and none can be consumed/);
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

describe('extractNotes', () => {
  const changelog = '# agility-bridge\n\n## 0.2.0\n\n- second\n\n## 0.1.0\n\n### Minor Changes\n\n- first\n';

  it('returns the body of one version section', () => {
    expect(extractNotes(changelog, '0.2.0')).toBe('- second');
    expect(extractNotes(changelog, '0.1.0')).toBe('### Minor Changes\n\n- first');
  });

  it('is undefined for a missing or empty section', () => {
    expect(extractNotes(changelog, '9.9.9')).toBeUndefined();
    expect(extractNotes('## 1.0.0\n\n## 0.9.0\n- x\n', '1.0.0')).toBeUndefined();
  });

  it('does not match a version prefix', () => {
    expect(extractNotes('## 0.1.0-beta.1\n- beta\n', '0.1.0')).toBeUndefined();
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

describe('imageTags (P2-18, L-128: never backwards)', () => {
  it('tags the newest release X.Y.Z, X.Y and latest', () => {
    expect(imageTags('0.2.0', ['0.1.0', '0.1.1'], false)).toEqual(['0.2.0', '0.2', 'latest']);
    expect(imageTags('0.1.0', [], false)).toEqual(['0.1.0', '0.1', 'latest']);
    // the version itself already on npm (the run after the npm approval)
    expect(imageTags('0.2.0', ['0.1.0', '0.2.0'], false)).toEqual(['0.2.0', '0.2', 'latest']);
  });

  it('a patch of an older line moves its X.Y but never latest', () => {
    expect(imageTags('0.1.2', ['0.1.1', '0.2.0'], false)).toEqual(['0.1.2', '0.1']);
    expect(imageTags('0.1.2', ['0.1.1', '0.1.3', '0.2.0'], false)).toEqual(['0.1.2']);
    expect(imageTags('1.9.0', ['1.10.0'], false)).toEqual(['1.9.0', '1.9']);
  });

  it('a backport never takes latest; a prerelease gets only its own tag', () => {
    expect(imageTags('1.2.4', ['1.2.3', '1.1.0'], true)).toEqual(['1.2.4', '1.2']);
    expect(imageTags('2.0.0-rc.1', ['1.2.3'], false)).toEqual(['2.0.0-rc.1']);
    expect(imageTags('1.3.0', ['1.2.3', '2.0.0-rc.1'], false)).toEqual(['1.3.0', '1.3', 'latest']);
  });

  it('refuses non-SemVer input', () => {
    expect(() => imageTags('latest', [], false)).toThrow(/SemVer/);
  });
});

describe('decidePlan (idempotent reruns, tag safety)', () => {
  const head = 'a'.repeat(40);
  const other = 'b'.repeat(40);
  const base: ReleaseState = {
    pending: 0,
    published: false,
    released: false,
    tagCommit: undefined,
    headSha: head,
  };

  it('versions first, whatever else is true', () => {
    expect(decidePlan({ ...base, pending: 1, tagCommit: other, released: true })).toBe('version');
  });

  it('publishes an unpublished version', () => {
    expect(decidePlan(base)).toBe('publish');
    expect(decidePlan({ ...base, tagCommit: head })).toBe('publish');
  });

  it('creates only the GitHub Release when npm has the version but GitHub does not', () => {
    expect(decidePlan({ ...base, published: true })).toBe('release');
    expect(decidePlan({ ...base, published: true, tagCommit: head })).toBe('release');
  });

  it('does nothing once both exist, even though the tag is on an older commit', () => {
    expect(decidePlan({ ...base, published: true, released: true, tagCommit: other })).toBe('none');
  });

  it('refuses a tag on another commit', () => {
    expect(() => decidePlan({ ...base, tagCommit: other })).toThrow(/another commit/);
    expect(() => decidePlan({ ...base, published: true, tagCommit: other })).toThrow(/another commit/);
  });

  it('refuses a GitHub Release without the npm version', () => {
    expect(() => decidePlan({ ...base, released: true })).toThrow(/not on npm/);
  });

  it('refuses to publish a version older than one already on npm in the same line (L-128)', () => {
    expect(() => decidePlan({ ...base, newerInLine: '1.2.5' })).toThrow(/never move backwards/);
  });

  it('still reruns a published version when a newer patch exists', () => {
    expect(decidePlan({ ...base, published: true, newerInLine: '1.2.5' })).toBe('release');
  });
});

describe('newerInLine', () => {
  const released = ['1.1.9', '1.2.0', '1.2.3', '1.2.10', '1.3.0', '1.2.4-rc.1', '2.2.9'];

  it('finds the highest higher patch of the same minor', () => {
    expect(newerInLine('1.2.4', released)).toBe('1.2.10');
    expect(newerInLine('1.2.3', released)).toBe('1.2.10');
  });

  it('is undefined for the newest patch, other lines and prereleases', () => {
    expect(newerInLine('1.2.11', released)).toBeUndefined();
    expect(newerInLine('1.4.0', released)).toBeUndefined();
    expect(newerInLine('1.2.0-rc.1', released)).toBeUndefined();
    expect(newerInLine('11.2.0', released)).toBeUndefined();
  });
});

describe('resolveTagCommit', () => {
  const commit = 'c'.repeat(40);
  const tagObj = 'd'.repeat(40);

  it('is undefined for a missing tag', () => {
    expect(resolveTagCommit('o/r', 'v1.0.0', () => undefined)).toBeUndefined();
  });

  it('returns the commit of a lightweight tag', () => {
    const calls: string[] = [];
    const fetchJson = (path: string) => {
      calls.push(path);
      return { object: { sha: commit, type: 'commit' } };
    };
    expect(resolveTagCommit('o/r', 'v1.0.0', fetchJson)).toBe(commit);
    expect(calls).toEqual(['repos/o/r/git/ref/tags/v1.0.0']);
  });

  it('follows annotated tags', () => {
    const fetchJson = (path: string) =>
      path.endsWith('/git/ref/tags/v1.0.0')
        ? { object: { sha: tagObj, type: 'tag' } }
        : path.endsWith(`/git/tags/${tagObj}`)
          ? { object: { sha: commit, type: 'commit' } }
          : undefined;
    expect(resolveTagCommit('o/r', 'v1.0.0', fetchJson)).toBe(commit);
  });

  it('rejects malformed or non-commit targets', () => {
    expect(() =>
      resolveTagCommit('o/r', 'v1', () => ({ object: { sha: 'nope', type: 'commit' } })),
    ).toThrow();
    expect(() => resolveTagCommit('o/r', 'v1', () => ({ object: { sha: commit, type: 'tree' } }))).toThrow(
      /tree/,
    );
    expect(() => resolveTagCommit('o/r', 'v1', () => ({ object: { sha: tagObj, type: 'tag' } }))).toThrow(
      /deep/,
    );
  });
});

describe('shipped dependency updates without a changeset (P9-40)', () => {
  const ws = (entries: Record<string, Manifest>) => new Map(Object.entries(entries));
  const manifests = ws({
    'apps/cli': {
      name: 'agility-bridge',
      dependencies: { hono: '4.0.0', zod: '4.0.0' },
      devDependencies: { '@agility-bridge/core': 'workspace:*', tsdown: '0.1.0' },
    },
    'packages/core': {
      name: '@agility-bridge/core',
      dependencies: { '@agility-bridge/auth': 'workspace:*', zod: '4.0.0' },
      devDependencies: { vitest: '5.0.0' },
    },
    'packages/auth': { name: '@agility-bridge/auth', dependencies: { jose: '6.0.0' } },
    'packages/unused': { name: '@agility-bridge/unused', dependencies: { lodash: '4.0.0' } },
    'apps/worker': {
      name: '@agility-bridge/worker',
      dependencies: { '@agility-bridge/core': 'workspace:*' },
    },
  });

  it('ships the CLI and the workspace packages it bundles, transitively, and their dependencies only', () => {
    const dirs = shippedDirs(manifests);
    expect(dirs).toEqual(['apps/cli', 'packages/core', 'packages/auth']);
    expect(Object.fromEntries(shippedDependencies(manifests, dirs))).toEqual({
      hono: { spec: '4.0.0', bundled: false },
      jose: { spec: '6.0.0', bundled: true },
      zod: { spec: '4.0.0', bundled: false },
    });
  });

  it('on this repository: no dev tooling, site, spikes or worker', () => {
    const root = new URL('../../', import.meta.url);
    const real = new Map<string, Manifest>();
    for (const dir of [
      'apps/cli',
      'apps/worker',
      'packages/core',
      'packages/auth',
      'packages/http-app',
      'packages/storage',
      'packages/storage-sqlite',
      'packages/admin-ui',
    ]) {
      real.set(dir, JSON.parse(readFileSync(new URL(`${dir}/package.json`, root), 'utf8')) as Manifest);
    }
    const dirs = shippedDirs(real);
    expect(dirs).not.toContain('apps/worker');
    expect(dirs).toEqual(
      expect.arrayContaining([
        'apps/cli',
        'packages/core',
        'packages/http-app',
        'packages/auth',
        'packages/admin-ui',
      ]),
    );
    const deps = shippedDependencies(real, dirs);
    for (const tool of ['tsdown', 'vitest', 'fast-check', '@modelcontextprotocol/client', 'wrangler']) {
      expect(deps.has(tool), tool).toBe(false);
    }
    expect(deps.get('jose')?.bundled).toBe(true);
    expect(deps.get('@modelcontextprotocol/server')?.bundled).toBe(false);
  });

  it('refuses a workspace dependency outside the workspace and odd names or specifiers', () => {
    expect(() =>
      shippedDirs(ws({ 'apps/cli': { name: 'agility-bridge', dependencies: { '@x/y': 'workspace:*' } } })),
    ).toThrow(/not in the workspace/);
    const bad = (dependencies: Record<string, string>) => {
      const m = ws({ 'apps/cli': { name: 'agility-bridge', dependencies } });
      return () => shippedDependencies(m, ['apps/cli']);
    };
    expect(bad({ 'Evil`name': '1.0.0' })).toThrow(/dependency name/);
    expect(bad({ ok: '1.0.0 [x](https://e.test)' })).toThrow(/specifier/);
    expect(bad({ ok: 'github:a/b#c' })).toThrow(/specifier/);
  });

  it('finds changed, added and removed dependencies and a new runtime image; nothing when unchanged', () => {
    const before = new Map([
      ['a', { spec: '1.0.0', bundled: true }],
      ['b', { spec: '2.0.0', bundled: false }],
      ['gone', { spec: '3.0.0', bundled: true }],
    ]);
    const after = new Map([
      ['a', { spec: '1.1.0', bundled: true }],
      ['b', { spec: '2.0.0', bundled: false }],
      ['new', { spec: '0.1.0', bundled: false }],
    ]);
    const img = (c: string) => `img@sha256:${c.repeat(64)}`;
    expect(dependencyChanges(before, before, img('a'), img('a'))).toEqual([]);
    const changes = dependencyChanges(before, after, img('a'), img('b'));
    expect(changes.map((c) => [c.name, c.from, c.to])).toEqual([
      ['a', '1.0.0', '1.1.0'],
      ['gone', '3.0.0', undefined],
      ['new', undefined, '0.1.0'],
      ['Docker runtime base image', img('a'), img('b')],
    ]);
  });

  it('reads the runtime image pin of the Dockerfile and refuses an odd one', () => {
    const digest = 'c'.repeat(64);
    expect(
      runtimeImage(`ARG BUILD_IMAGE=node:24\nARG RUNTIME_IMAGE=gcr.io/d/n:nonroot@sha256:${digest}\n`),
    ).toBe(`gcr.io/d/n:nonroot@sha256:${digest}`);
    expect(runtimeImage(undefined)).toBeUndefined();
    expect(runtimeImage('FROM scratch\n')).toBeUndefined();
    expect(() => runtimeImage('ARG RUNTIME_IMAGE=Evil`$(x)\n')).toThrow(/RUNTIME_IMAGE/);
    const repoDockerfile = readFileSync(new URL('../../docker/Dockerfile', import.meta.url), 'utf8');
    expect(runtimeImage(repoDockerfile)).toMatch(/^gcr\.io\/distroless\/.+@sha256:[0-9a-f]{64}$/);
  });

  it('writes an agility-bridge patch changeset that check-changesets accepts, or nothing', () => {
    const changes: DependencyChange[] = [
      { name: 'jose', from: '6.2.19', to: '6.3.1', bundled: true },
      { name: 'hono', from: '4.13.23', to: '4.13.26', bundled: false },
      { name: 'new', from: undefined, to: '1.0.0', bundled: false },
      { name: 'old', from: '1.0.0', to: undefined, bundled: true },
      {
        name: 'Docker runtime base image',
        from: `g/n:nonroot@sha256:${'1'.repeat(64)}`,
        to: `g/n:nonroot@sha256:${'2'.repeat(64)}`,
        bundled: false,
        image: true,
      },
    ];
    expect(dependencyChangesetText('0.10.0', [])).toBeUndefined();
    const text = dependencyChangesetText('0.10.0', changes) as string;
    expect(text).toBe(
      [
        '---',
        '"agility-bridge": patch',
        '---',
        '',
        'Dependency updates since 0.10.0:',
        '',
        '- `jose` 6.2.19 → 6.3.1 (bundled)',
        '- `hono` 4.13.23 → 4.13.26',
        '- `new` 1.0.0: new',
        '- `old` (bundled): removed (was 1.0.0)',
        '- Docker image: built on `g/n:nonroot` (`sha256:222222222222`), was `g/n:nonroot` (`sha256:111111111111`)',
        '',
      ].join('\n'),
    );
    const { consumable, problems } = classifyChangesets(
      [{ file: 'dependency-updates.md', text }],
      new Set(['agility-bridge']),
    );
    expect(problems).toEqual([]);
    expect(consumable).toHaveLength(1);
    expect(DEPENDENCY_CHANGESET).toBe('.changeset/dependency-updates.md');
    expect(() => dependencyChangesetText('1.0', changes)).toThrow(/SemVer/);
  });

  it('reads a file at the release tag through the contents API, undefined when missing', () => {
    const seen: string[] = [];
    const fetchJson = (path: string) => {
      seen.push(path);
      return path.includes('missing')
        ? undefined
        : { type: 'file', encoding: 'base64', content: Buffer.from('{"name":"x"}').toString('base64') };
    };
    expect(readAtRef('o/r', 'apps/cli/package.json', 'v1.2.3', fetchJson)).toBe('{"name":"x"}');
    expect(readAtRef('o/r', 'missing/package.json', 'v1.2.3', fetchJson)).toBeUndefined();
    expect(seen[0]).toBe('repos/o/r/contents/apps/cli/package.json?ref=v1.2.3');
    expect(() => readAtRef('o/r', 'a', 'v1', () => ({ type: 'dir' }))).toThrow(/unexpected contents/);
  });

  it('opens the version PR only when the plan would do nothing and a shipped dependency changed', () => {
    expect(withDependencyChanges('none', 2)).toBe('version');
    expect(withDependencyChanges('none', 0)).toBe('none');
    for (const mode of ['version', 'publish', 'release'] as const)
      expect(withDependencyChanges(mode, 3)).toBe(mode);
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

describe('.github/workflows/release.yml (THREAT_MODEL T18, P1-16)', () => {
  const workflow = parse(
    readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'),
  ) as {
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    jobs: { [name: string]: Job; build?: Job; publish?: Job };
  };
  const jobs = Object.entries(workflow.jobs);
  const oidcJobs = jobs.filter(([, job]) => job.permissions?.['id-token'] === 'write');
  // Anything that installs dependencies or runs repository code.
  const RUNS_PROJECT_CODE =
    /\b(pnpm|yarn|npx|corepack|bun|deno)\b|\bnode\s|\bnpm\s+(install|i|ci|run|run-script|exec|test|rebuild|pack|start|x)\b|\.\/|\bscripts\//;

  it('never runs on pull requests and grants nothing by default', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(workflow.permissions).toEqual({});
  });

  it('only the publish, image and registry jobs can mint an OIDC token', () => {
    expect(oidcJobs.map(([name]) => name)).toEqual(['publish', 'image', 'registry']);
  });

  it('the OIDC job checks nothing out and runs no project or dependency code', () => {
    for (const [, job] of oidcJobs) {
      for (const step of job.steps ?? []) {
        expect(step.uses ?? '').not.toMatch(/^actions\/checkout@|^pnpm\/action-setup@/);
        expect(step.run ?? '').not.toMatch(RUNS_PROJECT_CODE);
        if (/npm\s+stage\s+publish/.test(step.run ?? '')) expect(step.run).toContain('--ignore-scripts');
      }
    }
  });

  it('jobs that install dependencies have no id-token and a read-only token', () => {
    const installing = jobs.filter(([, job]) =>
      (job.steps ?? []).some((s) => /pnpm install/.test(s.run ?? '')),
    );
    expect(installing.length).toBeGreaterThan(0);
    for (const [, job] of installing) expect(job.permissions?.['id-token']).toBeUndefined();
    expect(workflow.jobs.build?.permissions).toEqual({ contents: 'read' });
  });

  it('the version job writes the dependency changeset before versioning, with the job token through env (P9-40)', () => {
    const steps = workflow.jobs['version']?.steps ?? [];
    const dep = steps.findIndex(
      (s) => (s.run ?? '').trim() === 'node scripts/release.ts dependency-changeset',
    );
    const action = steps.findIndex((s) => (s.uses ?? '').startsWith('changesets/action/version@'));
    expect(dep).toBeGreaterThan(steps.findIndex((s) => /pnpm install/.test(s.run ?? '')));
    expect(dep).toBeLessThan(action);
    expect(steps[dep]?.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
    expect(workflow.jobs['version']?.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
    expect(workflow.jobs['plan']?.permissions).toEqual({ contents: 'read' });
  });

  it('versions through changesets plus the version sync, and lints both', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['version-packages']).toBe('changeset version && node scripts/release.ts sync-version');
    expect(pkg.scripts['lint']).toContain('release.ts sync-version --check');
    expect(pkg.scripts['lint']).toContain('release.ts check-changesets');
  });

  it('publish waits for build, the release environment, main and the opt-in variable', () => {
    const publish = workflow.jobs.publish;
    expect(publish?.needs).toEqual(['plan', 'build']);
    expect(publish?.environment).toMatchObject({ name: 'release' });
    for (const job of [publish, workflow.jobs.build]) {
      expect(job?.if).toContain("vars.AB_RELEASE_ENABLED == 'true'");
    }
  });

  describe('runs from main or release/x.y only (P8-68)', () => {
    const ctx = (ref: string, enabled = 'true') => ({
      'github.ref': ref,
      'vars.AB_RELEASE_ENABLED': enabled,
      'needs.plan.outputs.mode': 'publish',
    });
    const guarded = (['plan', 'build', 'publish', 'image-build', 'image'] as const).map((name) => {
      const guard = workflow.jobs[name]?.if;
      expect(guard, name).toBeTypeOf('string');
      return [name, guard as string] as const;
    });

    it('triggers on pushes to main and release/*', () => {
      expect((workflow.on['push'] as { branches: string[] }).branches).toEqual(['main', 'release/*']);
    });

    it.each(['refs/heads/main', 'refs/heads/release/1.2'])('%s passes every release job guard', (ref) => {
      for (const [name, guard] of guarded) expect(evalGuard(guard, ctx(ref)), name).toBe(true);
    });

    it.each([
      'refs/heads/feature/x',
      'refs/heads/mainline',
      'refs/heads/releases/1.2',
      'refs/heads/backport/release/1.2',
      'refs/tags/v1.2.3',
      'refs/tags/release/1.2',
      'refs/pull/7/merge',
    ])('%s is skipped by every release job', (ref) => {
      for (const [name, guard] of guarded) expect(evalGuard(guard, ctx(ref)), name).toBe(false);
    });

    it('build, publish and the image jobs still need the opt-in variable on a release branch', () => {
      for (const name of ['build', 'publish', 'image-build', 'image'] as const) {
        expect(evalGuard(workflow.jobs[name]?.if as string, ctx('refs/heads/release/1.2', 'false'))).toBe(
          false,
        );
      }
    });

    it('plan refuses refs the job guard lets through but the ruleset does not cover, and other minors', () => {
      expect(releaseRef('refs/heads/main', '1.3.0')).toEqual({ backport: false, npmTag: 'latest' });
      expect(releaseRef('refs/heads/release/1.2', '1.2.4')).toEqual({
        backport: true,
        npmTag: 'release-1.2',
      });
      expect(() => releaseRef('refs/heads/release/1.2/x', '1.2.4')).toThrow(/main or release/);
      expect(() => releaseRef('refs/heads/release/next', '1.2.4')).toThrow(/main or release/);
      expect(() => releaseRef('refs/tags/v1.2.4', '1.2.4')).toThrow(/main or release/);
      expect(() => releaseRef('refs/heads/release/1.2', '1.3.0')).toThrow(/only release 1\.2\.x/);
      expect(() => releaseRef('refs/heads/release/1.2', '11.2.0')).toThrow(/only release 1\.2\.x/);
      expect(() => releaseRef('', '1.2.4')).toThrow(/main or release/);
    });

    it('a backport is staged with its own dist-tag, never latest, and is not the latest GitHub Release', () => {
      const runs = (workflow.jobs.publish?.steps ?? []).map((s) => s.run ?? '').join('\n');
      expect(workflow.jobs['plan']?.outputs).toMatchObject({
        'npm-tag': '${{ steps.plan.outputs.npm-tag }}',
      });
      expect(runs).toMatch(/npm stage publish [^\n]*\\\n\s*--tag "\$NPM_TAG"/);
      expect(runs).toContain('main publishes with the latest tag only');
      expect(runs).toContain('publishes ${line}.x as release-${line} only');
      expect(runs).toMatch(/latest=true; \[\[ "\$NPM_TAG" == latest \]\] \|\| latest=false/);
      expect(runs).toContain('--latest="$latest"');
    });
  });

  it('publish verifies the checksums before attesting or publishing', () => {
    const steps = (workflow.jobs.publish?.steps ?? []).map((s) => `${s.uses ?? ''} ${s.run ?? ''}`);
    const verify = steps.findIndex((s) => s.includes('sha256sum -c --strict SHA256SUMS'));
    const attest = steps.findIndex((s) => s.includes('actions/attest@'));
    const publish = steps.findIndex((s) => /npm stage publish/.test(s));
    expect(verify).toBeGreaterThan(-1);
    expect(verify).toBeLessThan(attest);
    expect(attest).toBeLessThan(publish);
  });

  it('attests the release assets and uploads the bundle as <asset>.intoto.jsonl (Scorecard Signed-Releases, P8-54)', () => {
    const publish = workflow.jobs.publish;
    const steps = publish?.steps ?? [];
    const provenance = steps.find((s) => s.id === 'provenance');
    expect(provenance?.uses).toMatch(/^actions\/attest(-build-provenance)?@[0-9a-f]{40}$/);
    expect(publish?.permissions).toMatchObject({ 'id-token': 'write', attestations: 'write' });
    const release = steps.find((s) => /gh release create/.test(s.run ?? ''));
    expect(release?.env?.['BUNDLE_PATH']).toBe('${{ steps.provenance.outputs.bundle-path }}');
    expect(release?.run).toContain('agility-bridge-${VERSION}.intoto.jsonl');
    // the bundle is created after the checksums are verified and is not part of SHA256SUMS
    expect(release?.run).not.toContain('dist-release/release/agility-bridge-${VERSION}.intoto.jsonl');
    // nothing else got more permissions for it
    for (const [name, job] of jobs) {
      if (name !== 'publish' && name !== 'image') expect(job.permissions?.['attestations']).toBeUndefined();
    }
  });

  it('stages on npm and never publishes directly (second approval with 2FA on npmjs.com)', () => {
    const steps = workflow.jobs.publish?.steps ?? [];
    for (const step of steps)
      expect(step.run ?? '').not.toMatch(/\bnpm\s+publish\b|\bnpm\s+stage\s+approve\b/);
    const stage = steps.find((s) => /npm\s+stage\s+publish/.test(s.run ?? ''));
    expect(stage?.if).toBe("steps.npm.outputs.published == 'false'");
    for (const flag of ['--provenance', '--access public', '--ignore-scripts']) {
      expect(stage?.run).toContain(flag);
    }
    // an absolute path (npm reads a relative a/b.tgz as a git shorthand)
    expect(stage?.run).toContain('"${PWD}/dist-release/release/');
  });

  it('creates the GitHub Release only once the version is live on npm', () => {
    const steps = workflow.jobs.publish?.steps ?? [];
    const release = steps.find((s) => /gh release create/.test(s.run ?? ''));
    expect(release?.if).toBe("steps.npm.outputs.published == 'true'");
  });

  describe('the image (P2-18, D-25)', () => {
    const image = workflow.jobs['image'];
    const build = workflow.jobs['image-build'];
    const runs = (job: Job | undefined) => (job?.steps ?? []).map((s) => s.run ?? '').join('\n');

    it('is built without credentials and pushed only by the image job, behind the release environment', () => {
      expect(build?.permissions).toEqual({ contents: 'read' });
      expect(image?.needs).toEqual(['plan', 'build', 'image-build']);
      expect(image?.environment).toMatchObject({ name: 'release' });
      expect(image?.permissions).toEqual({
        packages: 'write',
        'id-token': 'write',
        attestations: 'write',
        'artifact-metadata': 'write',
      });
      for (const [name, job] of jobs) {
        if (name !== 'image') expect(job.permissions?.['packages'], name).toBeUndefined();
      }
    });

    it('smoke-tests and scans the archived image that is pushed, not a rebuild', () => {
      const r = runs(build);
      expect(r).toContain('--output "type=oci,dest=dist-image/agility-bridge-${VERSION}.oci.tar"');
      expect(r).toContain('docker-daemon:agility-bridge:release');
      expect(r).toContain('scripts/docker-smoke.ts agility-bridge:release');
      expect(r).toMatch(/trivy image [^\n]*--exit-code 1 agility-bridge:release/);
    });

    it('verifies the checksums, waits for npm, never overwrites a version tag, and attests the pushed digest', () => {
      const steps = image?.steps ?? [];
      const at = (re: RegExp) => steps.findIndex((s) => re.test(`${s.uses ?? ''} ${s.run ?? ''}`));
      const npm = at(/npm view "agility-bridge@\$\{VERSION\}"/);
      const verify = at(/sha256sum -c --strict IMAGE_SHA256SUMS/);
      const push = at(/skopeo copy --all --digestfile/);
      const attest = at(/actions\/attest@/);
      expect(npm).toBeGreaterThan(-1);
      expect(npm).toBeLessThan(verify);
      expect(verify).toBeLessThan(push);
      expect(push).toBeLessThan(attest);
      for (const step of steps.slice(npm + 1))
        expect(step.if, step.name).toBe("steps.npm.outputs.live == 'true'");
      const pushRun = steps[push]?.run ?? '';
      expect(pushRun.indexOf('skopeo inspect --raw "docker://${IMAGE}:${VERSION}"')).toBeLessThan(
        pushRun.indexOf('skopeo copy --all --digestfile'),
      );
      expect(pushRun).not.toMatch(/docker push|--force/);
      const attests = steps.filter((s) => /^actions\/attest@[0-9a-f]{40}$/.test(s.uses ?? ''));
      expect(attests).toHaveLength(2);
      for (const a of attests) {
        expect(a.with).toMatchObject({
          'subject-name': IMAGE_REPOSITORY,
          'subject-digest': '${{ steps.push.outputs.digest }}',
          'push-to-registry': true,
        });
      }
      expect(runs(image)).toContain('latest only from main');
    });
  });

  describe('the MCP Registry listing (P9-31, L-513)', () => {
    const registry = workflow.jobs['registry'];
    const steps = registry?.steps ?? [];
    const raw = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
    const step = (re: RegExp) => steps.find((s) => re.test(`${s.uses ?? ''} ${s.name ?? ''} ${s.run ?? ''}`));
    const at = (re: RegExp) =>
      steps.findIndex((s) => re.test(`${s.uses ?? ''} ${s.name ?? ''} ${s.run ?? ''}`));
    const ctx = (ref: string, mode = 'release', enabled = 'true') => ({
      'github.ref': ref,
      'vars.AB_RELEASE_ENABLED': enabled,
      'needs.plan.outputs.mode': mode,
    });

    it('holds only id-token, waits with publish for the release environment, and no secret', () => {
      expect(registry?.permissions).toEqual({ 'id-token': 'write' });
      expect(registry?.needs).toEqual(['plan', 'build']);
      expect(registry?.needs).toEqual(workflow.jobs.publish?.needs);
      expect(registry?.environment).toMatchObject({ name: 'release' });
      expect(JSON.stringify(registry)).not.toMatch(/secrets\.|--token|login github(?!-oidc)/);
      expect(step(/login github-oidc/)?.run).toContain('login github-oidc --registry "$REGISTRY_URL"');
    });

    it('runs on main only, with the opt-in variable, when the run publishes or releases', () => {
      const guard = registry?.if as string;
      expect(evalGuard(guard, ctx('refs/heads/main'))).toBe(true);
      expect(evalGuard(guard, ctx('refs/heads/main', 'publish'))).toBe(true);
      for (const mode of ['version', 'none', ''])
        expect(evalGuard(guard, ctx('refs/heads/main', mode)), mode).toBe(false);
      expect(evalGuard(guard, ctx('refs/heads/main', 'release', 'false'))).toBe(false);
      for (const ref of [
        'refs/heads/release/1.2',
        'refs/heads/feature/x',
        'refs/tags/v1.2.3',
        'refs/pull/7/merge',
      ])
        expect(evalGuard(guard, ctx(ref)), ref).toBe(false);
      expect(step(/Check the inputs/)?.run).toContain('the registry lists releases from main only');
    });

    it('gets server.json from the build artifact, not a checkout', () => {
      const build = (workflow.jobs.build?.steps ?? []).map((s) => s.run ?? '').join('\n');
      expect(build).toContain('cp server.json release-meta/server.json');
      expect(step(/actions\/download-artifact@/)?.with).toMatchObject({
        'artifact-ids': '${{ needs.build.outputs.artifact-id }}',
      });
    });

    it('pins mcp-publisher for Renovate and verifies it before it runs', () => {
      expect(raw).toMatch(
        /# renovate: datasource=github-release-attachments depName=modelcontextprotocol\/registry\n\s*MCP_PUBLISHER_VERSION: v\d+\.\d+\.\d+\n(\s*#.*\n)*\s*MCP_PUBLISHER_SHA256: [0-9a-f]{64}\n/,
      );
      const download = step(/Download and verify mcp-publisher/)?.run ?? '';
      expect(download.indexOf('sha256sum -c --strict')).toBeGreaterThan(download.indexOf('curl -fsSLO'));
      expect(download.indexOf('sha256sum -c --strict')).toBeLessThan(download.indexOf('tar xzf'));
    });

    it('checks npm, server.json and the listing before any download or sign-in, and publishes once', () => {
      const npm = at(/npm view "agility-bridge@\$\{VERSION\}" version/);
      const entry = at(/Check server.json against the release/);
      const listed = at(/Already listed/);
      const download = at(/Download and verify mcp-publisher/);
      const publish = at(/login github-oidc/);
      expect(npm).toBeGreaterThan(-1);
      const order = [npm, entry, listed, download, publish];
      for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1] as number);
      for (const s of steps.slice(npm + 1))
        expect(s.if, s.name).toContain("steps.npm.outputs.live == 'true'");
      for (const s of steps.slice(listed + 1))
        expect(s.if, s.name).toContain("steps.listed.outputs.listed == 'false'");
      const run = steps[publish]?.run ?? '';
      expect(run.indexOf(' validate ')).toBeLessThan(run.indexOf(' login github-oidc'));
      expect(run.indexOf(' login github-oidc')).toBeLessThan(run.indexOf(' publish '));
    });

    function runStep(script: string, files: Record<string, string>, stubs: Record<string, string>, env = {}) {
      const dir = mkdtempSync(join(tmpdir(), 'registry-'));
      for (const [name, body] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), body);
      }
      mkdirSync(join(dir, 'bin'));
      for (const [name, body] of Object.entries(stubs)) {
        writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`);
        chmodSync(join(dir, 'bin', name), 0o755);
      }
      const output = join(dir, 'output.txt');
      writeFileSync(output, '');
      const result = spawnSync('bash', ['-c', `set -eo pipefail\n${script}`], {
        env: {
          PATH: `${join(dir, 'bin')}:${process.env['PATH']}`,
          ...(registry?.env ?? {}),
          VERSION: '1.2.3',
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: output,
          ...env,
        },
        encoding: 'utf8',
        cwd: dir,
      });
      return { ...result, output: readFileSync(output, 'utf8') };
    }

    describe('server.json check (stub npm)', () => {
      const script = step(/Check server.json against the release/)?.run ?? '';
      const entry = (over: Record<string, unknown> = {}, pkg: Record<string, unknown> = {}) =>
        JSON.stringify({
          name: 'io.github.mhidalgo-lab/agility-bridge',
          version: '1.2.3',
          packages: [{ registryType: 'npm', identifier: 'agility-bridge', version: '1.2.3', ...pkg }],
          ...over,
        });
      const npm = (mcpName = 'io.github.mhidalgo-lab/agility-bridge') => ({ npm: `echo ${mcpName}` });
      const files = (body: string) => ({ 'dist-release/release-meta/server.json': body });

      it('passes for this release', () => {
        expect(runStep(script, files(entry()), npm()).status).toBe(0);
      });

      it.each([
        ['a different version', entry({ version: '1.2.2' })],
        ['a different package version', entry({}, { version: '1.2.2' })],
        ['another server name', entry({ name: 'io.github.someone/agility-bridge' })],
        ['another package', entry({}, { identifier: 'other' })],
      ])('fails on %s before any sign-in', (_, body) => {
        const r = runStep(script, files(body), npm());
        expect(r.status).toBe(1);
        expect(r.stdout).toMatch(/does not describe/);
      });

      it('fails when server.json is missing or the npm package names another server', () => {
        expect(runStep(script, {}, npm()).stdout).toMatch(/missing from the build artifact/);
        const r = runStep(script, files(entry()), npm('io.github.someone/x'));
        expect(r.status).toBe(1);
        expect(r.stdout).toMatch(/has mcpName/);
      });
    });

    describe('already-listed check (stub curl)', () => {
      const script = step(/Already listed/)?.run ?? '';
      const curl = (code: string) => ({ curl: `echo "$@" >> "$RUNNER_TEMP/calls"\nprintf ${code}` });

      it('skips a version the registry already has (rerun)', () => {
        const r = runStep(script, {}, curl('200'));
        expect(r.status).toBe(0);
        expect(r.output).toBe('listed=true\n');
      });

      it('publishes a version the registry does not have', () => {
        const r = runStep(script, {}, curl('404'));
        expect(r.status).toBe(0);
        expect(r.output).toBe('listed=false\n');
      });

      it('fails on any other answer instead of guessing', () => {
        const r = runStep(script, {}, curl('503'));
        expect(r.status).toBe(1);
        expect(r.stdout).toMatch(/HTTP 503/);
      });

      it('asks for this server and version', () => {
        const r = runStep(`${script}\ncat "$RUNNER_TEMP/calls"`, {}, curl('404'));
        expect(r.stdout).toContain(
          'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.mhidalgo-lab%2Fagility-bridge/versions/1.2.3',
        );
      });
    });
  });

  describe('stage step reruns (stub npm)', () => {
    const stage = (workflow.jobs.publish?.steps ?? []).find((s) => /npm\s+stage\s+publish/.test(s.run ?? ''));

    function run(npmScript: string) {
      const dir = mkdtempSync(join(tmpdir(), 'stage-'));
      mkdirSync(join(dir, 'dist-release/release'), { recursive: true });
      writeFileSync(join(dir, 'dist-release/release/agility-bridge-1.2.3.tgz'), 'x');
      const mk = (name: string, body: string) => {
        writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`);
        chmodSync(join(dir, name), 0o755);
      };
      mk('npm', npmScript);
      const result = spawnSync('bash', ['-c', `set -eo pipefail\n${stage?.run}`], {
        env: {
          PATH: `${dir}:${process.env['PATH']}`,
          VERSION: '1.2.3',
          RUNNER_TEMP: dir,
          GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
        },
        encoding: 'utf8',
        cwd: dir,
      });
      let summary = '';
      try {
        summary = readFileSync(join(dir, 'summary.md'), 'utf8');
      } catch {
        // no summary written
      }
      return { ...result, summary };
    }
    // `--version` answers a current npm; any other call is the stage command.
    const stub = (stageBody: string, version = '11.16.0') =>
      `if [[ "$1" == --version ]]; then echo ${version}; exit 0; fi\necho "$@" >> "$RUNNER_TEMP/calls"\n${stageBody}`;

    it('stages once and reports that approval is pending', () => {
      const r = run(stub('echo staged; exit 0'));
      expect(r.status).toBe(0);
      expect(r.summary).toMatch(/staged, not published/);
      expect(r.summary).toMatch(/sha512-/);
    });

    it('treats "already staged, not approved" as awaiting approval, not a failure', () => {
      const r = run(
        stub('echo "npm error code E409" >&2; echo "npm error cannot publish over staged 1.2.3" >&2; exit 1'),
      );
      expect(r.status).toBe(0);
      expect(r.summary).toMatch(/already staged/);
      expect(r.stdout).toMatch(/nothing staged again/);
    });

    it('fails on any other error', () => {
      const r = run(stub('echo "npm error code E403" >&2; echo "npm error forbidden" >&2; exit 1'));
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/npm stage publish failed/);
    });

    it('refuses an npm too old for staged publishing', () => {
      const r = run(stub('exit 0', '11.14.9'));
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/too old/);
    });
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
    expect(readFileSync(join(root, 'mcp.json'), 'utf8')).toContain('"agility-bridge@9.9.9"');

    writeFileSync(
      join(root, 'plugin.json'),
      readFileSync(join(root, 'plugin.json'), 'utf8').replace('"version": "9.9.9"', '"version": "9.9.8"'),
    );
    const stale = sync(root, '--check');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toMatch(/plugin\.json has version '9\.9\.8'/);
  });

  it('--check fails when mcp.json pins another package version', () => {
    const root = copy();
    writeFileSync(
      join(root, 'mcp.json'),
      readFileSync(join(root, 'mcp.json'), 'utf8').replace(/agility-bridge@[^"]+/, 'agility-bridge@0.0.1'),
    );
    const stale = sync(root, '--check');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toMatch(/✗ mcp\.json does not pin/);
  });
});
