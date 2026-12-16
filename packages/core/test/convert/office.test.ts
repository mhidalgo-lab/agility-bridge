// SPDX-License-Identifier: Apache-2.0
// P9-38: the ZIP reader and the Word and Excel text extractors.
import { describe, expect, it } from 'vitest';
import { docxImage, docxText, OFFICE_LIMITS, xlsxText } from '../../src/convert/office.ts';
import { ConvertError, zipEntries, zipRead } from '../../src/convert/zip.ts';
import { docx, docxWithMedia, makeZip, PNG, para, picture } from './zip-fixture.ts';

describe('zip reader', () => {
  it('reads stored and deflated entries', async () => {
    const bytes = await makeZip([
      { name: 'a.txt', data: 'stored', deflate: false },
      { name: 'b.txt', data: 'deflated '.repeat(100) },
    ]);
    const entries = zipEntries(bytes, OFFICE_LIMITS);
    expect([...entries.keys()]).toEqual(['a.txt', 'b.txt']);
    const dec = new TextDecoder();
    expect(dec.decode(await zipRead(bytes, entries.get('a.txt')!, 100))).toBe('stored');
    expect(dec.decode(await zipRead(bytes, entries.get('b.txt')!, 10_000))).toBe('deflated '.repeat(100));
  });

  it('stops inflating at the cap whatever the archive declares (a ZIP bomb)', async () => {
    const bomb = await makeZip([{ name: 'word/document.xml', data: new Uint8Array(5_000_000) }]);
    expect(bomb.length).toBeLessThan(10_000);
    const entries = zipEntries(bomb, OFFICE_LIMITS);
    await expect(zipRead(bomb, entries.get('word/document.xml')!, 1_000_000)).rejects.toThrow(
      'too large to read',
    );
  });

  it('refuses what is not a readable archive: not a ZIP, cut short, encrypted, too many entries, damaged data', async () => {
    await expect(docxText(new TextEncoder().encode('just text'))).rejects.toBeInstanceOf(ConvertError);
    const good = await docx(para('x'));
    expect(() => zipEntries(good.subarray(0, good.length - 30), OFFICE_LIMITS)).toThrow(ConvertError);
    const locked = await makeZip([{ name: 'word/document.xml', data: '<x/>', flags: 1 }]);
    await expect(docxText(locked)).rejects.toThrow('encrypted');
    const many = await makeZip(Array.from({ length: 6 }, (_, i) => ({ name: `f${i}`, data: '' })));
    expect(() => zipEntries(many, { maxEntries: 5, maxEntryBytes: 10 })).toThrow('too many entries');
    const damaged = await makeZip([{ name: 'word/document.xml', data: 'x'.repeat(1_000) }]);
    damaged.fill(0xff, 40, 60);
    await expect(docxText(damaged)).rejects.toBeInstanceOf(ConvertError);
  });

  it('refuses Zip64 and multi-part archives', async () => {
    const bytes = await makeZip([{ name: 'a', data: 'x' }]);
    const view = new DataView(bytes.buffer);
    view.setUint32(bytes.length - 6, 0xffffffff, true);
    expect(() => zipEntries(bytes, OFFICE_LIMITS)).toThrow('Zip64');
  });
});

