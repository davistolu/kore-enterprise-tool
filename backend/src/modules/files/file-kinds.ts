import { invalid } from '../../common/errors';

export const MAX_FILE = 20 * 1024 * 1024;
const zip = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
/** Ending, the type it is served as, and what the first bytes must look like. The name alone is never trusted. */
const KINDS: Record<string, { type: string; is: (b: Buffer) => boolean }> = {
  pdf: { type: 'application/pdf', is: (b) => b.subarray(0, 1024).includes('%PDF-') },
  png: { type: 'image/png', is: (b) => b.subarray(1, 4).toString() === 'PNG' },
  jpg: { type: 'image/jpeg', is: (b) => b[0] === 0xff && b[1] === 0xd8 },
  webp: { type: 'image/webp', is: (b) => b.subarray(8, 12).toString() === 'WEBP' },
  docx: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', is: (b) => zip(b) && b.includes('word/') },
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', is: (b) => zip(b) && b.includes('xl/') },
  pptx: { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', is: (b) => zip(b) && b.includes('ppt/') },
  csv: { type: 'text/csv; charset=utf-8', is: (b) => !b.includes(0) },
  txt: { type: 'text/plain; charset=utf-8', is: (b) => !b.includes(0) },
};
/** Safe to show inside the browser. Everything else is always downloaded. */
export const VIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

export interface Upload { buffer: Buffer; originalname: string; size: number }

/** Checks a file someone sent and returns a clean name and type for it. */
export function inspectFile(file: Upload | undefined, field = 'file') {
  const no = (m: string) => invalid(m, { [field]: m });
  if (!file?.buffer?.length) throw no('Choose a file.');
  if (file.size > MAX_FILE) throw no('That file is larger than 20 MB.');
  // Browsers send names as UTF-8, which the upload library reads as Latin-1.
  const sent = Buffer.from(file.originalname, 'latin1').toString('utf8').normalize('NFC');
  const name = (/�/.test(sent) ? file.originalname : sent).replace(/[\p{Cc}"\\/:*?<>|]/gu, '_').slice(-150).trim();
  const ending = name.split('.').at(-1)?.toLowerCase() ?? '';
  const kind = KINDS[ending === 'jpeg' ? 'jpg' : ending];
  if (!kind) throw no('That kind of file isn’t accepted. Use PDF, Word, Excel, PowerPoint, CSV, text or a picture.');
  if (!kind.is(file.buffer)) throw no('That file is damaged, or isn’t what its name says.');
  return { name, type: kind.type, ending: ending === 'jpeg' ? 'jpg' : ending, body: file.buffer, size: file.size };
}
