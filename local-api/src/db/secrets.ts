import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Locks the few values that must stay secret: this server's own key and the offline sign-in copies.
 * The key file sits outside the database on purpose, so a copied database or backup gives neither away.
 */
export class Secrets {
  private readonly key: Buffer;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, 'secret.key');
    if (!existsSync(file)) writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
    this.key = readFileSync(file);
    if (this.key.length !== 32) throw new Error(`${file} is damaged. Put back the original, or set the server up again with a new pairing code.`);
  }

  /** `purpose` ties the value to its place, so one can't be swapped for another. */
  lock(text: string, purpose: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv).setAAD(Buffer.from(purpose));
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }

  unlock(locked: string, purpose: string): string {
    const b = Buffer.from(locked, 'base64');
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)).setAAD(Buffer.from(purpose)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }
}

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((res, rej) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

/** Takes the same time whether or not the person exists. */
export async function checkPassword(saved: string | null, password: string) {
  const [salt, key] = saved ? saved.split('.').map((p) => Buffer.from(p, 'base64')) : [Buffer.alloc(16), Buffer.alloc(32)];
  const same = timingSafeEqual(await derive(password, salt), key);
  return saved !== null && same;
}
