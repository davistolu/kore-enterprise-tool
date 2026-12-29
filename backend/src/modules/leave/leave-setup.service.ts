import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList, codeTaken } from '../organisation/structure';
import type { CreateLeaveTypeDto, HolidayDto, LeaveTypeQueryDto, UpdateLeaveTypeDto } from './leave.dto';

type Type = Prisma.LeaveTypeGetPayload<object>;
const plain = (t: Type) => ({ ...t, daysPerYear: t.daysPerYear && Number(t.daysPerYear), carryOverDays: Number(t.carryOverDays) });
const describe = (t: Type) => ({ Name: t.name, Code: t.code, Description: t.description, 'Days a year': t.daysPerYear ? Number(t.daysPerYear) : 'No limit', 'Days carried over': Number(t.carryOverDays), Paid: t.paid ? 'Yes' : 'No', 'Days of notice': t.noticeDays });

/** Kinds of leave and public holidays. */
@Injectable()
export class LeaveSetupService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly events: EventBus) {}

  async types(q: LeaveTypeQueryDto) {
    const where: Prisma.LeaveTypeWhereInput = { organisationId: RequestContext.actor().organisationId, status: q.status ?? undefined, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) };
    const page = await paginate(q, (p) => this.prisma.leaveType.findMany({ where, orderBy: orderBy<Prisma.LeaveTypeOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }) }, 'name:asc'), ...p }), () => this.prisma.leaveType.count({ where }));
    return { ...page, data: page.data.map(plain) };
  }

  createType(dto: CreateLeaveTypeDto) {
    return this.save(async (tx, organisationId) => {
      const row = await tx.leaveType.create({ data: { ...dto, organisationId } });
      return { row, action: 'leave_type.created', summary: `Added the leave type ${row.name}`, before: {} };
    });
  }

  updateType(id: string, dto: UpdateLeaveTypeDto) {
    return this.save(async (tx, organisationId) => {
      const before = await tx.leaveType.findFirst({ where: { id, organisationId } });
      if (!before) throw notFound('leave type');
      if (before.status === 'ARCHIVED') throw conflict('Restore this leave type before editing it.');
      return { row: await tx.leaveType.update({ where: { id }, data: dto }), action: 'leave_type.updated', summary: `Edited the leave type ${before.name}`, before: describe(before) };
    });
  }

  setArchived(id: string, archived: boolean) {
    return this.save(async (tx, organisationId) => {
      const before = await tx.leaveType.findFirst({ where: { id, organisationId } });
      if (!before) throw notFound('leave type');
      const waiting = archived ? await tx.leaveRequest.count({ where: { typeId: id, status: 'PENDING' } }) : 0;
      if (waiting) throw conflict(`${waiting} ${waiting === 1 ? 'request is' : 'requests are'} still waiting for an answer. Decide those first.`);
      return { row: await tx.leaveType.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' } }), action: archived ? 'leave_type.archived' : 'leave_type.restored', summary: `${archived ? 'Archived' : 'Restored'} the leave type ${before.name}`, before: null };
    });
  }

  private async save(work: (tx: Db, organisationId: string) => Promise<{ row: Type; action: string; summary: string; before: Record<string, unknown> | null }>) {
    const { organisationId } = RequestContext.actor();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { row, action, summary, before } = await work(tx, organisationId);
        const changes = before ? this.audit.diff(before as Parameters<AuditService['diff']>[0], describe(row)) : [];
        if (!before || changes.length) await this.audit.record(tx, { action, targetType: 'leave_type', targetId: row.id, targetLabel: row.name, summary, changes });
        return plain(row);
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw codeTaken();
      throw e;
    }
  }

  async holidays(year: number) {
    const rows = await this.prisma.publicHoliday.findMany({ where: { organisationId: RequestContext.actor().organisationId, day: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, include: { branch: { select: { id: true, name: true } } }, orderBy: [{ day: 'asc' }, { name: 'asc' }] });
    return rows.map((r) => ({ id: r.id, name: r.name, branch: r.branch, day: r.day.toISOString().slice(0, 10) }));
  }

  /** Gives the day back to anyone who had booked it as leave. */
  async addHoliday(dto: HolidayDto) {
    const { organisationId } = RequestContext.actor();
    const day = new Date(dto.day);
    return this.prisma.$transaction(async (tx) => {
      // Taken in turn, so the same holiday can't be added twice at once.
      await tx.$queryRaw`SELECT 1 FROM organisations WHERE id = ${organisationId}::uuid FOR UPDATE`;
      if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId } }))) throw chooseFromList('branchId', 'branch');
      if (await tx.publicHoliday.count({ where: { organisationId, day, OR: [{ branchId: null }, ...(dto.branchId ? [{ branchId: dto.branchId }] : [])] } })) throw conflict('That day is already a holiday.', { day: 'Already a holiday.' });
      const row = await tx.publicHoliday.create({ data: { organisationId, day, name: dto.name, branchId: dto.branchId } });
      const booked = await tx.leaveDay.findMany({ where: { day, request: { status: { in: ['PENDING', 'APPROVED'] }, employee: { organisationId, branchId: dto.branchId ?? undefined } } }, select: { requestId: true, request: { select: { employeeId: true } } } });
      await tx.leaveDay.deleteMany({ where: { day, requestId: { in: booked.map((b) => b.requestId) } } });
      await this.audit.record(tx, { action: 'holiday.added', targetType: 'holiday', targetId: row.id, targetLabel: row.name, summary: `Added the public holiday ${row.name} on ${dto.day}${booked.length ? ` and gave ${booked.length} booked leave ${booked.length === 1 ? 'day' : 'days'} back` : ''}` });
      await this.tellOffices(tx, organisationId);
      return { id: row.id, givenBack: booked.length };
    });
  }

  async removeHoliday(id: string) {
    const { organisationId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.publicHoliday.findFirst({ where: { id, organisationId } });
      if (!row) throw notFound('holiday');
      await tx.publicHoliday.delete({ where: { id } });
      await this.audit.record(tx, { action: 'holiday.removed', targetType: 'holiday', targetId: id, targetLabel: row.name, summary: `Removed the public holiday ${row.name} on ${row.day.toISOString().slice(0, 10)}` });
      await this.tellOffices(tx, organisationId);
    });
  }

  private tellOffices = (tx: Db, organisationId: string) => this.events.publish(tx, 'office.refresh', organisationId, { kind: 'office', ids: null });
}
