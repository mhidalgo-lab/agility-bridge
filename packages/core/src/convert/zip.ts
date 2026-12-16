// SPDX-License-Identifier: Apache-2.0
// P9-38 (ADR-0020, THREAT_MODEL A8): a bounded reader for the ZIP container of Office files, web-standard only (ADR-0004).
// It reads the central directory, never trusts a declared size, and inflates one entry at a time with the runtime's
// `DecompressionStream('deflate-raw')`, counting the output and stopping at the cap (no ZIP bomb gets past it).
// Encrypted, multi-disk and Zip64 archives are refused.

/** A refusal with our own words: never text taken from the file. */
export class ConvertError extends Error {
  override name = 'ConvertError';
}

export interface ZipLimits {
  /** Most entries in the central directory. */
  readonly maxEntries: number;
  /** Most bytes one entry may inflate to. */
  readonly maxEntryBytes: number;
}

export interface ZipEntry {
  readonly name: string;
  readonly method: number;
  readonly flags: number;
  readonly compressedSize: number;
  readonly localOffset: number;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_COMMENT = 0xffff;

function u16(b: Uint8Array, at: number): number {
  if (at + 2 > b.length) throw new ConvertError('the archive is cut short');
  return (b[at] as number) | ((b[at + 1] as number) << 8);
}

function u32(b: Uint8Array, at: number): number {
  if (at + 4 > b.length) throw new ConvertError('the archive is cut short');
  return (
    ((b[at] as number) |
      ((b[at + 1] as number) << 8) |
      ((b[at + 2] as number) << 16) |
      ((b[at + 3] as number) << 24)) >>>
    0
  );
}

/** True when the bytes start like a ZIP archive (`PK\x03\x04`). */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && u32(bytes, 0) === LOCAL;
}

/** The entries of the archive by name (exported for tests). */
export function zipEntries(bytes: Uint8Array, limits: ZipLimits): Map<string, ZipEntry> {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - MAX_COMMENT); i--) {
    if (u32(bytes, i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ConvertError('the file is not a readable ZIP archive');
  const disk = u16(bytes, eocd + 4);
  const count = u16(bytes, eocd + 10);
  const offset = u32(bytes, eocd + 16);
  if (disk !== 0 || count === 0xffff || offset === 0xffffffff) {
    throw new ConvertError('multi-part and Zip64 archives are not read');
  }
  if (count > limits.maxEntries) throw new ConvertError('the archive has too many entries');
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder('utf-8');
  let p = offset;
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== CENTRAL) throw new ConvertError('the archive directory is damaged');
    const flags = u16(bytes, p + 8);
    const method = u16(bytes, p + 10);
    const compressedSize = u32(bytes, p + 20);
    const nameLength = u16(bytes, p + 28);
    const extraLength = u16(bytes, p + 30);
    const commentLength = u16(bytes, p + 32);
    const localOffset = u32(bytes, p + 42);
    if (p + 46 + nameLength > bytes.length) throw new ConvertError('the archive is cut short');
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    if (!entries.has(name)) entries.set(name, { name, method, flags, compressedSize, localOffset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** One entry's bytes, inflated and capped at `maxBytes` whatever the archive declares. */
export async function zipRead(bytes: Uint8Array, entry: ZipEntry, maxBytes: number): Promise<Uint8Array> {
  if ((entry.flags & 0x1) !== 0) throw new ConvertError('the archive is encrypted');
  const at = entry.localOffset;
  if (u32(bytes, at) !== LOCAL) throw new ConvertError('the archive is damaged');
  const start = at + 30 + u16(bytes, at + 26) + u16(bytes, at + 28);
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new ConvertError('the archive is cut short');
  const data = bytes.subarray(start, end);
  if (entry.method === 0) {
    if (data.length > maxBytes) throw new ConvertError('a part of the document is too large to read');
    return data;
  }
  if (entry.method !== 8) throw new ConvertError('the archive uses a compression method that is not read');
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  writer.write(new Uint8Array(data)).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ConvertError('a part of the document is too large to read');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ConvertError) throw error;
    throw new ConvertError('the archive is damaged');
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** An entry as UTF-8 text, or undefined when the archive has no such entry. */
export async function zipText(
  bytes: Uint8Array,
  entries: ReadonlyMap<string, ZipEntry>,
  name: string,
  maxBytes: number,
): Promise<string | undefined> {
  const entry = entries.get(name);
  if (entry === undefined) return undefined;
  const raw = await zipRead(bytes, entry, maxBytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw).replace(/^﻿/, '');
  } catch {
    throw new ConvertError('a part of the document is not UTF-8 text');
  }
}
