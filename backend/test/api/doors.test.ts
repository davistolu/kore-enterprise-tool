import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { company, officeEvent, pairOffice } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let it_: Agent;
let hr: Agent;
beforeAll(async () => {
  w = await World.create({ listen: true });
  it_ = await w.as('it_admin');
  hr = await w.as('hr_admin');
});
afterAll(() => w.close());

type Change = { seq: number; kind: string; id: string; data: Record<string, unknown> | null };

async function site() {
  const co = await company(w);
  const made = await it_.post('/api/v1/offices').send({ name: `Office ${co.branch.code}`, branchId: co.branch.id }).expect(201);
  const o = await pairOffice(w, made.body.code);
  const send = (...events: ReturnType<typeof officeEvent>[]) => o.session.ask<{ saved: string[] }>('events.push', { events });
  await send(officeEvent('device.changed', { deviceKey: 'sim:controller', name: 'Controller', kind: 'CONTROLLER', adapter: 'Simulator', capabilities: ['door.list'], state: 'READY', detail: null, simulated: true }));
  const controller = await w.prisma.device.findFirstOrThrow({ where: { serverId: o.serverId } });
  const door = (await it_.post('/api/v1/doors').send({ name: 'Server room', code: `D-${co.branch.code}`, branchId: co.branch.id, controllerId: controller.id, controllerDoor: 1, needs: 'BASIC' }).expect(201)).body as { id: string };
  /** What the office holds now, after every waiting change has gone through. */
  const held = async (kind: string) => {
    await w.settle();
    const { changes } = await o.session.ask<{ changes: Change[] }>('changes.pull', { after: 0, limit: 500 });
    return changes.filter((c) => c.kind === kind && c.data);
  };
  return { co, o, send, controller, door, held };
}
const give = (body: object, status = 201) => hr.post('/api/v1/access-rules').send(body).expect(status);

describe('who can open which door', () => {
  it('works out departments, zones and hours into one line per person and door', async () => {
    const { co, door, held } = await site();
    const [ada, bola] = [await co.employee('Ada'), await co.employee('Bola')];
    await co.employee('Gone', { status: 'SUSPENDED' });
    const hours = (await it_.post('/api/v1/access-hours').send({ name: 'Working hours', code: `H-${co.branch.code}`, windows: [{ days: [1, 2, 3, 4, 5], from: '07:00', to: '19:00' }] }).expect(201)).body;
    const zone = (await it_.post('/api/v1/access-zones').send({ name: 'Back office', code: `Z-${co.branch.code}`, branchId: co.branch.id, doorIds: [door.id] }).expect(201)).body;
    await give({ departmentId: co.department.id, zoneId: zone.id, hoursId: hours.id });
    const grants = await held('grant');
    expect(grants.map((g) => g.data!.employeeId).sort()).toEqual([ada.id, bola.id].sort());
    expect(grants[0].data).toMatchObject({ doorId: door.id, windows: [{ days: [1, 2, 3, 4, 5], from: '07:00', to: '19:00' }], validUntil: null });

    // Taking a door out of the zone, or a person out of the company, takes the permission away.
    await hr.post(`/api/v1/employees/${ada.id}/status`).send({ to: 'SUSPENDED', reason: 'Under review', effectiveOn: '2026-12-28' }).expect(204);
    expect((await held('grant')).map((g) => g.data!.employeeId)).toEqual([bola.id]);
    await it_.patch(`/api/v1/access-zones/${zone.id}`).send({ doorIds: [] }).expect(200);
    expect(await held('grant')).toEqual([]);
  });

  it('ends a rule, and refuses ones that could never work', async () => {
    const { co, door, held } = await site();
    const ada = await co.employee('Ada');
    const away = await (await company(w)).employee('Away');
    await give({ employeeId: away.id, doorId: door.id }, 422);
    await give({ employeeId: ada.id, departmentId: co.department.id, doorId: door.id }, 422);
    await give({ employeeId: ada.id }, 422);
    await give({ employeeId: ada.id, doorId: door.id, validUntil: '2020-01-01T00:00:00Z' }, 422);
    const rule = (await give({ employeeId: ada.id, doorId: door.id, validUntil: '2999-01-01T00:00:00Z' })).body;
    expect((await held('grant'))[0].data).toMatchObject({ validUntil: '2999-01-01T00:00:00.000Z' });
    await hr.post(`/api/v1/access-rules/${rule.id}/end`).send({ reason: 'Moved teams' }).expect(204);
    expect(await held('grant')).toEqual([]);
    expect((await hr.get(`/api/v1/access-rules?employeeId=${ada.id}&state=ENDED`).expect(200)).body.data[0]).toMatchObject({ endReason: 'Moved teams' });
  });

  it('keeps door settings to the people who should have them', async () => {
    const { door } = await site();
    const staff = await w.as('employee');
    await staff.get('/api/v1/doors').expect(403);
    await staff.get('/api/v1/doors/events').expect(403);
    await hr.patch(`/api/v1/doors/${door.id}`).send({ name: 'Mine' }).expect(403);
    await hr.post(`/api/v1/doors/${door.id}/mode`).send({ mode: 'OPEN', reason: 'Let me in' }).expect(403);
    await it_.post('/api/v1/doors').send({ name: 'x', code: 'X-1', branchId: randomUUID(), controllerDoor: 1, needs: 'BASIC' }).expect(422);
  });
});

