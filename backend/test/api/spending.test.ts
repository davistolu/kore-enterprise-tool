import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addBusinessDefaults } from '../../src/modules/organisation/business-defaults';
import { RecurringExpenses, nextDate } from '../../src/modules/finance/recurring';
import { approve, company, member } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let co: Awaited<ReturnType<typeof company>>;
let staff: Awaited<ReturnType<typeof member>>, manager: typeof staff, finance: Agent, accounts: Agent, ceo: Agent, buyer: Agent;
let cat: string;
const on = '2026-03-10';
const id = async (r: { expect: (n: number) => Promise<{ body: { id: string } }> }) => (await r.expect(201)).body.id;
const spend = (who: Agent, o: object = {}) => who.post('/api/v1/expenses').send({ kind: 'REIMBURSEMENT', title: 'Taxi to client', amount: 12_000, spentOn: on, categoryId: cat, departmentId: co.department.id, ...o });

beforeAll(async () => {
  w = await World.create();
  co = await company(w);
  await addBusinessDefaults(w.prisma as never, w.organisationId);
  manager = await member(w, co, 'Musa', 'department_manager');
  await w.prisma.department.update({ where: { id: co.department.id }, data: { headUserId: manager.user.id } });
  staff = await member(w, co, 'Ada', 'employee', { managerId: manager.id });
  [finance, accounts, ceo, buyer] = await Promise.all(['finance_manager', 'finance_admin', 'ceo', 'procurement_officer'].map((r) => w.as(r as 'ceo')));
  cat = (await w.prisma.expenseCategory.findFirstOrThrow({ where: { organisationId: w.organisationId, code: 'TRAVEL' } })).id;
});
afterAll(() => w.close());

describe('expenses', () => {
  it('goes from the person, to their manager, to finance, to paid, and shows in the budget', async () => {
    await accounts.post('/api/v1/budgets').send({ departmentId: co.department.id, year: 2026, amount: 100_000 }).expect(201);
    await accounts.post('/api/v1/budgets').send({ departmentId: co.department.id, year: 2026, amount: 5 }).expect(409);
    const e = await id(spend(staff.agent));
    // Finance can't jump ahead of the manager, and nobody can approve or pay early.
    await expect(approve(finance, e)).rejects.toThrow();
    await expect(approve(staff.agent, e)).rejects.toThrow();
    await accounts.post(`/api/v1/expenses/${e}/pay`).send({ paidOn: on, method: 'Bank transfer' }).expect(409);
    await approve(manager.agent, e);
    await approve(finance, e);
    const seen = (await staff.agent.get(`/api/v1/expenses/${e}`).expect(200)).body;
    expect(seen).toMatchObject({ status: 'APPROVED', amount: 12_000, canPay: false });
    expect(seen.approvals[0].steps.map((s: { status: string }) => s.status)).toEqual(['APPROVED', 'APPROVED']);
    const paid = await Promise.all([1, 2].map(() => accounts.post(`/api/v1/expenses/${e}/pay`).send({ paidOn: on, method: 'Bank transfer', reference: 'TRF-1' })));
    expect(paid.map((r) => r.status).sort()).toEqual([204, 409]);
    const [b] = (await manager.agent.get('/api/v1/budgets?year=2026').expect(200)).body;
    expect(b).toMatchObject({ amount: 100_000, paid: 12_000, left: 88_000 });
    expect((await staff.agent.get('/api/v1/expenses/totals').expect(200)).body.paid).toEqual({ amount: 12_000, count: 1 });
  });

  it('sends large amounts to the CEO as well, and says why something was turned down', async () => {
    const e = await id(spend(staff.agent, { amount: 600_000 }));
    await approve(manager.agent, e);
    await approve(finance, e);
    expect((await staff.agent.get(`/api/v1/expenses/${e}`)).body.status).toBe('WAITING');
    await approve(ceo, e, 'REJECTED', undefined, 422);
    await approve(ceo, e, 'REJECTED', 'Too much for now');
    expect((await staff.agent.get(`/api/v1/expenses/${e}`)).body.status).toBe('REJECTED');
    expect(await w.prisma.notification.count({ where: { userId: staff.user.id, title: 'Turned down', body: { contains: 'Too much for now' } } })).toBe(1);
  });

  it('keeps expenses private, and never lets someone approve or pay their own', async () => {
    const e = await id(spend(staff.agent));
    const other = await member(w, co, 'Bola');
    await other.agent.get(`/api/v1/expenses/${e}`).expect(404);
    await other.agent.get('/api/v1/expenses/export').expect(403);
    const mine = await id(spend(accounts));
    // No manager is set for this person, so that step is skipped and the head of the paying department answers.
    await approve(manager.agent, mine);
    await approve(finance, mine);
    await accounts.post(`/api/v1/expenses/${mine}/pay`).send({ paidOn: on, method: 'Cash' }).expect(403);
    const admin = await w.as('super_admin');
    const theirs = await id(spend(admin));
    await expect(approve(admin, theirs)).rejects.toThrow();
  });

  it('pays from petty cash only when there is enough', async () => {
    const box = await id(accounts.post('/api/v1/petty-cash-boxes').send({ name: 'Front desk', branchId: co.branch.id, keeper: 'Ada' }));
    await accounts.post(`/api/v1/petty-cash/${box}/entries`).send({ way: 'IN', amount: 15_000, text: 'Opening' }).expect(204);
    const [a, b] = [await id(spend(staff.agent)), await id(spend(staff.agent))];
    for (const e of [a, b]) {
      await approve(manager.agent, e);
      await approve(finance, e);
    }
    const r = await Promise.all([a, b].map((e) => accounts.post(`/api/v1/expenses/${e}/pay`).send({ paidOn: on, method: 'Petty cash', boxId: box })));
    expect(r.map((x) => x.status).sort()).toEqual([204, 422]);
    expect((await accounts.get('/api/v1/petty-cash/balances')).body[box]).toBe(3000);
    // The refused payment left no trace.
    expect(await w.prisma.expense.count({ where: { id: { in: [a, b] }, status: 'APPROVED' } })).toBe(1);
  });

  it('adds regular payments once when they are due', async () => {
    expect(nextDate('2027-01-31', 'MONTH', 31)).toBe('2027-02-28');
    expect(nextDate('2027-02-28', 'MONTH', 31)).toBe('2027-03-31');
    const today = new Date().toISOString().slice(0, 10);
    const r = await id(accounts.post('/api/v1/recurring-expenses').send({ name: 'Internet', amount: 45_000, every: 'MONTH', nextOn: today, categoryId: cat, departmentId: co.department.id }));
    const job = w.app.get(RecurringExpenses);
    const later = new Date(Date.now() + 3_600_000);
    await Promise.all([job.run(later), job.run(later)]);
    await job.run(later);
    expect(await w.prisma.expense.count({ where: { recurringId: r } })).toBe(1);
  });
});

