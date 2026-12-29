import { Controller, Get, Header, Injectable, Module, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { addDays, localDay } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { invalid, notFound } from '../../common/errors';
import { within } from '../../common/scope';
import { toCsv } from '../../common/utils/csv';
import { Day, Id, Text } from '../../common/validation/fields';
import { addUp, isoDay, naira, num, toDay } from '../../common/values';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { makePdf } from '../../infrastructure/pdf';
import { AttendanceModule } from '../attendance/attendance.module';
import { AttendanceService } from '../attendance/attendance.service';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { fileOf } from '../files/files.module';
import { BudgetsService } from '../finance/budgets.service';
import { FinanceModule } from '../finance/finance.module';
import { type Filter, type Kind, months, type Report, REPORTS, top } from './report-list';

export class ReportQueryDto {
  @Day() from: string;
  @Day() to: string;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Text({ optional: true, max: 20 }) status?: string | null;
}
export class HomeQueryDto {
  @Day() from: string;
  @Day() to: string;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly attendance: AttendanceService, private readonly budgets: BudgetsService) {}

  list() {
    const { permissions } = RequestContext.actor();
    return REPORTS.filter((r) => permissions.has(r.permission)).map(({ key, title, about, filters, statuses }) => ({ key, title, about, filters, statuses: Object.entries(statuses ?? {}).map(([value, label]) => ({ value, label })) }));
  }

  private def(key: string) {
    const r = REPORTS.find((x) => x.key === key);
    // Someone who may not see the subject is told the report doesn't exist.
    if (!r || !RequestContext.actor().permissions.has(r.permission)) throw notFound('report');
    return r;
  }

  async run(key: string, f: ReportQueryDto): Promise<Report & { title: string }> {
    const def = this.def(key);
    this.range(f, 1100);
    if (f.status && !Object.keys(def.statuses ?? {}).includes(f.status)) throw invalid('Choose a status from the list.', { status: 'Choose one from the list.' });
    return { title: def.title, ...(await def.run({ db: this.prisma, actor: RequestContext.actor(), f, attendance: this.attendance })) };
  }

  private range(f: { from: string; to: string }, most: number) {
    if (f.to < f.from) throw invalid('The end date is before the start date.', { to: 'Choose a later date.' });
    if (Date.parse(f.to) - Date.parse(f.from) > most * 86_400_000) throw invalid('Choose a shorter time.', { from: 'Choose a later date.' });
  }

  private async told(key: string, title: string, f: Filter, how: string) {
    await this.audit.record(this.prisma, { action: 'report.downloaded', targetType: 'report', targetId: key, targetLabel: title, summary: `Downloaded the ${title} report as ${how}, ${f.from} to ${f.to}` });
  }

  async csv(key: string, f: ReportQueryDto) {
    const r = await this.run(key, f);
    await this.told(key, r.title, f, 'a spreadsheet');
    return Buffer.from(toCsv(r.rows, r.columns.map((c, i) => ({ header: c.label, value: (row: Report['rows'][number]) => row[i] }))));
  }

  async pdf(key: string, f: ReportQueryDto) {
    const r = await this.run(key, f);
    const org = await this.prisma.organisation.findUniqueOrThrow({ where: { id: RequestContext.actor().organisationId } });
    await this.told(key, r.title, f, 'PDF');
    const show = (v: string | number | null, kind: Kind) => (v === null || typeof v === 'string' ? v : kind === 'money' ? naira(v) : kind === 'percent' ? `${v}%` : v.toLocaleString('en-NG'));
    const most = 500;
    const right = r.columns.flatMap((c, i) => (c.kind === 'money' || c.kind === 'number' ? [i] : []));
    return makePdf({
      organisation: org.legalName ?? org.name, title: `${r.title} report`, subtitle: `${f.from} to ${f.to}`, landscape: r.columns.length > 6, facts: r.figures.map((x) => [x.label, String(show(x.value, x.kind))]),
      tables: [
        ...r.charts.filter((c) => c.points.length && c.points.length <= 40).map((c) => ({ title: c.title, head: ['', ...c.series], rows: c.points.map((p) => [p.name, ...p.values.map((v) => show(v, c.unit))]), right: c.series.map((_, i) => i + 1), widths: [2, ...c.series.map(() => 1)] })),
        { title: 'Details', head: r.columns.map((c) => c.label), rows: r.rows.slice(0, most).map((row) => row.map((v, i) => show(v, r.columns[i].kind))), right, widths: r.columns.map((c) => (c.kind === 'text' ? 1.5 : 1)) },
      ],
      text: r.rows.length > most ? `Showing the first ${most} of ${r.rows.length} rows. Download the spreadsheet for all of them.` : r.note, foot: `Made ${isoDay(new Date())} by ${RequestContext.actor().name}`,
    });
  }

  /** The home page. Each part is there only for people who may see that subject. */
  async home(f: HomeQueryDto) {
    this.range(f, 400);
    const actor = RequestContext.actor();
    const { organisationId } = actor;
    const db = this.prisma;
    const wide = (k: Parameters<typeof within>[1]) => (actor.permissions.get(k) ?? 'OWN') !== 'OWN';
    const zone = (await db.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { timezone: true } })).timezone;
    const today = localDay(new Date(), zone);
    const open = { status: { in: ['TO_DO', 'DOING'] as ('TO_DO' | 'DOING')[] } };

    const people = async () => {
      const where = { AND: [employeesWithin(actor, 'employees.view'), { status: { not: 'LEFT' as const } }] };
      const [rows, away] = await Promise.all([db.employee.findMany({ where, select: { status: true, department: { select: { name: true } } } }), actor.permissions.has('leave.view') ? db.leaveDay.count({ where: { day: toDay(today), request: { status: 'APPROVED', employee: { AND: [employeesWithin(actor, 'leave.view'), where] } } } }) : null]);
      return { total: rows.length, active: rows.filter((r) => r.status === 'ACTIVE').length, away, byDepartment: top(rows, (r) => r.department.name, () => 1, 10).map((p) => ({ name: p.name, value: p.values[0] })) };
    };
    const attendance = async () => {
      // Three weeks reads well and stays quick, whatever range the money charts use.
      const from = f.to > today ? addDays(today, -20) : addDays(f.to, -20);
      const { days } = await this.attendance.overview({ from: from < f.from ? f.from : from, to: f.to > today ? today : f.to });
      const now = days.find((d) => d.day === today);
      return { today: now ? { here: now.present + now.late, late: now.late, absent: now.absent } : null, days: days.filter((d) => d.present + d.late + d.absent > 0) };
    };
    const recruitment = async () => {
      const vacancy = within(actor, 'recruitment.view', { own: 'createdById', department: 'departmentId', branch: 'branchId' }) as Prisma.VacancyWhereInput;
      const [stages, now, openings] = await Promise.all([db.recruitmentStage.findMany({ where: { organisationId }, orderBy: { order: 'asc' } }), db.jobApplication.groupBy({ by: ['stageId'], where: { vacancy, OR: [{ status: 'ACTIVE' }, { status: 'HIRED', updatedAt: { gte: toDay(f.from) } }] }, _count: true }), db.vacancy.count({ where: { AND: [vacancy, { status: 'OPEN' }] } })]);
      return { open: openings, stages: stages.map((s) => ({ name: s.name, value: now.find((x) => x.stageId === s.id)?._count ?? 0 })) };
    };
    const spending = async () => {
      const rows = await db.expense.findMany({ where: { AND: [within(actor, 'expenses.view', { own: 'requestedById', department: 'departmentId' }), { spentOn: { gte: toDay(f.from), lte: toDay(f.to) }, status: { in: ['PAID', 'APPROVED', 'WAITING'] } }] }, select: { amount: true, status: true, spentOn: true } });
      const spent = rows.filter((r) => r.status !== 'WAITING');
      return { spent: addUp(spent.map((r) => r.amount)), waiting: rows.filter((r) => r.status === 'WAITING').length, months: months(f, spent, (r) => isoDay(r.spentOn)!, [(r) => num(r.amount)]).map((p) => ({ name: p.name, value: p.values[0] })) };
    };
    const budgets = async () => {
      const rows = (await this.budgets.list(Number(f.to.slice(0, 4)))).filter((b) => !b.category);
      return rows.map((b) => ({ name: b.department.name, budget: b.amount, used: addUp([b.paid, b.approved]) })).sort((a, b) => b.used / (b.budget || 1) - a.used / (a.budget || 1)).slice(0, 8);
    };
    const payroll = async () => {
      const r = await db.payrollRun.findFirst({ where: { organisationId }, orderBy: [{ year: 'desc' }, { month: 'desc' }], include: { payslips: { select: { net: true } } } });
      return r && { id: r.id, year: r.year, month: r.month, status: r.status, net: addUp(r.payslips.map((p) => p.net)) };
    };
    const purchases = () => db.purchaseRequest.count({ where: { AND: [within(actor, 'purchases.view', { own: 'requestedById', department: 'departmentId' }), { status: 'WAITING' }] } });
    const assets = async () => {
      const rows = await db.asset.groupBy({ by: ['status'], where: { organisationId, status: { not: 'DISPOSED' } }, _count: true });
      return Object.fromEntries(rows.map((r) => [r.status, r._count]));
    };
    const events = () => db.calendarEntry.findMany({
      where: { organisationId, cancelledAt: null, endsAt: { gte: new Date() }, startsAt: { lte: new Date(Date.now() + 21 * 86_400_000) }, OR: [{ byId: actor.userId }, { guests: { some: { userId: actor.userId } } }, { kind: 'EVENT', AND: [{ OR: [{ branchId: null }, ...(actor.branchId ? [{ branchId: actor.branchId }] : [])] }, { OR: [{ departmentId: null }, ...(actor.departmentId ? [{ departmentId: actor.departmentId }] : [])] }] }] },
      select: { id: true, title: true, kind: true, startsAt: true, place: true }, orderBy: { startsAt: 'asc' }, take: 5,
    });
    const has = (k: string) => actor.permissions.has(k);
    const [p, a, r, s, b, pay, buy, as, ev, mine, late] = await Promise.all([
      wide('employees.view') ? people() : null, wide('attendance.view') ? attendance() : null, has('recruitment.view') ? recruitment() : null, wide('expenses.view') ? spending() : null, has('budgets.view') ? budgets() : null, has('payroll.view') ? payroll() : null, wide('purchases.view') ? purchases() : null, actor.permissions.get('assets.view') === 'ALL' ? assets() : null, events(),
      db.task.count({ where: { assigneeId: actor.userId, ...open } }), db.task.count({ where: { assigneeId: actor.userId, ...open, dueOn: { lt: toDay(today) } } }),
    ]);
    return { people: p, attendance: a, recruitment: r, spending: s, budgets: b, payroll: pay, purchasesWaiting: buy, assets: as, events: ev, tasks: { open: mine, late } };
  }
}

