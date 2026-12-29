import { Injectable } from '@nestjs/common';
import type { LinkSession } from '@kore/link';

/** Office servers connected to this copy of the API right now. */
@Injectable()
export class OfficeSessions {
  private readonly open = new Map<string, LinkSession>();

  add(serverId: string, session: LinkSession) {
    this.open.get(serverId)?.close(4000, 'replaced by a newer connection');
    this.open.set(serverId, session);
    session.onClose(() => {
      if (this.open.get(serverId) === session) this.open.delete(serverId);
    });
  }

  get = (serverId: string) => this.open.get(serverId);

  /** Says there is something new to fetch, once the current transaction has had time to finish. Offices also ask on their own. */
  pokeSoon(serverIds: string[]) {
    setTimeout(() => serverIds.forEach((id) => this.open.get(id)?.tell('changes.ready')), 100).unref();
  }

  drop(serverId: string) {
    this.open.get(serverId)?.close(4401, 'removed');
  }

  dropAll() {
    for (const s of this.open.values()) s.close(1001, 'restarting');
  }
}
