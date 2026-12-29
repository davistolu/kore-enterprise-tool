import { addDays, localDay, weekday } from '@kore/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addLeaveDefaults } from '../../src/modules/leave/leave-defaults';
import { company } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let hr: Agent;
let co: Awaited<ReturnType<typeof company>>;
let types: Record<string, string>;
const today = localDay(new Date(), 'Africa/Lagos');
/** A Monday in March, far enough ahead for any notice, in a week with no holidays. */
const monday = (() => {
  let d = `${Number(today.slice(0, 4)) + 1}-03-01`;
  while (weekday(d) !== 1) d = addDays(d, 1);
  return d;
})();
const year = Number(monday.slice(0, 4));

beforeAll(async () => {
  w = await World.create();
  hr = await w.as('hr_admin');
  await addLeaveDefaults(w.prisma as never, w.organisationId, year);
  types = Object.fromEntries((await w.prisma.leaveType.findMany({ where: { organisationId: w.organisationId } })).map((t) => [t.code, t.id]));
});
beforeEach(async () => void (co = await company(w)));
afterAll(() => w.close());

/** Someone with an account, reporting to `managerId`. */
async function member(firstName: string, role: 'employee' | 'hr_manager' = 'employee', managerId?: string) {
  const user = await w.user(role, { firstName, branchId: co.branch.id, departmentId: co.department.id });
  const e = await co.employee(firstName, { userId: user.id, managerId });
  return { ...e, user, agent: await w.signIn(user.email) };
}
const ask = (who: Agent, employeeId: string, o: object = {}) => who.post('/api/v1/leave').send({ employeeId, typeId: types.ANNUAL, from: monday, to: addDays(monday, 4), ...o });
const left = async (id: string, y = year) => (await hr.get(`/api/v1/leave/employees/${id}/balances?year=${y}`).expect(200)).body.types.find((t: { id: string }) => t.id === types.ANNUAL).balance;
const decide = (who: Agent, id: string, decision: string, note?: string) => who.post(`/api/v1/leave/${id}/decision`).send({ decision, note });

