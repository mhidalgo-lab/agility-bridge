// SPDX-License-Identifier: Apache-2.0
// The CPU regression check of scripts/worker-bench.ts (P3-10).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type BenchResult,
  catalogPaths,
  fastest,
  lower,
  regressions,
  requestRegressions,
  settle,
} from '../worker-bench.ts';

const baseline = JSON.parse(
  readFileSync(new URL('../bench/worker-baseline.json', import.meta.url), 'utf8'),
) as BenchResult;

describe('worker-bench regressions', () => {
  it('passes the baseline against itself and flags an injected 3× slowdown of one path only', () => {
    expect(regressions(baseline, baseline)).toEqual([]);
    const slowed: BenchResult = {
      ...baseline,
      relative: {
        ...baseline.relative,
        'warm: tools/list': (baseline.relative['warm: tools/list'] ?? 1) * 3,
      },
    };
    const flagged = regressions(slowed, baseline);
    expect(flagged).toHaveLength(1);
    expect(flagged[0]).toMatch(/^warm: tools\/list/);
  });

  it('tolerates noise under 2× and ignores paths that are new', () => {
    const noisy: BenchResult = {
      ...baseline,
      relative: Object.fromEntries(Object.entries(baseline.relative).map(([k, v]) => [k, v * 1.9])),
    };
    expect(regressions(noisy, baseline)).toEqual([]);
    expect(
      regressions({ ...baseline, relative: { ...baseline.relative, 'warm: new_tool': 99 } }, baseline),
    ).toEqual([]);
  });

  it('the baseline covers the cold boot and the warm calls, with their Agility requests', () => {
    expect(Object.keys(baseline.relative)).toEqual(
      expect.arrayContaining(['cold: boot', 'warm: tools/list', 'warm: search_work_items']),
    );
    expect(baseline.requests['search_work_items']).toBeGreaterThan(0);
  });

  it('the baseline covers the panel: first and warm requests, none of them reaching Agility', () => {
    expect(Object.keys(baseline.relative)).toEqual(
      expect.arrayContaining([
        'cold: first /admin',
        'warm: admin: overview',
        'warm: admin: users list',
        'warm: admin: audit',
        'warm: admin: asset',
        'warm: admin: form POST',
      ]),
    );
    for (const k of ['overview', 'users list', 'audit', 'asset', 'form POST'])
      expect(baseline.requests[`admin: ${k}`], k).toBe(0);
    const slowed: BenchResult = {
      ...baseline,
      relative: {
        ...baseline.relative,
        'cold: first /admin': (baseline.relative['cold: first /admin'] ?? 1) * 3,
      },
    };
    expect(regressions(slowed, baseline)).toHaveLength(1);
  });
});

describe('measuring again (L-519)', () => {
  const PATH = 'phase 8: shared tier set and get, 8 KB';
  const at = (factor: number): BenchResult => ({
    ...baseline,
    ms: { ...baseline.ms, [PATH]: (baseline.ms[PATH] as number) * factor },
    relative: { ...baseline.relative, [PATH]: (baseline.relative[PATH] as number) * factor },
  });
  /** `settle` over a fixed list of later measurements, with the number it used. */
  const run = async (first: BenchResult, later: BenchResult[]) => {
    let used = 0;
    const result = await settle(first, baseline, async () => later[used++] as BenchResult, later.length);
    return { flagged: regressions(result, baseline), used };
  };

  it('takes the fastest sample, so a burst over most samples does not move the figure', () => {
    expect(fastest([7.9, 8.1, 0.5, 7.7])).toBe(0.5);
    expect(fastest([])).toBe(0);
  });

  it('does not measure again when nothing is flagged', async () => {
    expect(await run(at(1.5), [at(1)])).toEqual({ flagged: [], used: 0 });
  });

  it('clears a spike that a later measurement does not show', async () => {
    expect(await run(at(14), [at(14), at(1)])).toEqual({ flagged: [], used: 2 });
    expect(await run(at(14), [at(1), at(1)])).toEqual({ flagged: [], used: 1 });
  });

  it('still flags a slowdown that every measurement shows', async () => {
    const { flagged, used } = await run(at(3), [at(3.2), at(2.5)]);
    expect(used).toBe(2);
    expect(flagged).toEqual([expect.stringContaining(PATH)]);
  });

  it('keeps ms and ratio of a path from the same measurement, and the requests of the first', () => {
    const merged = lower(at(3), { ...at(2), requests: {} });
    expect(merged.relative[PATH]).toBe(at(2).relative[PATH]);
    expect(merged.ms[PATH]).toBe(at(2).ms[PATH]);
    expect(merged.requests).toEqual(baseline.requests);
    expect(lower(at(1), at(2))).toEqual(at(1));
  });
});

describe('per-tool request pins (P9-03, L-114)', () => {
  it('flags request growth, however small, and ignores new paths', () => {
    const grown: BenchResult = {
      ...baseline,
      requests: { ...baseline.requests, 'tool cold: get_work_item': 99, 'tool cold: new_tool': 5 },
    };
    expect(requestRegressions(baseline, baseline)).toEqual([]);
    expect(requestRegressions(grown, baseline)).toEqual([expect.stringMatching(/^tool cold: get_work_item/)]);
  });

  it('every read tool makes exactly the baseline requests, cold and warm, within its declared cost', async () => {
    const now = await catalogPaths(false);
    expect(Object.keys(baseline.declared ?? {}).sort()).toEqual(Object.keys(now.declared).sort());
    for (const [path, n] of Object.entries(now.requests))
      expect(n, `${path}: run pnpm bench:worker --update if this change is intended`).toBe(
        baseline.requests[path],
      );
    for (const [tool, cost] of Object.entries(now.declared)) {
      expect(baseline.declared?.[tool], `${tool}: declared cost changed, refresh the baseline`).toBe(cost);
      expect(now.requests[`tool cold: ${tool}`] ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(cost);
    }
  });
});
