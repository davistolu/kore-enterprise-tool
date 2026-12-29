import { RECORDS, type Change, type CloudState, type OfficeCommand, officeCommandSchema, type OfficeHealth, type RecordKind, type OfficeAnswer, type OfficeAsk, OFFICE_ASKS } from '@kore/contracts';
import { LinkClient, type LinkSession, newKeyPair } from '@kore/link';
import type { Database } from '../db/database';
import type { Secrets } from '../db/secrets';
import type { Cards, Doors, Events, Logs, Records, Settings } from '../db/stores';

const PULL_SIZE = 500;
const PUSH_SIZE = 100;
const CHECK_EVERY_MS = 30_000;

export interface SyncDeps {
  db: Database;
  settings: Settings;
  secrets: Secrets;
  records: Records;
  events: Events;
  cards: Cards;
  doors: Doors;
  logs: Logs;
  cloudUrl: string;
  health: () => Promise<OfficeHealth>;
  /** Runs one of the allowed requests from the cloud. */
  command: (c: OfficeCommand) => Promise<{ ok: boolean; detail: string | null }>;
  asked: (type: OfficeAsk, body: unknown) => Promise<OfficeAnswer>;
  /** Told after changes are saved, with the kinds that changed. */
  onChanges: (kinds: Set<string>) => void;
  onStatus: () => void;
}

/**
 * Keeps this office and the cloud in step over one connection that this server opens.
 *
 * Down: asks for every change after the last one it saved, and saves the changes and that number together.
 * Up: sends events until the cloud confirms each one by ID. Losing the connection at any moment is safe,
 * because the same question or event can simply be sent again.
 */
export class SyncEngine {
  private client: LinkClient | null = null;
  private timer?: NodeJS.Timeout;
  private readonly busy = { pull: false, push: false };
  private readonly again = { pull: false, push: false };
  lastSyncAt: string | null;

  constructor(private readonly d: SyncDeps) {
    this.lastSyncAt = d.settings.get('lastSyncAt');
    d.events.onNew = () => void this.push();
  }

  get status(): { state: CloudState; detail: string | null } {
    return { state: this.client?.status ?? ('STOPPED' as const), detail: this.client?.detail ?? null };
  }
  get appliedSeq() {
    return Number(this.d.settings.get('appliedSeq') ?? 0);
  }
  get session(): LinkSession | null {
    return this.client?.session ?? null;
  }
  get paired() {
    return this.d.settings.get('serverId') !== null;
  }

  start() {
    if (!this.paired || this.client) return;
    this.client = new LinkClient({
      url: `${this.d.cloudUrl.replace(/^http/, 'ws')}/ws/office`,
      identity: () => ({ service: 'kore-cloud', id: this.d.settings.get('serverId')!, privateKey: this.currentKey() }),
      onOpen: (s) => this.opened(s),
      onStatus: (state) => {
        // A key swap that was cut short: the cloud takes either key until it has seen the new one.
        if (state === 'REFUSED' && this.d.settings.get('nextKey')) this.useNext = !this.useNext;
        this.d.onStatus();
      },
    });
    this.client.start();
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
  }

  stop() {
    clearInterval(this.timer);
    this.client?.stop();
    this.client = null;
  }

  private useNext = false;
  private currentKey() {
    const next = this.d.settings.get('nextKey');
    return this.useNext && next ? this.d.secrets.unlock(next, 'server-key') : this.d.secrets.unlock(this.d.settings.get('serverKey')!, 'server-key');
  }

  private opened(session: LinkSession) {
    // This key worked, so the other one is no longer needed.
    const next = this.d.settings.get('nextKey');
    if (this.useNext && next) {
      this.d.db.transaction(() => {
        this.d.settings.set('serverKey', next);
        this.d.settings.remove('nextKey');
      });
      this.useNext = false;
      this.d.logs.write('INFO', 'Security', 'This server changed its security key.');
    }
    const done = new Map<string, Promise<{ ok: boolean; detail: string | null }>>();
    session.listen({
      ask: async (type, body) => {
        if (Object.hasOwn(OFFICE_ASKS, type)) return this.d.asked(type as OfficeAsk, body);
        const c = type === 'command' ? officeCommandSchema.safeParse(body) : null;
        if (!c?.success) return { ok: false, detail: 'This office server doesn’t know that request. It may need an update.' };
        if (Date.parse(c.data.expiresAt) < Date.now()) return { ok: false, detail: 'The request arrived too late.' };
        // The same request sent twice runs once.
        if (!done.has(c.data.id)) done.set(c.data.id, this.d.command(c.data));
        return done.get(c.data.id);
      },
      tell: (type) => {
        if (type === 'changes.ready') void this.pull();
      },
    });
    void this.tick();
  }

  async tick() {
    await Promise.all([this.pull(), this.push(), this.report()]);
  }

  async report() {
    try {
      await this.session?.ask('health.report', await this.d.health());
    } catch {
      // The next report will do.
    }
  }

  /** One run at a time. A call during a run makes it go round once more, so nothing is missed. */
  private async once(which: 'pull' | 'push', work: () => Promise<void>) {
    if (this.busy[which]) {
      this.again[which] = true;
      return;
    }
    this.busy[which] = true;
    try {
      do {
        this.again[which] = false;
        await work();
      } while (this.again[which]);
    } catch (e) {
      if (this.session?.open) this.d.logs.write('WARNING', 'Sync', `${which === 'pull' ? 'Getting changes' : 'Sending events'} will be tried again: ${(e as Error).message}`);
    } finally {
      this.busy[which] = false;
      this.d.onStatus();
    }
  }

