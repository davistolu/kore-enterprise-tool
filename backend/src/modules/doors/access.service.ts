import { Injectable } from '@nestjs/common';
import type { AccessWindow } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList, codeTaken, type StructureQueryDto } from '../organisation/structure';
import type { CreateHoursDto, CreateRuleDto, CreateZoneDto, DoorQueryDto, RuleQueryDto, UpdateHoursDto, UpdateZoneDto } from './doors.dto';

const REF = { select: { id: true, name: true } } as const;
const LIVE = { where: { endedAt: null } } as const;
const ZONE = { branch: REF, doors: { ...REF, orderBy: { name: 'asc' } }, _count: { select: { rules: LIVE } } } satisfies Prisma.AccessZoneInclude;
type Zone = Prisma.AccessZoneGetPayload<{ include: typeof ZONE }>;
const HOURS = { _count: { select: { rules: LIVE } } } satisfies Prisma.AccessHoursInclude;
type Hours = Prisma.AccessHoursGetPayload<{ include: typeof HOURS }>;
const RULE = { employee: { select: { id: true, firstName: true, lastName: true, staffNumber: true, branchId: true } }, department: REF, door: { select: { id: true, name: true, branch: REF } }, zone: { select: { id: true, name: true, branch: REF } }, hours: REF } satisfies Prisma.AccessRuleInclude;
type Rule = Prisma.AccessRuleGetPayload<{ include: typeof RULE }>;

const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const windowsText = (h: Hours) => (h.windows as unknown as AccessWindow[]).map((w) => `${w.days.map((d) => DAYS[d]).join(', ')} ${w.from} to ${w.to}`).join('; ');
const describeZone = (z: Zone) => ({ Name: z.name, Code: z.code, Branch: z.branch.name, Doors: z.doors.map((d) => d.name).join(', ') });
const describeHours = (h: Hours) => ({ Name: h.name, Code: h.code, Times: windowsText(h) });
const whoOf = (r: Rule) => (r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : `everyone in ${r.department!.name}`);
const whereOf = (r: Rule) => r.door?.name ?? r.zone!.name;

