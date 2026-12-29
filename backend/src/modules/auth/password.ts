import { Algorithm, hash, verify } from '@node-rs/argon2';
import { invalid } from '../../common/errors';

// OWASP's recommended Argon2id settings.
const OPTIONS = { algorithm: 2 as Algorithm, memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const COMMON = ['password', 'qwerty', '12345678', 'letmein', 'welcome', 'iloveyou', 'admin123'];

export const MIN_PASSWORD = 12;
export const hashPassword = (plain: string) => hash(plain, OPTIONS);

let decoy: Promise<string> | undefined;

/** Takes the same time whether or not the account exists, so response time doesn't reveal who has one. */
export async function checkPassword(stored: string | null | undefined, plain: string): Promise<boolean> {
  decoy ??= hashPassword('no such account');
  const ok = await verify(stored ?? (await decoy), plain);
  return Boolean(stored) && ok;
}

export function assertGoodPassword(plain: string, person: { email: string; firstName: string; lastName: string }, field = 'password') {
  const fail = (m: string) => invalid(m, { [field]: m });
  const low = plain.toLowerCase();
  if (plain.length < MIN_PASSWORD) throw fail(`Use at least ${MIN_PASSWORD} characters.`);
  if (new Set(plain).size < 5) throw fail('Use a wider mix of characters.');
  if (COMMON.some((c) => low.includes(c))) throw fail('That password is too easy to guess. Try a few unrelated words.');
  if ([person.email.split('@')[0], person.firstName, person.lastName].some((p) => p.length > 3 && low.includes(p.toLowerCase()))) throw fail('Don’t use your name or email in the password.');
}
