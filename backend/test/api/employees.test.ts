import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { company } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let hr: Agent;
let co: Awaited<ReturnType<typeof company>>;
beforeAll(async () => {
  w = await World.create();
  co = await company(w);
  hr = await w.as('hr_admin');
});
afterAll(() => w.close());

const person = (firstName: string, extra: object = {}) => ({ firstName, lastName: 'Bello', employmentType: 'FULL_TIME', startDate: '2026-02-02', branchId: co.branch.id, departmentId: co.department.id, ...extra });

describe('employees', () => {
  it('gives each person their own staff number, even when added at the same moment', async () => {
    const made = await Promise.all(Array.from({ length: 6 }, (_, i) => hr.post('/api/v1/employees').send(person(`New${i}`)).expect(201)));
    const numbers = made.map((r) => r.body.staffNumber);
    expect(new Set(numbers).size).toBe(6);
    expect(numbers[0]).toMatch(/^KOR-\d{4}$/);
  });

  it('shows private details only to people allowed to see them', async () => {
    const { body } = await hr.post('/api/v1/employees').send(person('Ada')).expect(201);
    await hr.patch(`/api/v1/employees/${body.id}/private`).send({ personalPhone: '08030000000', dateOfBirth: '1990-04-01' }).expect(204);
    expect((await hr.get(`/api/v1/employees/${body.id}/private`).expect(200)).body.personalPhone).toBe('08030000000');
    expect(JSON.stringify((await hr.get(`/api/v1/employees/${body.id}`).expect(200)).body)).not.toContain('08030000000');
    const manager = await w.as('department_manager', { departmentId: co.department.id });
    await manager.get(`/api/v1/employees/${body.id}`).expect(200);
    await manager.get(`/api/v1/employees/${body.id}/private`).expect(404);
    const log = await w.prisma.auditLog.findFirstOrThrow({ where: { action: 'employee.private_updated', targetId: body.id } });
    expect(JSON.stringify(log)).not.toContain('08030000000');
  });

  it('keeps a manager to their own department and staff to themselves', async () => {
    const other = await company(w);
    const theirs = await other.employee('Elsewhere');
    const manager = await w.as('department_manager', { departmentId: co.department.id });
    await manager.get(`/api/v1/employees/${theirs.id}`).expect(404);
    const user = await w.user('employee');
    const me = await co.employee('Me', { userId: user.id });
    const list = await (await w.signIn(user.email)).get('/api/v1/employees').expect(200);
    expect(list.body.data.map((e: { id: string }) => e.id)).toEqual([me.id]);
  });

  it('refuses a circle of managers', async () => {
    const [a, b] = [await co.employee('Top'), await co.employee('Under')];
    await hr.patch(`/api/v1/employees/${b.id}`).send({ managerId: a.id }).expect(200);
    await hr.patch(`/api/v1/employees/${a.id}`).send({ managerId: b.id }).expect(422);
  });

  it('cancels the card, closes the account and keeps the history when someone leaves', async () => {
    const user = await w.user('employee');
    const session = await w.signIn(user.email);
    const e = await co.employee('Leaver', { userId: user.id });
    const card = await w.prisma.card.create({ data: { organisationId: w.organisationId, employeeId: e.id, uid: '04A1B2C3D4E5F6', technology: 'NTAG215', registeredAt: new Date(), registeredBy: 'Test' } });
    await hr.post(`/api/v1/employees/${e.id}/status`).send({ to: 'LEFT', effectiveOn: '2026-12-01' }).expect(422);
    await hr.post(`/api/v1/employees/${e.id}/status`).send({ to: 'LEFT', reason: 'Resigned', effectiveOn: '2026-12-01' }).expect(204);
    await w.settle();
    expect((await w.prisma.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe('REVOKED');
    expect((await w.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('SUSPENDED');
    await session.get('/api/v1/employees').expect(401);
    const history = await hr.get(`/api/v1/employees/${e.id}/history`).expect(200);
    expect(history.body[0]).toMatchObject({ from: 'ACTIVE', to: 'LEFT', reason: 'Resigned' });
    await hr.post(`/api/v1/employees/${e.id}/status`).send({ to: 'SUSPENDED', reason: 'No', effectiveOn: '2026-12-02' }).expect(409);
  });
});
