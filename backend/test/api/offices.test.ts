import { randomUUID } from 'node:crypto';
import { newKeyPair } from '@kore/link';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { company, connectOffice, officeEvent, pairOffice } from '../support/company';
import { type Agent, PASSWORD, World } from '../support/world';

let w: World;
let it_: Agent;
let hr: Agent;
beforeAll(async () => {
  w = await World.create({ listen: true });
  it_ = await w.as('it_admin');
  hr = await w.as('hr_admin');
});
afterAll(() => w.close());

async function office() {
  const co = await company(w);
  const made = await it_.post('/api/v1/offices').send({ name: `Office ${co.branch.code}`, branchId: co.branch.id }).expect(201);
  return { co, code: made.body.code as string, id: made.body.id as string };
}
type Change = { seq: number; kind: string; id: string; data: Record<string, unknown> | null };
const pull = async (s: { ask: <T>(t: string, b: unknown) => Promise<T> }, after = 0) => (await s.ask<{ changes: Change[]; latest: number }>('changes.pull', { after, limit: 500 })).changes;
const attendance = (employeeId: string, punch: 'IN' | 'OUT', at: string) => officeEvent('attendance.recorded', { employeeId, cardId: null, punch, workDay: at.slice(0, 10), method: 'CARD', device: 'Front door', by: null, note: null, simulated: true }, at);

describe('pairing', () => {
  it('works once, and only while the code lasts', async () => {
    const { code, id } = await office();
    const key = () => newKeyPair().publicKey;
    const send = (c: string) => w.agent().post('/api/v1/offices/pair').send({ code: c, publicKey: key(), hostName: 'PC', version: '1' });
    await send('AAAA-BBBB-CCCC').expect(410);
    await w.prisma.officeServer.update({ where: { id }, data: { pairingExpiresAt: new Date(Date.now() - 1000) } });
    await send(code).expect(410);
    const fresh = await it_.post(`/api/v1/offices/${id}/pairing-code`).expect(200);
    const tries = await Promise.all([send(fresh.body.code), send(fresh.body.code.toLowerCase())]);
    expect(tries.map((t) => t.status).sort()).toEqual([200, 410]);
    expect(JSON.stringify(await w.prisma.officeServer.findUnique({ where: { id } }))).not.toContain(fresh.body.code);
  });

  it('allows one server per branch', async () => {
    const { co } = await office();
    await it_.post('/api/v1/offices').send({ name: 'Second', branchId: co.branch.id }).expect(409);
  });

  it('refuses a key it doesn’t know, and cuts off a removed server', async () => {
    const { code, id } = await office();
    const o = await pairOffice(w, code);
    await expect(connectOffice(w, id, newKeyPair().privateKey)).rejects.toThrow();
    const closed = new Promise<void>((r) => o.session.onClose(() => r()));
    await it_.post(`/api/v1/offices/${id}/revoke`).send({ reason: 'Computer stolen' }).expect(204);
    await closed;
    o.session.client.stop();
    await expect(connectOffice(w, id, o.keys.privateKey)).rejects.toThrow();
  });
});

