// SPDX-License-Identifier: Apache-2.0
// The text of a PDF attachment (P9-39, ADR-0020), with unpdf: a serverless build of PDF.js for Workers and Node. Only
// the text layer is read, page by page; nothing is rendered, no font or image is decoded for display, and the engine's
// eval path is off (the serverless build ships without it; `isEvalSupported: false` keeps it off). Pages and time are
// capped; a refusal says why in our own words, never with text from the file.
import { getDocumentProxy } from 'unpdf';
import { ConvertError } from './zip.ts';

export const PDF_TYPE: string = 'application/pdf';

export interface PdfLimits {
  /** Pages read at most; the text says how many more there are. */
  readonly maxPages: number;
  /** Wall time for the whole extraction, checked between pages. */
  readonly timeoutMs: number;
}

export const PDF_LIMITS: PdfLimits = Object.freeze({ maxPages: 300, timeoutMs: 15_000 });

/** A PDF read: its text (`## Page N` before each page), the page count and the pages read. */
export interface PdfRead {
  readonly text: string;
  readonly pages: number;
  readonly read: number;
}

const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

/** True when the first kilobyte holds `%PDF-` (PDF.js also accepts it after leading junk). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length - MAGIC.length, 1024);
  for (let i = 0; i <= end; i++) {
    if (MAGIC.every((b, j) => bytes[i + j] === b)) return true;
  }
  return false;
}

interface TextItemLike {
  readonly str?: string;
  readonly hasEOL?: boolean;
}

function reason(error: unknown): ConvertError {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') return new ConvertError('the PDF is password-protected');
  if (name === 'InvalidPDFException') return new ConvertError('the file is not a readable PDF');
  return new ConvertError('the PDF could not be parsed');
}

/** The text layer of a PDF, at most `limits.maxPages` pages within `limits.timeoutMs`. */
export async function pdfText(bytes: Uint8Array, limits: PdfLimits = PDF_LIMITS): Promise<PdfRead> {
  if (!looksLikePdf(bytes)) throw new ConvertError('the file is not a PDF');
  const deadline = Date.now() + limits.timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ConvertError('reading the PDF took too long')), limits.timeoutMs);
  });
  // PDF.js takes ownership of the buffer it is given: pass a copy so the caller's bytes stay usable.
  const loading = getDocumentProxy(bytes.slice(), {
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    useWasm: false,
    stopAtErrors: false,
    verbosity: 0,
  } as Parameters<typeof getDocumentProxy>[1]);
  let pdf: Awaited<typeof loading> | undefined;
  try {
    pdf = await Promise.race([loading, timeout]).catch((error: unknown) => {
      throw error instanceof ConvertError ? error : reason(error);
    });
    const pages = pdf.numPages;
    const read = Math.min(pages, limits.maxPages);
    const out: string[] = [];
    for (let n = 1; n <= read; n++) {
      if (Date.now() > deadline) throw new ConvertError('reading the PDF took too long');
      const doc = pdf;
      const content = await Promise.race([
        doc.getPage(n).then((page) => page.getTextContent({ includeMarkedContent: false })),
        timeout,
      ]).catch((error: unknown) => {
        throw error instanceof ConvertError ? error : reason(error);
      });
      let text = '';
      for (const item of content.items as readonly TextItemLike[]) {
        text += item.str ?? '';
        if (item.hasEOL === true) text += '\n';
      }
      out.push(`## Page ${n}\n\n${tidy(text)}`);
    }
    return { text: out.join('\n\n'), pages, read };
  } finally {
    clearTimeout(timer);
    // Free the document (and the engine's fake worker); never let a cleanup error hide the result.
    if (pdf !== undefined) await pdf.loadingTask.destroy().catch(() => undefined);
    else void loading.then((p) => p.loadingTask.destroy()).catch(() => undefined);
  }
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
