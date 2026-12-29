import { afterAll, beforeAll, expect, it } from 'vitest';
import { OfficeWatch } from '../../src/modules/offices/office-watch';
import { company } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let admin: Agent;
beforeAll(async () => {
  w = await World.create();
  admin = await w.as('it_admin');
});
afterAll(() => w.close());

it('says once that an office is lost, and once that it is back', async () => {
  const co = await company(w);
  const health = { bridgeOnline: true, diskPercent: 40, oldestWaitingAt: null };
  const s = await w.prisma.officeServer.create({ data: { organisationId: w.organisationId, branchId: co.branch.id, name: 'Kano', status: 'ACTIVE', lastSeenAt: new Date(), health } });
  const watch = w.app.get(OfficeWatch);
  const titles = async () => ((await admin.get('/api/v1/notifications').expect(200)).body.data as { title: string }[]).map((n) => n.title);
  const now = Date.now();
  await watch.look(now);
  expect(await titles()).toEqual([]);

  await watch.look(now + 11 * 60_000);
  await watch.look(now + 12 * 60_000);
  expect(await titles()).toEqual(['Kano can’t be reached']);
  expect((await admin.get('/api/v1/offices').expect(200)).body[0].alerts).toMatchObject([{ key: 'offline' }]);

  // Back, but with a full disk and a reader that has been unplugged for a while.
  const later = now + 30 * 60_000;
  await w.prisma.officeServer.update({ where: { id: s.id }, data: { lastSeenAt: new Date(later), health: { ...health, diskPercent: 95 } } });
  const reader = (name: string, purpose: 'ATTENDANCE' | 'NONE') => w.prisma.device.create({ data: { serverId: s.id, key: name, name, kind: 'READER', adapter: 'Test', capabilities: [], simulated: true, state: 'OFFLINE', stateAt: new Date(now), purpose } });
  await reader('Front reader', 'ATTENDANCE');
  await reader('Spare', 'NONE');
  await watch.look(later);
  await watch.look(later + 60_000);
  expect((await titles()).sort()).toEqual(['Kano can’t be reached', 'Kano has a disk that is 95% full', 'Kano has a problem with Front reader: it isn’t connected', 'Kano is back']);

  // Fixed, then broken again: that is news again.
  await w.prisma.officeServer.update({ where: { id: s.id }, data: { health } });
  await watch.look(later + 120_000);
  await w.prisma.officeServer.update({ where: { id: s.id }, data: { health: { ...health, diskPercent: 96 } } });
  await watch.look(later + 180_000);
  expect((await titles()).filter((t) => t.includes('disk'))).toHaveLength(2);
  const staff = await w.as('employee');
  expect((await staff.get('/api/v1/notifications').expect(200)).body.data).toEqual([]);
});
