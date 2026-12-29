import { describe, expect, it } from 'vitest';
import { identify, PretendNtag, readUid, readUrl, urlMessage, writeUrl } from '../src/adapters/ntag215';

const UID = '04A1B2C3D4E5F6';

describe('NTAG215', () => {
  it('reads the card number and tells it from its smaller and larger relatives', async () => {
    const c = new PretendNtag(UID);
    expect(await readUid(c.transmit)).toBe(UID);
    expect((await identify(c.transmit, UID)).technology).toBe('NTAG215');
    expect(await identify(new PretendNtag(UID, 0x12).transmit, UID)).toMatchObject({ technology: null, detail: expect.stringContaining('NTAG213') });
    expect((await identify(new PretendNtag(UID, 0x6d).transmit, UID)).technology).toBeNull();
    expect((await identify(c.transmit, '04A1B2C3')).technology).toBeNull();
  });

  it('writes the exact bytes other phones and readers expect', () => {
    // From the NFC Forum URI record definition: D1 01 len 55 04 "a.ng", inside a 03 block that ends with FE.
    expect(urlMessage('https://a.ng').toString('hex')).toBe('0309d1010555' + '04' + '612e6e67' + 'fe');
  });

  it('writes an address and reads it back, short or long', async () => {
    const c = new PretendNtag(UID);
    expect(await readUrl(c.transmit)).toBeNull();
    for (const url of ['https://kore.example/c/abc', `https://kore.example/${'x'.repeat(200)}`, 'https://www.kore.example/']) {
      await writeUrl(c.transmit, url);
      expect(await readUrl(c.transmit)).toBe(url);
    }
    await expect(writeUrl(c.transmit, `https://kore.example/${'x'.repeat(300)}`)).rejects.toThrow('too long');
  });

  it('leaves the card empty, not broken, when it is lifted away half way', async () => {
    const c = new PretendNtag(UID);
    await writeUrl(c.transmit, 'https://kore.example/old-address-here');
    let writes = 0;
    const flaky: typeof c.transmit = async (a) => {
      if (a[1] === 0xd6 && ++writes === 4) c.lifted = true;
      return c.transmit(a);
    };
    await expect(writeUrl(flaky, 'https://kore.example/a-new-longer-address')).rejects.toThrow('Hold it still');
    c.lifted = false;
    expect(await readUrl(c.transmit)).toBeNull();
  });

  it('never writes outside the area meant for people', async () => {
    const c = new PretendNtag(UID);
    const locks = Buffer.from(c.pages.subarray(0, 16));
    await writeUrl(c.transmit, `https://kore.example/${'y'.repeat(220)}`);
    expect(c.pages.subarray(0, 16).equals(locks)).toBe(true);
  });
});
