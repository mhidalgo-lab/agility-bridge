// SPDX-License-Identifier: Apache-2.0
// CPU of the Worker's code paths (P3-10, L-020, L-097), measured in Node (the same V8 as workerd, P0-09): the cold boot
// in fresh child processes, and warm MCP calls with request isolation against Agility-shaped fake responses. Costs are
// also given as multiples of a calibration workload measured in the same run, so runners of different speed compare;
// a path whose relative cost grows past 2× its baseline is measured again, and flagged when it stays there.
// The panel (P4-14): the first signed-in /admin request of a fresh process (lazy import and build, P3-14) and warm pages
// with a session (overview, a list, the audit page, an asset, a form POST through the in-process admin API).
// Phase 6 tools (P6-39): get_sprint, get_asset_history, get_portfolio_tree and sprint_health on a cold isolate (a new
// MetadataService: one metadata request per asset type), on a cold isolate whose types another isolate stored (the D1
// store the Worker uses), and warm. Requests per call are recorded beside the CPU.
// Write path (P7-09): update_status on the fakes, a dry run and an approved write by elicitation and by the approval page
// (two calls), with the Agility requests and the approval-ledger storage operations per call beside the CPU.
// Approval page and limiter (P7-31): the page view, the pending list and the decision POST in the panel world, and a write
// with the real deployment limiter over counted counters (one read and two increments per write).
// Query cache (P8-01): search_work_items with a memory hit and with a shared-tier hit (sealed body, cold memory), against
// the uncached warm call, with the Agility requests per call.
// Phase 8 hot paths (P8-37): a read with a quota set, a task create and its first poll, telemetry off and on, deep links
// on 25 and 200 rows, the Apps views registration, the anonymous catalogue, and shared-tier bodies of 8 to 256 KB.
//   pnpm bench:worker            measure and compare with scripts/bench/worker-baseline.json
//   pnpm bench:worker --update   rewrite the baseline
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { MetadataStore } from '../packages/core/src/index.ts';

const BASELINE = fileURLToPath(new URL('./bench/worker-baseline.json', import.meta.url));
const THRESHOLD = 2;
/** Times a run with a flagged path is measured again before it fails (L-519). */
const RETRIES = 2;

const cpu = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

/**
 * A fixed workload: JSON round trips of a 50 KB document (the shape of work the server does). The fastest of several
 * samples: noise (other processes, GC, frequency changes) only ever adds time, so the minimum is the stable figure.
 */
export function calibrate(): number {
  const doc = {
    rows: Array.from({ length: 300 }, (_, i) => ({ id: i, name: `Item ${i}`, description: 'x'.repeat(120) })),
  };
  const samples: number[] = [];
  for (let r = 0; r < 15; r++) {
    const t = cpu();
    for (let i = 0; i < 20; i++) JSON.parse(JSON.stringify(doc));
    samples.push(cpu() - t);
  }
  return Math.min(...samples);
}

/**
 * The figure of a path: its fastest sample, like the calibration. A short path's samples fit in a few milliseconds, so
 * one burst of background work moves their median (3.20× against 0.22× on unchanged code, L-519); a real slowdown
 * raises the fastest sample too.
 */
export function fastest(xs: readonly number[]): number {
  return xs.length === 0 ? 0 : Math.min(...xs);
}

export interface BenchResult {
  readonly calibrationMs: number;
  /** CPU ms per path: the fastest warm call; the fastest cold boot. */
  readonly ms: Record<string, number>;
  /** Cost relative to the calibration workload. */
  readonly relative: Record<string, number>;
  /** Agility requests per call. */
  readonly requests: Record<string, number>;
  /** Storage statements per call (the write paths' approval ledger, the quota counters). */
  readonly storage?: Record<string, number>;
  /** Declared cost of every read tool (P9-03): the ceiling of its `tool cold:` requests (L-114). */
  readonly declared?: Record<string, number>;
}

/** Paths whose relative cost grew past THRESHOLD × the baseline (new paths are not flagged). */
export function regressions(current: BenchResult, baseline: BenchResult, threshold = THRESHOLD): string[] {
  return Object.entries(current.relative)
    .filter(
      ([path, v]) =>
        baseline.relative[path] !== undefined && v > (baseline.relative[path] as number) * threshold,
    )
    .map(
      ([path, v]) =>
        `${path}: ${v.toFixed(2)}× calibration, baseline ${baseline.relative[path]?.toFixed(2)}×`,
    );
}

/** Two measurements of the same code: each path keeps the one with the lower relative cost. Requests are exact: `a`'s. */
export function lower(a: BenchResult, b: BenchResult): BenchResult {
  const ms = { ...a.ms };
  const relative = { ...a.relative };
  for (const [path, v] of Object.entries(b.relative)) {
    if (v >= (relative[path] ?? Number.POSITIVE_INFINITY)) continue;
    relative[path] = v;
    ms[path] = b.ms[path] as number;
  }
  return { ...a, ms, relative };
}

/** Measures again, up to `retries` times, while a path is flagged: noise clears, a regression stays. */
export async function settle(
  first: BenchResult,
  baseline: BenchResult,
  again: () => Promise<BenchResult>,
  retries = RETRIES,
): Promise<BenchResult> {
  let result = first;
  for (let i = 0; i < retries; i++) {
    const flagged = regressions(result, baseline);
    if (flagged.length === 0) break;
    console.error(`measuring again (${i + 1} of ${retries}): ${flagged.join('; ')}`);
    result = lower(result, await again());
  }
  return result;
}

/** Paths that make more Agility requests than the baseline (P9-03): deterministic, so any growth is flagged. */
export function requestRegressions(current: BenchResult, baseline: BenchResult): string[] {
  return Object.entries(current.requests)
    .filter(([path, n]) => baseline.requests[path] !== undefined && n > (baseline.requests[path] as number))
    .map(([path, n]) => `${path}: ${n} requests, baseline ${baseline.requests[path]}`);
}