/** Zones, hours and who may go where. Every change is worked out again for each office and sent there. */
@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  private get organisationId() {
    return RequestContext.actor().organisationId;
  }
  private refresh = (tx: Db) => this.events.publish(tx, 'office.refresh', this.organisationId, { kind: 'grant', ids: null });

  // Zones
  zones(q: DoorQueryDto) {
    const where: Prisma.AccessZoneWhereInput = { organisationId: this.organisationId, status: q.status ?? undefined, branchId: q.branchId ?? undefined, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) };
    return paginate(q, (p) => this.prisma.accessZone.findMany({ where, include: ZONE, orderBy: orderBy<Prisma.AccessZoneOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }) }, 'name:asc'), ...p }), () => this.prisma.accessZone.count({ where }));
  }

  saveZone(id: string | null, dto: UpdateZoneDto) {
    const { doorIds, ...data } = dto;
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await this.zone(tx, id) : null;
      if (before?.status === 'ARCHIVED') throw conflict('Restore this zone before editing it.');
      if (before && data.branchId && data.branchId !== before.branchId && before._count.rules) throw conflict('People still use this zone. Remove their access before moving it to another branch.', { branchId: 'Still in use at this branch.' });
      const branchId = data.branchId ?? before!.branchId;
      if (!(await tx.branch.count({ where: { id: branchId, organisationId: this.organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
      if (data.code && (await tx.accessZone.count({ where: { organisationId: this.organisationId, code: data.code, id: { not: id ?? undefined } } }))) throw codeTaken();
      const wanted = [...new Set(doorIds ?? before!.doors.map((d) => d.id))];
      if ((await tx.door.count({ where: { id: { in: wanted }, branchId } })) !== wanted.length) throw invalid('Choose doors at the same branch as the zone.', { doorIds: 'Choose doors at this branch.' });
      const doors = wanted.map((d) => ({ id: d }));
      const row = before ? await tx.accessZone.update({ where: { id: before.id }, data: { ...data, doors: { set: doors } }, include: ZONE }) : await tx.accessZone.create({ data: { ...(data as CreateZoneDto), organisationId: this.organisationId, doors: { connect: doors } } as never, include: ZONE });
      const changes = this.audit.diff(before ? describeZone(before) : {}, describeZone(row));
      if (changes.length) {
        await this.audit.record(tx, { action: before ? 'zone.updated' : 'zone.created', targetType: 'zone', targetId: row.id, targetLabel: row.name, summary: `${before ? 'Edited' : 'Added'} the zone ${row.name}`, changes });
        await this.refresh(tx);
      }
      return row;
    });
  }

  async archiveZone(id: string, archived: boolean) {
    await this.prisma.$transaction(async (tx) => {
      const z = await this.zone(tx, id);
      if (archived && z._count.rules) throw conflict(`${z._count.rules} access rules use this zone. End them first.`);
      await tx.accessZone.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' } });
      await this.audit.record(tx, { action: archived ? 'zone.archived' : 'zone.restored', targetType: 'zone', targetId: id, targetLabel: z.name, summary: `${archived ? 'Archived' : 'Restored'} the zone ${z.name}` });
      await this.refresh(tx);
    });
  }

  private async zone(tx: Db, id: string): Promise<Zone> {
    const row = await tx.accessZone.findFirst({ where: { id, organisationId: this.organisationId }, include: ZONE });
    if (!row) throw notFound('zone');
    return row;
  }

  // Hours
  hours(q: StructureQueryDto) {
    const where: Prisma.AccessHoursWhereInput = { organisationId: this.organisationId, status: q.status ?? undefined, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) };
    return paginate(q, (p) => this.prisma.accessHours.findMany({ where, include: HOURS, orderBy: orderBy<Prisma.AccessHoursOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }) }, 'name:asc'), ...p }), () => this.prisma.accessHours.count({ where }));
  }

  saveHours(id: string | null, dto: UpdateHoursDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await this.oneHours(tx, id) : null;
      if (before?.status === 'ARCHIVED') throw conflict('Restore these hours before editing them.');
      if (dto.windows?.some((w) => w.from === w.to)) throw invalid('A time can’t start and end at the same moment.', { windows: 'Choose different start and end times.' });
      if (dto.code && (await tx.accessHours.count({ where: { organisationId: this.organisationId, code: dto.code, id: { not: id ?? undefined } } }))) throw codeTaken();
      const windows = dto.windows?.map((w) => ({ days: [...w.days].sort(), from: w.from, to: w.to }));
      const row = before ? await tx.accessHours.update({ where: { id: before.id }, data: { name: dto.name, code: dto.code, windows }, include: HOURS }) : await tx.accessHours.create({ data: { ...(dto as CreateHoursDto), windows: windows!, organisationId: this.organisationId }, include: HOURS });
      const changes = this.audit.diff(before ? describeHours(before) : {}, describeHours(row));
      if (changes.length) {
        await this.audit.record(tx, { action: before ? 'hours.updated' : 'hours.created', targetType: 'hours', targetId: row.id, targetLabel: row.name, summary: `${before ? 'Edited' : 'Added'} the door hours ${row.name}`, changes });
        await this.refresh(tx);
      }
      return row;
    });
  }

  async archiveHours(id: string, archived: boolean) {
    await this.prisma.$transaction(async (tx) => {
      const h = await this.oneHours(tx, id);
      if (archived && h._count.rules) throw conflict(`${h._count.rules} access rules use these hours. Change them first.`);
      await tx.accessHours.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' } });
      await this.audit.record(tx, { action: archived ? 'hours.archived' : 'hours.restored', targetType: 'hours', targetId: id, targetLabel: h.name, summary: `${archived ? 'Archived' : 'Restored'} the door hours ${h.name}` });
    });
  }

  private async oneHours(tx: Db, id: string): Promise<Hours> {
    const row = await tx.accessHours.findFirst({ where: { id, organisationId: this.organisationId }, include: HOURS });
    if (!row) throw notFound('hours');
    return row;
  }

  // Rules
  async rules(q: RuleQueryDto) {
    const now = new Date();
    const current: Prisma.AccessRuleWhereInput = { endedAt: null, OR: [{ validUntil: null }, { validUntil: { gt: now } }] };
    const person = q.employeeId ? await this.prisma.employee.findFirst({ where: { id: q.employeeId, organisationId: this.organisationId }, select: { id: true, departmentId: true, branchId: true } }) : null;
    if (q.employeeId && !person) throw notFound('employee');
    const s = q.search;
    const where: Prisma.AccessRuleWhereInput = {
      organisationId: this.organisationId,
      AND: [
        q.state === 'CURRENT' ? current : q.state === 'ENDED' ? { NOT: current } : {},
        person ? { OR: [{ employeeId: person.id }, { departmentId: person.departmentId, OR: [{ door: { branchId: person.branchId } }, { zone: { branchId: person.branchId } }] }] } : {},
        q.doorId ? { OR: [{ doorId: q.doorId }, { zone: { doors: { some: { id: q.doorId } } } }] } : {},
        s ? { OR: [{ employee: { OR: [{ firstName: contains(s) }, { lastName: contains(s) }, { staffNumber: contains(s) }] } }, { department: { name: contains(s) } }, { door: { name: contains(s) } }, { zone: { name: contains(s) } }] } : {},
      ],
    };
    return paginate(q, (p) => this.prisma.accessRule.findMany({ where, include: RULE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.accessRule.count({ where }));
  }

  createRule(dto: CreateRuleDto) {
    if (!dto.employeeId === !dto.departmentId) throw invalid('Choose a person or a department.', { employeeId: 'Choose a person or a department.' });
    if (!dto.doorId === !dto.zoneId) throw invalid('Choose a door or a zone.', { doorId: 'Choose a door or a zone.' });
    const validFrom = dto.validFrom ? new Date(dto.validFrom) : null;
    const validUntil = dto.validUntil ? new Date(dto.validUntil) : null;
    if (validUntil && validUntil <= (validFrom ?? new Date())) throw invalid('The end must be later than the start, and still to come.', { validUntil: 'Choose a later time.' });
    const active = { organisationId: this.organisationId, status: 'ACTIVE' as const };
    return this.prisma.$transaction(async (tx) => {
      const place = dto.doorId ? await tx.door.findFirst({ where: { id: dto.doorId, ...active }, include: { branch: REF } }) : await tx.accessZone.findFirst({ where: { id: dto.zoneId!, ...active }, include: { branch: REF } });
      if (!place) throw dto.doorId ? chooseFromList('doorId', 'door') : chooseFromList('zoneId', 'zone');
      if (dto.employeeId) {
        const e = await tx.employee.findFirst({ where: { id: dto.employeeId, organisationId: this.organisationId, status: { not: 'LEFT' } }, include: { branch: REF } });
        if (!e) throw chooseFromList('employeeId', 'person');
        // An office only holds its own staff's cards, so a rule for anyone else would look right and never work.
        if (e.branchId !== place.branchId) throw invalid(`${e.firstName} ${e.lastName} is based at ${e.branch.name}, but this is at ${place.branch.name}. Doors only open for people based at the same branch.`, { employeeId: `Based at ${e.branch.name}.` });
      } else if (!(await tx.department.count({ where: { id: dto.departmentId!, ...active } }))) throw chooseFromList('departmentId', 'department');
      if (dto.hoursId && !(await tx.accessHours.count({ where: { id: dto.hoursId, ...active } }))) throw chooseFromList('hoursId', 'set of hours');
      const row = await tx.accessRule.create({ data: { employeeId: dto.employeeId, departmentId: dto.departmentId, doorId: dto.doorId, zoneId: dto.zoneId, hoursId: dto.hoursId, note: dto.note, validFrom, validUntil, organisationId: this.organisationId, createdBy: RequestContext.actor().name }, include: RULE });
      await this.audit.record(tx, { action: 'access.given', targetType: 'access', targetId: row.id, targetLabel: whoOf(row), summary: `Let ${whoOf(row)} use ${whereOf(row)}`, changes: this.audit.diff({}, { Hours: row.hours?.name ?? 'Any time', From: validFrom?.toISOString(), Until: validUntil?.toISOString(), Note: row.note }) });
      await this.refresh(tx);
      return row;
    });
  }

  async endRule(id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.accessRule.findFirst({ where: { id, organisationId: this.organisationId }, include: RULE });
      if (!row) throw notFound('access rule');
      if (row.endedAt) return;
      await tx.accessRule.update({ where: { id }, data: { endedAt: new Date(), endedBy: RequestContext.actor().name, endReason: reason } });
      await this.audit.record(tx, { action: 'access.ended', targetType: 'access', targetId: id, targetLabel: whoOf(row), summary: `Stopped ${whoOf(row)} using ${whereOf(row)}`, changes: this.audit.diff({}, { Reason: reason }) });
      await this.refresh(tx);
    });
  }
}
