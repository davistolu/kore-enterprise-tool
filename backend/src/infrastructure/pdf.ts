import { FONT } from './fonts';

/** Plain, printable A4 documents: a heading, some facts, tables and paragraphs. Noto Sans has the naira sign and the dotted Yoruba and Igbo letters. */
const GREEN = '#194332';
const GREY = '#5B6660';
const LINE = '#D5DAD6';

export interface PdfTable { title?: string; head: string[]; rows: (string | number | null | undefined)[][]; right?: number[]; widths?: number[]; total?: (string | number)[] }
export interface PdfContents { organisation: string; title: string; subtitle?: string; facts?: [string, string | null | undefined][]; tables?: PdfTable[]; text?: string; foot?: string; landscape?: boolean }

export async function makePdf(c: PdfContents): Promise<Buffer> {
  // Loaded this way because some hosts, Vercel among them, refuse to `require` the newer kind of module it is built on.
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ font: FONT.noto, size: 'A4', layout: c.landscape ? 'landscape' : 'portrait', margin: 44, bufferPages: true, info: { Title: c.title, Author: c.organisation } });
  const done = new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    doc.on('data', (d: Buffer) => parts.push(d)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
  });
  doc.registerFont('regular', FONT.noto).registerFont('bold', FONT.notoBold);
  const left = doc.page.margins.left;
  const width = doc.page.width - left * 2;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 16;

  doc.font('bold').fontSize(10).fillColor(GREEN).text(c.organisation, left, 40);
  doc.fontSize(17).fillColor('#111').text(c.title, { paragraphGap: 2 });
  if (c.subtitle) doc.font('regular').fontSize(9.5).fillColor(GREY).text(c.subtitle);
  doc.moveDown(0.8);

  for (const [i, [name, value]] of (c.facts ?? []).entries()) {
    const col = i % 2;
    const y = col ? doc.y - 28 : doc.y;
    doc.font('regular').fontSize(8).fillColor(GREY).text(name, left + (col * width) / 2, y, { width: width / 2 - 10, height: 12, ellipsis: true });
    doc.fontSize(10).fillColor('#111').text(value || '-', left + (col * width) / 2, y + 11, { width: width / 2 - 10, height: 15, ellipsis: true });
    doc.y = y + 28;
  }
  for (const t of c.tables ?? []) table(t);
  if (c.text) doc.moveDown(0.5).font('regular').fontSize(10.5).fillColor('#111').text(c.text, left, doc.y, { width, lineGap: 3 });

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    // The footer sits inside the margin, where pdfkit would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc.font('regular').fontSize(7.5).fillColor(GREY).text(c.foot ?? '', left, doc.page.height - 34, { width: width - 70, lineBreak: false }).text(`Page ${i + 1} of ${pages.count}`, left, doc.page.height - 34, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;

  function table(t: PdfTable) {
    const share = t.widths ?? t.head.map(() => 1);
    const sum = share.reduce((a, b) => a + b, 0);
    const w = share.map((s) => (s / sum) * width);
    const x = w.map((_, i) => left + w.slice(0, i).reduce((a, b) => a + b, 0));
    const right = new Set(t.right);
    const line = (cells: (string | number | null | undefined)[], bold: boolean, colour: string) => {
      const texts = cells.map((v) => (v === null || v === undefined || v === '' ? '-' : String(v)));
      doc.font(bold ? 'bold' : 'regular').fontSize(8.5);
      const h = Math.min(60, Math.max(...texts.map((v, i) => doc.heightOfString(v, { width: w[i] - 8 }))));
      const newPage = doc.y + h + 9 > bottom();
      if (newPage) doc.addPage();
      const y = newPage ? 44 : doc.y;
      doc.fillColor(colour);
      texts.forEach((v, i) => doc.text(v, x[i] + (right.has(i) ? 0 : 0), y + 4, { width: w[i] - 8, height: h, align: right.has(i) ? 'right' : 'left', ellipsis: true }));
      doc.moveTo(left, y + h + 8).lineTo(left + width, y + h + 8).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + h + 9;
      return newPage;
    };
    doc.moveDown(0.8);
    if (doc.y > bottom() - 60) doc.addPage();
    if (t.title) doc.font('bold').fontSize(10.5).fillColor('#111').text(t.title, left, doc.y, { width });
    line(t.head, true, GREY);
    if (!t.rows.length) line(['Nothing to show', ...t.head.slice(1).map(() => ' ')], false, GREY);
    for (const r of t.rows) line(r, false, '#111');
    if (t.total) line(t.total, true, '#111');
    doc.x = left;
  }
}
