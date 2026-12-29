import { Injectable, type OnModuleInit } from '@nestjs/common';
import { addDays, officeMoment } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { DoorMode, Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OfficeFeed } from '../offices/office-feed';
import { OfficeInbox, SyncProblem } from '../offices/office-inbox';
import { chooseFromList, codeTaken } from '../organisation/structure';
import type { CreateDoorDto, DoorEventQueryDto, DoorModeDto, DoorQueryDto, UpdateDoorDto } from './doors.dto';

const REF = { select: { id: true, name: true } } as const;
const INCLUDE = {
  branch: REF, location: REF, zones: { ...REF, where: { status: 'ACTIVE' } },
  controller: { select: { id: true, name: true, state: true, simulated: true, listOk: true, listDetail: true, listAt: true, listEntries: true } },
} satisfies Prisma.DoorInclude;
type Row = Prisma.DoorGetPayload<{ include: typeof INCLUDE }>;

export const MODE_WORDS: Record<DoorMode, string> = { NORMAL: 'Cards decide', LOCKED: 'Locked down', OPEN: 'Open to everyone' };
const NEED_WORDS = { BASIC: 'Any staff card', STRONG: 'Secure cards only' };
const describe = (d: Row) => ({ Name: d.name, Code: d.code, Branch: d.branch.name, Location: d.location?.name, Controller: d.controller?.name, 'Door on the controller': d.controllerDoor, 'Cards accepted': NEED_WORDS[d.needs] });

