import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { within } from '../../common/scope';
import { addUp, dayOrNull, isoDay, money2, naira, nextNumber, num, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit-logs/audit.service';
import { Attachments } from '../files/files.module';
import { ExpensesService } from '../finance/expenses.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';
import type { BillDto, LineDto, OrderQueryDto, PlaceOrderDto, PurchaseRequestDto, QuotationDto, ReceiptDto, RequestQueryDto } from './procurement.dto';

const REF = { select: { id: true, name: true } } as const;
const ORDERED = { orderBy: { order: 'asc' } } as const;
const REQUEST = { department: REF, lines: ORDERED, quotations: { include: { vendor: REF }, orderBy: { amount: 'asc' } }, orders: { select: { id: true, number: true, status: true, total: true, vendor: REF } } } satisfies Prisma.PurchaseRequestInclude;
const ORDER = { vendor: REF, request: { select: { id: true, number: true, title: true, departmentId: true, requestedById: true, department: REF } }, lines: { ...ORDERED, include: { received: { select: { quantity: true } } } }, deliveries: { include: { lines: { include: { line: { select: { name: true, unit: true } } } } }, orderBy: { createdAt: 'desc' } }, bills: { where: { status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'asc' } } } satisfies Prisma.PurchaseOrderInclude;
type Request = Prisma.PurchaseRequestGetPayload<{ include: typeof REQUEST }>;
type Order = Prisma.PurchaseOrderGetPayload<{ include: typeof ORDER }>;
const COLUMNS = { own: 'requestedById', department: 'departmentId' };
const total = (lines: LineDto[]) => addUp(lines.map((l) => money2(l.quantity * l.price)));
const lineView = (l: { id: string; name: string; quantity: unknown; unit: string | null; price: unknown }) => ({ id: l.id, name: l.name, quantity: num(l.quantity), unit: l.unit, price: num(l.price), amount: money2(num(l.quantity) * num(l.price)) });

/** From asking for something, through quotes and an order, to delivery and the supplier's bill. */
@Injectable()
export class ProcurementService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly attachments: Attachments,
    private readonly expenses: ExpensesService,
  ) {}

  onModuleInit() {
    this.approvals.on('PURCHASE', async (tx, a) => {
      const r = await tx.purchaseRequest.update({ where: { id: a.subjectId }, data: { status: 'APPROVED' } });
      const buyers = await tx.user.findMany({ where: { organisationId: r.organisationId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permissionKey: 'purchases.order' } } } } } }, select: { id: true } });
      await this.notifications.notify(tx, buyers.map((b) => b.id), { category: 'approvals', title: `${r.number} can be ordered`, body: r.title, link: `/purchasing/requests/${r.id}`, dedupeKey: `${r.id}:order` });
    }, async (tx, a) => void (await tx.purchaseRequest.update({ where: { id: a.subjectId }, data: { status: 'REJECTED' } })));

    this.attachments.register('purchase_request', async (actor, id) => {
      const r = await this.findRequest(id).catch(() => null);
      return r && { change: r.requestedById === actor.userId || actor.permissions.has('purchases.order'), label: r.number };
    });
    this.attachments.register('purchase_order', async (actor, id) => {
      const o = await this.findOrder(id).catch(() => null);
      return o && { change: actor.permissions.has('purchases.order') || actor.permissions.has('purchases.receive'), label: o.number };
    });
    this.attachments.register('vendor', async (actor, id) => {
      if (!actor.permissions.has('vendors.view')) return null;
      const v = await this.prisma.vendor.findFirst({ where: { id, organisationId: actor.organisationId } });
      return v && { change: actor.permissions.has('vendors.manage'), label: v.name };
    });
  }

  // ---- Requests

  async requests(q: RequestQueryDto) {
    const where: Prisma.PurchaseRequestWhereInput = { AND: [within(RequestContext.actor(), 'purchases.view', COLUMNS), { status: q.status ?? undefined, departmentId: q.departmentId ?? undefined }, q.search ? { OR: [{ number: contains(q.search) }, { title: contains(q.search) }, { requestedBy: contains(q.search) }] } : {}] };
    const page = await paginate(q, (p) => this.prisma.purchaseRequest.findMany({ where, include: REQUEST, orderBy: orderBy<Prisma.PurchaseRequestOrderByWithRelationInput>(q.sort, { number: (d) => ({ number: d }), estimate: (d) => ({ estimate: d }) }, 'number:desc'), ...p }), () => this.prisma.purchaseRequest.count({ where }));
    return { ...page, data: page.data.map((r) => this.requestView(r)) };
  }

  private async findRequest(id: string, db: Db = this.prisma): Promise<Request> {
    const actor = RequestContext.actor();
    const r = await db.purchaseRequest.findFirst({ where: { id, organisationId: actor.organisationId }, include: REQUEST });
    const seen = r && ((await db.purchaseRequest.count({ where: { AND: [{ id }, within(actor, 'purchases.view', COLUMNS)] } })) > 0 || (await this.approvals.involves(id, db)));
    if (!r || !seen) throw notFound('purchase request');
    return r;
  }

  async request(id: string) {
    const actor = RequestContext.actor();
    const r = await this.findRequest(id);
    return {
      ...this.requestView(r), reason: r.reason, lines: r.lines.map(lineView), approvals: await this.approvals.trail(id), orders: r.orders.map((o) => ({ ...o, total: num(o.total) })),
      quotations: r.quotations.map((v) => ({ id: v.id, vendor: v.vendor, amount: num(v.amount), validUntil: isoDay(v.validUntil), note: v.note, chosen: v.chosen, byName: v.byName })),
      canCancel: this.mayCancel(actor, r), canQuote: actor.permissions.has('purchases.order') && (r.status === 'WAITING' || r.status === 'APPROVED'), canOrder: actor.permissions.has('purchases.order') && r.status === 'APPROVED',
    };
  }

  private requestView = (r: Request) => ({ id: r.id, number: r.number, title: r.title, department: r.department, neededBy: isoDay(r.neededBy), estimate: num(r.estimate), status: r.status, requestedBy: r.requestedBy, items: r.lines.length, createdAt: r.createdAt });
  private mayCancel = (actor: Actor, r: Request) => (r.status === 'WAITING' || r.status === 'APPROVED') && (r.requestedById === actor.userId || actor.permissions.has('purchases.order'));

  createRequest(dto: PurchaseRequestDto) {
    const actor = RequestContext.actor();
    const { organisationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
      const estimate = total(dto.lines);
      if (estimate <= 0) throw invalid('Give a likely price for at least one item.', { lines: 'Give a likely price for at least one item.' });
      const row = await tx.purchaseRequest.create({ data: { organisationId, number: await nextNumber(tx, organisationId, 'PR'), title: dto.title, reason: dto.reason, departmentId: dto.departmentId, neededBy: dayOrNull(dto.neededBy), estimate, requestedById: actor.userId, requestedBy: actor.name, lines: { create: dto.lines.map((l, i) => ({ ...l, order: i })) } } });
      await this.audit.record(tx, { action: 'purchase.asked', targetType: 'purchase', targetId: row.id, targetLabel: row.number, summary: `Asked to buy ${row.title} for about ${naira(estimate)}` });
      await this.approvals.start(tx, { kind: 'PURCHASE', subjectId: row.id, title: `${row.number}: ${row.title}`, amount: estimate, link: `/purchasing/requests/${row.id}`, departmentId: row.departmentId });
      return { id: row.id, number: row.number };
    });
  }

  async cancelRequest(id: string, reason: string) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const r = await this.findRequest(id, tx);
      if (!this.mayCancel(actor, r)) throw forbidden(r.status === 'ORDERED' ? 'This was already ordered. Cancel the order instead.' : 'You can’t cancel this.');
      const { count } = await tx.purchaseRequest.updateMany({ where: { id, status: r.status }, data: { status: 'CANCELLED' } });
      if (!count) throw conflict('Someone changed this just now. Look again.');
      await this.approvals.cancel(tx, id);
      await this.audit.record(tx, { action: 'purchase.cancelled', targetType: 'purchase', targetId: id, targetLabel: r.number, summary: `Cancelled ${r.number}`, changes: this.audit.diff({}, { Reason: reason }) });
    });
  }

  async addQuotation(id: string, dto: QuotationDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const r = await this.findRequest(id, tx);
      if (r.status !== 'WAITING' && r.status !== 'APPROVED') throw conflict('Quotes can only be added before ordering.');
      const vendor = await tx.vendor.findFirst({ where: { id: dto.vendorId, organisationId: actor.organisationId, status: 'ACTIVE' } });
      if (!vendor) throw chooseFromList('vendorId', 'supplier');
      await tx.quotation.create({ data: { ...dto, requestId: id, validUntil: dayOrNull(dto.validUntil), byName: actor.name } });
      await this.audit.record(tx, { action: 'purchase.quoted', targetType: 'purchase', targetId: id, targetLabel: r.number, summary: `Recorded a quote of ${naira(dto.amount)} from ${vendor.name}` });
    });
  }

  // ---- Orders

  placeOrder(id: string, dto: PlaceOrderDto) {
    const actor = RequestContext.actor();
    const { organisationId } = actor;
    return this.prisma.$transaction(async (tx) => {
      const r = await this.findRequest(id, tx);
      if (r.status !== 'APPROVED') throw conflict(r.status === 'WAITING' ? 'This has to be approved first.' : 'This request can’t be ordered.');
      const vendor = await tx.vendor.findFirst({ where: { id: dto.vendorId, organisationId, status: 'ACTIVE' } });
      if (!vendor) throw chooseFromList('vendorId', 'supplier');
      const sum = total(dto.lines);
      // Approval was for an amount. A little more is normal; much more needs asking again.
      if (sum > num(r.estimate) * 1.1) throw invalid(`This is more than 10% above the ${naira(r.estimate)} that was approved. Make a new request for the higher amount.`, { lines: 'More than was approved.' });
      const { count } = await tx.purchaseRequest.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'ORDERED' } });
      if (!count) throw conflict('Someone ordered this just now.');
      const o = await tx.purchaseOrder.create({ data: { organisationId, number: await nextNumber(tx, organisationId, 'PO'), requestId: id, vendorId: vendor.id, total: sum, expectedOn: dayOrNull(dto.expectedOn), terms: dto.terms, createdBy: actor.name, lines: { create: dto.lines.map((l, i) => ({ ...l, order: i })) } } });
      await tx.quotation.updateMany({ where: { requestId: id, vendorId: vendor.id }, data: { chosen: true } });
      await this.audit.record(tx, { action: 'purchase.ordered', targetType: 'purchase_order', targetId: o.id, targetLabel: o.number, summary: `Placed ${o.number} with ${vendor.name} for ${naira(sum)}` });
      if (r.requestedById) await this.notifications.notify(tx, [r.requestedById], { category: 'approvals', title: `${r.title} was ordered`, body: dto.expectedOn ? `Expected on ${dto.expectedOn}` : undefined, link: `/purchasing/requests/${id}`, dedupeKey: `${o.id}:placed` });
      return { id: o.id, number: o.number };
    });
  }

  private seenOrders(actor: Actor): Prisma.PurchaseOrderWhereInput {
    return { organisationId: actor.organisationId, request: within(actor, 'purchases.view', COLUMNS) as Prisma.PurchaseRequestWhereInput };
  }
  private async findOrder(id: string, db: Db = this.prisma): Promise<Order> {
    const o = await db.purchaseOrder.findFirst({ where: { AND: [{ id }, this.seenOrders(RequestContext.actor())] }, include: ORDER });
    if (!o) throw notFound('order');
    return o;
  }

  async orders(q: OrderQueryDto) {
    const where: Prisma.PurchaseOrderWhereInput = { AND: [this.seenOrders(RequestContext.actor()), { status: q.status ?? undefined, vendorId: q.vendorId ?? undefined }, q.search ? { OR: [{ number: contains(q.search) }, { vendor: { name: contains(q.search) } }, { request: { title: contains(q.search) } }] } : {}] };
    const page = await paginate(q, (p) => this.prisma.purchaseOrder.findMany({ where, include: ORDER, orderBy: orderBy<Prisma.PurchaseOrderOrderByWithRelationInput>(q.sort, { number: (d) => ({ number: d }), total: (d) => ({ total: d }) }, 'number:desc'), ...p }), () => this.prisma.purchaseOrder.count({ where }));
    return { ...page, data: page.data.map(this.orderView) };
  }

  async order(id: string) {
    const actor = RequestContext.actor();
    const o = await this.findOrder(id);
    const open = o.status === 'SENT' || o.status === 'PART_RECEIVED';
    return {
      ...this.orderView(o), terms: o.terms,
      lines: o.lines.map((l) => ({ ...lineView(l), received: addUp(l.received.map((r) => r.quantity)) })),
      deliveries: o.deliveries.map((d) => ({ id: d.id, receivedOn: isoDay(d.receivedOn), note: d.note, byName: d.byName, lines: d.lines.map((l) => ({ name: l.line.name, unit: l.line.unit, quantity: num(l.quantity) })) })),
      bills: o.bills.map((b) => ({ id: b.id, number: b.number, title: b.title, amount: num(b.amount), status: b.status, paidOn: isoDay(b.paidOn) })),
      canReceive: open && actor.permissions.has('purchases.receive'), canBill: o.status !== 'CANCELLED' && actor.permissions.has('purchases.order'), canCancel: o.status === 'SENT' && !o.bills.length && actor.permissions.has('purchases.order'),
    };
  }

  private orderView = (o: Order) => ({
    id: o.id, number: o.number, vendor: o.vendor, request: { id: o.request.id, number: o.request.number, title: o.request.title }, department: o.request.department, total: num(o.total), expectedOn: isoDay(o.expectedOn), status: o.status, createdBy: o.createdBy, createdAt: o.createdAt,
    billed: addUp(o.bills.filter((b) => b.status !== 'REJECTED').map((b) => b.amount)), paid: addUp(o.bills.filter((b) => b.status === 'PAID').map((b) => b.amount)),
  });

  async receive(id: string, dto: ReceiptDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const o = await this.findOrder(id, tx);
      if (o.status !== 'SENT' && o.status !== 'PART_RECEIVED') throw conflict(o.status === 'RECEIVED' ? 'Everything was already received.' : 'This order was cancelled.');
      const came = dto.lines.filter((l) => l.quantity > 0);
      if (!came.length) throw invalid('Enter how many arrived.', { lines: 'Enter how many arrived.' });
      const waiting = new Map(o.lines.map((l) => [l.id, { name: l.name, left: addUp([l.quantity, ...l.received.map((r) => -num(r.quantity))]) }]));
      for (const l of came) {
        const line = waiting.get(l.lineId);
        if (!line) throw invalid('That item isn’t on this order.');
        if (l.quantity > line.left) throw invalid(`Only ${line.left} of ${line.name} ${line.left === 1 ? 'is' : 'are'} still to come.`, { lines: 'More than was ordered.' });
        line.left = addUp([line.left, -l.quantity]);
      }
      await tx.goodsReceipt.create({ data: { orderId: id, receivedOn: toDay(dto.receivedOn), note: dto.note, byName: actor.name, lines: { create: came.map((l) => ({ orderLineId: l.lineId, quantity: l.quantity })) } } });
      const all = [...waiting.values()].every((l) => l.left <= 0);
      await tx.purchaseOrder.update({ where: { id }, data: { status: all ? 'RECEIVED' : 'PART_RECEIVED' } });
      await this.audit.record(tx, { action: 'purchase.received', targetType: 'purchase_order', targetId: id, targetLabel: o.number, summary: `Recorded ${all ? 'the rest' : 'part'} of ${o.number} arriving` });
      if (all && o.request.requestedById) await this.notifications.notify(tx, [o.request.requestedById], { category: 'approvals', title: `${o.request.title} has arrived`, link: `/purchasing/orders/${id}`, dedupeKey: `${id}:arrived` });
    });
  }

  bill(id: string, dto: BillDto) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const o = await this.findOrder(id, tx);
      if (o.status === 'CANCELLED') throw conflict('This order was cancelled.');
      const e = await this.expenses.billOrder(tx, { id, number: o.number, total: o.total, vendorId: o.vendorId, departmentId: o.request.departmentId }, dto);
      await this.audit.record(tx, { action: 'purchase.billed', targetType: 'purchase_order', targetId: id, targetLabel: o.number, summary: `Recorded a bill of ${naira(dto.amount)} for ${o.number}` });
      return { id: e.id, number: e.number };
    });
  }

  async cancelOrder(id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const o = await this.findOrder(id, tx);
      if (o.status !== 'SENT' || o.bills.length) throw conflict('Something was already delivered or billed, so this can’t be cancelled.');
      const { count } = await tx.purchaseOrder.updateMany({ where: { id, status: 'SENT' }, data: { status: 'CANCELLED' } });
      if (!count) throw conflict('Someone changed this just now. Look again.');
      // The request goes back to approved, so it can be ordered from someone else.
      await tx.purchaseRequest.update({ where: { id: o.requestId }, data: { status: 'APPROVED' } });
      await this.audit.record(tx, { action: 'purchase.order_cancelled', targetType: 'purchase_order', targetId: id, targetLabel: o.number, summary: `Cancelled ${o.number}`, changes: this.audit.diff({}, { Reason: reason }) });
    });
  }
}
