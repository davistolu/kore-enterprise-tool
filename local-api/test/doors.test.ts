import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ids } from './support/fake-cloud';
import { Office, until } from './support/office';

let o: Office;
beforeEach(async () => void (o = await Office.create()));
afterEach(() => o.close());

const UID = '04A1B2C3D4E5F6';
const by = { id: ids.hr, name: 'Hauwa' };
const list = () => o.server.doorDesk.report('sim:controller');
/** The controller holds everything the cloud has sent so far. */
const loaded = async () => {
  await o.synced();
  await until('controller to be updated', () => list()?.ok && list()!.upTo === o.cloud.seq);
};
const tries = () => o.server.doors.events(50).filter((e) => e.kind === 'access.decided').map((e) => e.data as { granted: boolean; reason: string | null }).reverse();

describe('doors', () => {
  it('lets in the right people, and records both answers', async () => {
    const ada = o.person('Ada');
    o.card(ada, UID);
    o.card(o.person('Bola'), '04B1B2C3D4E5F6');
    const door = o.door('Server room');
    o.grant(ada, door);
    await loaded();
    await o.tryDoor(door, UID);
    await o.tryDoor(door, '04B1B2C3D4E5F6');
    await until('both', () => tries().length === 2);
    expect(tries()).toMatchObject([{ granted: true, reason: null, employeeId: ada, simulated: true }, { granted: false, reason: 'UNKNOWN_CARD' }]);
    await until('cloud', () => o.cloud.of('access.decided').length === 2);
    await until('door shut again', () => o.server.doors.lastState(door)?.state === 'CLOSED');
  });

  it('goes on deciding with the internet and the office server both off', async () => {
    const ada = o.person('Ada');
    o.card(ada, UID);
    const door = o.door('Front door');
    o.grant(ada, door);
    await loaded();
    await o.cloud.stop();
    o.stopServer();
    await until('bridge alone', () => !o.bridge.connected);
    expect((await o.tryDoor(door, UID)).detail).toBe('The door opened.');
    expect((await o.tryDoor(door, '04FFFFFFFFFFFF')).detail).toBe('The door stayed shut.');
    await o.startServer();
    await until('events kept by the bridge', () => tries().length === 2);
    expect(tries().map((t) => t.granted)).toEqual([true, false]);
  });

  it('stops a cancelled card at the door once the change arrives', async () => {
    const ada = o.person('Ada');
    const card = o.card(ada, UID);
    const door = o.door('Front door');
    o.grant(ada, door);
    await loaded();
    expect((await o.tryDoor(door, UID)).detail).toBe('The door opened.');
    o.cloud.put('card', card, null);
    await loaded();
    expect((await o.tryDoor(door, UID)).detail).toBe('The door stayed shut.');
    await until('cloud told', () => o.cloud.of('controller.updated').some((e) => (e.data as { upTo: number; ok: boolean }).ok && (e.data as { upTo: number }).upTo === o.cloud.seq));
  });

  it('stops a card blocked at the office with no internet', async () => {
    const ada = o.person('Ada');
    const card = o.card(ada, UID);
    const door = o.door('Front door');
    o.grant(ada, door);
    await loaded();
    await o.cloud.stop();
    o.server.desk.blockCard(by, card, 'Lost it');
    expect(await o.server.doorDesk.update()).toMatchObject({ ok: true });
    expect((await o.tryDoor(door, UID)).detail).toBe('The door stayed shut.');
  });

  it('says so when a controller can’t be updated, and catches up when it returns', async () => {
    const ada = o.person('Ada');
    const card = o.card(ada, UID);
    const door = o.door('Front door');
    o.grant(ada, door);
    await loaded();
    await o.server.bridge.command('simulate.state', 'sim:controller', { state: 'OFFLINE' });
    await until('gone', () => o.server.devices.get('sim:controller')?.state === 'OFFLINE');
    o.cloud.put('card', card, null);
    await until('failure reported', () => o.cloud.of('controller.updated').some((e) => !(e.data as { ok: boolean }).ok));
    expect(list()).toMatchObject({ ok: false, detail: 'The door controller isn’t connected.' });
    await o.server.bridge.command('simulate.state', 'sim:controller', { state: 'READY' });
    await loaded();
    expect((await o.tryDoor(door, UID)).detail).toBe('The door stayed shut.');
  });

  it('locks down with no internet, and the cloud’s older setting can’t undo it', async () => {
    const ada = o.person('Ada');
    o.card(ada, UID);
    const door = o.door('Front door');
    o.grant(ada, door);
    await loaded();
    await o.cloud.stop();
    await o.server.doorDesk.setMode(by, null, 'LOCKED', 'Intruder');
    expect((await o.tryDoor(door, UID)).detail).toBe('The door stayed shut.');
    expect(o.server.doors.get(door)).toMatchObject({ mode: 'LOCKED', confirmed: false });
    // A change made in the cloud before it knew.
    o.cloud.put('door', door, { name: 'Front entrance', location: null, needs: 'BASIC', mode: 'NORMAL', modeReason: null, controllerKey: 'sim:controller', controllerDoor: 1 });
    await o.cloud.start();
    await until('back in step', () => o.server.doors.get(door)?.name === 'Front entrance' && o.server.events.waiting().count === 0);
    expect(o.server.doors.get(door)).toMatchObject({ mode: 'LOCKED', confirmed: true });
    // One made after.
    o.cloud.put('door', door, { name: 'Front entrance', location: null, needs: 'BASIC', mode: 'NORMAL', modeReason: null, controllerKey: 'sim:controller', controllerDoor: 1 });
    await loaded();
    expect((await o.tryDoor(door, UID)).detail).toBe('The door opened.');
  });

  it('keeps an easily copied card out of a door that needs a secure one, and respects hours', async () => {
    const ada = o.person('Ada');
    o.card(ada, UID);
    const [safe, night] = [o.door('Safe', { needs: 'STRONG' }), o.door('Night door', { controllerDoor: 2 })];
    o.grant(ada, safe);
    // One minute, twelve hours from now.
    const far = new Date(Date.now() + 13 * 3_600_000).toISOString().slice(11, 14);
    o.grant(ada, night, { windows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: `${far}00`, to: `${far}01` }] });
    await loaded();
    await o.tryDoor(safe, UID);
    await o.tryDoor(night, UID);
    await until('both', () => tries().length === 2);
    expect(tries().map((t) => t.reason)).toEqual(['WEAK_CARD', 'WRONG_TIME']);
  });

  it('opens by hand only for someone allowed to, and says who', async () => {
    const door = o.door('Front door');
    await loaded();
    await o.server.doorDesk.release(by, door, 'Visitor');
    expect(tries()).toMatchObject([{ granted: true, decidedBy: 'OPERATOR', by: { name: 'Hauwa' } }]);
    await o.server.doorDesk.setMode(by, [door], 'LOCKED', 'Drill');
    await expect(o.server.doorDesk.release(by, door, 'Visitor')).rejects.toThrow('locked down');
    await expect(o.server.doorDesk.release(by, randomUUID(), 'Visitor')).rejects.toThrow('isn’t at this office');
  });
});