/** One cold boot in this (fresh) process: what the Worker does before its first answer. */
async function coldBoot(): Promise<number> {
  const t = cpu();
  const auth = await import('../packages/auth/src/index.ts');
  const core = await import('../packages/core/src/index.ts');
  const http = await import('../packages/http-app/src/index.ts');
  const storageMod = await import('../packages/storage/src/index.ts');
  const imported = cpu() - t;
  // As the Worker does at module scope (startup, not the request's budget, P3-14).
  // The write tools are non-read: the hosts pass allowNonRead (apps/worker/src/boot.ts), so the bench does too (P7-09).
  const registry = new core.ToolRegistry({ allowNonRead: true });
  for (const tool of core.CORE_TOOLS) registry.register(tool);
  core.prewarmToolSchemas(core.CORE_TOOLS);
  // The imports allocate seconds' worth of CPU; collect now so their garbage is not collected inside the measured boot
  // (that made boots of the same code take either about 110 or about 230 ms).
  (globalThis as { gc?: () => void }).gc?.();
  const start = cpu();
  const settings = http.parseServerSettings({}, { callBudget: 45, maxResponseBytes: 524_288 });
  const keyring = await auth.Keyring.create(auth.generateMasterKey(1));
  await keyring.warm([auth.KeyPurpose.Credentials, auth.KeyPurpose.KeyCheck, auth.KeyPurpose.AuditIdentity]);
  const storage = storageMod.createMemoryStorage();
  await auth.verifyKeyring(storage, keyring);
  const adminVerifier = await auth.AdminTokenVerifier.create(auth.generateAdminToken());
  const logger = core.createLogger({ level: 'error', sink: () => {} });
  const { app } = http.assembleServer({
    settings,
    storage,
    keyring,
    host: {
      fetchFor: () => (r: Request) => fetch(r),
      limiters: new core.CredentialLimiters({ perCall: true }),
      breakers: new core.CircuitBreakers(),
      metadata: new core.MetadataService({ shareInflight: false }),
      logger,
      clock: core.systemClock,
      random: core.webCryptoRandom,
    },
    logger,
    limiter: new http.MemoryRateLimiter(),
    version: 'bench',
    isolation: 'request',
    registry,
    clientIp: () => 'bench',
    passthroughSecure: () => true,
    adminVerifier,
  });
  await (await app.fetch(new Request('http://127.0.0.1/health'))).text();
  process.stdout.write(JSON.stringify({ boot: cpu() - start, imports: imported }));
  return 0;
}

const CALLS: Record<string, unknown> = {
  'tools/list': { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  'prompts/list': { jsonrpc: '2.0', id: 5, method: 'prompts/list', params: {} },
  whoami: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'whoami', arguments: {} } },
  search_work_items: {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'search_work_items', arguments: { limit: 25 } },
  },
  get_work_item: {
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'get_work_item', arguments: { asset: 'B-00001' } },
  },
};

async function warmCalls(): Promise<{ ms: Record<string, number>; requests: Record<string, number> }> {
  const { world, post } = await import('../packages/http-app/test/helpers/world.ts');
  const w = await world({ isolation: 'request', background: () => {} }, { detachedAudit: true });
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  for (const [name, body] of Object.entries(CALLS)) {
    for (let i = 0; i < 5; i++) await (await post(w, 'team-a', w.tokens.alice, body)).text(); // warm-up
    const samples: number[] = [];
    for (let i = 0; i < 25; i++) {
      const before = w.toolCalls.length;
      const t = cpu();
      await (await post(w, 'team-a', w.tokens.alice, body)).text();
      samples.push(cpu() - t);
      const call = w.toolCalls[before];
      if (call !== undefined) requests[name] = call.requestsUsed;
    }
    ms[name] = fastest(samples);
  }
  return { ms, requests };
}

/** The query cache (P8-01): the same read uncached, from memory and from the encrypted shared tier. */
async function cachePaths(): Promise<{ ms: Record<string, number>; requests: Record<string, number> }> {
  const { world, post } = await import('../packages/http-app/test/helpers/world.ts');
  const core = await import('../packages/core/src/index.ts');
  const { EdgeQueryTier } = await import('../packages/http-app/src/query-cache-edge.ts');
  const { Keyring, generateMasterKey } = await import('../packages/auth/src/index.ts');
  const stored = new Map<string, string>();
  const tier = new EdgeQueryTier({
    cache: {
      match: async (r) => (stored.has(r.url) ? new Response(stored.get(r.url)) : undefined),
      put: async (r, res) => void stored.set(r.url, await res.text()),
    },
    keyring: await Keyring.create(generateMasterKey(1)),
    clock: { now: () => Date.now() },
  });
  const body = CALLS['search_work_items'];
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  const scenarios: Array<[string, boolean, boolean]> = [
    ['query cache off: search_work_items', false, false],
    ['query cache memory hit: search_work_items', true, false],
    ['query cache shared-tier hit: search_work_items', true, true],
  ];
  for (const [name, cached, shared] of scenarios) {
    const cache = cached
      ? new core.QueryCache({
          ttlMs: 60_000,
          mac: core.randomMac(),
          clock: { now: () => Date.now() },
          ...(shared ? { shared: tier } : {}),
        })
      : undefined;
    const w = await world(
      { isolation: 'request', background: () => {} },
      { detachedAudit: true, ...(cache === undefined ? {} : { services: { queryCache: cache } }) },
    );
    const clockMs = () => (w.now.t = Date.now());
    clockMs();
    for (let i = 0; i < 5; i++) {
      if (shared) cache?.clear();
      await (await post(w, 'team-a', w.tokens.alice, body)).text();
    }
    const samples: number[] = [];
    for (let i = 0; i < 25; i++) {
      // The shared tier answers a cold isolate: nothing in memory.
      if (shared) cache?.clear();
      const before = w.toolCalls.length;
      const t = cpu();
      await (await post(w, 'team-a', w.tokens.alice, body)).text();
      samples.push(cpu() - t);
      const call = w.toolCalls[before];
      if (call !== undefined) requests[name] = call.requestsUsed;
    }
    ms[`warm: ${name}`] = fastest(samples);
  }
  return { ms, requests };
}

