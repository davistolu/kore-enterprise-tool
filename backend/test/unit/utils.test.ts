import { describe, expect, it } from 'vitest';
import { orderBy } from '../../src/common/pagination';
import { base32, decrypt, encrypt, matchTotp, totpCode } from '../../src/common/utils/crypto';
import { toCsv } from '../../src/common/utils/csv';
import { loadEnv } from '../../src/config/env';
import { renderHtml } from '../../src/infrastructure/mail/mailer';
import { assertGoodPassword } from '../../src/modules/auth/password';
import { assertNoLoop, assertNothingInside } from '../../src/modules/organisation/structure';

const KEY = Buffer.alloc(32, 1).toString('base64');

describe('two-step codes', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  it('matches the RFC 6238 example', () => expect(totpCode(secret, Math.floor(59 / 30))).toBe('287082'));
  it('accepts a code once only', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, totpCode(secret, step), null, now)).toBe(step);
    expect(matchTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(matchTotp(secret, totpCode(secret, step - 5), null, now)).toBeNull();
  });
});

describe('encryption', () => {
  it('round trips and uses a new iv each time', () => {
    const a = encrypt('secret', KEY);
    expect(decrypt(a, KEY)).toBe('secret');
    expect(encrypt('secret', KEY)).not.toBe(a);
  });
  it('refuses altered data', () => {
    const [iv, tag, body] = encrypt('secret', KEY).split('.');
    const flipped = Buffer.from(body, 'base64url');
    flipped[0] ^= 1;
    expect(() => decrypt([iv, tag, flipped.toString('base64url')].join('.'), KEY)).toThrow();
  });
});

describe('csv', () => {
  const csv = (v: string) => toCsv([{ v }], [{ header: 'V', value: (r) => r.v }]).split('\r\n')[1];
  it('stops spreadsheet formulas', () => expect(csv('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"'));
  it('quotes commas and line breaks', () => expect(csv('a,b')).toBe('"a,b"'));
});

describe('sorting', () => {
  const allowed = { name: (d: 'asc' | 'desc') => ({ name: d }) };
  it('accepts listed columns', () => expect(orderBy(undefined, allowed, 'name:asc')).toEqual([{ name: 'asc' }, { id: 'asc' }]));
  it('refuses others, including inherited names', () => {
    expect(() => orderBy('passwordHash:asc', allowed, 'name:asc')).toThrow();
    expect(() => orderBy('constructor:asc', allowed, 'name:asc')).toThrow();
  });
});

describe('passwords', () => {
  const who = { email: 'ada.obi@x.example', firstName: 'Chiamaka', lastName: 'Obi' };
  it.each(['short', 'aaaaaaaaaaaaaaa', 'my-Password-2026', 'chiamaka-rides-bikes'])('refuses %s', (p) => expect(() => assertGoodPassword(p, who)).toThrow());
  it('accepts unrelated words', () => expect(() => assertGoodPassword('Copper-Meadow-17', who)).not.toThrow());
});

describe('structure rules', () => {
  it('refuses a loop', async () => {
    const parents: Record<string, string> = { c: 'b', b: 'a' };
    await expect(assertNoLoop('a', 'c', async (id) => parents[id])).rejects.toThrow();
    await expect(assertNoLoop('x', 'c', async (id) => parents[id])).resolves.toBeUndefined();
  });
  it('names what is still inside', () => expect(() => assertNothingInside('branch', { location: 2, department: 1 })).toThrow('2 locations and 1 department'));
});

describe('settings and email', () => {
  it('never prints a wrong value', () => {
    try {
      loadEnv({ DATABASE_URL: 'x', ENCRYPTION_KEY: 'my-secret' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toContain('ENCRYPTION_KEY');
      expect((e as Error).message).not.toContain('my-secret');
    }
  });
  it('requires https in production', () => expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'x', ENCRYPTION_KEY: KEY, WEB_URL: 'http://a.example' })).toThrow('https'));
  it('escapes names in emails', () => expect(renderHtml({ to: 'a', subject: 'b', lines: ['<script>'] })).not.toContain('<script>'));
});
