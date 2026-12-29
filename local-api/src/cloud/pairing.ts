import { hostname } from 'node:os';
import { pairAnswerSchema } from '@kore/contracts';
import { newKeyPair } from '@kore/link';
import { VERSION } from '../config';
import type { Database } from '../db/database';
import type { Secrets } from '../db/secrets';
import type { Settings } from '../db/stores';
import { UserError } from '../errors';

/** Swaps the one-time code for this server's own identity. The private key is made here and never leaves. */
export async function pairWithCloud(d: { db: Database; settings: Settings; secrets: Secrets; cloudUrl: string }, code: string) {
  const keys = newKeyPair();
  let res: Response;
  try {
    res = await fetch(`${d.cloudUrl}/api/v1/offices/pair`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'kore-enterprise' }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ code: code.trim(), publicKey: keys.publicKey, hostName: hostname(), version: VERSION }),
    });
  } catch {
    throw new UserError(503, 'Korè Enterprise can’t be reached. Check the internet connection and try again.');
  }
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new UserError(res.status === 429 ? 429 : 400, body?.error?.message ?? 'That code wasn’t accepted.');
  const answer = pairAnswerSchema.parse(body);
  const before = d.settings.get('serverId');
  d.db.transaction(() => {
    // Changes are numbered per server, so a new identity starts from the beginning. Unsent events are kept and still go.
    if (before !== answer.serverId || d.settings.get('appliedSeq')) d.settings.set('appliedSeq', '0');
    if (before && before !== answer.serverId) {
      d.db.run('DELETE FROM records');
      d.db.run('DELETE FROM sign_in_copies');
      d.db.run('DELETE FROM sessions');
    }
    d.settings.set('serverId', answer.serverId);
    d.settings.set('serverName', answer.name);
    d.settings.set('serverKey', d.secrets.lock(keys.privateKey, 'server-key'));
    d.settings.remove('nextKey');
  });
  return answer;
}
