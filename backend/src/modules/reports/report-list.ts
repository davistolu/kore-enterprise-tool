import { addDays } from '@kore/contracts';
import type { Actor } from '../../common/context/request-context';
import { within } from '../../common/scope';
import { addUp, isoDay, money2, nameOf, num, toDay } from '../../common/values';
import type { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { AttendanceService } from '../attendance/attendance.service';
import { employeesWithin } from '../employees/employee-scope';
import { monthName } from '../payroll/pay-rules';
import type { PermissionKey } from '../roles/permission-catalogue';

export type Kind = 'text' | 'number' | 'money' | 'date' | 'percent';
export interface Chart { title: string; kind: 'bars' | 'columns' | 'line'; unit: 'number' | 'money'; series: string[]; points: { name: string; values: number[] }[] }
export interface Report { figures: { label: string; value: number | string; kind: Kind }[]; charts: Chart[]; columns: { label: string; kind: Kind }[]; rows: (string | number | null)[][]; note?: string }
export interface Filter { from: string; to: string; branchId?: string | null; departmentId?: string | null; status?: string | null }
interface Ctx { db: PrismaService; actor: Actor; f: Filter; attendance: AttendanceService }
export interface ReportDef { key: string; title: string; about: string; permission: PermissionKey; filters: ('dates' | 'branch' | 'department')[]; statuses?: Record<string, string>; run: (c: Ctx) => Promise<Report> }

const t = (label: string) => ({ label, kind: 'text' as const });
const n = (label: string) => ({ label, kind: 'number' as const });
const m = (label: string) => ({ label, kind: 'money' as const });
const d = (label: string) => ({ label, kind: 'date' as const });
/** Rows a report will show or download. More than this belongs in a narrower report. */
const TAKE = 5000;
/** The whole of the last day, by the calendar in UTC. */
const during = (f: Filter) => ({ gte: toDay(f.from), lt: toDay(addDays(f.to, 1)) });
const onDays = (f: Filter) => ({ gte: toDay(f.from), lte: toDay(f.to) });

/** Adds up by name, largest first, with anything past the seventh folded into Other. */
export function top<T>(rows: T[], name: (r: T) => string, value: (r: T) => number, most = 8) {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(name(r), money2((sums.get(name(r)) ?? 0) + value(r)));
  const list = [...sums].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: k, values: [v] }));
  return list.length <= most ? list : [...list.slice(0, most - 1), { name: 'Other', values: [addUp(list.slice(most - 1).map((x) => x.values[0]))] }];
}
/** Every month in the range, so a quiet one shows as a gap in the bars and not as a missing month. */
export const months = <T>(f: Filter, rows: T[], day: (r: T) => string, values: ((r: T) => number)[]) =>
  monthKeys(f).map((k) => { const mine = rows.filter((r) => day(r).startsWith(k)); return { name: monthLabel(k), values: values.map((v) => addUp(mine.map(v))) }; });
const monthLabel = (k: string) => monthName(Number(k.slice(0, 4)), Number(k.slice(5))).replace(/^(\w{3})\w*/, '$1');

