import type { CardTechnology } from '@kore/contracts';

/** Sends one command to the card on a reader and returns the whole reply, ending with its two status bytes. */
export type Transmit = (apdu: Buffer) => Promise<Buffer>;

export class CardError extends Error {}

const FIRST_PAGE = 4;
/** 126 pages of 4 bytes: the 504 bytes a person can use. */
const USER_BYTES = 504;
const NDEF_TLV = 0x03;
const END_TLV = 0xfe;
const URL_STARTS = ['', 'http://www.', 'https://www.', 'http://', 'https://'];

async function send(transmit: Transmit, bytes: number[], what: string): Promise<Buffer> {
  const r = await transmit(Buffer.from(bytes));
  if (r.length < 2 || r.readUInt16BE(r.length - 2) !== 0x9000) throw new CardError(`The card couldn’t be ${what}. Hold it still on the reader.`);
  return r.subarray(0, -2);
}

/** Standard PC/SC commands, so any reader that follows the standard works the same way. */
const readPages = (t: Transmit, page: number) => send(t, [0xff, 0xb0, 0x00, page, 16], 'read');
const writePage = (t: Transmit, page: number, four: Buffer) => send(t, [0xff, 0xd6, 0x00, page, 4, ...four], 'written to');

export async function readUid(t: Transmit): Promise<string> {
  return (await send(t, [0xff, 0xca, 0x00, 0x00, 0x00], 'read')).toString('hex').toUpperCase();
}

/**
 * Says what the card is, or null when it isn't one this system supports. The size in the card's own
 * description block is what tells an NTAG215 (0x3E) from the smaller 213 (0x12) and larger 216 (0x6D).
 */
export async function identify(t: Transmit, uid: string): Promise<{ technology: CardTechnology | null; detail: string | null }> {
  if (uid.length !== 14) return { technology: null, detail: 'This isn’t an NTAG215 card.' };
  let block: Buffer;
  try {
    block = await readPages(t, 3);
  } catch {
    return { technology: null, detail: 'This type of card isn’t supported yet.' };
  }
  if (block[0] !== 0xe1) return { technology: null, detail: 'This card has no standard data area.' };
  if (block[2] === 0x3e) return { technology: 'NTAG215', detail: null };
  return { technology: null, detail: block[2] === 0x12 ? 'This is an NTAG213. Use an NTAG215.' : block[2] === 0x6d ? 'This is an NTAG216. Use an NTAG215.' : 'This isn’t an NTAG215 card.' };
}

/** The web address stored on the card, or null when there isn't one. */
export async function readUrl(t: Transmit): Promise<string | null> {
  let data: Buffer = await readPages(t, FIRST_PAGE);
  for (let i = 0; i < data.length; ) {
    const tag = data[i];
    if (tag === END_TLV) return null;
    if (tag === 0x00) {
      i++;
      continue;
    }
    const long = data[i + 1] === 0xff;
    const length = long ? data.readUInt16BE(i + 2) : data[i + 1];
    const start = i + (long ? 4 : 2);
    if (start + length > USER_BYTES) throw new CardError('What is stored on this card can’t be understood.');
    while (data.length < start + length) data = Buffer.concat([data, await readPages(t, FIRST_PAGE + data.length / 4)]);
    if (tag === NDEF_TLV) return parseUrl(data.subarray(start, start + length));
    i = start + length;
    if (i >= data.length) data = Buffer.concat([data, await readPages(t, FIRST_PAGE + data.length / 4)]);
  }
  return null;
}

function parseUrl(m: Buffer): string | null {
  // One short record of the well-known type "U".
  if (m.length < 5 || (m[0] & 0x17) !== 0x11 || m[1] !== 1 || m[3] !== 0x55) return null;
  const start = URL_STARTS[m[4]];
  return start === undefined ? null : start + m.subarray(5, 4 + m[2]).toString('utf8');
}

export function urlMessage(url: string): Buffer {
  const code = URL_STARTS.findIndex((s, i) => i > 0 && url.startsWith(s));
  const body = Buffer.from(code > 0 ? url.slice(URL_STARTS[code].length) : url, 'utf8');
  const record = Buffer.concat([Buffer.from([0xd1, 0x01, body.length + 1, 0x55, Math.max(0, code)]), body]);
  if (body.length + 1 > 255 || record.length > 254) throw new CardError('That address is too long for this card.');
  const all = Buffer.concat([Buffer.from([NDEF_TLV, record.length]), record, Buffer.from([END_TLV])]);
  return Buffer.concat([all, Buffer.alloc((4 - (all.length % 4)) % 4)]);
}

/**
 * Stores a web address and reads it back to be sure. The first page is written last: until then the card
 * reads as empty, so lifting it off half way can't leave a broken address behind.
 */
export async function writeUrl(t: Transmit, url: string) {
  const { technology, detail } = await identify(t, await readUid(t));
  if (technology !== 'NTAG215') throw new CardError(detail ?? 'This card can’t be written to.');
  const data = urlMessage(url);
  await writePage(t, FIRST_PAGE, Buffer.from([NDEF_TLV, 0, END_TLV, 0]));
  for (let i = 4; i < data.length; i += 4) await writePage(t, FIRST_PAGE + i / 4, data.subarray(i, i + 4));
  await writePage(t, FIRST_PAGE, data.subarray(0, 4));
  if ((await readUrl(t)) !== url) throw new CardError('The card didn’t keep what was written. Try another card.');
}

/** A pretend NTAG215 that answers the same commands from memory. Used by the simulated reader and the tests. */
export class PretendNtag {
  readonly pages: Buffer;
  /** Set to make the next commands fail, as when a card is lifted away. */
  lifted = false;

  constructor(
    readonly uid: string,
    size = 0x3e,
  ) {
    this.pages = Buffer.alloc((FIRST_PAGE + USER_BYTES / 4 + 5) * 4);
    Buffer.from([0xe1, 0x10, size, 0x00]).copy(this.pages, 12);
    Buffer.from([NDEF_TLV, 0, END_TLV, 0]).copy(this.pages, 16);
  }

  transmit: Transmit = async (a) => {
    const reply = (status: number, data: Buffer = Buffer.alloc(0)) => Buffer.concat([data, Buffer.from([status >> 8, status & 0xff])]);
    if (this.lifted) return reply(0x6300);
    const page = a[3] * 4;
    if (a[1] === 0xca) return reply(0x9000, Buffer.from(this.uid, 'hex'));
    if (a[1] === 0xb0) return reply(0x9000, Buffer.concat([this.pages, this.pages]).subarray(page, page + a[4]));
    if (a[1] === 0xd6 && a[3] >= FIRST_PAGE && page + 4 <= FIRST_PAGE * 4 + USER_BYTES) {
      a.subarray(5, 9).copy(this.pages, page);
      return reply(0x9000);
    }
    return reply(0x6300);
  };
}