describe('approval rules', () => {
  it('uses the most exact rule, and skips a step nobody can answer', async () => {
    const it = await w.as('ceo');
    const role = await w.prisma.role.findFirstOrThrow({ where: { organisationId: w.organisationId, key: 'operations_manager' } });
    const fuel = await w.prisma.expenseCategory.findFirstOrThrow({ where: { organisationId: w.organisationId, code: 'FUEL' } });
    await staff.agent.get('/api/v1/approval-rules').expect(403);
    await it.post('/api/v1/approval-rules').send({ kind: 'EXPENSE', name: 'Fuel', categoryId: fuel.id, steps: [{ approver: 'ROLE' }] }).expect(422);
    const rule = await id(it.post('/api/v1/approval-rules').send({ kind: 'EXPENSE', name: 'Fuel', categoryId: fuel.id, steps: [{ approver: 'ROLE', roleId: role.id }] }));
    const e = await id(spend(staff.agent, { categoryId: fuel.id }));
    await approve(await w.as('operations_manager'), e);
    expect((await staff.agent.get(`/api/v1/expenses/${e}`)).body.status).toBe('APPROVED');
    await it.post(`/api/v1/approval-rules/${rule}/remove`).expect(204);
    // The head's own request: no manager and no one above, so finance answers alone.
    const own = await id(spend(manager.agent));
    expect((await manager.agent.get(`/api/v1/expenses/${own}`)).body.approvals[0].steps.map((s: { status: string }) => s.status)).toEqual(['SKIPPED', 'WAITING']);
  });
});

describe('purchasing', () => {
  it('goes from a request to an order, a delivery and a bill, and never over what was agreed', async () => {
    const vendor = await id(buyer.post('/api/v1/vendors').send({ name: 'Zinox', code: 'ZIN', bankAccount: '0123456789' }));
    const log = await w.prisma.auditLog.findFirstOrThrow({ where: { action: 'vendor.created', targetId: vendor } });
    expect(JSON.stringify(log.changes)).toContain('ending 6789');
    expect(JSON.stringify(log.changes)).not.toContain('0123456789');
    const line = { name: 'Laptop', quantity: 2, unit: 'piece', price: 300_000 };
    const r = await id(staff.agent.post('/api/v1/purchase-requests').send({ title: 'Laptops', departmentId: co.department.id, lines: [line] }));
    await buyer.post(`/api/v1/purchase-requests/${r}/order`).send({ vendorId: vendor, lines: [line] }).expect(409);
    await buyer.post(`/api/v1/purchase-requests/${r}/quotations`).send({ vendorId: vendor, amount: 610_000 }).expect(204);
    await approve(manager.agent, r);
    await approve(finance, r);
    await buyer.post(`/api/v1/purchase-requests/${r}/order`).send({ vendorId: vendor, lines: [{ ...line, price: 400_000 }] }).expect(422);
    const o = await id(buyer.post(`/api/v1/purchase-requests/${r}/order`).send({ vendorId: vendor, lines: [{ ...line, price: 305_000 }] }));
    const order = (await staff.agent.get(`/api/v1/purchase-orders/${o}`).expect(200)).body;
    expect(order).toMatchObject({ total: 610_000, status: 'SENT', canReceive: false });
    const got = (quantity: number) => buyer.post(`/api/v1/purchase-orders/${o}/receive`).send({ receivedOn: on, lines: [{ lineId: order.lines[0].id, quantity }] });
    await got(1).expect(204);
    await got(2).expect(422);
    await got(1).expect(204);
    await got(1).expect(409);
    const bill = (amount: number) => buyer.post(`/api/v1/purchase-orders/${o}/bill`).send({ title: 'Invoice 77', amount, spentOn: on, categoryId: cat });
    await bill(700_000).expect(422);
    const e = await id(bill(610_000));
    await bill(1).expect(422);
    await accounts.post(`/api/v1/expenses/${e}/pay`).send({ paidOn: on, method: 'Bank transfer' }).expect(204);
    expect((await buyer.get(`/api/v1/purchase-orders/${o}`)).body).toMatchObject({ status: 'RECEIVED', billed: 610_000, paid: 610_000 });
    await buyer.post(`/api/v1/purchase-orders/${o}/cancel`).send({ reason: 'changed mind' }).expect(409);
  });
});