describe('leave', () => {
  it('goes from a request, to the manager, to a balance and a notice', async () => {
    const boss = await member('Bola');
    const ada = await member('Ada', 'employee', boss.id);
    const before = await left(ada.id);
    const check = (await ada.agent.get('/api/v1/leave/check').query({ employeeId: ada.id, typeId: types.ANNUAL, from: monday, to: addDays(monday, 6) }).expect(200)).body;
    expect(check).toMatchObject({ days: 5, problem: null, balances: [{ year, days: 5, before: before.left, after: before.left - 5 }] });
    const { id } = (await ask(ada.agent, ada.id).expect(201)).body;
    expect(await left(ada.id)).toMatchObject({ pending: 5, used: 0, left: before.left - 5 });

    // The manager has only an ordinary role, but it is their team.
    expect((await boss.agent.get('/api/v1/leave?mine=true').expect(200)).body.data).toMatchObject([{ id, canDecide: true }]);
    await decide(ada.agent, id, 'APPROVED').expect(403);
    await decide(boss.agent, id, 'REJECTED').expect(422);
    await decide(boss.agent, id, 'APPROVED').expect(204);
    await decide(boss.agent, id, 'APPROVED').expect(409);
    expect(await left(ada.id)).toMatchObject({ pending: 0, used: 5 });
    expect(await w.prisma.notification.findFirst({ where: { userId: ada.user.id, title: 'Annual leave approved' } })).toBeTruthy();
  });

  it('refuses what the person can’t have, and says why', async () => {
    const ada = await member('Ada');
    const why = async (o: object, who = ada.agent) => (await ask(who, ada.id, o).expect(422)).body.error.message as string;
    expect(await why({ from: addDays(monday, 5), to: addDays(monday, 6) })).toContain('already days off');
    expect(await why({ to: addDays(monday, 200) })).toContain('left in');
    expect(await why({ from: addDays(monday, 1), to: monday })).toContain('before the first');
    expect(await why({ to: addDays(monday, 1), halfDay: true })).toContain('one date');
    await ask(ada.agent, ada.id).expect(201);
    expect(await why({ from: addDays(monday, 4), to: addDays(monday, 4) })).toContain('already leave from');
    const other = await member('Bola');
    await ask(other.agent, ada.id, { from: addDays(monday, 7), to: addDays(monday, 7) }).expect(404);
  });

  it('lets HR answer a request whose sender has no account any more', async () => {
    const e = await co.employee('Ada');
    const { id } = (await ask(hr, e.id).expect(201)).body;
    await w.prisma.leaveRequest.update({ where: { id }, data: { requestedById: null } });
    expect((await hr.get(`/api/v1/leave?employeeId=${e.id}`).expect(200)).body.data).toMatchObject([{ canDecide: true }]);
    await decide(hr, id, 'APPROVED').expect(204);
  });

  it('never lets two requests sent together spend the same days', async () => {
    const ada = await member('Ada');
    const all = await Promise.all([0, 7, 14, 21, 28, 35, 42].map((n) => ask(ada.agent, ada.id, { from: addDays(monday, n), to: addDays(monday, n + 4) })));
    expect(all.filter((r) => r.status === 201).length).toBeLessThan(7);
    expect((await left(ada.id)).left).toBeGreaterThanOrEqual(0);
  });

  it('shows as leave in attendance, and gives days back for a new holiday or a cancellation', async () => {
    const ada = await member('Ada');
    const { id } = (await ask(hr, ada.id).expect(201)).body;
    const manager = await w.as('hr_manager');
    await decide(manager, id, 'APPROVED').expect(204);
    const added = (await hr.post('/api/v1/leave/holidays').send({ day: addDays(monday, 2), name: 'Eid al-Fitr', branchId: co.branch.id }).expect(201)).body;
    expect(added.givenBack).toBe(1);
    await hr.post('/api/v1/leave/holidays').send({ day: addDays(monday, 2), name: 'Again', branchId: co.branch.id }).expect(409);
    expect((await left(ada.id)).used).toBe(4);
    await ada.agent.post(`/api/v1/leave/${id}/cancel`).send({}).expect(204);
    expect((await left(ada.id)).used).toBe(0);
  });

  it('marks someone on leave rather than absent today', async () => {
    const e = await co.employee('Ada', { shiftId: (await w.prisma.shift.create({ data: { organisationId: w.organisationId, name: 'All', code: `A${co.branch.code}`, start: '00:01', end: '23:59', days: [1, 2, 3, 4, 5, 6, 7] } })).id });
    const { id } = (await ask(hr, e.id, { from: today, to: today, typeId: types.SICK }).expect(201)).body;
    const status = async () => (await hr.get(`/api/v1/attendance/days?day=${today}&branchId=${co.branch.id}`).expect(200)).body.data[0].status;
    if (!(await w.prisma.publicHoliday.count({ where: { day: new Date(today) } }))) expect(await status()).not.toBe('ON_LEAVE');
    await decide(await w.as('hr_manager'), id, 'APPROVED').expect(204);
    expect(await status()).toBe('ON_LEAVE');
  });

  it('takes back leave after someone’s last day', async () => {
    const e = await co.employee('Ada');
    const { id } = (await ask(hr, e.id).expect(201)).body;
    await hr.post(`/api/v1/employees/${e.id}/status`).send({ to: 'LEFT', effectiveOn: today, reason: 'New job' }).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    await w.settle();
    expect(await w.prisma.leaveRequest.findUnique({ where: { id }, include: { days: true } })).toMatchObject({ status: 'CANCELLED', days: [] });
  });

  it('keeps balances and types with HR, and records every change', async () => {
    const ada = await member('Ada');
    const change = { typeId: types.ANNUAL, year, days: 2.5, reason: 'Owed from before' };
    await ada.agent.post(`/api/v1/leave/employees/${ada.id}/adjustments`).send(change).expect(403);
    await hr.post(`/api/v1/leave/employees/${ada.id}/adjustments`).send({ ...change, days: 0.3 }).expect(422);
    const before = (await left(ada.id)).left;
    await hr.post(`/api/v1/leave/employees/${ada.id}/adjustments`).send(change).expect(204);
    expect((await left(ada.id)).left).toBe(before + 2.5);
    await ada.agent.post('/api/v1/leave-types').send({}).expect(403);
    const t = { name: 'Study leave', code: `ST${co.branch.code}`, daysPerYear: null, carryOverDays: 0, paid: false, noticeDays: 0 };
    const { id } = (await hr.post('/api/v1/leave-types').send(t).expect(201)).body;
    await hr.post('/api/v1/leave-types').send(t).expect(409);
    await hr.patch(`/api/v1/leave-types/${id}`).send({ daysPerYear: 5 }).expect(200);
    expect(await w.prisma.auditLog.count({ where: { targetId: { in: [id, ada.id] }, action: { in: ['leave_type.created', 'leave_type.updated', 'leave.balance_changed'] } } })).toBe(3);
    // Colleagues' leave stays private.
    const other = await member('Bola');
    expect((await other.agent.get(`/api/v1/leave?employeeId=${ada.id}`).expect(200)).body.data).toEqual([]);
    await other.agent.get(`/api/v1/leave/employees/${ada.id}/balances`).expect(404);
  });
});
