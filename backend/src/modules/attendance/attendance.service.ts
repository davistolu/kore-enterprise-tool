import { Injectable, type OnModuleInit } from '@nestjs/common';
import { addDays, type DaySummary, DEFAULT_ATTENDANCE_RULES, localDay, summariseDay, type TimeOff } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { OfficeInbox, SyncProblem } from '../offices/office-inbox';
import type { CorrectionDto, CorrectionQueryDto, DayQueryDto, DecisionDto, RangeQueryDto } from './attendance.dto';

const PERSON = { id: true, firstName: true, lastName: true, staffNumber: true, status: true, startDate: true, endDate: true, userId: true, branchId: true, shift: true, branch: { select: { id: true, name: true, attendanceRule: true } }, department: { select: { id: true, name: true } } } satisfies Prisma.EmployeeSelect;
type Person = Prisma.EmployeeGetPayload<{ select: typeof PERSON }>;

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const hours = (minutes: number) => (minutes / 60).toFixed(2);
const MAX_DAYS = 93;

@Injectable()
export class AttendanceService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inbox: OfficeInbox,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.inbox.on('attendance.recorded', async (tx, d, { id, at, server, approved }) => {
      const e = await tx.employee.findFirst({ where: { id: d.employeeId, organisationId: server.organisationId } });
      if (!e) throw new SyncProblem('The office recorded attendance for someone the cloud doesn’t know.');
      if (e.status === 'LEFT' && e.endDate && toDate(d.workDay) > e.endDate && !approved) throw new SyncProblem(`${fullName(e)} was recorded at work after they left.`);
      await tx.attendanceEntry.create({ data: { id, employeeId: e.id, branchId: server.branchId, serverId: server.id, cardId: d.cardId, punch: d.punch, at, workDay: toDate(d.workDay), method: d.method, device: d.device, byName: d.by?.name, note: d.note, simulated: d.simulated } });
    });
  }

  /** Everyone for one day, with what the rules make of it. */
  async day(q: DayQueryDto) {
    const zone = await this.zone();
    const where: Prisma.EmployeeWhereInput = {
      AND: [
        employeesWithin(RequestContext.actor(), 'attendance.view'),
        { branchId: q.branchId ?? undefined, departmentId: q.departmentId ?? undefined, startDate: { lte: toDate(q.day) }, OR: [{ endDate: null }, { endDate: { gte: toDate(q.day) } }] },
        q.search ? { AND: q.search.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] })) } : {},
      ],
    };
    const page = await paginate(q, (p) => this.prisma.employee.findMany({ where, select: PERSON, orderBy: [{ firstName: 'asc' }, { id: 'asc' }], ...p }), () => this.prisma.employee.count({ where }));
    const sums = await this.summaries(page.data, q.day, q.day, zone);
    return { ...page, data: page.data.map((p) => ({ employee: this.person(p), shift: p.shift && { name: p.shift.name, start: p.shift.start, end: p.shift.end }, ...sums.get(p.id)![0] })) };
  }

  /** Totals for the top of the page, across everyone the person may see. */
  async totals(q: { day: string; branchId?: string | null }) {
    const zone = await this.zone();
    const people = await this.prisma.employee.findMany({ where: { AND: [employeesWithin(RequestContext.actor(), 'attendance.view'), { branchId: q.branchId ?? undefined, startDate: { lte: toDate(q.day) }, OR: [{ endDate: null }, { endDate: { gte: toDate(q.day) } }] }] }, select: PERSON });
    const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, DAY_OFF: 0, WORKING: 0, NOT_CHECKED_OUT: 0, EXPECTED: 0, ON_LEAVE: 0, HOLIDAY: 0 };
    for (const [d] of (await this.summaries(people, q.day, q.day, zone)).values()) counts[d.status]++;
    return { people: people.length, counts };
  }

  /** One row for each person and each day, for reports and the home page. */
  async overview(q: { from: string; to: string; branchId?: string | null; departmentId?: string | null }) {
    this.checkRange(q);
    const zone = await this.zone();
    const today = localDay(new Date(), zone);
    const to = q.to > today ? today : q.to;
    const people = await this.prisma.employee.findMany({ where: { AND: [employeesWithin(RequestContext.actor(), 'attendance.view'), { branchId: q.branchId ?? undefined, departmentId: q.departmentId ?? undefined, startDate: { lte: toDate(to) }, OR: [{ endDate: null }, { endDate: { gte: toDate(q.from) } }] }] }, select: PERSON, orderBy: { firstName: 'asc' }, take: 5_000 });
    const sums = await this.summaries(people, q.from, to, zone);
    const came = (d: DaySummary) => ['PRESENT', 'LATE', 'WORKING', 'NOT_CHECKED_OUT'].includes(d.status);
    const days = new Map<string, { day: string; present: number; late: number; absent: number; away: number }>();
    const rows = people.map((p) => {
      const mine = sums.get(p.id)!;
      for (const d of mine) {
        const at = days.get(d.day) ?? { day: d.day, present: 0, late: 0, absent: 0, away: 0 };
        if (came(d)) at[d.lateMinutes > 0 ? 'late' : 'present']++;
        else if (d.status === 'ABSENT') at.absent++;
        else if (d.status === 'ON_LEAVE') at.away++;
        days.set(d.day, at);
      }
      const n = (f: (d: DaySummary) => boolean) => mine.filter(f).length;
      return { ...this.person(p), worked: n(came), late: n((d) => d.lateMinutes > 0), absent: n((d) => d.status === 'ABSENT'), away: n((d) => d.status === 'ON_LEAVE'), minutes: mine.reduce((t, d) => t + d.workedMinutes, 0), overtime: mine.reduce((t, d) => t + d.overtimeMinutes, 0) };
    });
    return { people: rows, days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)) };
  }

  async employee(id: string, q: RangeQueryDto) {
    this.checkRange(q);
    const p = await this.prisma.employee.findFirst({ where: { AND: [{ id }, employeesWithin(RequestContext.actor(), 'attendance.view')] }, select: PERSON });
    if (!p) throw notFound('employee');
    const range = { gte: toDate(q.from), lte: toDate(q.to) };
    const [sums, entries, corrections] = await Promise.all([
      this.summaries([p], q.from, q.to, await this.zone()),
      this.prisma.attendanceEntry.findMany({ where: { employeeId: id, workDay: range }, orderBy: { at: 'asc' }, include: { branch: { select: { name: true } } } }),
      this.prisma.attendanceCorrection.findMany({ where: { employeeId: id, workDay: range }, orderBy: { createdAt: 'desc' } }),
    ]);
    return { employee: this.person(p), days: sums.get(id)!.reverse(), entries: entries.map((e) => ({ ...e, workDay: iso(e.workDay) })), corrections: corrections.map((c) => ({ ...c, workDay: iso(c.workDay) })) };
  }

  async export(q: RangeQueryDto) {
    this.checkRange(q);
    const people = await this.prisma.employee.findMany({ where: { AND: [employeesWithin(RequestContext.actor(), 'attendance.export'), { branchId: q.branchId ?? undefined, startDate: { lte: toDate(q.to) }, OR: [{ endDate: null }, { endDate: { gte: toDate(q.from) } }] }] }, select: PERSON, orderBy: { staffNumber: 'asc' }, take: 5_000 });
    const sums = await this.summaries(people, q.from, q.to, await this.zone());
    await this.audit.record(this.prisma, { action: 'attendance.exported', targetType: 'attendance', summary: `Downloaded attendance for ${people.length} people, ${q.from} to ${q.to}` });
    const count = (p: Person, ...s: DaySummary['status'][]) => sums.get(p.id)!.filter((d) => s.includes(d.status)).length;
    const total = (p: Person, k: 'workedMinutes' | 'lateMinutes' | 'overtimeMinutes') => sums.get(p.id)!.reduce((n, d) => n + d[k], 0);
    return toCsv(people, [
      { header: 'Staff number', value: (p) => p.staffNumber }, { header: 'Name', value: fullName }, { header: 'Branch', value: (p) => p.branch.name }, { header: 'Department', value: (p) => p.department.name },
      { header: 'Days worked', value: (p) => count(p, 'PRESENT', 'LATE', 'WORKING', 'NOT_CHECKED_OUT') }, { header: 'Days late', value: (p) => sums.get(p.id)!.filter((d) => d.lateMinutes > 0).length }, { header: 'Days absent', value: (p) => count(p, 'ABSENT') }, { header: 'Days on leave', value: (p) => count(p, 'ON_LEAVE') }, { header: 'Days without check-out', value: (p) => count(p, 'NOT_CHECKED_OUT') },
      { header: 'Hours worked', value: (p) => hours(total(p, 'workedMinutes')) }, { header: 'Minutes late', value: (p) => total(p, 'lateMinutes') }, { header: 'Overtime hours', value: (p) => hours(total(p, 'overtimeMinutes')) },
    ]);
  }

  requestCorrection(dto: CorrectionDto) {
    const actor = RequestContext.actor();
    const adding = !dto.entryId;
    if (adding && (!dto.punch || !dto.at)) throw invalid('Choose what is missing and when it happened.', { at: 'This is required.' });
    if (dto.at && Date.parse(dto.at) > Date.now()) throw invalid('That time hasn’t happened yet.', { at: 'Choose a time in the past.' });
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.employee.findFirst({ where: { AND: [{ id: dto.employeeId }, employeesWithin(actor, 'attendance.correct')] }, select: { ...PERSON, manager: { select: { userId: true } } } });
      if (!p) throw notFound('employee');
      if (!adding) {
        if (!(await tx.attendanceEntry.count({ where: { id: dto.entryId!, employeeId: p.id, workDay: toDate(dto.workDay) } }))) throw notFound('entry');
        if (await tx.attendanceCorrection.count({ where: { entryId: dto.entryId, status: { not: 'REJECTED' } } })) throw conflict('Someone already asked to leave this entry out.');
      } else if (Math.abs(Date.parse(dto.at!) - toDate(dto.workDay).getTime()) > 48 * 3_600_000) throw invalid('That time is too far from the day being corrected.', { at: 'Check the date.' });
      const row = await tx.attendanceCorrection.create({ data: { employeeId: p.id, workDay: toDate(dto.workDay), entryId: adding ? null : dto.entryId, punch: adding ? dto.punch : null, at: adding ? new Date(dto.at!) : null, reason: dto.reason, requestedById: actor.userId, requestedBy: actor.name } });
      await this.audit.record(tx, { action: 'attendance.correction_asked', targetType: 'employee', targetId: p.id, targetLabel: fullName(p), summary: `Asked for a correction to ${fullName(p)}’s attendance on ${dto.workDay}`, changes: this.audit.diff({}, { Reason: dto.reason }) });
      if (p.manager?.userId && p.manager.userId !== actor.userId) await this.notifications.notify(tx, [p.manager.userId], { category: 'approvals', title: `${fullName(p)} needs an attendance correction checked`, body: dto.reason, link: '/attendance/corrections', dedupeKey: row.id });
      return row;
    });
  }

  corrections(q: CorrectionQueryDto) {
    const where: Prisma.AttendanceCorrectionWhereInput = { status: q.status ?? undefined, employee: { AND: [employeesWithin(RequestContext.actor(), 'attendance.view'), q.search ? { OR: [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { staffNumber: contains(q.search) }] } : {}] } };
    return paginate(
      q,
      async (p) => {
        const rows = await this.prisma.attendanceCorrection.findMany({ where, include: { employee: { select: PERSON } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...p });
        const entries = new Map((await this.prisma.attendanceEntry.findMany({ where: { id: { in: rows.flatMap((r) => r.entryId ?? []) } }, select: { id: true, punch: true, at: true } })).map((e) => [e.id, e]));
        return rows.map((r) => ({ ...r, workDay: iso(r.workDay), employee: this.person(r.employee), entry: (r.entryId && entries.get(r.entryId)) || null }));
      },
      () => this.prisma.attendanceCorrection.count({ where }),
    );
  }

  async decide(id: string, dto: DecisionDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.attendanceCorrection.findFirst({ where: { id, employee: employeesWithin(actor, 'attendance.approve') }, include: { employee: true } });
      if (!c) throw notFound('correction');
      if (c.employee.userId === actor.userId || c.requestedById === actor.userId) throw forbidden('Someone else has to check this one.');
      const { count } = await tx.attendanceCorrection.updateMany({ where: { id, status: 'PENDING' }, data: { status: dto.decision, decidedBy: actor.name, decidedAt: new Date(), decisionNote: dto.note } });
      if (!count) throw conflict('This was already decided.');
      const approved = dto.decision === 'APPROVED';
      await this.audit.record(tx, { action: `attendance.correction_${dto.decision.toLowerCase()}`, targetType: 'employee', targetId: c.employeeId, targetLabel: fullName(c.employee), summary: `${approved ? 'Approved' : 'Turned down'} a correction to ${fullName(c.employee)}’s attendance on ${iso(c.workDay)}`, changes: this.audit.diff({}, { Note: dto.note }) });
      await this.notifications.notify(tx, [c.requestedById], { category: 'approvals', title: `Attendance correction ${approved ? 'approved' : 'turned down'}`, body: dto.note ?? undefined, link: `/attendance/people/${c.employeeId}`, dedupeKey: `${id}:decided` });
    });
  }

  /** Each person's days, oldest first. Approved corrections are applied. The entries themselves never change. */
  private async summaries(people: Person[], from: string, to: string, zone: string): Promise<Map<string, (DaySummary & { day: string; corrected: boolean; simulated: boolean })[]>> {
    const ids = people.map((p) => p.id);
    const range = { gte: toDate(from), lte: toDate(to) };
    const [entries, corrections, leave, holidays] = await Promise.all([
      this.prisma.attendanceEntry.findMany({ where: { employeeId: { in: ids }, workDay: range }, select: { id: true, employeeId: true, workDay: true, punch: true, at: true, simulated: true } }),
      this.prisma.attendanceCorrection.findMany({ where: { employeeId: { in: ids }, workDay: range, status: 'APPROVED' } }),
      this.prisma.leaveDay.findMany({ where: { day: range, request: { status: 'APPROVED', employeeId: { in: ids } } }, select: { day: true, amount: true, request: { select: { employeeId: true } } } }),
      this.prisma.publicHoliday.findMany({ where: { organisationId: RequestContext.actor().organisationId, day: range } }),
    ]);
    const onLeave = new Map(leave.map((l) => [`${l.request.employeeId}|${iso(l.day)}`, Number(l.amount) < 1 ? ('HALF_LEAVE' as const) : ('ON_LEAVE' as const)]));
    const left = new Set(corrections.flatMap((c) => c.entryId ?? []));
    const byDay = <T extends { employeeId: string; workDay: Date }>(rows: T[]) => Map.groupBy(rows, (r) => `${r.employeeId}|${iso(r.workDay)}`);
    const punches = byDay(entries.filter((e) => !left.has(e.id)));
    const fixes = byDay(corrections);
    const now = new Date();
    return new Map(
      people.map((p) => {
        const rules = p.branch.attendanceRule ?? DEFAULT_ATTENDANCE_RULES;
        const free = new Set(holidays.filter((h) => !h.branchId || h.branchId === p.branchId).map((h) => iso(h.day)));
        const days = [];
        for (let day = from; day <= to; day = addDays(day, 1)) {
          const own = punches.get(`${p.id}|${day}`) ?? [];
          const fixed = fixes.get(`${p.id}|${day}`) ?? [];
          const added = fixed.flatMap((c) => (c.punch && c.at ? [{ punch: c.punch, at: c.at }] : []));
          const employed = toDate(day) >= p.startDate && (!p.endDate || toDate(day) <= p.endDate) && p.status !== 'ONBOARDING';
          const off: TimeOff | null = free.has(day) ? 'HOLIDAY' : (onLeave.get(`${p.id}|${day}`) ?? null);
          days.push({ day, corrected: fixed.length > 0, simulated: own.some((e) => e.simulated), ...summariseDay(day, [...own, ...added], employed ? p.shift : null, rules, zone, now, employed ? off : null) });
        }
        return [p.id, days];
      }),
    );
  }

  private person = (p: Person) => ({ id: p.id, name: fullName(p), staffNumber: p.staffNumber, branch: { id: p.branch.id, name: p.branch.name }, department: p.department });

  private async zone(db: Db = this.prisma) {
    return (await db.organisation.findUniqueOrThrow({ where: { id: RequestContext.actor().organisationId }, select: { timezone: true } })).timezone;
  }

  /** Today by the office clock, for a page opened without a date. */
  async today() {
    return { day: localDay(new Date(), await this.zone()) };
  }

  private checkRange(q: { from: string; to: string }) {
    if (q.to < q.from) throw invalid('The end date is before the start date.', { to: 'Choose a later date.' });
    if (addDays(q.from, MAX_DAYS) < q.to) throw invalid('Choose three months or less.', { to: 'Choose an earlier date.' });
  }
}