/** The Phase 6 tools measured on the metadata paths: the worst-case fixtures of the cost test give the arguments. */
const PHASE_6_TOOLS = ['get_sprint', 'get_asset_history', 'get_portfolio_tree', 'sprint_health'] as const;

async function metadataPaths(): Promise<{ ms: Record<string, number>; requests: Record<string, number> }> {
  const core = await import('../packages/core/src/index.ts');
  const { costFakeOptions } = await import('../packages/core/test/tools/cost-world.ts');
  const { NOW, toolByName } = await import('../packages/core/test/tools/reports-world.ts');
  const { WORST_CASES } = await import('../packages/core/test/tools/worst-case.ts');
  const { makeContext, FakeAgility } = await import('../packages/core/test/harness/index.ts');
  const { rpc } = await import('../packages/core/test/helpers/mcp.ts');
  const memoryStore = (): MetadataStore => {
    const data = new Map<string, string>();
    return {
      get: async (k) => data.get(k) ?? null,
      set: async (k, v) => void data.set(k, v),
    };
  };
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  const clock = { now: () => NOW };
  for (const name of PHASE_6_TOOLS) {
    const tool = toolByName(name);
    const siblings = (core.COMPOSITE_SIBLINGS[name] ?? []).map(toolByName);
    const fake = new FakeAgility(costFakeOptions());
    const call = async (service: InstanceType<typeof core.MetadataService>) => {
      const ctx = makeContext({
        fetch: fake.fetch,
        metadata: service,
        clock,
        budget: core.createBudget(1_000),
        projects: { allowed: ['Scope:1001'], includeChildren: true },
        limits: { ...core.DEFAULT_LIMITS, reports: true },
      });
      const before = fake.requests;
      const t = cpu();
      const out = await rpc(() => core.buildMcpServer({ tools: [tool, ...siblings], ctx }), 'tools/call', {
        name,
        arguments: WORST_CASES[name]?.args ?? {},
      });
      const spent = cpu() - t;
      if ((out as { isError?: boolean }).isError === true) throw new Error(`${name} failed in the bench`);
      return { spent, requests: fake.requests - before };
    };
    const primed = new core.MetadataService({ shareInflight: false });
    await call(primed);
    const store = memoryStore();
    await call(new core.MetadataService({ shareInflight: false, store }));
    const scenarios: Record<string, () => Promise<{ spent: number; requests: number }>> = {
      [`cold-metadata: ${name}`]: () => call(new core.MetadataService({ shareInflight: false })),
      [`stored-metadata: ${name}`]: () => call(new core.MetadataService({ shareInflight: false, store })),
      [`warm-metadata: ${name}`]: () => call(primed),
    };
    for (const [path, run] of Object.entries(scenarios)) {
      await run();
      const samples: number[] = [];
      let n = 0;
      for (let i = 0; i < 9; i++) {
        const r = await run();
        samples.push(r.spent);
        n = r.requests;
      }
      ms[path] = fastest(samples);
      requests[path] = n;
    }
  }
  return { ms, requests };
}

/**
 * Every read tool at its worst-case fixture (P9-03, L-114): Agility requests on a cold metadata cache and on a warm one,
 * beside the declared cost; with `timing`, the CPU of the fastest warm call. Requests are deterministic, so a test pins
 * them (`scripts/test/perf-baseline.test.ts`); CPU is compared as a ratio to the calibration like the other paths.
 */
export async function catalogPaths(timing = true): Promise<{
  ms: Record<string, number>;
  requests: Record<string, number>;
  declared: Record<string, number>;
}> {
  const core = await import('../packages/core/src/index.ts');
  const { costFakeOptions } = await import('../packages/core/test/tools/cost-world.ts');
  const { NOW, toolByName } = await import('../packages/core/test/tools/reports-world.ts');
  const { WORST_CASES } = await import('../packages/core/test/tools/worst-case.ts');
  const { makeContext, FakeAgility } = await import('../packages/core/test/harness/index.ts');
  const { rpc } = await import('../packages/core/test/helpers/mcp.ts');
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  const declared: Record<string, number> = {};
  const clock = { now: () => NOW };
  for (const name of Object.keys(WORST_CASES)) {
    const tool = toolByName(name);
    const siblings = (core.COMPOSITE_SIBLINGS[name] ?? []).map(toolByName);
    const fake = new FakeAgility(costFakeOptions());
    const call = async (service: InstanceType<typeof core.MetadataService>) => {
      const ctx = makeContext({
        fetch: fake.fetch,
        metadata: service,
        clock,
        budget: core.createBudget(1_000),
        projects: { allowed: ['Scope:1001'], includeChildren: true },
        limits: { ...core.DEFAULT_LIMITS, reports: true, attachmentDownload: true, imageDownload: true },
      });
      const before = fake.requests;
      const t = cpu();
      const out = await rpc(() => core.buildMcpServer({ tools: [tool, ...siblings], ctx }), 'tools/call', {
        name,
        arguments: WORST_CASES[name]?.args ?? {},
      });
      const spent = cpu() - t;
      if ((out as { isError?: boolean }).isError === true) throw new Error(`${name} failed in the bench`);
      return { spent, requests: fake.requests - before };
    };
    declared[name] = tool.cost;
    const primed = new core.MetadataService({ shareInflight: false });
    requests[`tool cold: ${name}`] = (
      await call(new core.MetadataService({ shareInflight: false }))
    ).requests;
    await call(primed);
    requests[`tool warm: ${name}`] = (await call(primed)).requests;
    if (!timing) continue;
    for (let i = 0; i < 3; i++) await call(primed);
    const samples: number[] = [];
    for (let i = 0; i < 9; i++) samples.push((await call(primed)).spent);
    ms[`tool warm: ${name}`] = fastest(samples);
  }
  return { ms, requests, declared };
}