const EMPLOYEE = { ONBOARDING: 'Starting soon', ACTIVE: 'Working', SUSPENDED: 'Suspended', LEFT: 'Left' };
const EXPENSE = { WAITING: 'Waiting for approval', APPROVED: 'Approved, not paid', PAID: 'Paid', REJECTED: 'Turned down', CANCELLED: 'Cancelled' };
const PURCHASE = { WAITING: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Turned down', ORDERED: 'Ordered', CANCELLED: 'Cancelled' };
const TASK = { TO_DO: 'To do', DOING: 'In progress', DONE: 'Done', CANCELLED: 'Cancelled' };
const ASSET = { AVAILABLE: 'Available', ASSIGNED: 'In use', IN_REPAIR: 'In repair', LOST: 'Lost', DISPOSED: 'Disposed of' };
const APPLICATION = { ACTIVE: 'In progress', HIRED: 'Hired', REJECTED: 'Turned down', WITHDRAWN: 'Withdrew' };

export const REPORTS: ReportDef[] = [
  {
    key: 'people', title: 'People', about: 'Everyone employed, and who joined or left.', permission: 'employees.view', filters: ['dates', 'branch', 'department'], statuses: EMPLOYEE,
    run: async ({ db, actor, f }) => {
      const where: Prisma.EmployeeWhereInput = { AND: [employeesWithin(actor, 'employees.view'), { branchId: f.branchId ?? undefined, departmentId: f.departmentId ?? undefined, status: (f.status as 'ACTIVE') ?? undefined, startDate: { lte: toDay(f.to) }, OR: [{ endDate: null }, { endDate: { gte: toDay(f.from) } }] }] };
      const rows = await db.employee.findMany({ where, include: { branch: true, department: true, position: true }, orderBy: { staffNumber: 'asc' }, take: TAKE });
      const here = rows.filter((e) => !e.endDate || isoDay(e.endDate)! > f.to);
      const joined = rows.filter((e) => isoDay(e.startDate)! >= f.from);
      const left = rows.filter((e) => e.endDate && isoDay(e.endDate)! <= f.to);
      return {
        figures: [{ label: 'Employed at the end', value: here.length, kind: 'number' }, { label: 'Joined', value: joined.length, kind: 'number' }, { label: 'Left', value: left.length, kind: 'number' }],
        charts: [
          { title: 'People in each department', kind: 'bars', unit: 'number', series: ['People'], points: top(here, (e) => e.department.name, () => 1, 12) },
          { title: 'Joined and left each month', kind: 'columns', unit: 'number', series: ['Joined', 'Left'], points: monthKeys(f).map((k) => ({ name: monthLabel(k), values: [joined.filter((e) => isoDay(e.startDate)!.startsWith(k)).length, left.filter((e) => isoDay(e.endDate)!.startsWith(k)).length] })) },
        ],
        columns: [t('Staff number'), t('Name'), t('Department'), t('Branch'), t('Job position'), d('Started'), d('Left'), t('Status')],
        rows: rows.map((e) => [e.staffNumber, nameOf(e), e.department.name, e.branch.name, e.position?.title ?? null, isoDay(e.startDate), isoDay(e.endDate), EMPLOYEE[e.status]]),
      };
    },
  },
  {
    key: 'attendance', title: 'Attendance', about: 'Days worked, late and absent for each person. Up to 3 months at a time.', permission: 'attendance.view', filters: ['dates', 'branch', 'department'],
    run: async ({ attendance, f }) => {
      const { people, days } = await attendance.overview(f);
      const sum = (k: 'worked' | 'late' | 'absent' | 'away') => people.reduce((a, p) => a + p[k], 0);
      const expected = sum('worked') + sum('absent');
      return {
        figures: [{ label: 'Attendance rate', value: expected ? Math.round((sum('worked') / expected) * 100) : 0, kind: 'percent' }, { label: 'Days late', value: sum('late'), kind: 'number' }, { label: 'Days absent', value: sum('absent'), kind: 'number' }, { label: 'Days on leave', value: sum('away'), kind: 'number' }],
        charts: [{ title: 'Each day', kind: 'line', unit: 'number', series: ['On time', 'Late', 'Absent'], points: days.filter((x) => x.present + x.late + x.absent > 0).map((x) => ({ name: x.day, values: [x.present, x.late, x.absent] })) }],
        columns: [t('Staff number'), t('Name'), t('Department'), t('Branch'), n('Days worked'), n('Days late'), n('Days absent'), n('Days on leave'), n('Hours worked'), n('Overtime hours')],
        rows: people.map((p) => [p.staffNumber, p.name, p.department.name, p.branch.name, p.worked, p.late, p.absent, p.away, money2(p.minutes / 60), money2(p.overtime / 60)]),
      };
    },
  },
  {
    key: 'recruitment', title: 'Recruitment', about: 'Applications received, and how far they got.', permission: 'recruitment.view', filters: ['dates', 'branch', 'department'], statuses: APPLICATION,
    run: async ({ db, actor, f }) => {
      const vacancy = { AND: [within(actor, 'recruitment.view', { own: 'createdById', department: 'departmentId', branch: 'branchId' }), { branchId: f.branchId ?? undefined, departmentId: f.departmentId ?? undefined }] } as Prisma.VacancyWhereInput;
      const [rows, stages] = await Promise.all([
        db.jobApplication.findMany({ where: { vacancy, createdAt: during(f), status: (f.status as 'ACTIVE') ?? undefined }, include: { applicant: true, stage: true, vacancy: { include: { department: true } } }, orderBy: { createdAt: 'desc' }, take: TAKE }),
        db.recruitmentStage.findMany({ where: { organisationId: actor.organisationId }, orderBy: { order: 'asc' } }),
      ]);
      const hired = rows.filter((r) => r.status === 'HIRED');
      const wait = hired.map((r) => (r.updatedAt.getTime() - r.createdAt.getTime()) / 86_400_000);
      return {
        figures: [{ label: 'Applications', value: rows.length, kind: 'number' }, { label: 'Hired', value: hired.length, kind: 'number' }, { label: 'Turned down', value: rows.filter((r) => r.status === 'REJECTED').length, kind: 'number' }, { label: 'Average days to hire', value: wait.length ? Math.round(wait.reduce((a, b) => a + b, 0) / wait.length) : '-', kind: 'number' }],
        charts: [
          { title: 'How far people got', kind: 'bars', unit: 'number', series: ['Reached this step'], points: stages.map((s) => ({ name: s.name, values: [rows.filter((r) => r.stage.order >= s.order).length] })) },
          { title: 'Where they came from', kind: 'bars', unit: 'number', series: ['Applications'], points: top(rows, (r) => r.applicant.source ?? 'Not given', () => 1) },
        ],
        columns: [t('Name'), t('Vacancy'), t('Department'), t('Came from'), d('Applied'), t('Step'), t('Status')], rows: rows.map((r) => [nameOf(r.applicant), r.vacancy.title, r.vacancy.department.name, r.applicant.source, isoDay(r.createdAt), r.stage.name, APPLICATION[r.status]]),
      };
    },
  },
  {
    key: 'spending', title: 'Spending', about: 'Expenses and company payments, by category and department.', permission: 'expenses.view', filters: ['dates', 'department'], statuses: EXPENSE,
    run: async ({ db, actor, f }) => {
      const rows = await db.expense.findMany({ where: { AND: [within(actor, 'expenses.view', { own: 'requestedById', department: 'departmentId' }), { spentOn: onDays(f), departmentId: f.departmentId ?? undefined, status: (f.status as 'PAID') ?? undefined }] }, include: { category: true, department: true, vendor: true, project: true }, orderBy: { spentOn: 'desc' }, take: TAKE });
      const of = (...s: string[]) => rows.filter((r) => s.includes(r.status));
      const sum = (list: typeof rows) => addUp(list.map((r) => r.amount));
      const spent = of('PAID', 'APPROVED');
      return {
        figures: [{ label: 'Paid', value: sum(of('PAID')), kind: 'money' }, { label: 'Approved, not paid', value: sum(of('APPROVED')), kind: 'money' }, { label: 'Waiting for approval', value: sum(of('WAITING')), kind: 'money' }, { label: 'Turned down', value: sum(of('REJECTED')), kind: 'money' }],
        charts: [
          { title: 'Each month, paid and approved', kind: 'columns', unit: 'money', series: ['Amount'], points: months(f, spent, (r) => isoDay(r.spentOn)!, [(r) => num(r.amount)]) },
          { title: 'By category, paid and approved', kind: 'bars', unit: 'money', series: ['Amount'], points: top(spent, (r) => r.category.name, (r) => num(r.amount)) },
        ],
        columns: [t('Number'), t('Title'), t('Category'), t('Department'), t('Project'), t('Supplier'), d('Date'), t('Status'), m('Amount')], rows: rows.map((r) => [r.number, r.title, r.category.name, r.department.name, r.project?.name ?? null, r.vendor?.name ?? null, isoDay(r.spentOn), EXPENSE[r.status], num(r.amount)]),
      };
    },
  },
  {
    key: 'payroll', title: 'Payroll', about: 'What each month’s payroll came to, by department. Only approved and paid months.', permission: 'payroll.view', filters: ['dates'],
    run: async ({ db, actor, f }) => {
      const [a, b] = [f.from, f.to].map((x) => Number(x.slice(0, 4)) * 12 + Number(x.slice(5, 7)));
      const runs = (await db.payrollRun.findMany({ where: { organisationId: actor.organisationId, status: { in: ['APPROVED', 'PAID'] } }, include: { payslips: true }, orderBy: [{ year: 'asc' }, { month: 'asc' }] })).filter((r) => r.year * 12 + r.month >= a && r.year * 12 + r.month <= b);
      const slips = runs.flatMap((r) => r.payslips);
      const sum = (list: typeof slips, k: 'gross' | 'deductions' | 'net') => addUp(list.map((s) => s[k]));
      return {
        figures: [{ label: 'Total pay', value: sum(slips, 'gross'), kind: 'money' }, { label: 'Taken off', value: sum(slips, 'deductions'), kind: 'money' }, { label: 'Paid to staff', value: sum(slips, 'net'), kind: 'money' }, { label: 'Months', value: runs.length, kind: 'number' }],
        charts: [{ title: 'Paid to staff each month', kind: 'columns', unit: 'money', series: ['Amount'], points: runs.map((r) => ({ name: monthName(r.year, r.month), values: [sum(r.payslips, 'net')] })) }, { title: 'By department', kind: 'bars', unit: 'money', series: ['Amount'], points: top(slips, (s) => s.department, (s) => num(s.net)) }],
        columns: [t('Month'), t('Department'), n('People'), m('Total pay'), m('Taken off'), m('Paid to staff')],
        rows: runs.flatMap((r) => [...Map.groupBy(r.payslips, (s) => s.department)].sort((x, y) => x[0].localeCompare(y[0])).map(([dep, list]) => [monthName(r.year, r.month), dep, list.length, sum(list, 'gross'), sum(list, 'deductions'), sum(list, 'net')])),
      };
    },
  },
  {
    key: 'purchasing', title: 'Purchasing', about: 'What was asked for, ordered and delivered.', permission: 'purchases.view', filters: ['dates', 'department'], statuses: PURCHASE,
    run: async ({ db, actor, f }) => {
      const rows = await db.purchaseRequest.findMany({ where: { AND: [within(actor, 'purchases.view', { own: 'requestedById', department: 'departmentId' }), { createdAt: during(f), departmentId: f.departmentId ?? undefined, status: (f.status as 'ORDERED') ?? undefined }] }, include: { department: true, orders: { where: { status: { not: 'CANCELLED' } }, include: { vendor: true } } }, orderBy: { number: 'desc' }, take: TAKE });
      const orders = rows.flatMap((r) => r.orders);
      return {
        figures: [{ label: 'Requests', value: rows.length, kind: 'number' }, { label: 'Waiting for approval', value: rows.filter((r) => r.status === 'WAITING').length, kind: 'number' }, { label: 'Ordered', value: addUp(orders.map((o) => o.total)), kind: 'money' }, { label: 'Orders still to arrive', value: orders.filter((o) => o.status !== 'RECEIVED').length, kind: 'number' }],
        charts: [{ title: 'Orders by supplier', kind: 'bars', unit: 'money', series: ['Amount'], points: top(orders, (o) => o.vendor.name, (o) => num(o.total)) }, { title: 'Orders each month', kind: 'columns', unit: 'money', series: ['Amount'], points: months(f, orders, (o) => isoDay(o.createdAt)!, [(o) => num(o.total)]) }],
        columns: [t('Request'), t('Title'), t('Department'), t('Asked by'), d('Asked on'), t('Status'), m('Likely cost'), t('Order'), t('Supplier'), m('Ordered for')], rows: rows.map((r) => [r.number, r.title, r.department.name, r.requestedBy, isoDay(r.createdAt), PURCHASE[r.status], num(r.estimate), r.orders[0]?.number ?? null, r.orders[0]?.vendor.name ?? null, r.orders[0] ? num(r.orders[0].total) : null]),
      };
    },
  },
  {
    key: 'assets', title: 'Assets', about: 'What the company owns today, where it is and who has it.', permission: 'assets.view', filters: ['branch', 'department'], statuses: ASSET,
    run: async ({ db, actor, f }) => {
      const all = actor.permissions.get('assets.view') === 'ALL';
      const mine: Prisma.AssetWhereInput = all ? {} : { OR: [{ employee: { userId: actor.userId } }, ...(actor.departmentId && actor.permissions.get('assets.view') === 'DEPARTMENT' ? [{ departmentId: actor.departmentId }, { employee: { departmentId: actor.departmentId } }] : [])] };
      const rows = await db.asset.findMany({ where: { AND: [mine, { organisationId: actor.organisationId, branchId: f.branchId ?? undefined, status: (f.status as 'LOST') ?? { not: 'DISPOSED' } }, f.departmentId ? { OR: [{ departmentId: f.departmentId }, { employee: { departmentId: f.departmentId } }] } : {}] }, include: { category: true, branch: true, department: true, employee: true }, orderBy: { tag: 'asc' }, take: TAKE });
      return {
        figures: [{ label: 'Assets', value: rows.length, kind: 'number' }, { label: 'In use', value: rows.filter((r) => r.status === 'ASSIGNED').length, kind: 'number' }, { label: 'Lost', value: rows.filter((r) => r.status === 'LOST').length, kind: 'number' }, ...(all ? [{ label: 'Value when bought', value: addUp(rows.map((r) => r.value ?? 0)), kind: 'money' as const }] : [])],
        charts: [{ title: 'By category', kind: 'bars', unit: 'number', series: ['Assets'], points: top(rows, (r) => r.category.name, () => 1) }, { title: 'By status', kind: 'bars', unit: 'number', series: ['Assets'], points: top(rows, (r) => ASSET[r.status], () => 1) }],
        columns: [t('Number'), t('Name'), t('Category'), t('Serial number'), t('Status'), t('With'), t('Branch'), d('Bought'), ...(all ? [m('Value')] : [])], rows: rows.map((r) => [r.tag, r.name, r.category.name, r.serial, ASSET[r.status], r.employee ? nameOf(r.employee) : (r.department?.name ?? null), r.branch.name, isoDay(r.boughtOn), ...(all ? [r.value === null ? null : num(r.value)] : [])]),
      };
    },
  },
  {
    key: 'stock', title: 'Stock', about: 'What is on the shelf today, and what went in and out.', permission: 'stock.view', filters: ['dates', 'branch'],
    run: async ({ db, actor, f }) => {
      const store = { branchId: f.branchId ?? undefined };
      const [items, moves] = await Promise.all([
        db.stockItem.findMany({ where: { organisationId: actor.organisationId, status: 'ACTIVE' }, include: { levels: { where: { store } } }, orderBy: { name: 'asc' }, take: TAKE }),
        db.stockMovement.groupBy({ by: ['itemId', 'kind'], where: { item: { organisationId: actor.organisationId }, store, createdAt: during(f) }, _sum: { quantity: true } }),
      ]);
      const moved = (id: string, ...kinds: string[]) => Math.abs(addUp(moves.filter((x) => x.itemId === id && kinds.includes(x.kind)).map((x) => x._sum.quantity ?? 0)));
      const views = items.map((i) => { const q = addUp(i.levels.map((l) => l.quantity)); return { i, q, value: money2(q * num(i.cost)), low: q <= num(i.lowAt) }; });
      return {
        figures: [{ label: 'Items', value: views.length, kind: 'number' }, { label: 'Running low', value: views.filter((v) => v.low).length, kind: 'number' }, { label: 'Value of stock', value: addUp(views.map((v) => v.value)), kind: 'money' }],
        charts: [{ title: 'Value by category', kind: 'bars', unit: 'money', series: ['Value'], points: top(views, (v) => v.i.category ?? 'No category', (v) => v.value) }],
        columns: [t('Code'), t('Item'), t('Category'), n('In stock'), t('Counted in'), n('Low at'), n('Received'), n('Given out'), n('Count corrections'), m('Value')], rows: views.map(({ i, q, value }) => [i.code, i.name, i.category, q, i.unit, num(i.lowAt), moved(i.id, 'RECEIVED', 'RETURNED'), moved(i.id, 'ISSUED'), moved(i.id, 'COUNTED'), value]),
        note: 'Value uses the average price paid.',
      };
    },
  },
  {
    key: 'tasks', title: 'Tasks and requests', about: 'Work added in the period, and whether it was finished on time.', permission: 'tasks.view', filters: ['dates', 'department'], statuses: TASK,
    run: async ({ db, actor, f }) => {
      const scope = within(actor, 'tasks.view', { own: 'assigneeId', department: 'departmentId', branch: 'branchId' }) as Prisma.TaskWhereInput;
      const rows = await db.task.findMany({ where: { AND: [scope, { createdAt: during(f), departmentId: f.departmentId ?? undefined, status: (f.status as 'DONE') ?? undefined }] }, include: { department: true, assignee: true }, orderBy: { number: 'desc' }, take: TAKE });
      const today = isoDay(new Date())!;
      const late = rows.filter((r) => r.dueOn && r.status !== 'CANCELLED' && isoDay(r.dueOn)! < (r.finishedAt ? isoDay(r.finishedAt)! : today));
      return {
        figures: [{ label: 'Added', value: rows.length, kind: 'number' }, { label: 'Done', value: rows.filter((r) => r.status === 'DONE').length, kind: 'number' }, { label: 'Late', value: late.length, kind: 'number' }, { label: 'Incidents', value: rows.filter((r) => r.kind === 'INCIDENT').length, kind: 'number' }],
        charts: [{ title: 'By department', kind: 'bars', unit: 'number', series: ['Tasks'], points: top(rows, (r) => r.department.name, () => 1) }, { title: 'By status', kind: 'bars', unit: 'number', series: ['Tasks'], points: top(rows, (r) => TASK[r.status], () => 1) }],
        columns: [t('Number'), t('Title'), t('Kind'), t('Department'), t('Given to'), d('Due'), d('Finished'), t('Status')], rows: rows.map((r) => [r.number, r.title, { TASK: 'Task', REQUEST: 'Request', MAINTENANCE: 'Maintenance', INCIDENT: 'Incident' }[r.kind], r.department.name, r.assignee ? nameOf(r.assignee) : null, isoDay(r.dueOn), isoDay(r.finishedAt), TASK[r.status]]),
      };
    },
  },
  {
    key: 'doors', title: 'Door access', about: 'Who used which door, and who was refused.', permission: 'doors.view', filters: ['dates', 'branch'], statuses: { true: 'Let in', false: 'Refused' },
    run: async ({ db, actor, f }) => {
      const where: Prisma.DoorEventWhereInput = { door: { organisationId: actor.organisationId, branchId: f.branchId ?? undefined }, at: during(f), granted: f.status ? f.status === 'true' : { not: null } };
      const [rows, counts, doors] = await Promise.all([db.doorEvent.findMany({ where, include: { door: { include: { branch: true } }, employee: true }, orderBy: { at: 'desc' }, take: TAKE }), db.doorEvent.groupBy({ by: ['doorId', 'granted'], where, _count: true }), db.door.findMany({ where: { organisationId: actor.organisationId } })]);
      const count = (g: boolean, id?: string) => counts.filter((c) => c.granted === g && (!id || c.doorId === id)).reduce((a, c) => a + c._count, 0);
      return {
        figures: [{ label: 'Let in', value: count(true), kind: 'number' }, { label: 'Refused', value: count(false), kind: 'number' }],
        charts: [{ title: 'By door', kind: 'bars', unit: 'number', series: ['Let in', 'Refused'], points: doors.map((x) => ({ name: x.name, values: [count(true, x.id), count(false, x.id)] })).filter((p) => p.values[0] + p.values[1]).sort((a, b) => b.values[0] + b.values[1] - a.values[0] - a.values[1]).slice(0, 12) }],
        columns: [t('Time'), t('Door'), t('Branch'), t('Person'), t('Result'), t('Device')], rows: rows.map((r) => [r.at.toISOString(), r.door.name, r.door.branch.name, r.employee ? nameOf(r.employee) : 'Unknown card', r.granted ? 'Let in' : 'Refused', r.simulated ? 'Simulated' : 'Real']),
        note: rows.length === TAKE ? 'Only the latest 5,000 entries are listed. Choose fewer days to see them all.' : undefined,
      };
    },
  },
];

function monthKeys(f: Filter) {
  const out: string[] = [];
  for (let k = f.from.slice(0, 7); k <= f.to.slice(0, 7) && out.length < 60; ) {
    out.push(k);
    const [y, mo] = k.split('-').map(Number);
    k = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  return out;
}
