import { Injectable, type OnModuleInit } from '@nestjs/common';
import { addDays, localDay } from '@kore/contracts';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { LeaveType, Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';
import type { AdjustDto, AwayQueryDto, CancelLeaveDto, LeaveDatesDto, LeaveDecisionDto, LeaveQueryDto, LeaveRequestDto } from './leave.dto';
import { balance, type Used, workingDays, yearOf } from './leave-rules';

const PERSON = { id: true, firstName: true, lastName: true, staffNumber: true, userId: true, branchId: true, status: true, startDate: true, endDate: true, shift: { select: { days: true } }, branch: { select: { id: true, name: true } }, department: { select: { id: true, name: true, headUserId: true } }, manager: { select: { userId: true } } } satisfies Prisma.EmployeeSelect;
type Person = Prisma.EmployeeGetPayload<{ select: typeof PERSON }>;
const REQUEST = { type: { select: { id: true, name: true, paid: true } }, employee: { select: PERSON }, days: { orderBy: { day: 'asc' } } } satisfies Prisma.LeaveRequestInclude;
type Row = Prisma.LeaveRequestGetPayload<{ include: typeof REQUEST }>;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const sum = (days: { amount: unknown }[]) => days.reduce((n, d) => n + Number(d.amount), 0);
const LONGEST = 366;
const LATE_ENTRY_DAYS = 60;

/** A manager always sees and answers their own team's requests, whatever their role allows elsewhere. */
const teamOf = (actor: Actor): Prisma.EmployeeWhereInput => ({ organisationId: actor.organisationId, manager: { userId: actor.userId } });
const seenBy = (actor: Actor): Prisma.EmployeeWhereInput => ({ OR: [employeesWithin(actor, 'leave.view'), teamOf(actor)] });
const decidedBy = (actor: Actor): Prisma.EmployeeWhereInput => ({ AND: [{ OR: [...(actor.permissions.has('leave.approve') ? [employeesWithin(actor, 'leave.approve')] : []), teamOf(actor)] }, { OR: [{ userId: null }, { userId: { not: actor.userId } }] }] });

@Injectable()
export class LeaveService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.events.on('employee.status_changed', 'leave.end-for-leaver', async (p, e, tx) => {
      if (p.to !== 'LEFT') return;
      const who = await tx.employee.findUniqueOrThrow({ where: { id: p.employeeId } });
      const last = who.endDate ?? new Date();
      const open = await tx.leaveRequest.findMany({ where: { employeeId: who.id, status: { in: ['PENDING', 'APPROVED'] }, to: { gt: last } } });
      for (const r of open) {
        await tx.leaveDay.deleteMany({ where: { requestId: r.id, day: { gt: last } } });
        // Leave already under way keeps the days up to the last one at work.
        const kept = r.status === 'APPROVED' && r.from <= last;
        await tx.leaveRequest.update({ where: { id: r.id }, data: kept ? { to: last } : { status: 'CANCELLED', decisionNote: 'Left the company' } });
        if (!kept) await tx.leaveDay.deleteMany({ where: { requestId: r.id } });
      }
      if (open.length) await this.audit.record(tx, { organisationId: e.organisationId, actor: { id: null, name: 'Korè Enterprise' }, action: 'leave.ended', targetType: 'employee', targetId: who.id, targetLabel: nameOf(who), summary: `Took back ${nameOf(who)}’s leave after their last day` });
    });
  }

  async list(q: LeaveQueryDto) {
    const actor = RequestContext.actor();
    const where = this.filter(actor, q);
    const page = await paginate(q, (p) => this.prisma.leaveRequest.findMany({ where, include: REQUEST, orderBy: q.status === 'PENDING' || q.mine ? [{ from: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.leaveRequest.count({ where }));
    const able = new Set((await this.prisma.leaveRequest.findMany({ where: { id: { in: page.data.map((r) => r.id) }, ...this.waitingFor(actor) }, select: { id: true } })).map((r) => r.id));
    const today = await this.today();
    return { ...page, data: page.data.map((r) => ({ ...this.view(r), canDecide: able.has(r.id), canCancel: this.mayCancel(actor, r, today) })) };
  }

  /** Waiting requests this person is able to answer. */
  private waitingFor = (actor: Actor): Prisma.LeaveRequestWhereInput => ({ status: 'PENDING', OR: [{ requestedById: null }, { requestedById: { not: actor.userId } }], employee: decidedBy(actor) });

  private filter(actor: Actor, q: LeaveQueryDto): Prisma.LeaveRequestWhereInput {
    return {
      AND: [
        { employee: seenBy(actor) },
        q.mine ? this.waitingFor(actor) : {},
        { status: q.status ?? undefined, typeId: q.typeId ?? undefined, employeeId: q.employeeId ?? undefined, employee: { branchId: q.branchId ?? undefined }, to: q.from ? { gte: new Date(q.from) } : undefined, from: q.to ? { lte: new Date(q.to) } : undefined },
        q.search ? { AND: q.search.split(/\s+/).map((w) => ({ employee: { OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] } })) } : {},
      ],
    };
  }

  async export(q: LeaveQueryDto) {
    const actor = RequestContext.actor();
    const rows = await this.prisma.leaveRequest.findMany({ where: { AND: [this.filter(actor, q), { employee: employeesWithin(actor, 'leave.export') }] }, include: REQUEST, orderBy: [{ from: 'asc' }, { id: 'asc' }], take: 10_000 });
    await this.audit.record(this.prisma, { action: 'leave.exported', targetType: 'leave', summary: `Downloaded ${rows.length} leave requests` });
    return toCsv(rows.map((r) => this.view(r)), [
      { header: 'Staff number', value: (r) => r.employee.staffNumber }, { header: 'Name', value: (r) => r.employee.name }, { header: 'Department', value: (r) => r.employee.department.name }, { header: 'Leave', value: (r) => r.type.name }, { header: 'From', value: (r) => r.from }, { header: 'To', value: (r) => r.to }, { header: 'Working days', value: (r) => r.days }, { header: 'Paid', value: (r) => (r.type.paid ? 'Yes' : 'No') }, { header: 'Status', value: (r) => r.status.toLowerCase() }, { header: 'Decided by', value: (r) => r.decidedBy ?? '' },
    ]);
  }

  async people(search: string | null | undefined) {
    const words = search?.split(/\s+/).filter(Boolean) ?? [];
    const rows = await this.prisma.employee.findMany({ where: { AND: [employeesWithin(RequestContext.actor(), 'leave.request'), { status: { not: 'LEFT' } }, ...words.map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] }))] }, select: { id: true, firstName: true, lastName: true, staffNumber: true }, orderBy: { firstName: 'asc' }, take: 30 });
    return rows.map((r) => ({ id: r.id, name: nameOf(r), detail: r.staffNumber }));
  }

  /** What a request would cost, before anyone sends it. */
  async check(dto: LeaveDatesDto) {
    const p = await this.person(this.prisma, dto.employeeId);
    const w = await this.work(this.prisma, p, dto);
    return { days: w.total, holidays: w.holidays, balances: w.balances, problem: w.problem };
  }

  create(dto: LeaveRequestDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      // One request at a time for each person, so two sent together can't spend the same days.
      await tx.$queryRaw`SELECT 1 FROM employees WHERE id = ${dto.employeeId}::uuid FOR UPDATE`;
      const p = await this.person(tx, dto.employeeId);
      const w = await this.work(tx, p, dto);
      if (w.problem) throw invalid(w.problem.message, { [w.problem.field]: w.problem.message });
      const row = await tx.leaveRequest.create({ data: { employeeId: p.id, typeId: w.type.id, from: new Date(dto.from), to: new Date(dto.to), halfDay: !!dto.halfDay, reason: dto.reason, requestedById: actor.userId, requestedBy: actor.name, days: { create: w.days.map((d) => ({ day: new Date(d), amount: dto.halfDay ? 0.5 : 1 })) } }, include: REQUEST });
      const when = dto.from === dto.to ? dto.from : `${dto.from} to ${dto.to}`;
      await this.audit.record(tx, { action: 'leave.asked', targetType: 'employee', targetId: p.id, targetLabel: nameOf(p), summary: `Asked for ${w.type.name.toLowerCase()} for ${nameOf(p)}, ${when}` });
      await this.notifications.notify(tx, await this.approvers(tx, p, actor.userId), { category: 'approvals', title: `${nameOf(p)} asked for ${w.type.name.toLowerCase()}`, body: `${when}, ${w.total} working ${w.total === 1 ? 'day' : 'days'}`, link: '/leave?mine=true', dedupeKey: row.id });
      return this.view(row);
    });
  }

  async decide(id: string, dto: LeaveDecisionDto) {
    const actor = RequestContext.actor();
    if (dto.decision === 'REJECTED' && !dto.note) throw invalid('Say why, so they know what to change.', { note: 'This is required.' });
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.leaveRequest.findFirst({ where: { id, employee: { OR: [seenBy(actor), decidedBy(actor)] } }, include: REQUEST });
      if (!r) throw notFound('request');
      if (r.status !== 'PENDING') throw conflict('This was already decided.');
      if (!(await tx.leaveRequest.count({ where: { id, ...this.waitingFor(actor) } }))) throw forbidden('Someone else has to answer this one.');
      const { count } = await tx.leaveRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: dto.decision, decidedBy: actor.name, decidedAt: new Date(), decisionNote: dto.note } });
      if (!count) throw conflict('This was already decided.');
      const yes = dto.decision === 'APPROVED';
      await this.audit.record(tx, { action: yes ? 'leave.approved' : 'leave.rejected', targetType: 'employee', targetId: r.employeeId, targetLabel: nameOf(r.employee), summary: `${yes ? 'Approved' : 'Turned down'} ${nameOf(r.employee)}’s ${r.type.name.toLowerCase()}, ${iso(r.from)} to ${iso(r.to)}`, changes: this.audit.diff({}, { Note: dto.note }) });
      await this.tell(tx, r, actor.userId, `${r.type.name} ${yes ? 'approved' : 'turned down'}`, dto.note ?? `${iso(r.from)} to ${iso(r.to)}`, `${id}:decided`);
      if (yes) await this.changed(tx, r.employeeId);
    });
  }

  async cancel(id: string, dto: CancelLeaveDto) {
    const actor = RequestContext.actor();
    const today = await this.today();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.leaveRequest.findFirst({ where: { id, employee: seenBy(actor) }, include: REQUEST });
      if (!r) throw notFound('request');
      if (r.status !== 'PENDING' && r.status !== 'APPROVED') throw conflict('This request is already closed.');
      if (!this.mayCancel(actor, r, today)) throw forbidden(r.employee.userId === actor.userId ? 'This leave has started. Ask HR to change it.' : 'You can’t cancel this request.');
      const { count } = await tx.leaveRequest.updateMany({ where: { id, status: r.status }, data: { status: 'CANCELLED', decidedBy: actor.name, decidedAt: new Date(), decisionNote: dto.reason } });
      if (!count) throw conflict('Someone changed this request just now. Look again.');
      await this.audit.record(tx, { action: 'leave.cancelled', targetType: 'employee', targetId: r.employeeId, targetLabel: nameOf(r.employee), summary: `Cancelled ${nameOf(r.employee)}’s ${r.type.name.toLowerCase()}, ${iso(r.from)} to ${iso(r.to)}`, changes: this.audit.diff({}, { Reason: dto.reason }) });
      await this.tell(tx, r, actor.userId, `${r.type.name} cancelled`, dto.reason ?? `${iso(r.from)} to ${iso(r.to)}`, `${id}:cancelled`);
      if (r.employee.userId === actor.userId && r.status === 'APPROVED') await this.notifications.notify(tx, await this.approvers(tx, r.employee, actor.userId), { category: 'people', title: `${nameOf(r.employee)} cancelled their leave`, body: `${iso(r.from)} to ${iso(r.to)}`, link: '/leave', dedupeKey: `${id}:withdrawn` });
      if (r.status === 'APPROVED') await this.changed(tx, r.employeeId);
    });
  }

  /** Someone's own request, until the leave starts. HR at any time, because plans go wrong. */
  private mayCancel(actor: Actor, r: Row, today: string) {
    if (r.status !== 'PENDING' && r.status !== 'APPROVED') return false;
    if (actor.permissions.get('leave.approve') === 'ALL' && r.employee.userId !== actor.userId) return true;
    const own = r.employee.userId === actor.userId || r.requestedById === actor.userId;
    return own && (r.status === 'PENDING' || iso(r.from) > today);
  }

  async balances(employeeId: string, year?: number | null) {
    const actor = RequestContext.actor();
    const p = await this.prisma.employee.findFirst({ where: { AND: [{ id: employeeId }, seenBy(actor)] }, select: PERSON });
    if (!p) throw notFound('employee');
    const today = await this.today();
    const y = year ?? yearOf(today);
    const types = await this.prisma.leaveType.findMany({ where: { organisationId: actor.organisationId, status: 'ACTIVE' }, orderBy: { name: 'asc' } });
    const used = await this.used(this.prisma, p.id);
    const changes = await this.prisma.leaveAdjustment.findMany({ where: { employeeId: p.id, year: y }, include: { type: { select: { name: true } } }, orderBy: { createdAt: 'desc' } });
    return {
      year: y,
      types: types.map((t) => {
        const u = used(t.id);
        return { id: t.id, name: t.name, paid: t.paid, balance: this.balance(t, u, y, p), used: u.approved.get(y) ?? 0, pending: u.pending.get(y) ?? 0 };
      }),
      changes: changes.map((c) => ({ id: c.id, type: c.type.name, days: Number(c.days), reason: c.reason, byName: c.byName, createdAt: c.createdAt })),
    };
  }

  async adjust(employeeId: string, dto: AdjustDto) {
    const actor = RequestContext.actor();
    if (!dto.days || dto.days * 2 !== Math.round(dto.days * 2)) throw invalid('Enter whole or half days.', { days: 'Enter whole or half days, such as 2 or -0.5.' });
    await this.prisma.$transaction(async (tx) => {
      const p = await tx.employee.findFirst({ where: { id: employeeId, organisationId: actor.organisationId } });
      if (!p) throw notFound('employee');
      if (p.userId === actor.userId) throw forbidden('Someone else has to change your balance.');
      const type = await tx.leaveType.findFirst({ where: { id: dto.typeId, organisationId: actor.organisationId, status: 'ACTIVE', daysPerYear: { not: null } } });
      if (!type) throw chooseFromList('typeId', 'leave type with a yearly limit');
      await tx.leaveAdjustment.create({ data: { ...dto, employeeId, byName: actor.name } });
      await this.audit.record(tx, { action: 'leave.balance_changed', targetType: 'employee', targetId: p.id, targetLabel: nameOf(p), summary: `${dto.days > 0 ? 'Added' : 'Took away'} ${Math.abs(dto.days)} days of ${type.name.toLowerCase()} for ${nameOf(p)} in ${dto.year}`, changes: this.audit.diff({}, { Reason: dto.reason }) });
    });
  }

  /** Who is away between two dates, for planning. The kind of leave stays out of it. */
  async away(q: AwayQueryDto) {
    if (q.to < q.from || addDays(q.from, 62) < q.to) throw invalid('Choose two months or less.', { to: 'Choose an earlier date.' });
    const rows = await this.prisma.leaveRequest.findMany({ where: { status: { in: ['APPROVED', 'PENDING'] }, from: { lte: new Date(q.to) }, to: { gte: new Date(q.from) }, employee: { AND: [seenBy(RequestContext.actor()), { branchId: q.branchId ?? undefined }] } }, include: REQUEST, orderBy: [{ from: 'asc' }, { id: 'asc' }], take: 500 });
    return rows.map((r) => ({ id: r.id, employee: this.view(r).employee, from: iso(r.from), to: iso(r.to), halfDay: r.halfDay, waiting: r.status === 'PENDING' }));
  }

  // ---- Shared parts

  private async person(tx: Db, id: string) {
    const p = await tx.employee.findFirst({ where: { AND: [{ id }, employeesWithin(RequestContext.actor(), 'leave.request')] }, select: PERSON });
    if (!p) throw notFound('employee');
    return p;
  }

  private balance(t: LeaveType, u: Used, year: number, p: Person) {
    return balance({ daysPerYear: t.daysPerYear === null ? null : Number(t.daysPerYear), carryOverDays: Number(t.carryOverDays), firstYear: t.createdAt.getUTCFullYear() }, u, year, iso(p.startDate), p.endDate && iso(p.endDate));
  }

  private async used(tx: Db, employeeId: string): Promise<(typeId: string) => Used> {
    const [days, changes] = await Promise.all([
      tx.leaveDay.findMany({ where: { request: { employeeId, status: { in: ['APPROVED', 'PENDING'] } } }, select: { day: true, amount: true, request: { select: { typeId: true, status: true } } } }),
      tx.leaveAdjustment.findMany({ where: { employeeId } }),
    ]);
    return (typeId) => {
      const u = { approved: new Map<number, number>(), pending: new Map<number, number>(), adjusted: new Map<number, number>() };
      const add = (m: Map<number, number>, year: number, n: unknown) => m.set(year, (m.get(year) ?? 0) + Number(n));
      for (const d of days) if (d.request.typeId === typeId) add(d.request.status === 'APPROVED' ? u.approved : u.pending, d.day.getUTCFullYear(), d.amount);
      for (const c of changes) if (c.typeId === typeId) add(u.adjusted, c.year, c.days);
      return u;
    };
  }

  /** Counts the days and finds the first reason a request can't be made. */
  private async work(tx: Db, p: Person, dto: LeaveDatesDto) {
    const actor = RequestContext.actor();
    const type = await tx.leaveType.findFirst({ where: { id: dto.typeId, organisationId: actor.organisationId, status: 'ACTIVE' } });
    if (!type) throw chooseFromList('typeId', 'kind of leave');
    if (dto.to < dto.from) throw invalid('The last day is before the first.', { to: 'Choose a later date.' });
    if (addDays(dto.from, LONGEST) < dto.to) throw invalid('Ask for a year or less at a time.', { to: 'Choose an earlier date.' });
    if (dto.halfDay && dto.from !== dto.to) throw invalid('Half a day has to be on one date.', { halfDay: 'Choose the same first and last day.' });
    const holidays = await tx.publicHoliday.findMany({ where: { organisationId: actor.organisationId, day: { gte: new Date(dto.from), lte: new Date(dto.to) }, OR: [{ branchId: null }, { branchId: p.branchId }] }, orderBy: { day: 'asc' } });
    const days = workingDays(dto.from, dto.to, p.shift?.days ?? null, new Set(holidays.map((h) => iso(h.day))));
    const each = dto.halfDay ? 0.5 : 1;
    const used = (await this.used(tx, p.id))(type.id);
    const balances = [...Map.groupBy(days, yearOf)].flatMap(([year, list]) => {
      const b = this.balance(type, used, year, p);
      return b ? [{ year, days: list.length * each, before: b.left, after: b.left - list.length * each }] : [];
    });
    const today = await this.today(tx);
    // HR can record leave late or at short notice, since they have already talked to the person.
    const hr = actor.permissions.get('leave.request') === 'ALL' && p.userId !== actor.userId;
    const clash = await tx.leaveRequest.findFirst({ where: { employeeId: p.id, status: { in: ['PENDING', 'APPROVED'] }, from: { lte: new Date(dto.to) }, to: { gte: new Date(dto.from) } } });
    const short = balances.find((b) => b.after < 0);
    const problem = ((): { field: string; message: string } | null => {
      if (p.status === 'LEFT' || (p.endDate && dto.to > iso(p.endDate))) return { field: 'to', message: 'That is after their last day at work.' };
      if (dto.from < iso(p.startDate)) return { field: 'from', message: 'That is before their first day at work.' };
      if (!days.length) return { field: 'from', message: 'These are already days off.' };
      if (clash) return { field: 'from', message: `There is already leave from ${iso(clash.from)} to ${iso(clash.to)}.` };
      if (!hr && dto.from < addDays(today, -LATE_ENTRY_DAYS)) return { field: 'from', message: 'That is too long ago. Ask HR to record it.' };
      if (!hr && type.noticeDays && dto.from < addDays(today, type.noticeDays)) return { field: 'from', message: `${type.name} needs ${type.noticeDays} days’ notice. Ask HR if it can’t wait.` };
      if (short) return { field: 'to', message: short.before > 0 ? `Only ${short.before} ${short.before === 1 ? 'day' : 'days'} left in ${short.year}.` : `No days left in ${short.year}.` };
      return null;
    })();
    return { type, days, total: days.length * each, holidays: holidays.map((h) => ({ day: iso(h.day), name: h.name })), balances, problem };
  }

  /** The person's manager, or else the head of their department, or else everyone who approves leave for the whole company. */
  private async approvers(tx: Db, p: Person, except: string) {
    const near = [p.manager?.userId, p.department.headUserId].filter((v): v is string => !!v && v !== except && v !== p.userId);
    for (const id of near) if (await tx.user.count({ where: { id, status: 'ACTIVE' } })) return [id];
    const all = await tx.user.findMany({ where: { status: 'ACTIVE', id: { notIn: [except, ...(p.userId ? [p.userId] : [])] }, roles: { some: { role: { permissions: { some: { permissionKey: 'leave.approve', scope: 'ALL' } } } } } }, select: { id: true } });
    return all.map((u) => u.id);
  }

  private async tell(tx: Db, r: Row, by: string, title: string, body: string, dedupeKey: string) {
    const people = [r.employee.userId, r.requestedById].filter((v): v is string => !!v && v !== by);
    await this.notifications.notify(tx, people, { category: 'approvals', title, body, link: `/leave?search=${encodeURIComponent(r.employee.staffNumber)}`, dedupeKey });
  }

  private changed = (tx: Db, employeeId: string) => this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'employee', ids: [employeeId] });

  private async today(db: Db = this.prisma) {
    return localDay(new Date(), (await db.organisation.findUniqueOrThrow({ where: { id: RequestContext.actor().organisationId }, select: { timezone: true } })).timezone);
  }

  private view(r: Row) {
    const { employee: p, days, type, from, to, ...rest } = r;
    return { ...rest, type, from: iso(from), to: iso(to), days: sum(days), employee: { id: p.id, name: nameOf(p), staffNumber: p.staffNumber, branch: p.branch, department: { id: p.department.id, name: p.department.name } } };
  }
}
