import { Injectable, type OnModuleInit } from '@nestjs/common';
import { RECORD_KINDS, type RecordKind } from '@kore/contracts';
import type { Db } from '../../database/prisma.service';
import { type OfficeServer, Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { OfficeSessions } from './office-sessions';
import { PROJECTIONS } from './projections';

/** Same contents, same text, whatever order the fields come back in. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/**
 * Keeps, for each office, the records it should hold and the order they changed in.
 *
 * Only the latest version of a record is kept, so an office that was away for a month catches up on what is
 * true now and not on every step in between. Contents are always read fresh, so events arriving late or
 * twice still give the right answer.
 */
@Injectable()
export class OfficeFeed implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly sessions: OfficeSessions,
  ) {}

  onModuleInit() {
    this.events.on('office.refresh', 'offices.refresh', async ({ kind, ids }, e, tx) => {
      const servers = await tx.officeServer.findMany({ where: { organisationId: e.organisationId, status: 'ACTIVE' } });
      for (const s of servers) {
        await this.refresh(tx, s, kind, ids);
        // Who may open which door follows from the person and the door.
        if (kind === 'employee' || kind === 'door') await this.refresh(tx, s, 'grant', null);
      }
      this.sessions.pokeSoon(servers.map((s) => s.id));
    });
    // What someone may do at an office follows their account and roles.
    this.events.on('user.roles_changed', 'offices.operator', ({ userId }, e, tx) => this.operators(tx, e.organisationId, [userId]));
    this.events.on('user.password_changed', 'offices.operator', ({ userId }, e, tx) => this.operators(tx, e.organisationId, [userId]));
    this.events.on('user.suspended', 'offices.operator', ({ userId }, e, tx) => this.operators(tx, e.organisationId, [userId]));
  }

  private async operators(tx: Db, organisationId: string, ids: string[]) {
    await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'operator', ids });
  }

  async refreshAll(tx: Db, server: OfficeServer) {
    for (const kind of RECORD_KINDS) await this.refresh(tx, server, kind, null);
  }

  /** Compares what the office should hold with what it was last given, and numbers the differences. */
  async refresh(tx: Db, server: OfficeServer, kind: RecordKind, ids: string[] | null) {
    // Locking the server row hands out numbers strictly in order, so an office can never skip one.
    const [locked] = await tx.$queryRaw<{ last_seq: number }[]>`SELECT last_seq FROM office_servers WHERE id = ${server.id}::uuid FOR UPDATE`;
    if (!locked) return;
    const wanted = await PROJECTIONS[kind].load(tx, server, ids);
    const held = new Map((await tx.officeRecord.findMany({ where: { serverId: server.id, kind, recordId: ids ? { in: ids } : undefined } })).map((r) => [r.recordId, r.data]));
    let seq = locked.last_seq;
    const added: Prisma.OfficeRecordCreateManyInput[] = [];
    for (const recordId of new Set([...wanted.keys(), ...held.keys()])) {
      const data = wanted.get(recordId) ?? null;
      const before = held.get(recordId);
      if (before === undefined ? data === null : stable(before) === stable(data)) continue;
      const row = { seq: ++seq, data: data === null ? Prisma.DbNull : (data as Prisma.InputJsonValue), changedAt: new Date() };
      if (before === undefined) added.push({ serverId: server.id, kind, recordId, ...row });
      else await tx.officeRecord.update({ where: { serverId_kind_recordId: { serverId: server.id, kind, recordId } }, data: row });
    }
    if (added.length) await tx.officeRecord.createMany({ data: added });
    if (seq !== locked.last_seq) await tx.officeServer.update({ where: { id: server.id }, data: { lastSeq: seq } });
  }

  /** Tells an office to drop a record it made itself and the cloud didn't accept. */
  async forget(tx: Db, serverId: string, kind: RecordKind, recordId: string) {
    const { lastSeq } = await tx.officeServer.update({ where: { id: serverId }, data: { lastSeq: { increment: 1 } }, select: { lastSeq: true } });
    const row = { seq: lastSeq, data: Prisma.DbNull, changedAt: new Date() };
    await tx.officeRecord.upsert({ where: { serverId_kind_recordId: { serverId, kind, recordId } }, create: { serverId, kind, recordId, ...row }, update: row });
    this.sessions.pokeSoon([serverId]);
  }

  /** Where a change has reached, office by office. Used to show that a cancelled card is still waiting somewhere. */
  async delivery(db: Db, kind: RecordKind, recordId: string) {
    const rows = await db.officeRecord.findMany({ where: { kind, recordId, server: { status: 'ACTIVE' } }, include: { server: { select: { id: true, name: true, appliedSeq: true, appliedAt: true, lastSeenAt: true, devices: { where: { doors: { some: { status: 'ACTIVE' } } }, select: { name: true, listOk: true, listUpTo: true } } } } } });
    return rows.map((r) => ({ serverId: r.server.id, office: r.server.name, changedAt: r.changedAt, reached: r.seq <= r.server.appliedSeq, lastSeenAt: r.server.lastSeenAt,
      // Doors decide by themselves, so a change only counts there once the controller has it too.
      doorsWaiting: r.server.devices.filter((d) => !d.listOk || (d.listUpTo ?? 0) < r.seq).map((d) => d.name),
    }));
  }
}