  pull() {
    return this.once('pull', async () => {
      const s = this.session;
      if (!s) return;
      let wentBack = false;
      const kinds = new Set<string>();
      for (;;) {
        const { changes, latest } = await s.ask<{ changes: Change[]; latest: number }>('changes.pull', { after: this.appliedSeq, limit: PULL_SIZE });
        // The cloud was put back from an older copy: its numbers restarted below ours, so ours mean nothing now.
        wentBack = latest < this.appliedSeq;
        if (wentBack) break;
        if (changes.length) this.apply(changes).forEach((k) => kinds.add(k));
        this.synced();
        if (changes.length < PULL_SIZE || this.appliedSeq >= latest) break;
      }
      if (wentBack) {
        this.d.logs.write('WARNING', 'Sync', 'The cloud was put back to an earlier copy, so everything was fetched from it again.');
        return await this.restart();
      }
      await s.ask('changes.applied', { seq: this.appliedSeq });
      if (kinds.size) this.d.onChanges(kinds);
    });
  }

  /** Saves a batch and its last number together, so a power cut can't leave them disagreeing. */
  private apply(changes: Change[]): Set<string> {
    const { db, records, cards, doors, settings, logs } = this.d;
    const kinds = new Set<string>();
    db.transaction(() => {
      for (const c of changes) {
        if (c.seq <= this.appliedSeq) continue;
        const shape = Object.hasOwn(RECORDS, c.kind) ? RECORDS[c.kind as RecordKind] : null;
        const parsed = c.data === null ? null : shape?.safeParse(c.data);
        // Something unreadable is dropped, not kept in its old form: an old "active" card would be the unsafe guess.
        if (parsed && !parsed.success) logs.write('ERROR', 'Sync', `A ${c.kind} record from the cloud couldn’t be read and was left out. This server may need an update.`);
        if (parsed?.success) records.put(c.kind, c.id, c.seq, parsed.data);
        else records.remove(c.kind, c.id);
        if (c.kind === 'card') cards.cloudChanged(c.id, c.seq, parsed?.success ? (parsed.data as { status: string }).status : null);
        if (c.kind === 'door') doors.cloudChanged(c.id, c.seq, !parsed?.success);
        if (c.kind === 'operator') this.forgetSignIn(c.id, parsed?.success ? (parsed.data as { signInStamp: string }).signInStamp : null);
        kinds.add(c.kind);
        settings.set('appliedSeq', String(c.seq));
      }
    });
    return kinds;
  }

  /** Someone who lost access, or changed their password, can't keep using an old offline copy. */
  private forgetSignIn(id: string, stamp: string | null) {
    this.d.db.run('DELETE FROM sign_in_copies WHERE operator_id = ? AND (? IS NULL OR stamp <> ?)', id, stamp, stamp);
    if (stamp === null) this.d.db.run('DELETE FROM sessions WHERE operator_id = ?', id);
  }

  push() {
    return this.once('push', async () => {
      const { events, cards, doors, db, logs } = this.d;
      for (;;) {
        const s = this.session;
        const due = events.due(PUSH_SIZE);
        if (!s || !due.length) return;
        const r = await s.ask<{ saved: string[]; refused: { id: string; reason: string }[]; latest: number }>('events.push', { events: due }, 60_000);
        const saved = new Set(r.saved);
        const refused = new Map(r.refused.map((x) => [x.id, x.reason]));
        db.transaction(() => {
          for (const e of due) {
            if (saved.has(e.id)) {
              events.sent(e.id);
              if (e.kind === 'card.blocked') cards.blockReceived(e.id, r.latest);
              if (e.kind === 'door.changed') doors.modeReceived(e.id, r.latest);
            } else if (refused.has(e.id)) {
              events.refuse(e.id, refused.get(e.id)!);
              logs.write('ERROR', 'Sync', `The cloud wouldn’t accept an event (${e.kind}): ${refused.get(e.id)}`);
            } else events.retryLater(e.id, 'The cloud couldn’t save it.');
          }
        });
        this.synced();
      }
    });
  }

  private synced() {
    this.lastSyncAt = new Date().toISOString();
    this.d.settings.set('lastSyncAt', this.lastSyncAt);
  }

  /** Fetches everything again and removes anything the cloud no longer lists. Work in the office carries on meanwhile. */
  async restart() {
    const s = this.session;
    if (!s) throw new Error('Not connected to the cloud.');
    const all: Change[] = [];
    for (let after = 0; ; ) {
      const { changes } = await s.ask<{ changes: Change[] }>('changes.pull', { after, limit: PULL_SIZE });
      all.push(...changes);
      if (changes.length < PULL_SIZE) break;
      after = changes.at(-1)!.seq;
    }
    const known = new Set(all.map((c) => `${c.kind}:${c.id}`));
    let kinds = new Set<string>();
    this.d.db.transaction(() => {
      for (const r of this.d.records.keys()) if (!known.has(`${r.kind}:${r.id}`)) this.d.records.remove(r.kind, r.id);
      this.d.settings.set('appliedSeq', '0');
      kinds = this.apply(all);
      this.d.events.sendAllNow();
    });
    this.d.onChanges(kinds);
    await this.tick();
  }

  /** The new key is saved here first, then sent. Whichever step fails, one of the two keys still works. */
  async changeKey() {
    const s = this.session;
    if (!s) throw new Error('Not connected to the cloud.');
    const { publicKey, privateKey } = newKeyPair();
    this.d.settings.set('nextKey', this.d.secrets.lock(privateKey, 'server-key'));
    await s.ask('keys.replace', { publicKey });
    this.useNext = true;
    setTimeout(() => this.client?.reconnect(), 500).unref();
  }
}
