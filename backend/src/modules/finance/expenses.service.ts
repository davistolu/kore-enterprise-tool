import { Injectable, type OnModuleInit } from '@nestjs/common';
import { localDay } from '@kore/contracts';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { within } from '../../common/scope';
import { toCsv } from '../../common/utils/csv';
import { addUp, isoDay, naira, nextNumber, num, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit-logs/audit.service';
import { Attachments } from '../files/files.module';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';
import type { PermissionKey } from '../roles/permission-catalogue';
import { BudgetsService } from './budgets.service';
import type { CancelDto, ExpenseDto, ExpenseQueryDto, PayDto } from './finance.dto';
import { PettyCashService } from './petty-cash.service';

const REF = { select: { id: true, name: true } } as const;
const VIEW = { category: REF, department: REF, project: REF, vendor: REF, purchaseOrder: { select: { id: true, number: true } } } satisfies Prisma.ExpenseInclude;
type Row = Prisma.ExpenseGetPayload<{ include: typeof VIEW }>;
export const EXPENSE_WORDS = { WAITING: 'Waiting for approval', APPROVED: 'Approved, not paid', REJECTED: 'Turned down', PAID: 'Paid', CANCELLED: 'Cancelled' } as const;
const COLUMNS = { own: 'requestedById', department: 'departmentId' };

@Injectable()
export class ExpensesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly attachments: Attachments,
    private readonly budgets: BudgetsService,
    private readonly petty: PettyCashService,
  ) {}

  onModuleInit() {
    this.approvals.on('EXPENSE', async (tx, a) => {
      const e = await tx.expense.update({ where: { id: a.subjectId }, data: { status: 'APPROVED' } });
      const payers = await tx.user.findMany({ where: { organisationId: e.organisationId, status: 'ACTIVE', id: { not: e.requestedById ?? undefined }, roles: { some: { role: { permissions: { some: { permissionKey: 'expenses.pay' } } } } } }, select: { id: true } });
      await this.notifications.notify(tx, payers.map((p) => p.id), { category: 'approvals', title: `${e.number} is ready to pay`, body: `${e.title}, ${naira(e.amount)}`, link: `/spending/${e.id}`, dedupeKey: `${e.id}:pay` });
    }, async (tx, a) => void (await tx.expense.update({ where: { id: a.subjectId }, data: { status: 'REJECTED' } })));

    this.attachments.register('expense', async (actor, id) => {
      const e = await this.find(id).catch(() => null);
      return e && { change: e.requestedById === actor.userId ? e.status === 'WAITING' || e.status === 'APPROVED' : actor.permissions.has('expenses.pay'), label: `${e.number} ${e.title}` };
    });
  }

  private filter(q: ExpenseQueryDto, permission: PermissionKey = 'expenses.view'): Prisma.ExpenseWhereInput {
    const actor = RequestContext.actor();
    return {
      AND: [
        within(actor, permission, COLUMNS),
        { status: q.status ?? undefined, kind: q.kind ?? undefined, categoryId: q.categoryId ?? undefined, departmentId: q.departmentId ?? undefined, projectId: q.projectId ?? undefined, vendorId: q.vendorId ?? undefined, requestedById: q.mine ? actor.userId : undefined, spentOn: { gte: q.from ? toDay(q.from) : undefined, lte: q.to ? toDay(q.to) : undefined } },
        q.search ? { OR: [{ number: contains(q.search) }, { title: contains(q.search) }, { requestedBy: contains(q.search) }, { vendor: { name: contains(q.search) } }] } : {},
      ],
    };
  }

  async list(q: ExpenseQueryDto) {
    const where = this.filter(q);
    const order = orderBy<Prisma.ExpenseOrderByWithRelationInput>(q.sort, { number: (d) => ({ number: d }), amount: (d) => ({ amount: d }), spentOn: (d) => ({ spentOn: d }) }, 'number:desc');
    const page = await paginate(q, (p) => this.prisma.expense.findMany({ where, include: VIEW, orderBy: order, ...p }), () => this.prisma.expense.count({ where }));
    return { ...page, data: page.data.map(this.view) };
  }

  /** Asked for, approved, paid and turned down are kept apart, so nobody mistakes a request for money spent. */
  async totals(q: ExpenseQueryDto) {
    const rows = await this.prisma.expense.groupBy({ by: ['status'], where: this.filter({ ...q, status: null }), _sum: { amount: true }, _count: true });
    const of = (s: string) => { const r = rows.find((x) => x.status === s); return { amount: num(r?._sum.amount), count: r?._count ?? 0 }; };
    return { waiting: of('WAITING'), approved: of('APPROVED'), paid: of('PAID'), rejected: of('REJECTED') };
  }

  async export(q: ExpenseQueryDto) {
    const rows = await this.prisma.expense.findMany({ where: this.filter(q, 'expenses.export'), include: VIEW, orderBy: { number: 'asc' }, take: 20_000 });
    await this.audit.record(this.prisma, { action: 'expense.exported', targetType: 'expense', summary: `Downloaded ${rows.length} expenses` });
    return toCsv(rows, [
      { header: 'Number', value: (r) => r.number }, { header: 'Title', value: (r) => r.title }, { header: 'Kind', value: (r) => (r.kind === 'PAYMENT' ? 'Company payment' : 'Pay back') }, { header: 'Amount', value: (r) => num(r.amount) }, { header: 'Date', value: (r) => isoDay(r.spentOn) }, { header: 'Category', value: (r) => r.category.name },
      { header: 'Department', value: (r) => r.department.name }, { header: 'Project', value: (r) => r.project?.name }, { header: 'Supplier', value: (r) => r.vendor?.name }, { header: 'Asked by', value: (r) => r.requestedBy }, { header: 'Status', value: (r) => EXPENSE_WORDS[r.status] }, { header: 'Paid on', value: (r) => isoDay(r.paidOn) }, { header: 'Payment reference', value: (r) => r.payReference },
    ]);
  }

  /** People the approval is waiting for may open it even when their role doesn't list it. */
  private async find(id: string, db: Db = this.prisma): Promise<Row> {
    const actor = RequestContext.actor();
    const row = await db.expense.findFirst({ where: { id, organisationId: actor.organisationId }, include: VIEW });
    const allowed = row && ((await db.expense.count({ where: { AND: [{ id }, within(actor, 'expenses.view', COLUMNS)] } })) > 0 || (await this.approvals.involves(id, db)));
    if (!row || !allowed) throw notFound('expense');
    return row;
  }

  async get(id: string) {
    const actor = RequestContext.actor();
    const e = await this.find(id);
    const own = e.requestedById === actor.userId;
    return {
      ...this.view(e), description: e.description, payMethod: e.payMethod, paidBy: e.paidBy, approvals: await this.approvals.trail(id),
      budget: actor.permissions.has('budgets.view') || (await this.approvals.involves(id)) ? await this.budgets.room(this.prisma, e.departmentId, e.categoryId, e.spentOn.getUTCFullYear()) : null,
      canCancel: this.mayCancel(actor, e), canPay: e.status === 'APPROVED' && !own && actor.permissions.has('expenses.pay'),
    };
  }

  private mayCancel = (actor: Actor, e: Row) => (e.status === 'WAITING' && (e.requestedById === actor.userId || actor.permissions.has('expenses.pay'))) || (e.status === 'APPROVED' && actor.permissions.has('expenses.pay'));

  create(dto: ExpenseDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const { organisationId } = actor;
      const active = { organisationId, status: 'ACTIVE' as const };
      const today = localDay(new Date(), (await tx.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { timezone: true } })).timezone);
      if (dto.kind === 'REIMBURSEMENT' && dto.spentOn > today) throw invalid('That date hasn’t come yet.', { spentOn: 'Choose today or earlier.' });
      if (!(await tx.expenseCategory.count({ where: { id: dto.categoryId, ...active } }))) throw chooseFromList('categoryId', 'category');
      if (!(await tx.department.count({ where: { id: dto.departmentId, ...active } }))) throw chooseFromList('departmentId', 'department');
      if (dto.projectId && !(await tx.project.count({ where: { id: dto.projectId, ...active } }))) throw chooseFromList('projectId', 'project');
      if (dto.vendorId && !(await tx.vendor.count({ where: { id: dto.vendorId, ...active } }))) throw chooseFromList('vendorId', 'supplier');
      const row = await tx.expense.create({ data: { ...dto, spentOn: toDay(dto.spentOn), organisationId, number: await nextNumber(tx, organisationId, 'EXP'), requestedById: actor.userId, requestedBy: actor.name } });
      await this.audit.record(tx, { action: 'expense.asked', targetType: 'expense', targetId: row.id, targetLabel: row.number, summary: `Asked for ${naira(row.amount)}: ${row.title}` });
      await this.approvals.start(tx, { kind: 'EXPENSE', subjectId: row.id, title: `${row.number}: ${row.title}`, amount: num(row.amount), link: `/spending/${row.id}`, departmentId: row.departmentId, categoryId: row.categoryId });
      return { id: row.id, number: row.number };
    });
  }

  async cancel(id: string, dto: CancelDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const e = await this.find(id, tx);
      if (!this.mayCancel(actor, e)) throw e.status === 'PAID' ? conflict('This was already paid, so it can’t be cancelled.') : forbidden('You can’t cancel this.');
      const { count } = await tx.expense.updateMany({ where: { id, status: e.status }, data: { status: 'CANCELLED' } });
      if (!count) throw conflict('Someone changed this just now. Look again.');
      await this.approvals.cancel(tx, id);
      await this.audit.record(tx, { action: 'expense.cancelled', targetType: 'expense', targetId: id, targetLabel: e.number, summary: `Cancelled ${e.number}`, changes: this.audit.diff({}, { Reason: dto.reason }) });
      if (e.requestedById && e.requestedById !== actor.userId) await this.notifications.notify(tx, [e.requestedById], { category: 'approvals', title: `${e.number} was cancelled`, body: dto.reason, link: `/spending/${id}`, dedupeKey: `${id}:cancelled` });
    });
  }

  /** Records a payment made elsewhere. No money moves from here. */
  async pay(id: string, dto: PayDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const e = await this.find(id, tx);
      if (e.requestedById === actor.userId) throw forbidden('Someone else has to record payment of your own expense.');
      if (dto.method === 'Petty cash' && !dto.boxId) throw invalid('Choose which petty cash box.', { boxId: 'Choose one.' });
      const { count } = await tx.expense.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PAID', paidOn: toDay(dto.paidOn), paidBy: actor.name, payMethod: dto.method, payReference: dto.reference } });
      if (!count) throw conflict(e.status === 'PAID' ? 'This was already paid.' : 'This has to be approved first.');
      if (dto.method === 'Petty cash') await this.petty.take(tx, dto.boxId!, num(e.amount), `${e.number}: ${e.title}`, id);
      await this.audit.record(tx, { action: 'expense.paid', targetType: 'expense', targetId: id, targetLabel: e.number, summary: `Recorded payment of ${naira(e.amount)} for ${e.number}`, changes: this.audit.diff({}, { 'Paid on': dto.paidOn, How: dto.method, Reference: dto.reference }) });
      if (e.requestedById) await this.notifications.notify(tx, [e.requestedById], { category: 'approvals', title: `${e.number} was paid`, body: `${e.title}, ${naira(e.amount)}`, link: `/spending/${id}`, dedupeKey: `${id}:paid` });
    });
  }

  /** A supplier's bill against an order. The purchase was approved already, so this only has to stay within the order. */
  async billOrder(tx: Db, order: { id: string; number: string; total: unknown; vendorId: string; departmentId: string }, bill: { amount: number; spentOn: string; categoryId: string; title: string }) {
    const actor = RequestContext.actor();
    if (!(await tx.expenseCategory.count({ where: { id: bill.categoryId, organisationId: actor.organisationId, status: 'ACTIVE' } }))) throw chooseFromList('categoryId', 'category');
    const earlier = await tx.expense.findMany({ where: { purchaseOrderId: order.id, status: { in: ['APPROVED', 'PAID', 'WAITING'] } }, select: { amount: true } });
    const left = addUp([order.total, ...earlier.map((e) => -num(e.amount))]);
    if (bill.amount > left) throw invalid(left > 0 ? `Only ${naira(left)} of this order is left to bill.` : 'This order is already billed in full.', { amount: 'This is more than the order.' });
    return tx.expense.create({ data: { organisationId: actor.organisationId, number: await nextNumber(tx, actor.organisationId, 'EXP'), kind: 'PAYMENT', title: bill.title, description: `Bill for ${order.number}`, amount: bill.amount, spentOn: toDay(bill.spentOn), categoryId: bill.categoryId, departmentId: order.departmentId, vendorId: order.vendorId, purchaseOrderId: order.id, status: 'APPROVED', requestedById: actor.userId, requestedBy: actor.name } });
  }

  private view = (e: Row) => ({
    id: e.id, number: e.number, kind: e.kind, title: e.title, amount: num(e.amount), spentOn: isoDay(e.spentOn), category: e.category, department: e.department, project: e.project, vendor: e.vendor, purchaseOrder: e.purchaseOrder, status: e.status, requestedBy: e.requestedBy, paidOn: isoDay(e.paidOn), payReference: e.payReference, createdAt: e.createdAt,
  });
}
