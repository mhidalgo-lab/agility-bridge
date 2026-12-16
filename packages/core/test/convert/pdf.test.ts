// SPDX-License-Identifier: Apache-2.0
// P9-39: the text layer of PDF attachments, bounded, in our own words when refused, and silent on stdout.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { looksLikePdf, pdfText } from '../../src/convert/pdf.ts';
import { ConvertError } from '../../src/convert/zip.ts';
import { makePdf } from './pdf-fixture.ts';

afterEach(() => vi.restoreAllMocks());

describe('pdfText', () => {
  it('returns the text of every page under a page heading', async () => {
    const out = await pdfText(makePdf(['Release notes\nFirst line (a)', 'Second page']));
    expect(out).toEqual({ pages: 2, read: 2, text: expect.any(String) });
    expect(out.text).toMatch(/^## Page 1\n\nRelease notes\s+First line \(a\)\n\n## Page 2\n\nSecond page$/);
  });

  it('reads at most maxPages pages and says how many there are', async () => {
    const out = await pdfText(makePdf(['one', 'two', 'three']), { maxPages: 2, timeoutMs: 10_000 });
    expect(out).toMatchObject({ pages: 3, read: 2 });
    expect(out.text).not.toContain('three');
  });

  it('keeps the caller bytes usable (the engine gets a copy)', async () => {
    const bytes = makePdf(['x']);
    await pdfText(bytes);
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect((await pdfText(bytes)).text).toContain('x');
  });

  it('refuses what is not a readable PDF, in its own words', async () => {
    await expect(pdfText(new TextEncoder().encode('plain text, no header'))).rejects.toThrow(
      'the file is not a PDF',
    );
    const broken = new TextEncoder().encode('%PDF-1.4\n<< /Secret (do not echo me) >>\n%%EOF');
    const error = await pdfText(broken).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConvertError);
    expect(String((error as Error).message)).not.toContain('echo');
    await expect(pdfText(makePdf(['hidden'], { encrypted: true }))).rejects.toThrow(
      'the PDF is password-protected',
    );
  });

  it('stops when the time is up', async () => {
    await expect(pdfText(makePdf(['a']), { maxPages: 10, timeoutMs: -1 })).rejects.toThrow('took too long');
  });

  it('never writes to the console (stdout is the stdio MCP channel)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    await pdfText(makePdf(['quiet']));
    await pdfText(new TextEncoder().encode('%PDF-1.7\ngarbage')).catch(() => undefined);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('finds the header in the first kilobyte only', () => {
    expect(looksLikePdf(new TextEncoder().encode('junk%PDF-1.7'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode(`${' '.repeat(2_000)}%PDF-1.7`))).toBe(false);
  });
});
