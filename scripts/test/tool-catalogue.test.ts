// SPDX-License-Identifier: Apache-2.0
// P9-48: the handwritten tool catalogue names every tool of the registry in its group and gives the right counts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE_TOOLS } from '../../packages/core/src/index.ts';

const page = readFileSync(new URL('../../docs/reference/tool-catalogue.md', import.meta.url), 'utf8');
const OPT_IN = ['attachments', 'images', 'reports', 'writes'];
const inGroup = (group: string) => CORE_TOOLS.filter((t) => t.group === group);

/** The `Tools` cell of the counts row that starts with this label. */
function count(label: string): number {
  const row = page.split('\n').find((l) => l.startsWith(`| ${label} |`));
  return Number(row?.split('|')[2]?.trim());
}

describe('docs/reference/tool-catalogue.md', () => {
  it('lists exactly the tools of each group', () => {
    for (const group of new Set(CORE_TOOLS.map((t) => t.group))) {
      const row = page
        .split('\n')
        .find((l) => l.startsWith(`| \`${group}\` | `) && l.split('|').length === 5);
      const names = [...(row?.split('|')[3] ?? '').matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
      expect(names.sort(), group).toEqual(
        inGroup(group)
          .map((t) => t.name)
          .sort(),
      );
    }
  });

  it('gives the counts of the registry', () => {
    expect(count('Default (no opt-in group)')).toBe(
      CORE_TOOLS.filter((t) => !OPT_IN.includes(t.group)).length,
    );
    for (const group of OPT_IN) expect(count(`\`${group}\` (opt-in)`), group).toBe(inGroup(group).length);
    expect(count('Every read group')).toBe(CORE_TOOLS.filter((t) => t.kind === 'read').length);
    expect(count('Every group')).toBe(CORE_TOOLS.length);
  });
});