/** Write paths (P7-09): one write tool on the fakes, warm metadata, the item's status toggled between samples. */
export async function writePaths(): Promise<{
  ms: Record<string, number>;
  requests: Record<string, number>;
  storage: Record<string, number>;
}> {
  const core = await import('../packages/core/src/index.ts');
  const { writeRig } = await import('../packages/core/test/tools/writes-world.ts');
  const { answeringChannel, makeRuntime, ACTOR } = await import('../packages/core/test/helpers/writes.ts');
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  const storage: Record<string, number> = {};
  const statuses = ['In review', 'Done'] as const;
  const names = {
    dry: 'write: update_status dry run',
    elicitation: 'write: update_status approved (elicitation)',
    pageAsk: 'write: update_status approval page, call 1 (ask)',
    pageApply: 'write: update_status approval page, call 2 (apply)',
    limited: 'write: update_status approved (elicitation) with the deployment limiter',
  } as const;

  const scenario = async (kind: keyof typeof names): Promise<void> => {
    const w = writeRig();
    const inner = core.memoryLedgerStore(core.systemClock);
    let ops = 0;
    const store = {
      set: (...a: Parameters<typeof inner.set>) => (ops++, inner.set(...a)),
      get: (...a: Parameters<typeof inner.get>) => (ops++, inner.get(...a)),
      getMany: (...a: Parameters<typeof inner.getMany>) => (ops++, inner.getMany(...a)),
      take: (...a: Parameters<typeof inner.take>) => (ops++, inner.take(...a)),
    };
    const ledger = new core.ApprovalLedger(store, core.systemClock);
    // A D1-shaped counter store for the limiter: every call is a statement, counted with the ledger's (P7-31).
    const innerCounters = core.memoryCounterStore(core.systemClock);
    const limiter = core.createWriteLimiter({
      clock: core.systemClock,
      limits: { perGrant: 1_000_000, deployment: 1_000_000 },
      counters: {
        get: (key) => (ops++, innerCounters.get(key)),
        increment: (key, o) => (ops++, innerCounters.increment(key, o)),
      },
    });
    const page = answeringChannel(
      () => ({ status: 'pending', link: 'https://bench.example/approve/x', expiresAt: Date.now() + 60_000 }),
      'page',
    );
    const channel =
      kind === 'elicitation' || kind === 'dry' || kind === 'limited' ? answeringChannel(true) : page;
    // The approval page records the grant when the person approves; here the page's `ask` does it at once.
    const ask = page.ask.bind(page);
    (page as { ask: typeof page.ask }).ask = async (prompt) => {
      await ledger.grant({
        hash: prompt.hash,
        actor: ACTOR.id,
        tool: prompt.tool,
        expiresAt: core.systemClock.now() + 60_000,
        scope: ctx.workspace.id,
      });
      return ask(prompt);
    };
    const runtime = makeRuntime({
      ledger,
      channel,
      ...(kind === 'pageAsk' || kind === 'pageApply' ? { page } : {}),
      ...(kind === 'limited' ? { limiter } : {}),
      tools: ['update_status'],
    });
    const ctx = w.context({ writes: runtime });
    const samples: number[] = [];
    let spentRequests = 0;
    let spentOps = 0;
    for (let i = 0; i < 14; i++) {
      const args = { asset: 'B-01002', new_status: statuses[i % 2] as string };
      const run = (extra: Record<string, unknown>) => w.run('update_status', { ...args, ...extra }, ctx);
      if (i === 0) await run({ dry_run: true }); // fills the metadata cache; the first sample is dropped below
      const before = w.calls.length;
      ops = 0;
      if (kind === 'dry') {
        const t = cpu();
        await run({ dry_run: true });
        samples.push(cpu() - t);
      } else if (kind === 'elicitation' || kind === 'limited') {
        const t = cpu();
        const out = await run({ confirm: true });
        samples.push(cpu() - t);
        if ((out.structured as { applied?: boolean } | undefined)?.applied !== true)
          throw new Error('no write');
      } else {
        const t = cpu();
        await run({ confirm: true }).catch((e: unknown) => {
          if (!(e instanceof core.AbError) || e.code !== core.ErrorCode.WriteApprovalPending) throw e;
        });
        const first = cpu() - t;
        const mid = w.calls.length;
        const midOps = ops;
        ops = 0;
        const t2 = cpu();
        const out = await run({ confirm: true });
        const second = cpu() - t2;
        if ((out.structured as { applied?: boolean } | undefined)?.applied !== true)
          throw new Error('no write');
        if (kind === 'pageAsk') {
          samples.push(first);
          spentRequests = mid - before;
          spentOps = midOps;
        } else {
          samples.push(second);
          spentRequests = w.calls.length - mid;
          spentOps = ops;
        }
        continue;
      }
      spentRequests = w.calls.length - before;
      spentOps = ops;
    }
    ms[names[kind]] = fastest(samples.slice(2));
    requests[names[kind]] = spentRequests;
    storage[names[kind]] = spentOps;
  };
  for (const kind of Object.keys(names) as Array<keyof typeof names>) await scenario(kind);
  return { ms, requests, storage };
}

