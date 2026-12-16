// SPDX-License-Identifier: Apache-2.0
// The attachment converters in workerd (P9-38, P9-39, ADR-0020): unpdf's PDF engine reads a text layer and refuses a
// password-protected file, the ZIP reader inflates with DecompressionStream and stops a ZIP bomb at its cap, as on
// Cloudflare. No Cloudflare account is used.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let mf: Miniflare;

beforeAll(() => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: join(ROOT, 'dist', 'convert-test', 'convert-entry.js'),
      compatibilityDate: '2026-09-26',
      compatibilityFlags: ['global_fetch_strictly_public'],
    } as never),
  );
});
afterAll(async () => {
  await mf.dispose();
});

const call = async (kind: string) => {
  const res = await mf.dispatchFetch(`http://127.0.0.1/${kind}`);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe('attachment converters in workerd', () => {
  it('reads the text layer of a PDF', async () => {
    const r = await call('pdf');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ pages: 2, read: 2 });
    expect(r.body['text']).toBe('## Page 1\n\nHello from workerd\n\n## Page 2\n\nPage two');
  });

  it('refuses a password-protected PDF in its own words', async () => {
    expect(await call('pdf-locked')).toEqual({
      status: 422,
      body: { error: 'ConvertError: the PDF is password-protected' },
    });
  });

  it('reads a Word document and stops a part that inflates past its cap', async () => {
    expect((await call('docx')).body).toEqual({ text: 'Word in workerd' });
    const bomb = await call('bomb');
    expect(bomb.status).toBe(422);
    expect(String(bomb.body['error'])).toContain('too large to read');
  });
});
