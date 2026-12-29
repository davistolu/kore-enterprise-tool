import { randomBytes } from 'node:crypto';
import type { LocalPermission } from '@kore/contracts';
import type { LinkSession } from '@kore/link';
import type { Database } from '../db/database';
import { checkPassword, hashPassword, type Secrets, sha256 } from '../db/secrets';
import type { Logs, Records } from '../db/stores';
import { UserError } from '../errors';

const SESSION_HOURS = 10;
export const OFFLINE_DAYS = 14;
const MAX_WRONG = 5;
const LOCK_MS = 15 * 60_000;

export interface Operator {
  id: string;
  name: string;
  email: string;
  permissions: LocalPermission[];
}

/**
 * People sign in here with their Korè Enterprise account. The cloud checks the password while it can be reached.
 * After that, this office can check it alone for a limited time, so work goes on when the internet is down.
 */
export class SignIn {
  private readonly wrong = new Map<string, { count: number; until: number }>();

  constructor(private readonly d: { db: Database; records: Records; secrets: Secrets; logs: Logs; cloud: () => LinkSession | null; paired: () => boolean }) {}

  async signIn(o: { email: string; password: string; code: string | null; address: string }): Promise<{ token: string; operator: Operator; offline: boolean }> {
    if (!this.d.paired()) throw new UserError(409, 'Connect this server to Korè Enterprise first.', 'not_paired');
    const email = o.email.trim().toLowerCase();
    const keys = [`e:${email}`, `a:${o.address}`];
    if (keys.some((k) => (this.wrong.get(k)?.until ?? 0) > Date.now() && this.wrong.get(k)!.count >= (k[0] === 'a' ? MAX_WRONG * 4 : MAX_WRONG))) throw new UserError(429, 'Too many wrong tries. Wait 15 minutes and try again.');

    const { id, offline } = await this.check(email, o.password, o.code, keys);
    const operator = this.operator(id);
    if (!operator) throw new UserError(403, 'You don’t have access to this office.');
    keys.forEach((k) => this.wrong.delete(k));
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    this.d.db.transaction(() => {
      this.d.db.run('DELETE FROM sessions WHERE expires_at < ?', new Date(now).toISOString());
      this.d.db.run('INSERT INTO sessions (token_hash, operator_id, created_at, expires_at) VALUES (?, ?, ?, ?)', sha256(token), id, new Date(now).toISOString(), new Date(now + SESSION_HOURS * 3_600_000).toISOString());
      this.d.logs.write('INFO', 'Sign-in', `${operator.name} signed in${offline ? ' while the internet was down' : ''}.`, { id, name: operator.name });
    });
    return { token, operator, offline };
  }

  private async check(email: string, password: string, code: string | null, keys: string[]): Promise<{ id: string; offline: boolean }> {
    const cloud = this.d.cloud();
    if (cloud) {
      let r: { result: 'OK' | 'WRONG' | 'CODE_NEEDED'; operatorId: string | null } | null = null;
      try {
        r = await cloud.ask('operator.verify', { email, password, code }, 10_000);
      } catch {
        // The connection dropped just now. Carry on as if the internet were down.
      }
      if (r?.result === 'CODE_NEEDED') throw new UserError(401, 'Enter the code from your authenticator app.', 'code_needed');
      if (r?.result === 'WRONG') throw this.countWrong(keys);
      if (r?.operatorId) {
        const stamp = this.d.records.get('operator', r.operatorId)?.signInStamp;
        if (stamp) {
          const secret = this.d.secrets.lock(await hashPassword(password), `sign-in:${r.operatorId}`);
          this.d.db.transaction(() => {
            this.d.db.run('DELETE FROM sign_in_copies WHERE email = ? OR operator_id = ?', email, r.operatorId);
            this.d.db.run('INSERT INTO sign_in_copies (operator_id, email, secret, stamp, saved_at) VALUES (?, ?, ?, ?, ?)', r.operatorId, email, secret, stamp, new Date().toISOString());
          });
        }
        return { id: r.operatorId, offline: false };
      }
    }
    const oldest = new Date(Date.now() - OFFLINE_DAYS * 86_400_000).toISOString();
    const copy = this.d.db.get<{ operator_id: string; secret: string }>('SELECT operator_id, secret FROM sign_in_copies WHERE email = ? AND saved_at > ?', email, oldest);
    const right = await checkPassword(copy ? this.d.secrets.unlock(copy.secret, `sign-in:${copy.operator_id}`) : null, password);
    if (copy && right) return { id: copy.operator_id, offline: true };
    const error = this.countWrong(keys);
    // Said to everyone, so it doesn't reveal which addresses are known here.
    throw new UserError(error.status, `${error.message} The internet is down, so only people who signed in here in the last ${OFFLINE_DAYS} days can sign in.`);
  }

  private countWrong(keys: string[]) {
    if (this.wrong.size > 5_000) for (const [k, v] of this.wrong) if (v.until < Date.now()) this.wrong.delete(k);
    for (const k of keys) {
      const w = this.wrong.get(k);
      if (w && w.until > Date.now()) w.count++;
      else this.wrong.set(k, { count: 1, until: Date.now() + LOCK_MS });
    }
    return new UserError(401, 'That email or password isn’t right.', 'wrong');
  }

  private operator(id: string): Operator | null {
    const o = this.d.records.get('operator', id);
    return o ? { id: o.id, name: o.name, email: o.email, permissions: o.permissions } : null;
  }

  /** Read again on every request, so access taken away in the cloud ends as soon as the change arrives. */
  find(token: string | undefined): Operator | null {
    if (!token) return null;
    const s = this.d.db.get<{ operator_id: string }>('SELECT operator_id FROM sessions WHERE token_hash = ? AND expires_at > ?', sha256(token), new Date().toISOString());
    return s ? this.operator(s.operator_id) : null;
  }

  signOut = (token: string) => void this.d.db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}
