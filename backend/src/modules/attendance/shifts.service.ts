import { Injectable } from '@nestjs/common';
import { DEFAULT_ATTENDANCE_RULES } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { codeTaken } from '../organisation/structure';
import type { CreateShiftDto, RulesDto, ShiftQueryDto, UpdateShiftDto } from './attendance.dto';

const INCLUDE = { _count: { select: { employees: { where: { status: { not: 'LEFT' } } } } } } satisfies Prisma.ShiftInclude;
type Row = Prisma.ShiftGetPayload<{ include: typeof INCLUDE }>;
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const describe = (s: Row) => ({ Name: s.name, Code: s.code, Hours: `${s.start} to ${s.end}`, 'Break minutes': s.breakMinutes, Days: s.days.map((d) => DAYS[d]).join(', '), 'Late after': s.lateAfterMinutes, 'Early before': s.earlyBeforeMinutes, 'Overtime after': s.overtimeAfterMinutes });

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  list(q: ShiftQueryDto) {
    const where: Prisma.ShiftWhereInput = { organisationId: RequestContext.actor().organisationId, status: q.status ?? undefined, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) };
    return paginate(q, (p) => this.prisma.shift.findMany({ where, include: INCLUDE, orderBy: orderBy<Prisma.ShiftOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), start: (d) => ({ start: d }) }, 'name:asc'), ...p }), () => this.prisma.shift.count({ where }));
  }

  create(dto: CreateShiftDto) {
    return this.save(async (tx, organisationId) => {
      await this.check(tx, dto);
      const row = await tx.shift.create({ data: { ...dto, days: [...dto.days].sort(), organisationId }, include: INCLUDE });
      return { row, action: 'shift.created', summary: `Added the shift ${row.name}`, before: {} };
    });
  }

  update(id: string, dto: UpdateShiftDto) {
    return this.save(async (tx) => {
      const before = await this.get(tx, id);
      if (before.status === 'ARCHIVED') throw conflict('Restore this shift before editing it.');
      await this.check(tx, { ...before, ...dto }, id);
      const row = await tx.shift.update({ where: { id }, data: { ...dto, days: dto.days && [...dto.days].sort() }, include: INCLUDE });
      return { row, action: 'shift.updated', summary: `Edited the shift ${row.name}`, before: describe(before) };
    });
  }

  setArchived(id: string, archived: boolean) {
    return this.save(async (tx) => {
      const before = await this.get(tx, id);
      if (archived && before._count.employees) throw conflict(`${before._count.employees} people work this shift. Move them to another one first.`);
      const row = await tx.shift.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' }, include: INCLUDE });
      return { row, action: archived ? 'shift.archived' : 'shift.restored', summary: `${archived ? 'Archived' : 'Restored'} the shift ${row.name}`, before: null };
    });
  }

  async rules() {
    const branches = await this.prisma.branch.findMany({ where: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' }, select: { id: true, name: true, attendanceRule: true }, orderBy: { name: 'asc' } });
    return branches.map((b) => ({ branchId: b.id, branch: b.name, repeatTapSeconds: b.attendanceRule?.repeatTapSeconds ?? DEFAULT_ATTENDANCE_RULES.repeatTapSeconds, forgottenAfterHours: b.attendanceRule?.forgottenAfterHours ?? DEFAULT_ATTENDANCE_RULES.forgottenAfterHours }));
  }

  async setRules(branchId: string, dto: RulesDto) {
    const { organisationId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({ where: { id: branchId, organisationId }, include: { attendanceRule: true } });
      if (!branch) throw notFound('branch');
      const before = branch.attendanceRule ?? DEFAULT_ATTENDANCE_RULES;
      await tx.attendanceRule.upsert({ where: { branchId }, create: { branchId, ...dto }, update: dto });
      const flat = (r: RulesDto) => ({ 'Ignore a second tap for (seconds)': r.repeatTapSeconds, 'Forgotten check-out after (hours)': r.forgottenAfterHours });
      const changes = this.audit.diff(flat(before), flat(dto));
      if (!changes.length) return;
      await this.audit.record(tx, { action: 'attendance.rules_changed', targetType: 'branch', targetId: branchId, targetLabel: branch.name, summary: `Changed the attendance rules for ${branch.name}`, changes });
      await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'office', ids: [branchId] });
    });
  }

  private save(work: (tx: Db, organisationId: string) => Promise<{ row: Row; action: string; summary: string; before: Record<string, string | number> | null }>) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const { row, action, summary, before } = await work(tx, organisationId);
      const changes = before ? this.audit.diff(before, describe(row)) : undefined;
      if (!before || changes?.length) {
        await this.audit.record(tx, { action, targetType: 'shift', targetId: row.id, targetLabel: row.name, summary, changes });
        await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'shift', ids: [row.id] });
      }
      return row;
    });
  }

  private async get(tx: Db, id: string): Promise<Row> {
    const row = await tx.shift.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('shift');
    return row;
  }

  private async check(tx: Db, s: Pick<CreateShiftDto, 'code' | 'start' | 'end'>, id?: string) {
    if (s.start === s.end) throw invalid('A shift can’t start and end at the same time.', { end: 'Choose a different time.' });
    if (await tx.shift.count({ where: { organisationId: RequestContext.actor().organisationId, code: s.code, id: { not: id } } })) throw codeTaken();
  }
}
