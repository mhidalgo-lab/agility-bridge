// SPDX-License-Identifier: Apache-2.0
// A Worker for the attachment converters' tests (P9-38, P9-39): the PDF engine (unpdf) and the ZIP reader
// (DecompressionStream) run in workerd as deployed, on documents built in the test fixtures. Bundled by the test
// setup; never deployed.
import { docxText } from '../../../../packages/core/src/convert/office.ts';
import { pdfText } from '../../../../packages/core/src/convert/pdf.ts';
import { makePdf } from '../../../../packages/core/test/convert/pdf-fixture.ts';
import { docx, para } from '../../../../packages/core/test/convert/zip-fixture.ts';

export default {
  async fetch(request: Request): Promise<Response> {
    const kind = new URL(request.url).pathname.slice(1);
    try {
      if (kind === 'pdf') return Response.json(await pdfText(makePdf(['Hello from workerd', 'Page two'])));
      if (kind === 'pdf-locked') return Response.json(await pdfText(makePdf(['x'], { encrypted: true })));
      if (kind === 'docx')
        return Response.json({ text: await docxText(await docx(para('Word in workerd'))) });
      if (kind === 'bomb') {
        return Response.json({
          text: await docxText(await docx(`<w:p><w:r><w:t>${'a'.repeat(20_000_000)}</w:t></w:r></w:p>`)),
        });
      }
      return new Response('unknown', { status: 404 });
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? `${error.name}: ${error.message}` : 'unknown' },
        { status: 422 },
      );
    }
  },
};
