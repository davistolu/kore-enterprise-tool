import { Injectable } from '@nestjs/common';
import type { LinkSession } from '@kore/link';
import { Copies, NobodyAnswered } from '../../infrastructure/copies/copies.service';

/** The office isn't connected to any copy of the API. */
export class OfficeAway extends Error {}

interface Asked { serverId: string; type: string; body: unknown; timeoutMs: number }

/** Office servers connected right now. Each is connected to one copy of the API, and the other copies reach it through that one. */
@Injectable()
export class OfficeSessions {
  private readonly open = new Map<string, LinkSession>();

  constructor(private readonly copies: Copies) {
    copies.answer<{ serverId: string }>('office.connected', ({ serverId }) => (this.here(serverId) ? Promise.resolve(true) : null));
    copies.answer<Asked>('office.ask', (a) => this.here(a.serverId)?.ask(a.type, a.body, a.timeoutMs) ?? null);
    copies.hear<{ serverIds: string[] }>('office.poke', ({ serverIds }) => this.poke(serverIds));
    copies.hear<{ serverId: string }>('office.drop', ({ serverId }) => this.close(serverId, 4401, 'removed'));
    copies.hear<{ serverId: string }>('office.moved', ({ serverId }) => this.close(serverId, 4000, 'replaced by a newer connection'));
  }

  add(serverId: string, session: LinkSession) {
    this.close(serverId, 4000, 'replaced by a newer connection');
    this.open.set(serverId, session);
    this.copies.tell('office.moved', { serverId });
    session.onClose(() => {
      if (this.open.get(serverId) === session) this.open.delete(serverId);
    });
  }

  /** The connection itself, if this copy holds it. */
  here(serverId: string) {
    const s = this.open.get(serverId);
    return s?.open ? s : undefined;
  }

  async connected(serverId: string): Promise<boolean> {
    if (this.here(serverId)) return true;
    return this.copies.ask<boolean>('office.connected', { serverId }).catch(() => false);
  }

  async ask<T>(serverId: string, type: string, body: unknown, timeoutMs = 20_000): Promise<T> {
    const session = this.here(serverId);
    if (session) return session.ask<T>(type, body, timeoutMs);
    try {
      // A little longer than the office gets, so its own answer or silence is what comes back.
      return await this.copies.ask<T>('office.ask', { serverId, type, body, timeoutMs } satisfies Asked, timeoutMs + 2_000);
    } catch (e) {
      throw e instanceof NobodyAnswered ? new OfficeAway('Not connected.') : e;
    }
  }

  /** Says there is something new to fetch, once the current transaction has had time to finish. Offices also ask on their own. */
  pokeSoon(serverIds: string[]) {
    if (!serverIds.length) return;
    setTimeout(() => {
      this.poke(serverIds);
      // In small groups, because one message between copies can't be long.
      for (let i = 0; i < serverIds.length; i += 100) this.copies.tell('office.poke', { serverIds: serverIds.slice(i, i + 100) });
    }, 100).unref();
  }

  drop(serverId: string) {
    this.close(serverId, 4401, 'removed');
    this.copies.tell('office.drop', { serverId });
  }

  dropAll() {
    for (const s of this.open.values()) s.close(1001, 'restarting');
  }

  private poke(serverIds: string[]) {
    for (const id of serverIds) this.here(id)?.tell('changes.ready');
  }

  private close(serverId: string, code: number, why: string) {
    this.open.get(serverId)?.close(code, why);
  }
}