/** The panel's world as the Worker runs it (request isolation), signed in as the owner, with realistic row counts. */
async function panelEnv() {
  register('./bench/admin-ui-dist-hook.mjs', import.meta.url);
  const { setup } = await import('../packages/http-app/test/helpers/panel.ts');
  const s = await setup({ isolation: 'request' });
  const owner = await s.session('owner@example.test');
  for (let i = 0; i < 100; i++)
    await s.w.storage.users.create({
      id: `usr_b${String(i).padStart(3, '0')}`,
      email: `b${i}@example.test`,
      role: 'member',
    });
  for (let i = 0; i < 200; i++)
    await s.w.storage.audit.append({
      id: `row-${String(i).padStart(6, '0')}`,
      ts: s.w.now.t - i * 1000,
      kind: 'tool_call',
      action: 'search_work_items',
      status: 'ok',
    });
  await s.w.audit.flush();
  return { s, owner };
}
type PanelEnv = Awaited<ReturnType<typeof panelEnv>>;

const pageReq = (e: PanelEnv, path: string) =>
  e.s.send('GET', path, { cookie: e.owner.cookie, site: 'none' });

/** In a fresh process: the first panel page (imports the panel, builds its app), then the second for comparison. */
async function coldPanel(): Promise<number> {
  const e = await panelEnv();
  (globalThis as { gc?: () => void }).gc?.();
  const t = cpu();
  const first = await pageReq(e, '/admin');
  await first.text();
  const firstMs = cpu() - t;
  const t2 = cpu();
  await (await pageReq(e, '/admin')).text();
  if (first.status !== 200) throw new Error(`first panel page answered ${first.status}`);
  process.stdout.write(JSON.stringify({ first: firstMs, second: cpu() - t2 }));
  return 0;
}

async function warmPanel(): Promise<{ ms: Record<string, number>; requests: Record<string, number> }> {
  const e = await panelEnv();
  const css = /href="(\/admin\/assets\/[^"]+\.css)"/.exec(await (await pageReq(e, '/admin')).text())?.[1];
  if (css === undefined) throw new Error('the overview links no stylesheet');
  let n = 0;
  const scenarios: Record<string, () => Promise<Response>> = {
    'admin: overview': () => pageReq(e, '/admin'),
    'admin: users list': () => pageReq(e, '/admin/users'),
    'admin: audit': () => pageReq(e, '/admin/audit'),
    'admin: asset': () => pageReq(e, css),
    'admin: form POST': () =>
      e.s.send('POST', '/admin/users', {
        cookie: e.owner.cookie,
        form: new URLSearchParams({
          _csrf: e.owner.csrf,
          email: `new${n++}@example.test`,
          role: 'member',
          displayName: '',
        }).toString(),
      }),
  };
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  for (const [name, run] of Object.entries(scenarios)) {
    for (let i = 0; i < 5; i++) await (await run()).text();
    const before = e.s.w.fake.calls.length;
    const samples: number[] = [];
    for (let i = 0; i < 25; i++) {
      const t = cpu();
      const res = await run();
      await res.text();
      samples.push(cpu() - t);
      if (res.status >= 400) throw new Error(`${name} answered ${res.status}`);
    }
    ms[name] = fastest(samples);
    requests[name] = (e.s.w.fake.calls.length - before) / 25;
  }
  return { ms, requests };
}

/** The approval page in the panel world (P7-31): a pending request per sample, the person signed in as the owner. */
async function warmApprovals(): Promise<Record<string, number>> {
  register('./bench/admin-ui-dist-hook.mjs', import.meta.url);
  const core = await import('../packages/core/src/index.ts');
  const { setup } = await import('../packages/http-app/test/helpers/panel.ts');
  const { createApprovalPage } = await import('../packages/http-app/src/approval-page.ts');
  // biome-ignore lint/style/useConst: assigned once the world (and its storage) exists
  let page: ReturnType<typeof createApprovalPage>;
  const s = await setup({
    isolation: 'request',
    publicUrl: 'http://127.0.0.1:8787',
    writes: {
      runtimeFor: () => Promise.reject(new Error('not used')),
      approvals: {
        view: (...a) => page.port.view(...a),
        list: (...a) => page.port.list(...a),
        decide: (...a) => page.port.decide(...a),
      },
    },
  });
  const clock = { now: () => s.w.now.t };
  page = createApprovalPage({
    kv: s.w.storage.kv,
    ledger: new core.ApprovalLedger(s.w.storage.kv, clock),
    clock,
    publicOrigin: s.publicUrl,
    audit: (c) => s.w.audit.admin(c),
  });
  const owner = await s.session('alice@example.test');
  const channel = page.channelFor({
    grant: { id: 'g', userId: s.w.ids.alice, label: null },
    workspace: { id: 'ws', name: 'Team A' },
  } as never);
  let n = 0;
  const ask = async (): Promise<{ path: string; hash: string }> => {
    const hash = String(n++).padStart(64, '0');
    const reply = await channel?.ask({
      message: 'm',
      requestedSchema: {},
      hash,
      tool: 'update_status',
      actor: { id: s.w.ids.alice },
      expiresAt: 0,
      workspaceId: 'ws',
      mutation: {
        operation: 'update_status',
        target: { assetType: 'Story', oid: 'Story:1', number: 'B-00001' },
        changes: [{ field: 'Status', old: 'In Progress', new: 'Done' }],
      },
      label: 'Sign-in page',
    });
    if (reply?.status !== 'pending') throw new Error('expected a pending approval');
    return { path: new URL(reply.link).pathname, hash };
  };
  const view = await ask();
  // A person with a few open requests (the page lists at most 20).
  for (let i = 0; i < 5; i++) await ask();
  const get = (path: string) => s.send('GET', path, { cookie: owner.cookie, site: 'none' });
  const ms: Record<string, number> = {};
  const time = async (name: string, run: () => Promise<Response>, prepare?: () => Promise<void>) => {
    const samples: number[] = [];
    for (let i = 0; i < 25; i++) {
      await prepare?.();
      const t = cpu();
      const res = await run();
      await res.text();
      samples.push(cpu() - t);
      if (res.status >= 400) throw new Error(`${name} answered ${res.status}`);
    }
    ms[name] = fastest(samples.slice(3));
  };
  await time('admin: approval page (view)', () => get(view.path));
  await time('admin: approvals list', () => get('/admin/approve'));
  let current = view;
  await time(
    'admin: approval decision (approve)',
    () =>
      s.send('POST', current.path, {
        cookie: owner.cookie,
        form: new URLSearchParams({ _csrf: owner.csrf, decision: 'approve', hash: current.hash }).toString(),
      }),
    async () => {
      current = await ask();
    },
  );
  return ms;
}

