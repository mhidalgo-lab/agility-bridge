// SPDX-License-Identifier: Apache-2.0
// P0-01: only the CLI is publishable, and every dependency is pinned to an exact version.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

interface Manifest {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function manifests(): Array<{ path: string; pkg: Manifest }> {
  const paths = ['package.json'];
  for (const group of ['packages', 'apps']) {
    for (const name of readdirSync(join(ROOT, group))) paths.push(join(group, name, 'package.json'));
  }
  return paths.map((path) => ({ path, pkg: JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Manifest }));
}

describe('script entry points', () => {
  it('never compare process.argv[1] with a URL path, which fails on Windows and with spaces (P9-47)', () => {
    const files = readdirSync(join(ROOT, 'scripts'), { recursive: true, encoding: 'utf8' }).filter(
      (f) => f.endsWith('.ts') && !f.startsWith('test'),
    );
    expect(files.length).toBeGreaterThan(20);
    const wrong = files.filter((f) =>
      /process\.argv\[1\]\s*[!=]==\s*new URL\(/.test(readFileSync(join(ROOT, 'scripts', f), 'utf8')),
    );
    expect(wrong).toEqual([]);
  });
});

describe('workspace packages', () => {
  it('publishes only the agility-bridge CLI', () => {
    const publishable = manifests()
      .filter(({ pkg }) => pkg.private !== true)
      .map(({ path, pkg }) => `${pkg.name} (${path})`);
    expect(publishable).toEqual([`agility-bridge (${join('apps', 'cli', 'package.json')})`]);
  });

  it('pins every dependency to an exact version', () => {
    const exact = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
    const loose = manifests().flatMap(({ path, pkg }) =>
      [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies].flatMap((deps) =>
        Object.entries(deps ?? {})
          .filter(([, spec]) => spec !== 'workspace:*' && !exact.test(spec))
          .map(([name, spec]) => `${path}: ${name}@${spec}`),
      ),
    );
    expect(loose).toEqual([]);
  });
});
