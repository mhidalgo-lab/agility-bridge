// SPDX-License-Identifier: Apache-2.0
// P9-38 (ADR-0020): the text of Word (.docx) and Excel (.xlsx) files, read from their XML parts with a small tokenizer.
// Only text comes out: no part is rendered, no external reference (relationships to URLs, linked files) is followed,
// no macro or embedded object is read. Linear in the size of the parts, which the ZIP reader caps.
import { ConvertError, looksLikeZip, type ZipEntry, zipEntries, zipRead, zipText } from './zip.ts';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Caps for one Office file (ADR-0020): entries, bytes per inflated part, bytes inflated in all. */
export const OFFICE_LIMITS: {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
  readonly maxTotalBytes: number;
  readonly maxSheets: number;
  readonly maxColumns: number;
} = Object.freeze({
  maxEntries: 5_000,
  maxEntryBytes: 16 * 1024 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
  maxSheets: 50,
  maxColumns: 1_000,
});

interface Token {
  readonly kind: 'open' | 'close' | 'empty' | 'text';
  /** Local name (prefix dropped), for tags. */
  readonly name: string;
  readonly attrs: string;
  readonly text: string;
}

const ENTITY_RE = /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(lt|gt|amp|quot|apos));/gi;
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(ENTITY_RE, (_, dec: string, hex: string, named: string) => {
    if (named !== undefined) return NAMED[named.toLowerCase()] ?? '';
    const code = dec !== undefined ? Number(dec) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : '';
  });
}

/** XML as tokens: tags with their local name and raw attributes, and decoded text. Declarations and comments skipped. */
function* tokens(xml: string): Generator<Token> {
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      yield { kind: 'text', name: '', attrs: '', text: decodeXml(xml.slice(i)) };
      return;
    }
    if (lt > i) yield { kind: 'text', name: '', attrs: '', text: decodeXml(xml.slice(i, lt)) };
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end === -1 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      yield { kind: 'text', name: '', attrs: '', text: xml.slice(lt + 9, end === -1 ? xml.length : end) };
      i = end === -1 ? xml.length : end + 3;
      continue;
    }
    const gt = xml.indexOf('>', lt);
    if (gt === -1) return;
    i = gt + 1;
    const c = xml[lt + 1];
    if (c === '?' || c === '!') continue;
    const closing = c === '/';
    const empty = !closing && xml[gt - 1] === '/';
    const body = xml.slice(closing ? lt + 2 : lt + 1, empty ? gt - 1 : gt);
    const space = body.search(/\s/);
    const qname = space === -1 ? body : body.slice(0, space);
    const name = qname.slice(qname.indexOf(':') + 1);
    yield {
      kind: closing ? 'close' : empty ? 'empty' : 'open',
      name,
      attrs: space === -1 ? '' : body.slice(space),
      text: '',
    };
  }
}