/** The rows a Phase 8 read scenario searches: `n` stories in the workspace's one project. */
function storyRows(n: number): Record<string, unknown>[] {
  return Array.from({ length: n }, (_, i) => ({
    _oid: `Story:${5000 + i}`,
    Number: `B-${String(5000 + i).padStart(5, '0')}`,
    Name: `Story ${i} with a realistic title`,
    Description: 'A description of the work, a sentence or two long.',
    AssetState: 64,
    Scope: 'Scope:1001',
  }));
}

/** The settings of a world that allows 500 rows and reports (the defaults allow 100). */
async function wideAccess() {
  const core = await import('../packages/core/src/index.ts');
  const { TOOL_INFO } = await import('../packages/http-app/test/helpers/world.ts');
  return {
    tools: TOOL_INFO,
    writesEnabled: false,
    environment: 'live' as const,
    limits: {
      defaults: {
        ...core.DEFAULT_LIMITS,
        maxResponseBytes: 8 * 1024 * 1024,
        callBudget: 1_000,
        genericQuery: true,
        reports: true,
        maxRows: 500,
      },
      ceilings: {},
    },
  };
}

/** Phase 8 hot paths (P8-37). Local CPU on whatever machine runs it: compare rows of one run, not runs. */
async function phase8Paths(): Promise<{
  ms: Record<string, number>;
  requests: Record<string, number>;
  storage: Record<string, number>;
}> {
  const core = await import('../packages/core/src/index.ts');
  const { world, post, ASSETS, TOOL_INFO } = await import('../packages/http-app/test/helpers/world.ts');
  const { createTaskService, TASKS_EXTENSION } = await import('../packages/http-app/src/index.ts');
  const { Keyring, generateMasterKey } = await import('../packages/auth/src/index.ts');
  // zod is a dependency of the packages, not of the root: resolve it from core's own.
  const { z } = (await import(
    createRequire(new URL('../packages/core/package.json', import.meta.url)).resolve('zod')
  )) as typeof import('../packages/core/node_modules/zod');
  const ms: Record<string, number> = {};
  const requests: Record<string, number> = {};
  const storage: Record<string, number> = {};

  type W = Awaited<ReturnType<typeof world>>;
  /** Times `run` (warm-up first); the Agility requests of the last call are read from the world's tool-call log. */
  const measure = async (name: string, w: W | undefined, run: () => Promise<unknown>, samples = 25) => {
    for (let i = 0; i < 5; i++) await run();
    const times: number[] = [];
    for (let i = 0; i < samples; i++) {
      const before = w?.toolCalls.length ?? 0;
      const t = cpu();
      await run();
      times.push(cpu() - t);
      const call = w?.toolCalls[before];
      if (call !== undefined) requests[name] = call.requestsUsed;
    }
    ms[name] = fastest(times);
  };
  const text = async (res: Response) => {
    const body = await res.text();
    if (res.status >= 400) throw new Error(`${res.status}: ${body.slice(0, 200)}`);
    return body;
  };
  const search = (limit: number, id = 3) => ({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name: 'search_work_items', arguments: { limit } },
  });

  // Deep links (P8-02): every structured row carries one. The rows are more than the default fixture has.
  for (const n of [25, 200]) {
    const access = await wideAccess();
    const w = await world(
      { isolation: 'request', background: () => {}, access },
      { detachedAudit: true, assets: { ...ASSETS, Story: storyRows(n) } },
    );
    const name = `phase 8: search_work_items, ${n} rows with deep links`;
    const body = search(n);
    const first = await text(await post(w, 'team-a', w.tokens.alice, body));
    const links = first.split('assetdetail.v1').length - 1;
    if (links < Math.min(n, 25)) throw new Error(`the ${n}-row scenario returned ${links} links`);
    await measure(name, w, async () => text(await post(w, 'team-a', w.tokens.alice, body)), 15);
  }

  // A read with a quota set (P8-09): one counter read before, one statement for both periods after, over the world's own kv.
  {
    let kv: W['storage']['kv'] | undefined;
    let statements = 0;
    const gate = core.createQuotaGate({
      limits: { daily: 1_000_000, monthly: 10_000_000 },
      clock: core.systemClock,
      counters: {
        getMany: (keys) => (statements++, (kv as NonNullable<typeof kv>).getMany(keys)),
        incrementMany: (entries) => (statements++, (kv as NonNullable<typeof kv>).incrementMany(entries)),
      },
    });
    const w = await world(
      { isolation: 'request', background: () => {} },
      { detachedAudit: true, services: { quota: gate } },
    );
    kv = w.storage.kv;
    const name = 'phase 8: search_work_items with a quota set';
    const body = search(25);
    await measure(name, w, async () => text(await post(w, 'team-a', w.tokens.alice, body)));
    statements = 0;
    await text(await post(w, 'team-a', w.tokens.alice, body));
    storage[name] = statements;
  }

  // A task (P8-10): the create call (a handle and one sealed record), then the first poll (runs the report).
  {
    const tool = core.defineTool({
      name: 'bench_report',
      title: 'Bench report',
      description: 'A synthetic report used by the benchmark.',
      kind: 'read',
      group: 'reports',
      cost: 1,
      inputSchema: z.object({}),
      handler: async (_input, ctx) =>
        core.shapeOutput(ctx, { summary: ['The report is ready.'], structured: { ready: true } }).output,
    });
    const info = new Map([...TOOL_INFO, [tool.name, { kind: tool.kind, group: tool.group }]]);
    let kv: W['storage']['kv'] | undefined;
    const lazyKv = new Proxy({} as W['storage']['kv'], {
      get: (_t, key) => (kv as unknown as Record<string, unknown>)[key as string],
    });
    const tasks = createTaskService({
      kv: lazyKv,
      keyring: await Keyring.create(generateMasterKey(1)),
      clock: core.systemClock,
      random: core.webCryptoRandom,
    });
    const access = await wideAccess();
    const w = await world(
      {
        isolation: 'request',
        background: () => {},
        tools: [...core.CORE_TOOLS, tool],
        access: { ...access, tools: info },
      },
      { detachedAudit: true, tools: info, services: { tasks } },
    );
    kv = w.storage.kv;
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': { extensions: { [TASKS_EXTENSION]: {} } },
    };
    const rpcModern = async (body: Record<string, unknown>, name: string) => {
      const res = await post(w, 'team-a', w.tokens.alice, body, {
        'mcp-method': String(body['method']),
        'mcp-protocol-version': '2026-07-28',
        'mcp-name': name,
      });
      const raw = await text(res);
      const data = raw.startsWith('event:')
        ? (raw.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5)
        : raw;
      return JSON.parse(data) as { result?: { taskId?: string; status?: string } };
    };
    const createBody = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'bench_report', arguments: {}, _meta: meta },
    };
    const poll = (taskId: string) => ({
      jsonrpc: '2.0',
      id: 2,
      method: 'tasks/get',
      params: { taskId, _meta: meta },
    });
    const createSamples: number[] = [];
    const pollSamples: number[] = [];
    for (let i = 0; i < 25; i++) {
      const t = cpu();
      const created = await rpcModern(createBody, 'bench_report');
      const mid = cpu();
      const taskId = created.result?.taskId;
      if (taskId === undefined) throw new Error('the task scenario got no task');
      const first = await rpcModern(poll(taskId), taskId);
      const end = cpu();
      if (first.result?.status !== 'completed') throw new Error('the first poll did not complete the task');
      if (i >= 5) {
        createSamples.push(mid - t);
        pollSamples.push(end - mid);
      }
    }
    ms['phase 8: task create (handle and sealed record)'] = fastest(createSamples);
    ms['phase 8: task first poll (runs the report)'] = fastest(pollSamples);
  }

  // Telemetry (P8-07, P8-43): the same read with it off, on with one flush per call (Workers before batching) and on with
  // the per-isolate queue (Workers now: a flush every 64 spans through the request's waitUntil). A fake collector, so the
  // numbers show our own cost (encoding, queueing), not the network; they are local and indicative.
  for (const mode of ['off', 'each', 'batched'] as const) {
    const on = mode !== 'off';
    const telemetry = on
      ? core.createTelemetry({
          exporter: core.createOtlpExporter({
            endpoint: 'https://collector.example.com',
            fetch: async (request) => {
              await request.text();
              return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
            },
            resource: { attributes: core.telemetryResource({ version: 'bench', environment: 'production' }) },
          }),
          clock: core.systemClock,
          random: core.webCryptoRandom,
          logger: core.createLogger({ level: 'error', sink: () => {} }),
          knownTools: new Set(core.CORE_TOOLS.map((t) => t.name)),
          service: { version: 'bench', environment: 'production' },
          ...(mode === 'each' ? { flushEach: false } : { sleep: () => new Promise<void>(() => {}) }),
        })
      : undefined;
    const w = await world(
      { isolation: 'request', background: () => {}, ...(telemetry === undefined ? {} : { telemetry }) },
      { detachedAudit: true },
    );
    const label = {
      off: 'off',
      each: 'on (fake collector, flush each)',
      batched: 'on (fake collector, batched)',
    }[mode];
    const name = `phase 8: search_work_items, telemetry ${label}`;
    const body = search(25);
    await measure(name, w, async () => {
      await text(await post(w, 'team-a', w.tokens.alice, body));
      if (mode === 'each') await telemetry?.flush();
    });
  }

  // The Apps views (P8-03): building the server and listing its tools, with the views registered and without.
  {
    const { makeContext } = await import('../packages/core/test/helpers/context.ts');
    const { rpc } = await import('../packages/core/test/helpers/mcp.ts');
    for (const apps of ['off', 'on'] as const) {
      await measure(`phase 8: server build and tools/list, Apps views ${apps}`, undefined, () =>
        rpc(() => core.buildMcpServer({ tools: core.CORE_TOOLS, ctx: makeContext(), apps }), 'tools/list'),
      );
    }
  }

  // The anonymous catalogue (P8-11): discovery answers without a credential.
  {
    const w = await world(
      { isolation: 'request', background: () => {}, publicToolCatalog: true },
      { detachedAudit: true },
    );
    const bodies: Record<string, unknown> = {
      'tools/list': { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      initialize: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'bench', version: '1' },
        },
      },
    };
    for (const [method, body] of Object.entries(bodies)) {
      await measure(`phase 8: public catalogue ${method} (no credential)`, undefined, async () =>
        text(await post(w, 'team-a', null, body)),
      );
    }
  }

  // Identical reads in flight together (P8-35): six parallel copies of one query in one request, with the cache off and on.
  {
    const { makeContext } = await import('../packages/core/test/helpers/context.ts');
    const { fakeFetch, json } = await import('../packages/core/test/agility/fake.ts');
    const query = { from: 'Story', select: ['Name'], page: { size: 5, start: 0 } };
    for (const cached of [false, true]) {
      const cache = new core.QueryCache({ ttlMs: 60_000, mac: core.randomMac(), clock: core.systemClock });
      const name = `phase 8: six identical parallel reads, query cache ${cached ? 'on (single flight)' : 'off'}`;
      let sent = 0;
      await measure(name, undefined, async () => {
        cache.clear();
        const fetch = fakeFetch(() => json([[{ _oid: 'Story:1', Name: 'A story' }]]));
        const ctx = makeContext({
          fetch,
          budget: core.createBudget(10),
          ...(cached ? { queryCache: { cache, grantId: 'g', principal: 'cred:c' } } : {}),
        });
        await Promise.all(Array.from({ length: 6 }, () => core.agilityClient(ctx).query(query)));
        sent = fetch.calls.length;
      });
      requests[name] = sent;
    }
  }

  // The shared tier (P8-01, review P-1): seal, store, read and open a body of each size, cold memory.
  {
    const { EdgeQueryTier } = await import('../packages/http-app/src/query-cache-edge.ts');
    const stored = new Map<string, string>();
    const tier = new EdgeQueryTier({
      cache: {
        match: async (r) => (stored.has(r.url) ? new Response(stored.get(r.url)) : undefined),
        put: async (r, res) => void stored.set(r.url, await res.text()),
      },
      keyring: await Keyring.create(generateMasterKey(1)),
      clock: core.systemClock,
    });
    for (const kb of [8, 64, 100, 256]) {
      const row = JSON.stringify({ id: 'Story:1', name: 'A title of some length', note: 'x'.repeat(120) });
      const body = `[${Array.from({ length: Math.ceil((kb * 1024) / (row.length + 1)) }, () => row).join(',')}]`;
      const id = `bench-${kb}`;
      await measure(
        `phase 8: shared tier set and get, ${kb} KB`,
        undefined,
        async () => {
          await tier.set(id, body, 60_000);
          if ((await tier.get(id)) !== body && kb < 64)
            throw new Error('the shared tier did not return what it stored');
        },
        15,
      );
    }
  }
  return { ms, requests, storage };
}

