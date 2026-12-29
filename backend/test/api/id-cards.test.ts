import { randomUUID } from 'node:crypto';
import jsQR from 'jsqr';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Response } from 'supertest';
import { company, officeEvent, pairOffice } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let hr: Agent;
let picture: Buffer;
beforeAll(async () => {
  w = await World.create({ listen: true });
  hr = await w.as('hr_admin');
  // A portrait, left half blue and right half red, with a place hidden inside like a phone adds.
  picture = await sharp({ create: { width: 800, height: 1000, channels: 3, background: '#1040c0' } })
    .composite([{ input: { create: { width: 400, height: 1000, channels: 3, background: '#c02010' } }, left: 400, top: 0 }])
    .withExif({ IFD0: { Artist: 'SECRET-PLACE' } }).jpeg().toBuffer();
});
afterAll(() => w.close());

const bytes = (res: Response, done: (e: Error | null, b: Buffer) => void) => {
  const parts: Buffer[] = [];
  (res as unknown as NodeJS.ReadableStream).on('data', (c: Buffer) => parts.push(c)).on('end', () => done(null, Buffer.concat(parts)));
};
/** The connection is kept open: Node on Windows can stall on large answers when it is closed straight after. */
const get = async (who: Agent, url: string) => (await who.get(url).set('Connection', 'keep-alive').buffer(true).parse(bytes as never).expect(200)).body as Buffer;
const crop = { left: '0', top: '0.05', size: '0.5' };
const upload = (who: Agent, id: string, file: Buffer = picture, c: Record<string, string> = crop) => who.put(`/api/v1/employees/${id}/photo`).field(c).attach('photo', file, 'photo.jpg');
const make = async (employeeId: string, status = 201) => (await hr.post('/api/v1/id-cards').send({ employeeId, validUntil: '2030-01-01' }).expect(status)).body;
/** Reads the QR code the way a phone would: from the finished picture, at a card printer's own detail. */
async function scan(id: string) {
  const { data, info } = await sharp(await get(hr, `/api/v1/id-cards/${id}/picture/FRONT`)).resize({ width: 638 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const url = new URL(jsQR(new Uint8ClampedArray(data), info.width, info.height)!.data);
  const code = /^\/id\/([A-Z0-9]{24})$/.exec(url.pathname)![1];
  // Nobody signed in: anyone can scan a card.
  return { url, code, check: async () => (await w.agent().get(`/api/v1/id-check/${code}`).expect(200)).body as { state: string; name: string | null } };
}
const person = async (co: Awaited<ReturnType<typeof company>>, name: string) => {
  const e = await co.employee(name);
  await upload(hr, e.id).expect(204);
  return e;
};

describe('passport photos', () => {
  it('keeps the whole picture and the chosen square, without hidden details', async () => {
    const e = await (await company(w)).employee('Ada');
    await upload(hr, e.id).expect(204);
    const [full, face] = [await get(hr, `/api/v1/employees/${e.id}/photo?part=full`), await get(hr, `/api/v1/employees/${e.id}/photo`)];
    const seen = await sharp(full).metadata();
    expect(seen).toMatchObject({ width: 800, height: 1000 });
    expect(seen.exif).toBeUndefined();
    expect(picture.includes('SECRET-PLACE')).toBe(true);
    expect(full.includes('SECRET-PLACE')).toBe(false);
    expect(await sharp(face).metadata()).toMatchObject({ width: 900, height: 900 });
    const { channels } = await sharp(face).stats();
    expect(channels[2].mean).toBeGreaterThan(180);
    expect(channels[0].mean).toBeLessThan(30);
    expect((await hr.get(`/api/v1/employees/${e.id}`).expect(200)).body).toMatchObject({ photoAt: expect.any(String) });
    expect(JSON.stringify((await hr.get(`/api/v1/employees/${e.id}`)).body)).not.toContain('photoKey');
    await hr.delete(`/api/v1/employees/${e.id}/photo`).expect(204);
    await hr.get(`/api/v1/employees/${e.id}/photo`).expect(404);
  });

  it('refuses files that aren’t pictures, blurred crops, and people without permission', async () => {
    const e = await (await company(w)).employee('Bola');
    await upload(hr, e.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')).expect(422);
    await upload(hr, e.id, picture, { ...crop, size: '0.2' }).expect(422);
    await upload(hr, e.id, picture, { ...crop, left: '7' }).expect(422);
    await upload(hr, e.id, Buffer.alloc(11 * 1024 * 1024)).expect(413);
    const staff = await w.as('employee');
    await upload(staff, e.id).expect(403);
    await staff.get(`/api/v1/employees/${e.id}/photo`).expect(404);
    await w.agent().get(`/api/v1/employees/${e.id}/photo`).expect(401);
  });
});

describe('ID cards', () => {
  it('needs a photo, and prints a QR code that opens the right card', async () => {
    const co = await company(w);
    const none = await co.employee('Nophoto');
    expect((await make(none.id, 409)).error.message).toContain('passport photo');
    const [ada, bola] = [await person(co, 'Ada'), await person(co, 'Bola')];
    // The longest details there could be, so the code has the least room it will ever get.
    const title = 'Senior Regional Procurement and Cold Chain Logistics Coordinator';
    const position = await w.prisma.position.create({ data: { organisationId: w.organisationId, departmentId: co.department.id, title, code: `P${randomUUID().slice(0, 8)}` } });
    await w.prisma.employee.update({ where: { id: ada.id }, data: { positionId: position.id, firstName: 'Oluwadamilola Ngozichukwuka', middleName: 'Temitope Abdulrahman' } });
    const [a, b] = [await scan((await make(ada.id)).id), await scan((await make(bola.id)).id)];
    expect(a.url.origin).toBe('http://localhost:4200');
    expect(a.code).not.toBe(b.code);
    expect(await a.check()).toMatchObject({ state: 'ACTIVE', name: 'Oluwadamilola Ngozichukwuka Temitope Abdulrahman Tester', staffNumber: ada.staffNumber, position: title, department: co.department.name });
    expect(await b.check()).toMatchObject({ state: 'ACTIVE', name: 'Bola Tester', position: null });
    // Given a job after the card was made: the card is marked as out of date.
    await w.prisma.employee.update({ where: { id: bola.id }, data: { positionId: position.id } });
    expect((await hr.get(`/api/v1/id-cards?employeeId=${bola.id}`).expect(200)).body.data[0].changed).toEqual(['job position']);
    expect((await hr.get(`/api/v1/id-cards?employeeId=${ada.id}`).expect(200)).body.data[0].changed).toEqual([]);
    await w.agent().get(`/api/v1/id-check/${a.code}/photo`).expect(200);
    await w.agent().get(`/api/v1/id-check/${'A'.repeat(24)}`).expect(404);
  });

  it('says so, and shows nothing about the person, once a card is no longer good', async () => {
    const co = await company(w);
    const ada = await person(co, 'Ada');
    const first = await make(ada.id);
    const old = await scan(first.id);
    const card = await make(ada.id);
    const now = await scan(card.id);
    expect(await old.check()).toMatchObject({ state: 'CANCELLED', name: null });
    await w.agent().get(`/api/v1/id-check/${old.code}/photo`).expect(404);
    await hr.post(`/api/v1/employees/${ada.id}/status`).send({ to: 'SUSPENDED', reason: 'Under review', effectiveOn: '2026-12-28' }).expect(204);
    expect(await now.check()).toMatchObject({ state: 'SUSPENDED', name: null });
    await hr.post(`/api/v1/employees/${ada.id}/status`).send({ to: 'ACTIVE', effectiveOn: '2026-12-28' }).expect(204);
    await w.prisma.idCard.update({ where: { id: card.id }, data: { validUntil: new Date('2020-01-01') } });
    expect(await now.check()).toMatchObject({ state: 'EXPIRED', name: null });
    await w.prisma.idCard.update({ where: { id: card.id }, data: { validUntil: new Date('2030-01-01') } });
    await hr.post(`/api/v1/employees/${ada.id}/status`).send({ to: 'LEFT', reason: 'New job', effectiveOn: '2026-12-28' }).expect(204);
    expect(await now.check()).toMatchObject({ state: 'CANCELLED', name: null });
    await w.settle();
    expect((await hr.get(`/api/v1/id-cards/${card.id}`).expect(200)).body).toMatchObject({ status: 'CANCELLED', statusReason: 'Left the company' });
  });

  it('is cancelled along with the staff card unless told otherwise', async () => {
    const co = await company(w);
    const ada = await person(co, 'Ada');
    const row = (uid: string) => w.prisma.card.create({ data: { organisationId: w.organisationId, employeeId: ada.id, uid, technology: 'NTAG215', registeredAt: new Date(), registeredBy: 'Test' } });
    const id = (await make(ada.id)).id;
    await hr.post(`/api/v1/cards/${(await row(randomUUID())).id}/status`).send({ to: 'REVOKED', reason: 'Wrong chip', alsoIdCard: false }).expect(204);
    expect((await hr.get(`/api/v1/id-cards/${id}`)).body.status).toBe('ACTIVE');
    await hr.post(`/api/v1/cards/${(await row(randomUUID())).id}/status`).send({ to: 'REVOKED', reason: 'Lost it' }).expect(204);
    expect((await hr.get(`/api/v1/id-cards/${id}`)).body).toMatchObject({ status: 'CANCELLED', statusReason: 'Lost it' });
  });
});

describe('printing', () => {
  async function site() {
    const co = await company(w);
    const it_ = await w.as('it_admin');
    const made = await it_.post('/api/v1/offices').send({ name: `Office ${co.branch.code}`, branchId: co.branch.id }).expect(201);
    const o = await pairOffice(w, made.body.code);
    const send = (...events: ReturnType<typeof officeEvent>[]) => o.session.ask('events.push', { events });
    await send(officeEvent('device.changed', { deviceKey: 'sim:printer', name: 'Card printer', kind: 'PRINTER', adapter: 'Simulator', capabilities: ['print.color'], state: 'READY', detail: null, simulated: true }));
    const printer = await w.prisma.device.findFirstOrThrow({ where: { serverId: o.serverId } });
    const card = (await make((await person(co, 'Ada')).id)) as { id: string };
    const print = async (status = 201) => (await hr.post(`/api/v1/id-cards/${card.id}/print`).send({ deviceId: printer.id, copies: 1 }).expect(status)).body;
    const jobs = async () => {
      await w.settle();
      const { changes } = await o.session.ask<{ changes: { kind: string; id: string; data: { sides: { side: string; size: number }[] } | null }[] }>('changes.pull', { after: 0, limit: 500 });
      return changes.filter((c) => c.kind === 'printJob' && c.data);
    };
    const piece = (jobId: string, offset = 0) => o.session.ask<{ data: string | null }>('print.file', { jobId, side: 'FRONT', offset });
    const said = (jobId: string, status: 'PROCESSING' | 'COMPLETED' | 'FAILED', detail: string | null = null) => send(officeEvent('print.changed', { jobId, status, detail, simulated: true }));
    const status = async (id: string) => (await hr.get(`/api/v1/print-jobs/${id}`).expect(200)).body as { status: string; detail: string | null };
    return { card, print, jobs, piece, said, status };
  }

  it('hands the finished card to its own office only, then forgets it', async () => {
    const [a, b] = [await site(), await site()];
    const { id } = await a.print();
    await a.print(409);
    const [job] = await a.jobs();
    expect(job.id).toBe(id);
    expect(await b.jobs()).toEqual([]);
    const parts: Buffer[] = [];
    for (let at = 0; at < job.data!.sides[0].size; at += 256 * 1024) parts.push(Buffer.from((await a.piece(id, at)).data!, 'base64'));
    expect(Buffer.concat(parts).equals(await get(hr, `/api/v1/id-cards/${a.card.id}/picture/FRONT`))).toBe(true);
    expect((await b.piece(id)).data).toBeNull();
    await a.said(id, 'PROCESSING');
    expect((await a.status(id)).status).toBe('PROCESSING');
    await hr.post(`/api/v1/print-jobs/${id}/cancel`).expect(409);
    await a.said(id, 'COMPLETED');
    expect((await a.status(id)).status).toBe('COMPLETED');
    expect(await a.jobs()).toEqual([]);
    expect((await a.piece(id)).data).toBeNull();
  });

  it('shows a failed print, lets it be sent again, and lets a waiting one be cancelled', async () => {
    const s = await site();
    const { id } = await s.print();
    await s.said(id, 'PROCESSING');
    await s.said(id, 'FAILED', 'The ribbon ran out.');
    // Arriving late or twice changes nothing.
    await s.said(id, 'PROCESSING');
    expect(await s.status(id)).toMatchObject({ status: 'FAILED', detail: 'The ribbon ran out.' });
    const again = await s.print();
    await hr.post(`/api/v1/print-jobs/${again.id}/cancel`).expect(204);
    expect((await s.status(again.id)).status).toBe('CANCELLED');
    expect(await s.jobs()).toEqual([]);
  });
});
