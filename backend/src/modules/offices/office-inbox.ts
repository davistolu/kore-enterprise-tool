import { Injectable, Logger } from '@nestjs/common';
import { checkEvent, type EventData, type EventKind, type OfficeEvent, type RecordKind } from '@kore/contracts';
import { type Db, PrismaService } from '../../database/prisma.service';
import { type OfficeInbox as InboxRow, type OfficeServer, Prisma } from '../../generated/prisma/client';
import { OfficeFeed } from './office-feed';

/** The event is real, but it clashes with something here. It is kept and shown to a person, never dropped or forced in. */
export class SyncProblem extends Error {
  /** `undo` names a record the office made for itself and must stop using until a person has decided. */
  constructor(message: string, readonly undo?: { kind: RecordKind; id: string }) {
    super(message);
  }
}

export interface EventContext {
  id: string;
  at: Date;
  server: OfficeServer;
  /** True when a person has looked at the clash and said to go ahead. */
  approved: boolean;
}
type Handler = (tx: Db, data: never, ctx: EventContext) => Promise<void>;

/** Longest an office clock may run ahead before its times stop being believable. */
const CLOCK_SLACK_MS = 10 * 60_000;

/**
 * Takes in what offices report. An event and its effect are saved in one transaction under the ID the office
 * gave it, so sending it again changes nothing.
 */
@Injectable()
export class OfficeInbox {
  private readonly log = new Logger('Offices');
  private readonly handlers = new Map<EventKind, Handler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: OfficeFeed,
  ) {}

  on<K extends EventKind>(kind: K, handle: (tx: Db, data: EventData<K>, ctx: EventContext) => Promise<void>) {
    if (this.handlers.has(kind)) throw new Error(`Two handlers for ${kind}.`);
    this.handlers.set(kind, handle as Handler);
  }

  /** Returns the IDs that are safely stored. The office keeps the rest and sends them again. */
  async receive(server: OfficeServer, events: OfficeEvent[]): Promise<{ saved: string[]; refused: { id: string; reason: string }[]; latest: number }> {
    const saved: string[] = [];
    const refused: { id: string; reason: string }[] = [];
    for (const e of events) {
      const known = await this.prisma.officeInbox.findUnique({ where: { id: e.id }, select: { serverId: true } });
      if (known && known.serverId !== server.id) refused.push({ id: e.id, reason: 'Another office already used this ID.' });
      else if (known || (await this.take(server, e))) saved.push(e.id);
    }
    const { lastSeq } = await this.prisma.officeServer.update({ where: { id: server.id }, data: { lastEventAt: saved.length ? new Date() : undefined }, select: { lastSeq: true } });
    return { saved, refused, latest: lastSeq };
  }

  private async take(server: OfficeServer, e: OfficeEvent): Promise<boolean> {
    const row = { id: e.id, serverId: server.id, kind: e.kind, occurredAt: new Date(e.at), data: (e.data ?? {}) as Prisma.InputJsonValue };
    try {
      const checked = checkEvent(e);
      if (!checked.ok) throw new SyncProblem(checked.reason);
      if (row.occurredAt.getTime() > Date.now() + CLOCK_SLACK_MS) throw new SyncProblem('The time is in the future. Check the clock on the office computer.');
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.officeInbox.createMany({ data: [row], skipDuplicates: true });
        if (count) await this.handlers.get(checked.kind)?.(tx, e.data as never, { id: e.id, at: row.occurredAt, server, approved: false });
      });
      return true;
    } catch (err) {
      const problem = this.asProblem(err);
      if (!problem) {
        this.log.error(`Event ${e.id} from ${server.name} will be tried again: ${(err as Error).message}`);
        return false;
      }
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.officeInbox.createMany({ data: [{ ...row, status: 'PROBLEM', problem }], skipDuplicates: true });
        if (count && err instanceof SyncProblem && err.undo) await this.feed.forget(tx, server.id, err.undo.kind, err.undo.id);
      });
      return true;
    }
  }

  /** Runs a waiting event again after a person agreed to it. */
  async apply(tx: Db, row: InboxRow, server: OfficeServer) {
    const checked = checkEvent({ id: row.id, kind: row.kind, at: row.occurredAt.toISOString(), data: row.data });
    if (!checked.ok) throw new SyncProblem(checked.reason);
    await this.handlers.get(checked.kind)?.(tx, row.data as never, { id: row.id, at: row.occurredAt, server, approved: true });
  }

  /** A clash needs a person. Anything else, such as the database being away, is worth trying again. */
  private asProblem(err: unknown): string | null {
    if (err instanceof SyncProblem) return err.message;
    if (err instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2025'].includes(err.code)) return 'This clashes with a record in the cloud.';
    return null;
  }
}