/** One measurement of every path. */
async function measureAll(): Promise<BenchResult> {
  const self = fileURLToPath(import.meta.url);
  // Fastest of several fresh processes, like the calibration (medians of 5 swung 22-63× between CI runs).
  const cold = Array.from(
    { length: 9 },
    () =>
      JSON.parse(
        execFileSync(process.execPath, ['--conditions=source', '--expose-gc', self, '--child-cold'], {
          encoding: 'utf8',
        }),
      ) as {
        boot: number;
        imports: number;
      },
  );
  const coldPanels = Array.from(
    { length: 9 },
    () =>
      JSON.parse(
        execFileSync(process.execPath, ['--conditions=source', '--expose-gc', self, '--child-panel'], {
          encoding: 'utf8',
        }),
      ) as { first: number; second: number },
  );
  const calibrationMs = calibrate();
  const warm = await warmCalls();
  const panel = await warmPanel();
  const phase6 = await metadataPaths();
  const writes = await writePaths();
  const catalog = await catalogPaths();
  const approvals = await warmApprovals();
  const queryCache = await cachePaths();
  const phase8 = await phase8Paths();
  const ms: Record<string, number> = {
    'cold: boot': Math.min(...cold.map((c) => c.boot)),
    ...Object.fromEntries(Object.entries(warm.ms).map(([k, v]) => [`warm: ${k}`, v])),
    'cold: first /admin': Math.min(...coldPanels.map((c) => c.first)),
    'cold: second /admin': Math.min(...coldPanels.map((c) => c.second)),
    ...Object.fromEntries(Object.entries(panel.ms).map(([k, v]) => [`warm: ${k}`, v])),
    ...phase6.ms,
    ...writes.ms,
    ...catalog.ms,
    ...queryCache.ms,
    ...phase8.ms,
    ...Object.fromEntries(Object.entries(approvals).map(([k, v]) => [`warm: ${k}`, v])),
  };
  const relative = Object.fromEntries(
    Object.entries(ms).map(([k, v]) => [k, Number((v / calibrationMs).toFixed(3))]),
  );
  return {
    calibrationMs,
    ms,
    relative,
    requests: {
      ...warm.requests,
      ...panel.requests,
      ...phase6.requests,
      ...writes.requests,
      ...catalog.requests,
      ...queryCache.requests,
      ...phase8.requests,
    },
    storage: { ...writes.storage, ...phase8.storage },
    declared: catalog.declared,
  };
}