describe('cloud to office', () => {
  it('sends only what the office needs, and only its own staff', async () => {
    const { co, code } = await office();
    const here = await co.employee('Here', { personalPhone: '0803SECRET', address: 'SECRET ROAD', dateOfBirth: new Date('1990-01-01') });
    const away = await (await company(w)).employee('Away');
    const o = await pairOffice(w, code);
    const changes = await pull(o.session);
    expect(changes.map((c) => c.seq)).toEqual([...changes.map((c) => c.seq)].sort((a, b) => a - b));
    expect(changes.filter((c) => c.kind === 'employee').map((c) => c.id)).toEqual([here.id]);
    expect(JSON.stringify(changes)).not.toMatch(/SECRET|1990|passwordHash|\$scrypt/);
    expect(changes.some((c) => c.id === away.id)).toBe(false);
    o.session.client.stop();
  });

  it('shows a cancelled card as waiting until the office confirms it', async () => {
    const { co, code } = await office();
    const e = await co.employee('Holder');
    const card = await w.prisma.card.create({ data: { organisationId: w.organisationId, employeeId: e.id, uid: '04AABBCCDDEE01', technology: 'NTAG215', registeredAt: new Date(), registeredBy: 'Test' } });
    const o = await pairOffice(w, code);
    const seen = (await pull(o.session)).at(-1)!.seq;
    await o.session.ask('changes.applied', { seq: seen });
    await hr.post(`/api/v1/cards/${card.id}/status`).send({ to: 'REVOKED', reason: 'Lost on the bus' }).expect(204);
    await w.settle();
    const where = async () => (await hr.get(`/api/v1/cards/${card.id}`).expect(200)).body.offices[0].reached;
    expect(await where()).toBe(false);
    const next = await pull(o.session, seen);
    expect(next).toMatchObject([{ kind: 'card', id: card.id, data: null }]);
    await o.session.ask('changes.applied', { seq: next[0].seq });
    expect(await where()).toBe(true);
    await hr.post(`/api/v1/cards/${card.id}/status`).send({ to: 'ACTIVE', reason: 'Found it' }).expect(409);
    o.session.client.stop();
  });

  it('checks a sign-in for the office and refuses people with no access there', async () => {
    const { code } = await office();
    const [allowed, not] = [await w.user('hr_admin'), await w.user('employee')];
    const o = await pairOffice(w, code);
    const verify = (email: string, password: string) => o.session.ask('operator.verify', { email, password, code: null });
    expect(await verify(allowed.email, PASSWORD)).toEqual({ result: 'OK', operatorId: allowed.id });
    expect(await verify(allowed.email, 'wrong')).toEqual({ result: 'WRONG', operatorId: null });
    expect(await verify(not.email, PASSWORD)).toEqual({ result: 'WRONG', operatorId: null });
    o.session.client.stop();
  });

  it('runs an allowed request once and changes the security key safely', async () => {
    const { code, id } = await office();
    const o = await pairOffice(w, code);
    await it_.post(`/api/v1/offices/${id}/commands`).send({ name: 'shell.run' }).expect(422);
    expect((await it_.post(`/api/v1/offices/${id}/commands`).send({ name: 'devices.refresh' }).expect(200)).body.status).toBe('DONE');
    const fresh = newKeyPair();
    await o.session.ask('keys.replace', { publicKey: fresh.publicKey });
    o.session.client.stop();
    const again = await connectOffice(w, id, fresh.privateKey);
    again.client.stop();
    await expect(connectOffice(w, id, o.keys.privateKey)).rejects.toThrow();
  });
});

