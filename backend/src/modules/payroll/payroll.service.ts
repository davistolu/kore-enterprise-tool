import { Injectable, type OnModuleInit } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, type ListQueryDto, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { addUp, isoDay, naira, nameOf, num, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { makePdf } from '../../infrastructure/pdf';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';
import { daysOfWork, monthName, monthOf, workOutPay } from './pay-rules';
import type { ExtraDto, PaidDto, RunDto, SalaryDto, SalaryQueryDto } from './payroll.dto';

const PERSON = { id: true, firstName: true, lastName: true, staffNumber: true, department: { select: { id: true, name: true } } } as const;
const LINES = { lines: { orderBy: { order: 'asc' } } } satisfies Prisma.PayslipInclude;
type Slip = Prisma.PayslipGetPayload<{ include: typeof LINES }>;

/** Works out, checks and records pay. It never sends money: someone pays through the bank, then records it here. */
@Injectable()
export class PayrollService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly approvals: ApprovalsService, private readonly notifications: NotificationsService) {}

  onModuleInit() {
    this.approvals.on('PAYROLL', async (tx, a) => void (await tx.payrollRun.update({ where: { id: a.subjectId }, data: { status: 'APPROVED' } })), async (tx, a) => void (await tx.payrollRun.update({ where: { id: a.subjectId }, data: { status: 'DRAFT' } })));
  }

  // ---- Salaries

  async salaries(q: SalaryQueryDto) {
    const { organisationId } = RequestContext.actor();
    const where: Prisma.EmployeeWhereInput = { organisationId, status: { not: 'LEFT' }, departmentId: q.departmentId ?? undefined, ...(q.missing && { salaries: { none: {} } }), AND: (q.search ?? '').split(/\s+/).filter(Boolean).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] })) };
    const page = await paginate(q, (p) => this.prisma.employee.findMany({ where, select: { ...PERSON, salaries: { orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }], take: 1 } }, orderBy: [{ firstName: 'asc' }, { id: 'asc' }], ...p }), () => this.prisma.employee.count({ where }));
    return { ...page, data: page.data.map(({ salaries: [s], ...e }) => ({ ...e, basic: s ? num(s.basic) : null, effectiveFrom: isoDay(s?.effectiveFrom), hasBank: !!s?.bankAccount })) };
  }

  private async person(id: string, db: Db = this.prisma) {
    const e = await db.employee.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, select: { ...PERSON, userId: true, status: true } });
    if (!e) throw notFound('employee');
    return e;
  }

  async salary(employeeId: string) {
    const employee = await this.person(employeeId);
    const rows = await this.prisma.salary.findMany({ where: { employeeId }, include: { items: { include: { component: true } } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    return { employee, history: rows.map((s) => ({ id: s.id, basic: num(s.basic), effectiveFrom: isoDay(s.effectiveFrom), bankName: s.bankName, bankAccount: s.bankAccount, accountName: s.accountName, reason: s.reason, byName: s.byName, createdAt: s.createdAt, items: s.items.map((i) => ({ componentId: i.componentId, name: i.component.name, kind: i.component.kind, calculation: i.component.calculation, amount: num(i.amount) })) })) };
  }

  /** Always a new row, so earlier pay can still be explained. */
  async setSalary(employeeId: string, dto: SalaryDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const e = await this.person(employeeId, tx);
      if (e.userId === actor.userId) throw forbidden('Someone else has to set your own salary.');
      if (e.status === 'LEFT') throw conflict('This person has left.');
      const ids = dto.items.map((i) => i.componentId);
      if (new Set(ids).size !== ids.length) throw invalid('Each part of pay can only be there once.', { items: 'Each part can only be there once.' });
      if ((await tx.salaryComponent.count({ where: { id: { in: ids }, organisationId: actor.organisationId, status: 'ACTIVE' } })) !== ids.length) throw chooseFromList('items', 'part of pay');
      const before = await tx.salary.findFirst({ where: { employeeId }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
      const { items, ...rest } = dto;
      await tx.salary.create({ data: { ...rest, effectiveFrom: toDay(dto.effectiveFrom), employeeId, byName: actor.name, items: { create: items } } });
      // The log can be read by people who may not see pay, so it says that it changed and not to what.
      const changes = [{ field: 'Basic pay', from: null, to: 'Changed' }, ...(before && before.bankAccount !== (dto.bankAccount ?? null) ? [{ field: 'Bank account', from: null, to: 'Changed' }] : [])];
      await this.audit.record(tx, { action: 'salary.set', targetType: 'employee', targetId: employeeId, targetLabel: nameOf(e), summary: `Set ${nameOf(e)}’s salary from ${dto.effectiveFrom}`, changes });
    });
  }

  // ---- Monthly payroll

  async runs(q: ListQueryDto) {
    const where = { organisationId: RequestContext.actor().organisationId };
    const page = await paginate(q, (p) => this.prisma.payrollRun.findMany({ where, orderBy: [{ year: 'desc' }, { month: 'desc' }], ...p }), () => this.prisma.payrollRun.count({ where }));
    const sums = await this.prisma.payslip.groupBy({ by: ['runId'], where: { runId: { in: page.data.map((r) => r.id) } }, _sum: { gross: true, deductions: true, net: true }, _count: true });
    return { ...page, data: page.data.map((r) => { const s = sums.find((x) => x.runId === r.id); return { id: r.id, name: monthName(r.year, r.month), year: r.year, month: r.month, status: r.status, people: s?._count ?? 0, gross: num(s?._sum.gross), deductions: num(s?._sum.deductions), net: num(s?._sum.net), createdBy: r.createdBy, paidOn: isoDay(r.paidOn) }; }) };
  }

  private async findRun(id: string, db: Db = this.prisma) {
    const r = await db.payrollRun.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId } });
    if (!r) throw notFound('payroll');
    return r;
  }

  async run(id: string) {
    const actor = RequestContext.actor();
    const r = await this.findRun(id);
    const [sum, extras, problems, parts] = await Promise.all([
      this.prisma.payslip.aggregate({ where: { runId: id }, _sum: { gross: true, deductions: true, net: true }, _count: true }),
      this.prisma.payExtra.findMany({ where: { runId: id }, include: { employee: { select: PERSON } }, orderBy: { createdAt: 'asc' } }), this.problems(this.prisma, r),
      this.prisma.payslipLine.groupBy({ by: ['kind', 'name'], where: { payslip: { runId: id }, NOT: [{ name: { startsWith: 'Basic pay (' } }, { name: { startsWith: 'Unpaid leave (' } }] }, _sum: { amount: true }, orderBy: { _sum: { amount: 'desc' } } }),
    ]);
    return {
      id: r.id, name: monthName(r.year, r.month), year: r.year, month: r.month, status: r.status, calculatedAt: r.calculatedAt, createdBy: r.createdBy, paidOn: isoDay(r.paidOn), paidBy: r.paidBy, people: sum._count, gross: num(sum._sum.gross), deductions: num(sum._sum.deductions), net: num(sum._sum.net),
      problems, parts: parts.map((p) => ({ kind: p.kind, name: p.name, amount: num(p._sum.amount) })), extras: extras.map((x) => ({ id: x.id, kind: x.kind, name: x.name, amount: num(x.amount), byName: x.byName, employee: { id: x.employee.id, name: nameOf(x.employee) } })), approvals: await this.approvals.trail(id),
      canEdit: r.status === 'DRAFT' && actor.permissions.has('payroll.manage'), canPay: r.status === 'APPROVED' && actor.permissions.has('payroll.pay'),
    };
  }

  /** Things to put right. `stop` ones block sending for approval. */
  private async problems(db: Db, r: { id: string; organisationId: string; year: number; month: number; status: string }) {
    if (r.status !== 'DRAFT') return [];
    const { from, to } = monthOf(r.year, r.month);
    const [none, waiting, below, noBank] = await Promise.all([
      db.employee.findMany({ where: { ...this.here(r.organisationId, from, to), salaries: { none: { effectiveFrom: { lte: toDay(to) } } } }, select: PERSON, take: 100 }),
      db.employee.findMany({ where: { organisationId: r.organisationId, status: 'ONBOARDING', startDate: { lte: toDay(to) } }, select: PERSON, take: 100 }),
      db.payslip.findMany({ where: { runId: r.id, net: { lt: 0 } } }), db.payslip.findMany({ where: { runId: r.id, bankAccount: null } }),
    ]);
    return [
      ...below.map((p) => ({ stop: true, employeeId: p.employeeId, name: p.name, text: 'Deductions are more than their pay.' })),
      ...none.map((e) => ({ stop: false, employeeId: e.id, name: nameOf(e), text: 'No salary is set, so they are left out.' })),
      ...waiting.map((e) => ({ stop: false, employeeId: e.id, name: nameOf(e), text: 'Still marked as starting soon, so they are left out.' })),
      ...noBank.map((p) => ({ stop: false, employeeId: p.employeeId, name: p.name, text: 'No bank account is recorded.' })),
    ];
  }

  private here = (organisationId: string, from: string, to: string): Prisma.EmployeeWhereInput => ({ organisationId, startDate: { lte: toDay(to) }, OR: [{ status: { in: ['ACTIVE', 'SUSPENDED'] } }, { status: 'LEFT', endDate: { gte: toDay(from) } }] });

  async createRun(dto: RunDto) {
    const actor = RequestContext.actor();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const r = await tx.payrollRun.create({ data: { ...dto, organisationId: actor.organisationId, createdById: actor.userId, createdBy: actor.name } });
        await this.work(tx, r);
        await this.audit.record(tx, { action: 'payroll.started', targetType: 'payroll', targetId: r.id, targetLabel: monthName(r.year, r.month), summary: `Started payroll for ${monthName(r.year, r.month)}` });
        return { id: r.id };
      }, { timeout: 60_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('Payroll for that month is already there.', { month: 'Already started.' });
      throw e;
    }
  }

  /** Holds the run still while it changes, and refuses once it has been sent for approval. */
  private async draft(tx: Db, id: string) {
    await tx.$queryRaw`SELECT 1 FROM payroll_runs WHERE id = ${id}::uuid FOR UPDATE`;
    const r = await this.findRun(id, tx);
    if (r.status !== 'DRAFT') throw conflict('This payroll was already sent for approval, so it can’t change.');
    return r;
  }

  recalculate(id: string) {
    return this.prisma.$transaction(async (tx) => this.work(tx, await this.draft(tx, id)), { timeout: 60_000 });
  }

  private async work(tx: Db, r: { id: string; organisationId: string; year: number; month: number }) {
    const month = monthOf(r.year, r.month);
    const [people, everyone, unpaid, extras] = await Promise.all([
      tx.employee.findMany({ where: this.here(r.organisationId, month.from, month.to), include: { department: true, position: true, shift: true, salaries: { where: { effectiveFrom: { lte: toDay(month.to) } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }], take: 1, include: { items: { include: { component: true } } } } } }),
      tx.salaryComponent.findMany({ where: { organisationId: r.organisationId, status: 'ACTIVE', forEveryone: true }, orderBy: { name: 'asc' } }),
      tx.leaveDay.findMany({ where: { day: { gte: toDay(month.from), lte: toDay(month.to) }, request: { status: 'APPROVED', type: { paid: false }, employee: { organisationId: r.organisationId } } }, select: { amount: true, request: { select: { employeeId: true } } } }),
      tx.payExtra.findMany({ where: { runId: r.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    await tx.payslip.deleteMany({ where: { runId: r.id } });
    for (const e of people) {
      const s = e.salaries[0];
      if (!s) continue;
      const own = new Set(s.items.map((i) => i.componentId));
      const parts = [...s.items.map((i) => ({ name: i.component.name, kind: i.component.kind, calculation: i.component.calculation, amount: num(i.amount) })), ...everyone.filter((c) => !own.has(c.id)).map((c) => ({ name: c.name, kind: c.kind, calculation: c.calculation, amount: num(c.usual) }))];
      const [start, end] = [isoDay(e.startDate)!, e.status === 'LEFT' ? isoDay(e.endDate) : null];
      const here = [start > month.from ? start : month.from, end && end < month.to ? end : month.to];
      const pay = workOutPay({
        basic: num(s.basic), parts: parts.sort((a, b) => Number(a.kind === 'DEDUCTION') - Number(b.kind === 'DEDUCTION')), extras: extras.filter((x) => x.employeeId === e.id).map((x) => ({ name: x.name, kind: x.kind, amount: num(x.amount) })), month,
        startDate: start, endDate: end, unpaidDays: addUp(unpaid.filter((u) => u.request.employeeId === e.id).map((u) => u.amount)), workDays: daysOfWork(here[0], here[1], e.shift?.days),
      });
      const { lines, ...sums } = pay;
      await tx.payslip.create({ data: { ...sums, runId: r.id, employeeId: e.id, name: nameOf(e), staffNumber: e.staffNumber, department: e.department.name, position: e.position?.title, bankName: s.bankName, bankAccount: s.bankAccount, accountName: s.accountName, lines: { create: lines.map((l, order) => ({ ...l, order })) } } });
    }
    await tx.payrollRun.update({ where: { id: r.id }, data: { calculatedAt: new Date() } });
  }

  async addExtra(id: string, dto: ExtraDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const r = await this.draft(tx, id);
      const e = await this.person(dto.employeeId, tx);
      if (e.userId === actor.userId) throw forbidden('Someone else has to change your own pay.');
      if (!(await tx.payslip.count({ where: { runId: id, employeeId: e.id } }))) throw invalid('This person isn’t in this payroll.', { employeeId: 'Set their salary first.' });
      await tx.payExtra.create({ data: { ...dto, runId: id, byName: actor.name } });
      await this.work(tx, r);
      await this.audit.record(tx, { action: 'payroll.extra_added', targetType: 'payroll', targetId: id, targetLabel: monthName(r.year, r.month), summary: `Added a one-off ${dto.kind === 'EARNING' ? 'payment' : 'deduction'} for ${nameOf(e)}` });
    }, { timeout: 60_000 });
  }

  async removeExtra(id: string, extraId: string) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.draft(tx, id);
      const x = await tx.payExtra.findFirst({ where: { id: extraId, runId: id }, include: { employee: true } });
      if (!x) throw notFound('item');
      if (x.employee.userId === RequestContext.actor().userId) throw forbidden('Someone else has to change your own pay.');
      await tx.payExtra.delete({ where: { id: extraId } });
      await this.work(tx, r);
      await this.audit.record(tx, { action: 'payroll.extra_removed', targetType: 'payroll', targetId: id, targetLabel: monthName(r.year, r.month), summary: `Removed a one-off amount for ${nameOf(x.employee)}` });
    }, { timeout: 60_000 });
  }

  async submit(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.draft(tx, id);
      // Salaries may have changed since it was last worked out.
      await this.work(tx, r);
      const bad = (await this.problems(tx, r)).filter((p) => p.stop);
      if (bad.length) throw conflict(`Put this right first: ${bad[0].name}. ${bad[0].text}`);
      const sum = await tx.payslip.aggregate({ where: { runId: id }, _sum: { net: true }, _count: true });
      if (!sum._count) throw conflict('Nobody has a salary set for this month.');
      const name = monthName(r.year, r.month);
      await tx.payrollRun.update({ where: { id }, data: { status: 'WAITING' } });
      await this.approvals.start(tx, { kind: 'PAYROLL', subjectId: id, title: `Payroll for ${name}`, detail: `${sum._count} people`, amount: num(sum._sum.net), link: `/payroll/${id}` });
      await this.audit.record(tx, { action: 'payroll.sent', targetType: 'payroll', targetId: id, targetLabel: name, summary: `Sent ${name} payroll for approval` });
    }, { timeout: 60_000 });
  }

  async markPaid(id: string, dto: PaidDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const r = await this.findRun(id, tx);
      const { count } = await tx.payrollRun.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PAID', paidOn: toDay(dto.paidOn), paidBy: actor.name } });
      if (!count) throw conflict(r.status === 'PAID' ? 'This was already recorded as paid.' : 'This has to be approved first.');
      const name = monthName(r.year, r.month);
      const people = await tx.employee.findMany({ where: { payslips: { some: { runId: id } }, userId: { not: null } }, select: { userId: true } });
      await this.notifications.notify(tx, people.map((p) => p.userId!), { category: 'payroll', title: `Your ${name} payslip is ready`, link: '/my-pay', dedupeKey: `${id}:paid` });
      await this.audit.record(tx, { action: 'payroll.paid', targetType: 'payroll', targetId: id, targetLabel: name, summary: `Recorded ${name} salaries as paid on ${dto.paidOn}` });
    });
  }

  /** The list a bank needs. Downloading it is recorded because it holds every account number. */
  async bankList(id: string) {
    const r = await this.findRun(id);
    if (r.status !== 'APPROVED' && r.status !== 'PAID') throw conflict('This has to be approved first.');
    const rows = await this.prisma.payslip.findMany({ where: { runId: id }, orderBy: { staffNumber: 'asc' } });
    await this.audit.record(this.prisma, { action: 'payroll.bank_list', targetType: 'payroll', targetId: id, targetLabel: monthName(r.year, r.month), summary: `Downloaded the bank list for ${monthName(r.year, r.month)}` });
    return toCsv(rows, [{ header: 'Staff number', value: (p) => p.staffNumber }, { header: 'Name', value: (p) => p.name }, { header: 'Bank', value: (p) => p.bankName }, { header: 'Account number', value: (p) => p.bankAccount }, { header: 'Account name', value: (p) => p.accountName }, { header: 'Amount', value: (p) => num(p.net) }, { header: 'For', value: () => `Salary ${monthName(r.year, r.month)}` }]);
  }

  // ---- Payslips

  async slips(runId: string, q: ListQueryDto) {
    await this.findRun(runId);
    const where: Prisma.PayslipWhereInput = { runId, ...(q.search && { OR: [{ name: contains(q.search) }, { staffNumber: contains(q.search) }, { department: contains(q.search) }] }) };
    const page = await paginate(q, (p) => this.prisma.payslip.findMany({ where, include: LINES, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...p }), () => this.prisma.payslip.count({ where }));
    return { ...page, data: page.data.map((s) => this.slipView(s)) };
  }

  private slipView = (s: Slip) => ({ id: s.id, employeeId: s.employeeId, name: s.name, staffNumber: s.staffNumber, department: s.department, position: s.position, basic: num(s.basic), gross: num(s.gross), deductions: num(s.deductions), net: num(s.net), lines: s.lines.map((l) => ({ kind: l.kind, name: l.name, amount: num(l.amount) })) });

  /** Only months that were paid. Drafts could still change. */
  async mine() {
    const rows = await this.prisma.payslip.findMany({ where: { employee: { userId: RequestContext.actor().userId }, run: { status: 'PAID' } }, include: { ...LINES, run: true }, orderBy: [{ run: { year: 'desc' } }, { run: { month: 'desc' } }], take: 60 });
    return rows.map((s) => ({ ...this.slipView(s), month: monthName(s.run.year, s.run.month), paidOn: isoDay(s.run.paidOn) }));
  }

  async pdf(id: string) {
    const actor = RequestContext.actor();
    const s = await this.prisma.payslip.findFirst({ where: { id, run: { organisationId: actor.organisationId } }, include: { ...LINES, run: { include: { organisation: true } }, employee: { select: { userId: true } } } });
    const own = s?.employee.userId === actor.userId && s.run.status === 'PAID';
    if (!s || !(own || actor.permissions.has('payroll.view'))) throw notFound('payslip');
    const month = monthName(s.run.year, s.run.month);
    const part = (kind: 'EARNING' | 'DEDUCTION') => s.lines.filter((l) => l.kind === kind).map((l) => [l.name, naira(l.amount)]);
    const body = await makePdf({
      organisation: s.run.organisation.legalName ?? s.run.organisation.name, title: `Payslip for ${month}`, subtitle: s.run.status === 'PAID' ? `Paid on ${isoDay(s.run.paidOn)}` : 'Not paid yet',
      facts: [['Name', s.name], ['Staff number', s.staffNumber], ['Department', s.department], ['Job position', s.position], ['Bank', s.bankName], ['Account', s.bankAccount && `ending ${s.bankAccount.slice(-4)}`]],
      tables: [{ title: 'Pay', head: ['', 'Amount'], rows: part('EARNING'), right: [1], widths: [3, 1], total: ['Total pay', naira(s.gross)] }, { title: 'Taken off', head: ['', 'Amount'], rows: part('DEDUCTION'), right: [1], widths: [3, 1], total: ['Total taken off', naira(s.deductions)] }, { title: 'Summary', head: ['', 'Amount'], rows: [['Total pay', naira(s.gross)], ['Total taken off', naira(s.deductions)]], right: [1], widths: [3, 1], total: ['Amount paid to you', naira(s.net)] }],
      foot: `Made by Korè Enterprise for ${s.run.organisation.name}. Private.`,
    });
    return { name: `Payslip ${month} ${s.staffNumber}.pdf`, body };
  }
}