/** The same in a fresh process: a repeat in this one runs on code V8 already optimised, which would hide a slowdown. */
function measureFresh(): BenchResult {
  const self = fileURLToPath(import.meta.url);
  return JSON.parse(
    execFileSync(process.execPath, ['--conditions=source', self, '--child-all'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  ) as BenchResult;
}

async function main(argv: readonly string[]): Promise<number> {
  if (argv[0] === '--child-cold') return coldBoot();
  if (argv[0] === '--child-panel') return coldPanel();
  if (argv[0] === '--child-all') {
    console.log(JSON.stringify(await measureAll()));
    return 0;
  }
  // The panel is JSX, which Node cannot run from source: build its bundle (what the Worker bundles) first.
  execFileSync('pnpm', ['--filter', '@agility-bridge/admin-ui', 'build'], { stdio: 'ignore' });
  const first = await measureAll();
  if (argv.includes('--update')) {
    const result = first;
    console.log(JSON.stringify(result, null, 2));
    writeFileSync(BASELINE, `${JSON.stringify(result, null, 2)}\n`);
    console.error(`baseline written: ${BASELINE}`);
    return 0;
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as BenchResult;
  const result = await settle(first, baseline, async () => measureFresh());
  console.log(JSON.stringify(result, null, 2));
  const flagged = regressions(result, baseline);
  for (const f of flagged) console.error(`::warning::CPU regression ${f}`);
  const grown = requestRegressions(result, baseline);
  for (const f of grown) console.error(`::warning::Agility request regression ${f}`);
  return flagged.length + grown.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error);
      process.exit(2);
    },
  );
}