describe('office to cloud', () => {
  it('saves an event once however often it is sent, with its own time', async () => {
    const { co, code } = await office();
    const e = await co.employee('Punctual');
    const o = await pairOffice(w, code);
    const ev = attendance(e.id, 'IN', '2026-12-14T07:02:00.000Z');
    const answers = [await o.session.ask('events.push', { events: [ev, ev] }), ...(await Promise.all([1, 2, 3].map(() => o.session.ask('events.push', { events: [ev] }))))];
    for (const a of answers) expect((a as { saved: string[] }).saved).toContain(ev.id);
    const rows = await w.prisma.attendanceEntry.findMany({ where: { employeeId: e.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].at.toISOString()).toBe(ev.at);
    await expect(w.prisma.attendanceEntry.update({ where: { id: ev.id }, data: { punch: 'OUT' } })).rejects.toThrow(/permanent record/);
    await expect(w.prisma.officeInbox.delete({ where: { id: ev.id } })).rejects.toThrow(/permanent record/);
    o.session.client.stop();
  });

  it('keeps a clashing card for a person to decide, then follows their decision', async () => {
    const { co, code, id } = await office();
    const [a, b] = [await co.employee('First'), await co.employee('Second')];
    const o = await pairOffice(w, code);
    const uid = '04AABBCCDDEE02';
    const register = (employeeId: string) => officeEvent('card.registered', { cardId: randomUUID(), uid, technology: 'NTAG215', employeeId, replaces: null, by: null, simulated: true });
    const [one, two] = [register(a.id), register(b.id)];
    await o.session.ask('events.push', { events: [one, two] });
    const cards = () => w.prisma.card.findMany({ where: { uid, status: 'ACTIVE' } });
    expect((await cards()).map((c) => c.employeeId)).toEqual([a.id]);
    const { data } = (await hr.get(`/api/v1/offices/${id}/problems`).expect(200)).body;
    expect(data).toMatchObject([{ id: two.id, problem: 'This card already belongs to First Tester.' }]);
    // The office is told to stop using the card it made.
    expect((await pull(o.session)).find((c) => c.id === (two.data as { cardId: string }).cardId)?.data).toBeNull();
    await hr.post(`/api/v1/offices/${id}/problems/${two.id}`).send({ decision: 'APPLY', reason: 'First handed it back' }).expect(204);
    expect((await cards()).map((c) => c.employeeId)).toEqual([b.id]);
    await hr.post(`/api/v1/offices/${id}/problems/${two.id}`).send({ decision: 'APPLY', reason: 'Again' }).expect(409);
    o.session.client.stop();
  });

  it('puts aside events it can’t understand or that come from the future', async () => {
    const { co, code, id } = await office();
    const e = await co.employee('Clock');
    const o = await pairOffice(w, code);
    const bad = { id: randomUUID(), kind: 'attendance.recorded', at: new Date().toISOString(), data: { nonsense: true } };
    const late = attendance(e.id, 'IN', new Date(Date.now() + 3_600_000).toISOString());
    expect(((await o.session.ask('events.push', { events: [bad, late] })) as { saved: string[] }).saved).toHaveLength(2);
    expect(await w.prisma.officeInbox.count({ where: { serverId: id, status: 'PROBLEM' } })).toBe(2);
    expect(await w.prisma.attendanceEntry.count({ where: { employeeId: e.id } })).toBe(0);
    o.session.client.stop();
  });
});

describe('attendance', () => {
  it('works out the day and applies an approved correction without touching the entry', async () => {
    const { co, code } = await office();
    const user = await w.user('employee');
    const e = await co.employee('Worker', { userId: user.id });
    const o = await pairOffice(w, code);
    // Lagos is an hour ahead of UTC, so 07:30Z is 08:30 at the office. The shift starts at 08:00.
    const entry = attendance(e.id, 'IN', '2026-12-14T07:30:00.000Z');
    await o.session.ask('events.push', { events: [entry, attendance(e.id, 'OUT', '2026-12-14T16:00:00.000Z')] });
    const day = async () => (await hr.get(`/api/v1/attendance/employees/${e.id}?from=2026-12-14&to=2026-12-15`).expect(200)).body.days;
    expect(await day()).toMatchObject([{ day: '2026-12-15', status: 'ABSENT' }, { day: '2026-12-14', status: 'LATE', lateMinutes: 30, corrected: false }]);
    const me = await w.signIn(user.email);
    const leaveOut = await me.post('/api/v1/attendance/corrections').send({ employeeId: e.id, workDay: '2026-12-14', entryId: entry.id, reason: 'Reader was off' }).expect(201);
    const add = await me.post('/api/v1/attendance/corrections').send({ employeeId: e.id, workDay: '2026-12-14', punch: 'IN', at: '2026-12-14T06:55:00.000Z', reason: 'Reader was off' }).expect(201);
    await me.post(`/api/v1/attendance/corrections/${add.body.id}/decision`).send({ decision: 'APPROVED' }).expect(403);
    for (const c of [leaveOut, add]) await hr.post(`/api/v1/attendance/corrections/${c.body.id}/decision`).send({ decision: 'APPROVED' }).expect(204);
    expect((await day())[1]).toMatchObject({ status: 'PRESENT', lateMinutes: 0, corrected: true });
    expect((await w.prisma.attendanceEntry.findUniqueOrThrow({ where: { id: entry.id } })).at.toISOString()).toBe(entry.at);
    o.session.client.stop();
  });
});
