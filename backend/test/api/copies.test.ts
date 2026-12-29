import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { SessionService } from '../../src/modules/auth/session.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { company, connectOffice, pairOffice } from '../support/company';
import { PASSWORD, World } from '../support/world';

/** Two copies of the API with one database. Offices and windows connect to `a`, and people's requests reach `b`. */
let a: World;
let b: World;
beforeAll(async () => {
  a = await World.create({ listen: true });
  b = await a.copy();
});
afterAll(() => Promise.all([a.close(), b.close()]));

const refresh = (w: World, email: string) => w.agent().post('/api/v1/auth/sign-in').send({ email, password: PASSWORD }).expect(200);

async function office() {
  const co = await company(a);
  const boss = await b.as('super_admin');
  const made = (await boss.post('/api/v1/offices').send({ name: `Office ${co.branch.code}`, branchId: co.branch.id }).expect(201)).body;
  const { serverId, keys, session: first } = await pairOffice(a, made.code);
  first.client.stop();
  await a.prisma.device.create({ data: { serverId, key: 'usb:1', name: 'Front desk', kind: 'READER', adapter: 'pcsc', capabilities: ['card.uid'], simulated: false, state: 'READY', stateAt: new Date() } });
  const asked: string[] = [];
  const answer = { fn: (_: string): object | Promise<object> => ({ ok: true, detail: null }) };
  const session = await connectOffice(a, serverId, keys.privateKey, (_, type) => {
    asked.push(type);
    return answer.fn(type);
  });
  return { ...co, boss, serverId, keys, session, asked, answer };
}

describe('an office connected to another copy', () => {
  it('scans cards and passes on what the office says', async () => {
    const o = await office();
    const ada = await o.employee('Ada');
    expect((await o.boss.get(`/api/v1/cards/readers?employeeId=${ada.id}`).expect(200)).body).toMatchObject({ server: { connected: true }, readers: [{ ready: true }] });
    const readId = randomUUID();
    // Longer than another copy gets to say the question is for it, because people take a while to hold up a card.
    o.answer.fn = () => new Promise((r) => setTimeout(() => r({ ok: true, read: { readId, uid: '04AABBCCDDEE09', technology: 'NTAG215', simulated: false, device: 'Front desk', holder: null } }), 2_000));
    expect((await o.boss.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(200)).body).toMatchObject({ readId });
    o.answer.fn = () => ({ ok: false, code: 'has_card', detail: 'Ada Tester already has a card.' });
    expect((await o.boss.post('/api/v1/cards').send({ employeeId: ada.id, readId }).expect(409)).body.error.code).toBe('has_card');
    o.answer.fn = () => Promise.reject(new Error('broken'));
    expect((await o.boss.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(503)).body.error.message).toContain('didn’t answer');
    o.session.client.stop();
    await expect.poll(async () => (await o.boss.get(`/api/v1/cards/readers?employeeId=${ada.id}`)).body.server.connected, { timeout: 8_000 }).toBe(false);
    expect((await o.boss.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(503)).body.error.message).toContain('isn’t connected');
  });

  it('receives requests, and hears that there is something new', async () => {
    const o = await office();
    const told: string[] = [];
    o.session.listen({ ask: async (type) => (o.asked.push(type), { ok: true, detail: 'Done' }), tell: (type) => void told.push(type) });
    expect((await o.boss.post(`/api/v1/offices/${o.serverId}/commands`).send({ name: 'devices.refresh' })).body).toMatchObject({ status: 'DONE', detail: 'Done' });
    const ada = await o.employee('Ada');
    await b.prisma.$transaction((tx) => tx.domainEvent.create({ data: { organisationId: b.organisationId, type: 'office.refresh', payload: { kind: 'employee', ids: [ada.id] } } }));
    await b.settle();
    await expect.poll(() => told).toContain('changes.ready');
    o.session.client.stop();
  });

  it('is cut off when it is removed, and when it moves to another copy', async () => {
    const o = await office();
    const moved = new Promise<void>((r) => o.session.onClose(() => r()));
    o.session.client.stop = () => undefined;
    const second = await connectOffice(b, o.serverId, o.keys.privateKey);
    await moved;
    second.client.stop();

    const p = await office();
    const removed = new Promise<void>((r) => p.session.onClose(() => r()));
    await p.boss.post(`/api/v1/offices/${p.serverId}/revoke`).send({ reason: 'Computer stolen' }).expect(204);
    await removed;
    p.session.client.stop();
  });

  it('is refused after it is removed, even if this copy never heard', async () => {
    const o = await office();
    await a.prisma.officeServer.update({ where: { id: o.serverId }, data: { status: 'REVOKED', publicKey: null } });
    await expect(o.session.ask('changes.pull', { after: 0, limit: 10 })).rejects.toThrow();
    o.session.client.stop();
  });
});

describe('a person’s window connected to another copy', () => {
  it('hears about news, and closes when they are signed out everywhere', async () => {
    const user = await a.user('employee');
    const cookie = (await refresh(a, user.email)).get('Set-Cookie')!.map((c) => c.split(';')[0]).join('; ');
    const { port } = a.app.getHttpServer().address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/notifications`, { headers: { cookie, origin: 'http://localhost:4200' } });
    const heard: string[] = [];
    ws.on('message', (m: Buffer) => heard.push(m.toString()));
    const closed = new Promise<number>((r) => ws.on('close', r));
    await new Promise((r, no) => ws.once('open', r).once('error', no));
    // Joined just after the connection opens.
    await new Promise((r) => setTimeout(r, 100));
    await b.prisma.$transaction((tx) => b.app.get(NotificationsService).notify(tx, [user.id], { category: 'test', title: 'Hello' }));
    await expect.poll(() => heard).toEqual(['{"topic":"notifications"}']);
    await b.prisma.$transaction((tx) => b.app.get(SessionService).revokeAll(tx, user.id, 'test'));
    expect(await closed).toBe(4001);
  });
});