describe('from the office', () => {
  it('shows a cancelled card as waiting until the door controller has it too', async () => {
    const { co, o, send, door, held } = await site();
    const ada = await co.employee('Ada');
    await give({ employeeId: ada.id, doorId: door.id });
    const card = await w.prisma.card.create({ data: { organisationId: w.organisationId, employeeId: ada.id, uid: '04AABBCCDDEE77', technology: 'NTAG215', registeredAt: new Date(), registeredBy: 'Test' } });
    await hr.post(`/api/v1/cards/${card.id}/status`).send({ to: 'SUSPENDED', reason: 'Lost it' }).expect(204);
    const seq = (await held('card')).find((c) => c.id === card.id)!.seq;
    const where = async () => (await hr.get(`/api/v1/cards/${card.id}`).expect(200)).body.offices[0];
    expect(await where()).toMatchObject({ reached: false, doorsWaiting: ['Controller'] });
    await o.session.ask('changes.applied', { seq });
    expect(await where()).toMatchObject({ reached: true, doorsWaiting: ['Controller'] });
    await send(officeEvent('controller.updated', { deviceKey: 'sim:controller', entries: 0, upTo: seq - 1, ok: true, detail: null }));
    expect((await where()).doorsWaiting).toEqual(['Controller']);
    await send(officeEvent('controller.updated', { deviceKey: 'sim:controller', entries: 0, upTo: seq, ok: true, detail: null }));
    expect((await where()).doorsWaiting).toEqual([]);
    // A later failure means the door can't be trusted to be up to date.
    await send(officeEvent('controller.updated', { deviceKey: 'sim:controller', entries: 0, upTo: seq, ok: false, detail: 'Not connected' }));
    expect((await where()).doorsWaiting).toEqual(['Controller']);
  });

  it('keeps door events once, for good, and lists them', async () => {
    const { co, send, door } = await site();
    const ada = await co.employee('Ada');
    const e = officeEvent('access.decided', { doorId: door.id, uid: '04AA', cardId: null, employeeId: ada.id, granted: false, reason: 'WRONG_TIME', decidedBy: 'CONTROLLER', by: null, simulated: true });
    await send(e);
    await send(e);
    const list = (await it_.get(`/api/v1/doors/events?doorId=${door.id}&kind=REFUSED`).expect(200)).body;
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({ id: e.id, reason: 'WRONG_TIME', simulated: true, employee: { firstName: 'Ada' } });
    await expect(w.prisma.doorEvent.update({ where: { id: e.id }, data: { granted: true } })).rejects.toThrow('permanent record');
    await expect(w.prisma.doorEvent.delete({ where: { id: e.id } })).rejects.toThrow('permanent record');
  });

  it('accepts an emergency made at the office and warns the people who run doors', async () => {
    const { send, door, held } = await site();
    await it_.post(`/api/v1/doors/${door.id}/mode`).send({ mode: 'LOCKED', reason: 'Drill' }).expect(204);
    await send(officeEvent('door.changed', { doorId: door.id, state: 'EMERGENCY_OPEN', by: { id: randomUUID(), name: 'Guard' }, reason: 'Fire alarm', simulated: false }));
    expect((await held('door'))[0].data).toMatchObject({ mode: 'OPEN', modeReason: 'Fire alarm' });
    const notes = (await it_.get('/api/v1/notifications').expect(200)).body.data as { title: string }[];
    expect(notes.some((n) => n.title === 'Server room is open to everyone')).toBe(true);
  });

  it('sets aside an event for a door it doesn’t know', async () => {
    const { o, send } = await site();
    await send(officeEvent('access.decided', { doorId: randomUUID(), uid: '04AA', cardId: null, employeeId: null, granted: true, reason: null, decidedBy: 'CONTROLLER', by: null, simulated: true }));
    expect((await it_.get(`/api/v1/offices/${o.serverId}/problems`).expect(200)).body.data).toHaveLength(1);
  });
});
