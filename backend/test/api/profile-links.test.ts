import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { company } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let hr: Agent;
let co: Awaited<ReturnType<typeof company>>;
beforeAll(async () => {
  w = await World.create();
  hr = await w.as('hr_admin');
  co = await company(w);
});
afterAll(() => w.close());

const details = { personalEmail: 'ada@home.example', personalPhone: '0803 000 0000', dateOfBirth: '1995-04-02', address: '4 Allen Avenue, Ikeja', nextOfKinName: 'Ngozi Obi', nextOfKinPhone: '0803 111 1111', nextOfKinRelation: 'Sister' };
const make = async (id: string) => ((await hr.post(`/api/v1/employees/${id}/profile-link`).expect(201)).body.url as string).split('/join#')[1];

describe('profile links', () => {
  it('lets a new starter fill in their own profile and photo once, without an account', async () => {
    const ada = await co.employee('Ada', { status: 'ONBOARDING', personalPhone: 'already-on-record' });
    const old = await make(ada.id);
    const token = await make(ada.id);
    await w.agent().post('/api/v1/join/check').send({ token: old }).expect(410);
    const seen = await w.agent().post('/api/v1/join/check').send({ token }).expect(200);
    expect(seen.body).toMatchObject({ firstName: 'Ada', company: 'Test Company', hasPhoto: false });
    expect(JSON.stringify(seen.body)).not.toContain('already-on-record');

    const send = (over: object = {}) => {
      const r = w.agent().post('/api/v1/join');
      for (const [k, v] of Object.entries({ token, ...details, ...over })) void r.field(k, String(v));
      return r;
    };
    // Refusals say what is wrong and leave the link usable.
    expect((await send({ personalEmail: 'nope' }).expect(422)).body.error.fields).toHaveProperty('personalEmail');
    await send().attach('photo', Buffer.from('not a picture'), 'me.jpg').expect(422);
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#a87' } }).jpeg().toBuffer();
    await send({ left: 0, top: 0.1, size: 0.9 }).attach('photo', photo, 'me.jpg').expect(204);
    await send().expect(410);

    const row = await w.prisma.employee.findUniqueOrThrow({ where: { id: ada.id } });
    expect(row).toMatchObject({ personalEmail: 'ada@home.example', nextOfKinName: 'Ngozi Obi' });
    expect(row.photoAt).toBeTruthy();
    expect(row.profileDoneAt).toBeTruthy();
    expect(await w.prisma.notification.count({ where: { title: 'Ada Tester completed their profile' } })).toBe(1);
    const log = await w.prisma.auditLog.findMany({ where: { targetId: ada.id } });
    expect(JSON.stringify(log)).not.toContain(token);
    expect(JSON.stringify(log)).not.toContain('Allen Avenue');
  });

  it('stops working when it expires, or when the person has left', async () => {
    const e = await co.employee('Bola');
    const token = await make(e.id);
    await w.prisma.profileLink.updateMany({ where: { employeeId: e.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await w.agent().post('/api/v1/join/check').send({ token }).expect(410);
    const again = await make(e.id);
    await w.prisma.employee.update({ where: { id: e.id }, data: { status: 'LEFT' } });
    await w.agent().post('/api/v1/join/check').send({ token: again }).expect(410);
    await hr.post(`/api/v1/employees/${e.id}/profile-link`).expect(409);
    await (await w.as('employee')).post(`/api/v1/employees/${e.id}/profile-link`).expect(403);
  });
});

describe('account links', () => {
  it('can’t be used to get into an account with more access', async () => {
    const boss = await w.user('ceo');
    const it = await w.as('it_admin');
    await it.post(`/api/v1/users/${boss.id}/link`).expect(403);
    const staff = await w.user('employee');
    const { url } = (await it.post(`/api/v1/users/${staff.id}/link`).expect(201)).body;
    await w.agent().post('/api/v1/auth/reset-password').send({ token: url.split('#')[1], password: 'Quiet-Harbour-88' }).expect(204);
  });
});