describe('docxText', () => {
  it('keeps paragraphs, headings, lists, breaks, tabs and tables, and nothing else', async () => {
    const body = [
      para('Title text', '<w:pStyle w:val="Title"/>'),
      para('Section', '<w:pStyle w:val="Heading2"/>'),
      para('First &amp; <b>not a tag</b> &#x263A;'.replace('<b>', '&lt;b&gt;').replace('</b>', '&lt;/b&gt;')),
      para('Item one', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
      '<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r></w:p>',
      '<w:p><w:r><w:delText>deleted</w:delText><w:instrText>HYPERLINK "x"</w:instrText><w:t>kept</w:t></w:r></w:p>',
      '<w:tbl><w:tr><w:tc>' + para('Key') + '</w:tc><w:tc>' + para('A | B') + para('more') + '</w:tc></w:tr>',
      '<w:tr><w:tc>' + para('K2') + '</w:tc><w:tc>' + para('V2') + '</w:tc></w:tr></w:tbl>',
      para('After'),
    ].join('');
    expect(await docxText(await docx(body))).toBe(
      [
        '# Title text',
        '',
        '## Section',
        '',
        'First & <b>not a tag</b> ☺',
        '',
        '- Item one',
        '',
        'a\tb',
        'c',
        '',
        'kept',
        '',
        '| Key | A \\| B more |',
        '| K2 | V2 |',
        '',
        'After',
      ].join('\n'),
    );
  });

  it('numbers pictures in reading order and reads only pictures stored inside the document', async () => {
    const bytes = await docxWithMedia(
      para('Before') + picture('rId1') + picture('rId2') + picture('rId3') + para('After'),
      { rId1: 'media/image1.png', rId2: 'https://example.com/x.png', rId3: '../../secret.xml' },
      { 'word/media/image1.png': PNG },
    );
    expect(await docxText(bytes)).toBe('Before\n\n[image 1]\n\n[image 2]\n\n[image 3]\n\nAfter');
    expect(await docxImage(bytes, 1, 1_000)).toEqual(PNG);
    await expect(docxImage(bytes, 2, 1_000)).rejects.toThrow('linked from outside');
    await expect(docxImage(bytes, 3, 1_000)).rejects.toThrow('linked from outside');
    await expect(docxImage(bytes, 4, 1_000)).rejects.toThrow('the document has 3 pictures');
    await expect(docxImage(bytes, 1, 5)).rejects.toThrow('too large');
  });

  it('says when the file is a ZIP but not a Word document', async () => {
    const other = await makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>' }]);
    await expect(docxText(other)).rejects.toThrow('not a Word document');
  });
});

describe('xlsxText', () => {
  const book = (sheets: string, rels: string, parts: Record<string, string>, shared?: string) =>
    makeZip([
      { name: 'xl/workbook.xml', data: `<workbook xmlns:r="r"><sheets>${sheets}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<Relationships>${rels}</Relationships>` },
      ...(shared === undefined ? [] : [{ name: 'xl/sharedStrings.xml', data: `<sst>${shared}</sst>` }]),
      ...Object.entries(parts).map(([name, data]) => ({ name, data })),
    ]);

  it('writes each sheet as CSV with shared, inline, boolean and numeric cells', async () => {
    const bytes = await book(
      '<sheet name="Plan" sheetId="1" r:id="rId1"/><sheet name="Old" state="hidden" sheetId="2" r:id="rId2"/>',
      '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/>',
      {
        'xl/worksheets/sheet1.xml':
          '<worksheet><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="2"><c r="A2"><v>42.5</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="inlineStr"><is><t>in "line"</t></is></c></row>' +
          '<row r="3"><c r="A3" t="str"><f>A2*2</f><v>85</v></c></row>' +
          '<row r="4"></row></sheetData></worksheet>',
        'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
      },
      '<si><t>Name, full</t></si><si><r><t>Ri</t></r><r><t>ch</t></r><rPh><t>phonetic</t></rPh></si>',
    );
    const out = await xlsxText(bytes);
    expect(out.text).toBe(
      [
        '## Sheet: Plan',
        '',
        '"Name, full",,Rich',
        '42.5,TRUE,"in ""line"""',
        '85',
        '',
        '## Sheet: Old (hidden)',
        '',
        '(empty)',
      ].join('\n'),
    );
    expect(out.sheets).toBe(2);
  });

  it('never follows an external or escaping relationship target', async () => {
    const bytes = await book(
      '<sheet name="A" r:id="rId1"/><sheet name="B" r:id="rId2"/>',
      '<Relationship Id="rId1" Target="https://evil.example/x.xml" TargetMode="External"/>' +
        '<Relationship Id="rId2" Target="../../etc/passwd.xml"/>',
      {},
    );
    expect((await xlsxText(bytes)).text).toBe('');
  });
});