/** One attribute by local name (any prefix), decoded. */
function attr(attrs: string, local: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)(?:[A-Za-z_][\\w.-]*:)?${local}\\s*=\\s*("([^"]*)"|'([^']*)')`);
  const m = re.exec(attrs);
  return m === null ? undefined : decodeXml(m[2] ?? m[3] ?? '');
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/^ +/gm, '')
    .replace(/ {2,}/g, ' ')
    .replace(/^\|.*$/gm, (row) => row.replace(/ {2,}/g, ' ').trimEnd())
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A budget over all the parts read from one file. */
class Budget {
  #left: number = OFFICE_LIMITS.maxTotalBytes;
  async text(
    bytes: Uint8Array,
    entries: ReadonlyMap<string, ZipEntry>,
    name: string,
  ): Promise<string | undefined> {
    const text = await zipText(bytes, entries, name, Math.min(OFFICE_LIMITS.maxEntryBytes, this.#left));
    if (text !== undefined) this.#left -= text.length;
    return text;
  }
}

function open(bytes: Uint8Array): Map<string, ZipEntry> {
  if (!looksLikeZip(bytes)) throw new ConvertError('the file is not an Office document (no ZIP container)');
  return zipEntries(bytes, OFFICE_LIMITS);
}

const MEDIA_RE = /^word\/media\/[A-Za-z0-9_.-]{1,200}$/;

/** A Word document read: its text, and the archive path of each picture (`[image N]` is `images[N-1]`, '' if external). */
export interface DocxRead {
  readonly text: string;
  readonly images: readonly string[];
}

/** The text of a .docx: paragraphs, headings (`#`), list items (`-`), tables as `| a | b |` rows, `[image N]` markers. */
export async function docxText(bytes: Uint8Array): Promise<string> {
  return (await docxRead(bytes)).text;
}

/** Picture N (1-based) of a .docx as stored in the archive, within `maxBytes` (P9-38). */
export async function docxImage(bytes: Uint8Array, n: number, maxBytes: number): Promise<Uint8Array> {
  const { images } = await docxRead(bytes);
  const path = images[n - 1];
  if (path === undefined) throw new ConvertError(`the document has ${images.length} pictures`);
  if (path === '') throw new ConvertError('that picture is linked from outside the document and is not read');
  const entries = open(bytes);
  const entry = entries.get(path);
  if (entry === undefined) throw new ConvertError('that picture is missing from the document');
  return zipRead(bytes, entry, maxBytes);
}

async function docxRead(bytes: Uint8Array): Promise<DocxRead> {
  const entries = open(bytes);
  const budget = new Budget();
  const xml = await budget.text(bytes, entries, 'word/document.xml');
  if (xml === undefined) throw new ConvertError('the file is not a Word document (no word/document.xml)');
  const rels = (await budget.text(bytes, entries, 'word/_rels/document.xml.rels')) ?? '';
  const media = new Map<string, string>();
  for (const t of tokens(rels)) {
    if (t.name !== 'Relationship' || t.kind === 'close') continue;
    const id = attr(t.attrs, 'Id');
    const target = attr(t.attrs, 'Target') ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `word/${target}`;
    if (id !== undefined) {
      media.set(id, attr(t.attrs, 'TargetMode') !== 'External' && MEDIA_RE.test(path) ? path : '');
    }
  }
  const images: string[] = [];
  const out: string[] = [];
  let cell = 0;
  let inText = false;
  let listed = false;
  for (const t of tokens(xml)) {
    if (t.kind === 'text') {
      if (inText) out.push(cell > 0 ? t.text.replace(/\s+/g, ' ').replace(/[\\|]/g, '\\$&') : t.text);
      continue;
    }
    switch (t.name) {
      case 't':
        inText = t.kind === 'open';
        break;
      case 'blip':
      case 'imagedata': {
        // A picture: `a:blip r:embed` (DrawingML) or `v:imagedata r:id` (VML), numbered in reading order.
        const id = t.kind === 'close' ? undefined : (attr(t.attrs, 'embed') ?? attr(t.attrs, 'id'));
        if (id !== undefined && images.length < 200) {
          images.push(media.get(id) ?? '');
          out.push(` [image ${images.length}] `);
        }
        break;
      }
      case 'p':
        if (t.kind === 'open') listed = false;
        else out.push(cell > 0 ? ' ' : '\n\n');
        break;
      case 'pStyle': {
        const style = attr(t.attrs, 'val') ?? '';
        const level = /^heading\s*([1-6])$/i.exec(style)?.[1] ?? (/^title$/i.test(style) ? '1' : undefined);
        if (level !== undefined && cell === 0) out.push(`${'#'.repeat(Number(level))} `);
        break;
      }
      case 'numPr':
        if (t.kind !== 'close' && !listed) {
          listed = true;
          out.push(cell > 0 ? ' - ' : '- ');
        }
        break;
      case 'tab':
        if (t.kind !== 'close') out.push(cell > 0 ? ' ' : '\t');
        break;
      case 'br':
      case 'cr':
        if (t.kind !== 'close') out.push(cell > 0 ? ' ' : '\n');
        break;
      case 'tbl':
        if (cell === 0) out.push('\n\n');
        break;
      case 'tr':
        if (t.kind === 'open') out.push(cell > 0 ? ' ' : '\n| ');
        break;
      case 'tc':
        if (t.kind === 'open') cell++;
        else if (t.kind === 'close') {
          cell = Math.max(0, cell - 1);
          out.push(' | ');
        }
        break;
      default:
        break;
    }
  }
  return { text: tidy(out.join('')), images };
}

/** Column index of a cell reference (`C7` is 2), or undefined. */
function column(ref: string | undefined): number | undefined {
  const letters = /^([A-Z]{1,3})\d+$/i.exec(ref ?? '')?.[1];
  if (letters === undefined) return undefined;
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const PART_RE = /^xl\/[A-Za-z0-9_\-/.]+\.xml$/;

/** The text of an .xlsx: each sheet as `## Sheet: name` and CSV rows, shared and inline strings resolved. */
export async function xlsxText(bytes: Uint8Array): Promise<{ text: string; sheets: number; more: boolean }> {
  const entries = open(bytes);
  const budget = new Budget();
  const workbook = await budget.text(bytes, entries, 'xl/workbook.xml');
  if (workbook === undefined)
    throw new ConvertError('the file is not an Excel workbook (no xl/workbook.xml)');
  const rels = (await budget.text(bytes, entries, 'xl/_rels/workbook.xml.rels')) ?? '';
  const targets = new Map<string, string>();
  for (const t of tokens(rels)) {
    if (t.name !== 'Relationship' || t.kind === 'close') continue;
    const id = attr(t.attrs, 'Id');
    const target = attr(t.attrs, 'Target');
    if (id === undefined || target === undefined || attr(t.attrs, 'TargetMode') === 'External') continue;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    if (PART_RE.test(path) && !path.includes('..')) targets.set(id, path);
  }
  const sheets: Array<{ name: string; path: string; hidden: boolean }> = [];
  for (const t of tokens(workbook)) {
    if (t.name !== 'sheet' || t.kind === 'close') continue;
    const path = targets.get(attr(t.attrs, 'id') ?? '');
    if (path !== undefined) {
      sheets.push({
        name: attr(t.attrs, 'name') ?? '',
        path,
        hidden: (attr(t.attrs, 'state') ?? '') !== '' && attr(t.attrs, 'state') !== 'visible',
      });
    }
  }
  const shared: string[] = [];
  const sst = await budget.text(bytes, entries, 'xl/sharedStrings.xml');
  if (sst !== undefined) {
    let current: string[] | undefined;
    let inText = false;
    let phonetic = 0;
    for (const t of tokens(sst)) {
      if (t.kind === 'text') {
        if (current !== undefined && inText && phonetic === 0) current.push(t.text);
      } else if (t.name === 'si') {
        if (t.kind === 'open') current = [];
        else if (t.kind === 'close' && current !== undefined) {
          shared.push(current.join(''));
          current = undefined;
        } else if (t.kind === 'empty') shared.push('');
      } else if (t.name === 't') inText = t.kind === 'open';
      else if (t.name === 'rPh') phonetic += t.kind === 'open' ? 1 : t.kind === 'close' ? -1 : 0;
    }
  }
  const parts: string[] = [];
  for (const sheet of sheets.slice(0, OFFICE_LIMITS.maxSheets)) {
    const xml = await budget.text(bytes, entries, sheet.path);
    const rows: string[] = [];
    if (xml !== undefined) {
      let row: string[] | undefined;
      let cellType = '';
      let cellCol = 0;
      let value: string[] | undefined;
      let inValue = false;
      for (const t of tokens(xml)) {
        if (t.kind === 'text') {
          if (inValue && value !== undefined) value.push(t.text);
          continue;
        }
        switch (t.name) {
          case 'row':
            if (t.kind === 'open') row = [];
            else if (row !== undefined) {
              if (row.some((v) => v !== '')) rows.push(row.map(csvField).join(','));
              row = undefined;
            }
            break;
          case 'c':
            if (t.kind === 'close' || t.kind === 'empty') {
              if (row !== undefined && t.kind === 'close' && value !== undefined) {
                const raw = value.join('');
                const text =
                  cellType === 's'
                    ? (shared[Number(raw)] ?? '')
                    : cellType === 'b'
                      ? raw === '1'
                        ? 'TRUE'
                        : 'FALSE'
                      : raw;
                if (cellCol < OFFICE_LIMITS.maxColumns) {
                  while (row.length < cellCol) row.push('');
                  row[cellCol] = text;
                }
              }
              value = undefined;
            }
            if (t.kind === 'open') {
              cellType = attr(t.attrs, 't') ?? '';
              cellCol = column(attr(t.attrs, 'r')) ?? row?.length ?? 0;
              value = [];
            }
            break;
          case 'v':
          case 't':
            inValue = t.kind === 'open';
            break;
          default:
            break;
        }
      }
    }
    parts.push(
      `## Sheet: ${sheet.name}${sheet.hidden ? ' (hidden)' : ''}\n\n${rows.length === 0 ? '(empty)' : rows.join('\n')}`,
    );
  }
  return { text: parts.join('\n\n'), sheets: sheets.length, more: sheets.length > OFFICE_LIMITS.maxSheets };
}
