import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { company, connectOffice, officeEvent, pairOffice } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let hr: Agent;
beforeAll(async () => {
  w = await World.create({ listen: true });
  hr = await w.as('hr_admin');
});
afterAll(() => w.close());

/** A paired office with one reader, whose answers each test chooses. */
async function office() {
  const co = await company(w);
  const made = (await (await w.as('super_admin')).post('/api/v1/offices').send({ name: `Office ${co.branch.code}`, branchId: co.branch.id }).expect(201)).body;
  const first = await pairOffice(w, made.code);
  first.session.client.stop();
  await w.prisma.device.create({ data: { serverId: first.serverId, key: 'usb:1', name: 'Front desk', kind: 'READER', adapter: 'pcsc', capabilities: ['card.uid'], simulated: false, state: 'READY', stateAt: new Date() } });
  const asked: { type: string; body: Record<string, unknown> }[] = [];
  const answer = { fn: (_: { type: string; body: Record<string, unknown> }): object | Promise<object> => ({ ok: true }) };
  const session = await connectOffice(w, first.serverId, first.keys.privateKey, (body, type) => {
    const a = { type, body: body as unknown as Record<string, unknown> };
    asked.push(a);
    return answer.fn(a);
  });
  return { ...co, serverId: first.serverId, session, asked, answer };
}

describe('giving a card from the cloud', () => {
  it('scans at the person’s office and saves the card under the name of whoever gave it', async () => {
    const o = await office();
    const ada = await o.employee('Ada');
    const list = (await hr.get(`/api/v1/cards/readers?employeeId=${ada.id}`).expect(200)).body;
    expect(list).toMatchObject({ server: { connected: true }, readers: [{ id: 'usb:1', name: 'Front desk', ready: true, simulated: false }] });
    const readId = randomUUID();
    const cardId = randomUUID();
    const uid = '04AABBCCDDEE01';
    o.answer.fn = async ({ type, body }) => {
      if (type === 'card.scan') return { ok: true, read: { readId, uid, technology: 'NTAG215', simulated: false, device: 'Front desk', holder: null } };
      const by = body.by as { id: string; name: string };
      setTimeout(() => void o.session.ask('events.push', { events: [officeEvent('card.registered', { cardId, uid, technology: 'NTAG215', employeeId: ada.id, replaces: null, by, simulated: false })] }), 50);
      return { ok: true, cardId };
    };
    expect((await hr.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(200)).body).toMatchObject({ readId, uid });
    expect((await hr.post('/api/v1/cards').send({ employeeId: ada.id, readId }).expect(201)).body).toEqual({ id: cardId, saved: true });
    expect((await hr.get(`/api/v1/cards/${cardId}`).expect(200)).body).toMatchObject({ status: 'ACTIVE', employee: { id: ada.id } });
    expect(o.asked.map((a) => a.type)).toEqual(['card.scan', 'card.give']);
  });

  it('passes on what the office says, and says when it is away', async () => {
    const o = await office();
    const ada = await o.employee('Ada');
    o.answer.fn = () => ({ ok: false, code: 'has_card', detail: 'Ada Tester already has a card.' });
    expect((await hr.post('/api/v1/cards').send({ employeeId: ada.id, readId: randomUUID() }).expect(409)).body.error).toMatchObject({ code: 'has_card', message: 'Ada Tester already has a card.' });
    o.answer.fn = () => ({ nonsense: true });
    expect((await hr.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(503)).body.error.code).toBe('office_away');
    o.session.client.stop();
    await expect.poll(async () => (await hr.get(`/api/v1/cards/readers?employeeId=${ada.id}`)).body.server.connected, { timeout: 8_000 }).toBe(false);
    expect((await hr.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'usb:1' }).expect(503)).body.error.message).toContain('isn’t connected');
  });

  it('is only for people who manage cards, and says when an office has no server', async () => {
    const co = await company(w);
    const ada = await co.employee('Ada');
    expect((await hr.get(`/api/v1/cards/readers?employeeId=${ada.id}`).expect(200)).body).toMatchObject({ server: null, readers: [] });
    await hr.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'x' }).expect(409);
    const manager = await w.as('hr_manager');
    await manager.post('/api/v1/cards/scan').send({ employeeId: ada.id, reader: 'x' }).expect(403);
    await manager.get(`/api/v1/cards/readers?employeeId=${ada.id}`).expect(403);
  });
});