@ApiTags('Reports')
@Controller('reports')
@RequirePermissions('reports.view')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list() {
    return this.reports.list();
  }
  @Get(':key')
  @Header('Cache-Control', 'private, no-store')
  run(@Param('key') key: string, @Query() q: ReportQueryDto) {
    return this.reports.run(key, q);
  }
  @Get(':key/csv')
  @Header('Cache-Control', 'private, no-store')
  async csv(@Param('key') key: string, @Query() q: ReportQueryDto) {
    return fileOf(await this.reports.csv(key, q), { name: `${key} ${q.from} to ${q.to}.csv`, type: 'text/csv; charset=utf-8' });
  }
  @Get(':key/pdf')
  @Header('Cache-Control', 'private, no-store')
  async pdf(@Param('key') key: string, @Query() q: ReportQueryDto) {
    return fileOf(await this.reports.pdf(key, q), { name: `${key} ${q.from} to ${q.to}.pdf`, type: 'application/pdf' });
  }
}

@ApiTags('Home')
@Controller('home')
@AnyUser()
export class HomeController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  home(@Query() q: HomeQueryDto) {
    return this.reports.home(q);
  }
}

@Module({ imports: [AttendanceModule, FinanceModule], controllers: [ReportsController, HomeController], providers: [ReportsService] })
export class ReportsModule {}