@Injectable()
export class DoorsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly inbox: OfficeInbox,
    private readonly feed: OfficeFeed,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    const at = async (tx: Db, id: string, branchId: string) => {
      const door = await tx.door.findFirst({ where: { id, branchId }, include: { branch: REF } });
      if (!door) throw new SyncProblem('The door this happened at isn’t known here.');
      return door;
    };
    this.inbox.on('access.decided', async (tx, d, { id, at: when, server }) => {
      const door = await at(tx, d.doorId, server.branchId);
      const known = d.employeeId && (await tx.employee.count({ where: { id: d.employeeId, organisationId: server.organisationId } }));
      await tx.doorEvent.create({ data: { id, doorId: door.id, serverId: server.id, granted: d.granted, reason: d.reason, employeeId: known ? d.employeeId : null, uid: d.uid, decidedBy: d.decidedBy, byName: d.by?.name, simulated: d.simulated, at: when } });
    });
    this.inbox.on('door.changed', async (tx, d, { id, at: when, server }) => {
      const door = await at(tx, d.doorId, server.branchId);
      await tx.doorEvent.create({ data: { id, doorId: door.id, serverId: server.id, state: d.state, byName: d.by?.name, note: d.reason, simulated: d.simulated, at: when } });
      const mode = ({ LOCKED_DOWN: 'LOCKED', EMERGENCY_OPEN: 'OPEN', NORMAL: 'NORMAL' } as Record<string, DoorMode>)[d.state];
      if (mode) {
        // People at the door know best, so what the office did always stands.
        await tx.door.update({ where: { id: door.id }, data: { mode, modeReason: d.reason, modeBy: d.by?.name ?? server.name, modeAt: when } });
        await this.audit.record(tx, { organisationId: server.organisationId, actor: { id: d.by?.id ?? null, name: d.by?.name ?? server.name }, action: 'door.mode_changed', targetType: 'door', targetId: door.id, targetLabel: door.name, summary: `Set ${door.name} to “${MODE_WORDS[mode]}” at ${server.name}`, changes: this.audit.diff({ Mode: MODE_WORDS[door.mode] }, { Mode: MODE_WORDS[mode], Reason: d.reason }) });
        await this.refresh(tx, server.organisationId, door.id);
        if (mode !== 'NORMAL') await this.warn(tx, server.organisationId, id, `${door.name} is ${mode === 'LOCKED' ? 'locked down' : 'open to everyone'}`, `${d.by?.name ?? 'Someone'} at ${door.branch.name}: ${d.reason ?? 'no reason given'}`, door.id);
        return;
      }
      if (!door.stateAt || door.stateAt <= when) await tx.door.update({ where: { id: door.id }, data: { state: d.state, stateAt: when } });
      if (d.state === 'FORCED') await this.warn(tx, server.organisationId, id, `${door.name} was forced open`, `At ${door.branch.name}. Check that the area is safe.`, door.id);
    });
    this.inbox.on('controller.updated', async (tx, d, { at: when, server }) => {
      const list = d.ok ? { listUpTo: d.upTo, listEntries: d.entries } : {};
      await tx.device.updateMany({ where: { serverId: server.id, key: d.deviceKey, OR: [{ listAt: null }, { listAt: { lte: when } }] }, data: { ...list, listOk: d.ok, listDetail: d.detail, listAt: when } });
    });
  }

  private async warn(tx: Db, organisationId: string, eventId: string, title: string, body: string, doorId: string) {
    const people = await tx.user.findMany({ where: { organisationId, status: 'ACTIVE', roles: { some: { role: { OR: [{ isLocked: true }, { permissions: { some: { permissionKey: 'doors.control' } } }] } } } }, select: { id: true } });
    await this.notifications.notify(tx, people.map((p) => p.id), { category: 'doors', title, body, link: `/doors?door=${doorId}`, dedupeKey: eventId });
  }

  list(q: DoorQueryDto) {
    const where: Prisma.DoorWhereInput = { organisationId: RequestContext.actor().organisationId, status: q.status ?? undefined, branchId: q.branchId ?? undefined, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) };
    const order = orderBy<Prisma.DoorOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), branch: (d) => ({ branch: { name: d } }) }, 'name:asc');
    return paginate(q, (p) => this.prisma.door.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.door.count({ where }));
  }

  async get(id: string) {
    return { ...(await this.find(this.prisma, id)), offices: await this.feed.delivery(this.prisma, 'door', id) };
  }

  /** Controllers at one branch, to choose from when adding a door. */
  controllers(branchId: string | null) {
    return this.prisma.device.findMany({ where: { kind: 'CONTROLLER', server: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE', branchId: branchId ?? undefined } }, select: { id: true, name: true, simulated: true, state: true }, orderBy: { name: 'asc' } });
  }

  create(dto: CreateDoorDto) {
    return this.save(async (tx, organisationId) => {
      await this.check(tx, dto);
      const row = await tx.door.create({ data: { ...dto, organisationId }, include: INCLUDE });
      return { row, action: 'door.created', summary: `Added the door ${row.name}`, before: {} };
    });
  }

  update(id: string, dto: UpdateDoorDto) {
    return this.save(async (tx) => {
      const before = await this.find(tx, id);
      if (before.status === 'ARCHIVED') throw conflict('Restore this door before editing it.');
      if (dto.branchId && dto.branchId !== before.branchId && ((await tx.accessRule.count({ where: { doorId: id, endedAt: null } })) || before.zones.length)) throw conflict('People or zones still use this door. Remove them before moving it to another branch.', { branchId: 'Still in use at this branch.' });
      await this.check(tx, { ...before, ...dto }, id);
      const row = await tx.door.update({ where: { id }, data: dto, include: INCLUDE });
      return { row, action: 'door.updated', summary: `Edited the door ${row.name}`, before: describe(before) };
    });
  }

  setArchived(id: string, archived: boolean) {
    return this.save(async (tx) => {
      const before = await this.find(tx, id);
      if (!archived) await this.check(tx, before, id);
      const row = await tx.door.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' }, include: INCLUDE });
      return { row, action: archived ? 'door.archived' : 'door.restored', summary: `${archived ? 'Archived' : 'Restored'} the door ${row.name}`, before: null };
    });
  }

  async setMode(id: string, dto: DoorModeDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const door = await this.find(tx, id);
      if (door.status !== 'ACTIVE') throw conflict('Restore this door first.');
      if (door.mode === dto.mode) throw conflict('The door is already set to that.');
      await tx.door.update({ where: { id }, data: { mode: dto.mode, modeReason: dto.reason, modeBy: actor.name, modeAt: new Date() } });
      await this.audit.record(tx, { action: 'door.mode_changed', targetType: 'door', targetId: id, targetLabel: door.name, summary: `Set ${door.name} to “${MODE_WORDS[dto.mode]}”`, changes: this.audit.diff({ Mode: MODE_WORDS[door.mode] }, { Mode: MODE_WORDS[dto.mode], Reason: dto.reason }) });
      await this.refresh(tx, actor.organisationId, id);
    });
  }

  history(q: DoorEventQueryDto) {
    const { organisationId } = RequestContext.actor();
    const zone = 'Africa/Lagos';
    const where: Prisma.DoorEventWhereInput = {
      door: { organisationId }, doorId: q.doorId ?? undefined, employeeId: q.employeeId ?? undefined, granted: q.kind === 'GRANTED' ? true : q.kind === 'REFUSED' ? false : q.kind === 'DOOR' ? null : undefined,
      at: { gte: q.from ? officeMoment(q.from, '00:00', zone) : undefined, lt: q.to ? officeMoment(addDays(q.to, 1), '00:00', zone) : undefined },
      ...(q.search && { OR: [{ door: { name: contains(q.search) } }, { employee: { OR: [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { staffNumber: contains(q.search) }] } }] }),
    };
    return paginate(q, (p) => this.prisma.doorEvent.findMany({ where, include: { door: { select: { id: true, name: true, branch: REF } }, employee: { select: { id: true, firstName: true, lastName: true, staffNumber: true } } }, orderBy: [{ at: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.doorEvent.count({ where }));
  }

  private save(work: (tx: Db, organisationId: string) => Promise<{ row: Row; action: string; summary: string; before: Record<string, string | number | null | undefined> | null }>) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const { row, action, summary, before } = await work(tx, organisationId);
      const changes = before ? this.audit.diff(before, describe(row)) : undefined;
      if (!before || changes?.length) {
        await this.audit.record(tx, { action, targetType: 'door', targetId: row.id, targetLabel: row.name, summary, changes });
        await this.refresh(tx, organisationId, row.id);
      }
      return row;
    });
  }

  private refresh = (tx: Db, organisationId: string, id: string) => this.events.publish(tx, 'office.refresh', organisationId, { kind: 'door', ids: [id] });

  private async find(db: Db, id: string): Promise<Row> {
    const row = await db.door.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('door');
    return row;
  }

  private async check(tx: Db, d: Pick<CreateDoorDto, 'code' | 'branchId' | 'locationId' | 'controllerId' | 'controllerDoor'>, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (await tx.door.count({ where: { organisationId, code: d.code, id: { not: id } } })) throw codeTaken();
    if (!(await tx.branch.count({ where: { id: d.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    if (d.locationId && !(await tx.location.count({ where: { id: d.locationId, organisationId, branchId: d.branchId } }))) throw chooseFromList('locationId', 'location at this branch');
    if (!d.controllerId) return;
    if (!(await tx.device.count({ where: { id: d.controllerId, kind: 'CONTROLLER', server: { organisationId, branchId: d.branchId } } }))) throw chooseFromList('controllerId', 'door controller at this branch');
    const taken = await tx.door.findFirst({ where: { controllerId: d.controllerId, controllerDoor: d.controllerDoor, status: 'ACTIVE', id: { not: id } } });
    if (taken) throw invalid(`${taken.name} already uses that connection.`, { controllerDoor: `Used by ${taken.name}.` });
  }
}
