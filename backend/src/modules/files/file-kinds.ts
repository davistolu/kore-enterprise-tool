import { invalid } from '../../common/errors';

const MB = 1024 * 1024;
export const MAX_FILE = 20 * MB;
export const MAX_DOCUMENT = 100 * MB;
const zip = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
/** Ending, the type it is served as, and what the first bytes must look like. The name alone is never trusted. */
interface Kind { type: string; is: (b: Buffer) => boolean }
const KINDS: Record<string, Kind> = {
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
const gzip: Kind = { type: 'application/gzip', is: (b) => b[0] === 0x1f && b[1] === 0x8b };
/** Compressed files, for documents only. What is inside isn't looked at, so they are always downloaded and never opened here. */
const COMPRESSED: Record<string, Kind> = {
  zip: { type: 'application/zip', is: zip },
  rar: { type: 'application/vnd.rar', is: (b) => b.subarray(0, 6).equals(Buffer.from('Rar!\x1a\x07', 'latin1')) },
  '7z': { type: 'application/x-7z-compressed', is: (b) => b.subarray(0, 6).equals(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) },
  tar: { type: 'application/x-tar', is: (b) => b.subarray(257, 262).toString() === 'ustar' },
  gz: gzip,
  tgz: gzip,
};
/** Safe to show inside the browser. Everything else is always downloaded. */
export const VIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

export interface Upload { buffer: Buffer; originalname: string; size: number }

/** Checks a file someone sent and returns a clean name and type for it. */
export function inspectFile(file: Upload | undefined, { compressed = false, max = MAX_FILE } = {}) {
  const no = (m: string) => invalid(m, { file: m });
  if (!file?.buffer?.length) throw no('Choose a file.');
  if (file.size > max) throw no(`That file is larger than ${max / MB} MB.`);
  // Browsers send names as UTF-8, which the upload library reads as Latin-1.
  const sent = Buffer.from(file.originalname, 'latin1').toString('utf8').normalize('NFC');
  const name = (/�/.test(sent) ? file.originalname : sent).replace(/[\p{Cc}"\\/:*?<>|]/gu, '_').slice(-150).trim();
  const last = name.split('.').at(-1)?.toLowerCase() ?? '';
  const ending = last === 'jpeg' ? 'jpg' : last;
  const kinds = compressed ? { ...KINDS, ...COMPRESSED } : KINDS;
  const kind = Object.hasOwn(kinds, ending) ? kinds[ending] : undefined;
  if (!kind) throw no('That kind of file isn’t accepted. Use PDF, Word, Excel, PowerPoint, CSV, text or a picture' + (compressed ? ', or a compressed file such as ZIP.' : '.'));
  if (!kind.is(file.buffer)) throw no('That file is damaged, or isn’t what its name says.');
  return { name, type: kind.type, ending, body: file.buffer, size: file.size };
}
