import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newKeyPair, proveLink } from '@kore/link';
import { WebSocket } from 'ws';
import { ids } from './support/fake-cloud';
import { Office, PASSWORD, until } from './support/office';

let o: Office;
beforeEach(async () => void (o = await Office.create()));
afterEach(() => o.close());

const punches = () => o.server.attendance.recent(50).map((a) => a.punch).reverse();

describe('attendance', () => {
  it('records a tap, ignores the second one, and reaches the cloud with its own time', async () => {
    const ada = o.person('Ada');
    o.card(ada, '04A1B2C3D4E5F6');
    await o.synced();
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('tap', () => punches().length);
    await until('bridge queue', () => o.bridge.queue.size === 0);
    expect(punches()).toEqual(['IN']);
    const [e] = await until('cloud', () => (o.cloud.of('attendance.recorded').length ? o.cloud.of('attendance.recorded') : null));
    expect(e.data).toMatchObject({ employeeId: ada, punch: 'IN', method: 'CARD', device: 'entrance', simulated: true });
    expect(e.at).toBe(o.server.attendance.recent(1)[0].at);
  });

  it('keeps working with no internet, then sends everything once', async () => {
    const people = ['A1', 'A2', 'A3'].map((n, i) => {
      const id = o.person(n);
      o.card(id, `04A1B2C3D4E50${i}`);
      return id;
    });
    await o.synced();
    await o.sent();
    await o.cloud.stop();
    await until('offline', () => o.server.sync.status.state !== 'CONNECTED');
    for (let i = 0; i < 3; i++) await o.tap('entrance', `04A1B2C3D4E50${i}`);
    await until('three taps', () => punches().length === 3);
    expect(o.server.events.waiting().count).toBeGreaterThanOrEqual(3);

    // The cloud saves the first batch but the line drops before it can say so.
    o.cloud.dropAfterSaving = 1;
    await o.cloud.start();
    await until('all sent', () => o.server.events.waiting().count === 0, 15_000);
    const got = o.cloud.of('attendance.recorded');
    expect(got.map((e) => (e.data as { employeeId: string }).employeeId).sort()).toEqual([...people].sort());
    expect(new Set(got.map((e) => e.id)).size).toBe(3);
  });

  it('keeps taps in the Device Bridge while the office server is off, and records them in order', async () => {
    const ada = o.person('Ada');
    o.card(ada, '04A1B2C3D4E5F6');
    await o.synced();
    o.stopServer();
    await until('bridge offline', () => !o.bridge.connected);
    const reader = (o.bridge as unknown as { devices: Map<string, { run: (c: unknown) => Promise<unknown> }> }).devices.get('sim:entrance')!;
    await reader.run({ name: 'simulate.card', args: { uid: '04A1B2C3D4E5F6', technology: 'NTAG215' } });
    expect(o.bridge.queue.size).toBe(1);
    await o.startServer();
    // Let go of only once the server has confirmed it, and never recorded twice.
    await until('tap handed over', () => o.bridge.queue.size === 0);
    expect(punches()).toHaveLength(1);
  });

  it('refuses a card before its holder’s first day', async () => {
    const seen: unknown[] = [];
    o.server.live.send = (type, data) => void (type === 'tap' && seen.push(data));
    o.card(o.person('Musa', '2999-01-01'), '04A1B2C3D4E5F6');
    await o.synced();
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('result', () => seen.length);
    expect(seen[0]).toMatchObject({ kind: 'refused', employee: 'Musa', reason: 'This person hasn’t started work yet.' });
    expect(punches()).toEqual([]);
  });

  it('starts and ends breaks, and refuses one before check-in', async () => {
    const seen: unknown[] = [];
    o.server.live.send = (type, data) => void (type === 'tap' && seen.push(data));
    o.cloud.put('office', ids.branch, { name: 'Lagos', code: 'LAG', organisation: 'Korè', timeZone: 'Africa/Lagos', repeatTapSeconds: 0, forgottenAfterHours: 16, holidays: [] });
    o.card(o.person('Ada'), '04A1B2C3D4E5F6');
    await o.synced();
    for (const r of ['canteen', 'entrance', 'canteen', 'canteen', 'entrance'] as const) {
      const n = seen.length;
      await o.tap(r, '04A1B2C3D4E5F6');
      await until('result', () => seen.length > n);
    }
    expect(seen[0]).toMatchObject({ kind: 'refused', employee: 'Ada' });
    expect(punches()).toEqual(['IN', 'BREAK_START', 'BREAK_END', 'OUT']);
  });

  it('names who recorded an entry by hand and refuses one that makes no sense', async () => {
    const ada = o.person('Ada');
    await o.synced();
    await o.signIn();
    const at = new Date().toISOString();
    expect((await o.call('POST', '/attendance', { employeeId: ada, punch: 'OUT', at, note: 'Forgot card' })).status).toBe(409);
    expect((await o.call('POST', '/attendance', { employeeId: ada, punch: 'IN', at, note: '' })).status).toBe(422);
    expect((await o.call('POST', '/attendance', { employeeId: ada, punch: 'IN', at, note: 'Forgot card' })).status).toBe(204);
    expect(o.server.attendance.recent(1)[0]).toMatchObject({ by: 'hr', note: 'Forgot card', method: 'OPERATOR' });
    expect(() => o.server.db.run("UPDATE attendance SET punch = 'OUT'")).toThrow('permanent record');
    expect(() => o.server.db.run("UPDATE events SET data = '{}'")).toThrow('permanent record');
  });
});

describe('scanning', () => {
  const none = () => o.server.db.run('DELETE FROM records WHERE kind = ?', 'device');

  it('reads a card on a reader nobody has set up, without checking anyone in', async () => {
    const ada = o.person('Ada');
    await o.synced();
    await o.signIn();
    none();
    const readers = (await o.call('GET', '/cards/readers')).body as unknown as { id: string; ready: boolean; simulated: boolean }[];
    expect(readers.map((r) => r.id).sort()).toEqual(['sim:canteen', 'sim:desk', 'sim:entrance']);
    expect(readers.every((r) => r.ready && r.simulated)).toBe(true);
    const r = await o.call('POST', '/cards/scan', { reader: 'sim:entrance' });
    expect(r.status).toBe(200);
    const read = r.body as unknown as { readId: string; uid: string; simulated: boolean; technology: string };
    expect(read).toMatchObject({ technology: 'NTAG215', simulated: true, holder: null });
    expect((await o.call('POST', '/cards', { employeeId: ada, readId: read.readId })).status).toBe(201);
    expect(punches()).toEqual([]);
  });

  it('scans on the attendance reader once, then goes back to attendance', async () => {
    o.card(o.person('Ada'), '04A1B2C3D4E5F6');
    await o.synced();
    await o.signIn();
    expect((await o.call('POST', '/cards/scan', { reader: 'sim:entrance' })).status).toBe(200);
    expect(punches()).toEqual([]);
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('tap', () => punches().length === 1);
  });

  it('says so when the reader is unplugged or unknown, and lets a new scan take over', async () => {
    await o.signIn();
    expect((await o.call('POST', '/cards/scan', { reader: 'sim:nothing' })).status).toBe(404);
    const first = o.call('POST', '/cards/scan', { reader: 'sim:desk' });
    await new Promise((r) => setTimeout(r, 150));
    expect((await o.call('POST', '/cards/scan', { reader: 'sim:canteen' })).status).toBe(200);
    expect((await first).body.error?.code).toBe('stopped');
    await o.server.bridge.command('simulate.state', 'sim:desk', { state: 'OFFLINE' });
    await until('unplugged', () => o.server.devices.get('sim:desk')?.state === 'OFFLINE');
    expect((await o.call('POST', '/cards/scan', { reader: 'sim:desk' })).body.error?.message).toContain('isn’t ready');
  });

  it('explains a tap on a reader that has no job', async () => {
    const seen: unknown[] = [];
    o.server.live.send = (type, data) => void (type === 'tap' && seen.push(data));
    none();
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('answer', () => seen.length);
    expect(seen[0]).toMatchObject({ kind: 'refused', reason: expect.stringContaining('hasn’t been set up') });
  });
});

describe('cards', () => {
  const hold = async (uid: string, technology: 'NTAG215' | null = 'NTAG215') => {
    await o.tap('desk', uid, technology);
    return until('card on reader', async () => {
      const r = (await o.call('GET', '/cards/on-reader')).body as unknown as { uid: string; readId: string; technology: string | null } | null;
      return r?.uid === uid ? r : null;
    });
  };

  it('gives a card to one person only, and works before the cloud confirms', async () => {
    const [ada, bola] = [o.person('Ada'), o.person('Bola')];
    await o.synced();
    await o.signIn();
    const { readId } = await hold('04A1B2C3D4E5F6');
    expect((await o.call('POST', '/cards', { employeeId: ada, readId: randomUUID() })).status).toBe(409);
    expect((await o.call('POST', '/cards', { employeeId: ada, readId })).status).toBe(201);
    expect((await o.call('POST', '/cards', { employeeId: bola, readId })).body.error?.message).toContain('already belongs to Ada');
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('tap', () => punches().length === 1);
    await until('cloud', () => o.cloud.of('card.registered').length === 1);
    expect(o.cloud.of('card.registered')[0].data).toMatchObject({ employeeId: ada, uid: '04A1B2C3D4E5F6', by: { name: 'hr' }, simulated: true });
  });

  it('replaces a card and stops the old one at once', async () => {
    const ada = o.person('Ada');
    const old = o.card(ada, '04A1B2C3D4E501');
    await o.synced();
    await o.signIn();
    const { readId } = await hold('04A1B2C3D4E502');
    expect((await o.call('POST', '/cards', { employeeId: ada, readId })).body.error?.code).toBe('has_card');
    expect((await o.call('POST', '/cards', { employeeId: ada, readId, replace: true })).status).toBe(201);
    expect(o.server.cards.byUid('04A1B2C3D4E501')?.state).toBe('BLOCKED_HERE');
    expect(o.server.cards.ofEmployee(ada)?.uid).toBe('04A1B2C3D4E502');
    await until('cloud', () => o.cloud.of('card.registered').length === 1);
    expect(o.cloud.of('card.registered')[0].data).toMatchObject({ replaces: old });
  });

  it('refuses a card it doesn’t support', async () => {
    const ada = o.person('Ada');
    await o.synced();
    await o.signIn();
    const read = await hold('04A1B2C3D4E5F6', null);
    expect(read.technology).toBeNull();
    expect((await o.call('POST', '/cards', { employeeId: ada, readId: read.readId })).status).toBe(409);
  });

  it('blocks a card without the internet, and an older “active” from the cloud can’t undo it', async () => {
    const ada = o.person('Ada');
    const card = o.card(ada, '04A1B2C3D4E5F6');
    await o.synced();
    await o.signIn();
    await o.cloud.stop();
    await until('offline', () => o.server.sync.status.state !== 'CONNECTED');
    expect((await o.call('POST', `/cards/${card}/block`, { reason: 'Stolen' })).status).toBe(204);
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('bridge queue', () => o.bridge.queue.size === 0);
    expect(punches()).toEqual([]);

    // Changed in the cloud before it heard about the block.
    o.cloud.put('card', card, { uid: '04A1B2C3D4E5F6', technology: 'NTAG215', status: 'ACTIVE', employeeId: ada, validUntil: '2030-01-01T00:00:00.000Z' });
    await o.cloud.start();
    await o.sent();
    await o.synced();
    expect(o.server.cards.byId(card)?.state).toBe('BLOCKED_HERE');
    expect(o.cloud.of('card.blocked')).toHaveLength(1);
    // Someone in the cloud, knowing about the block, turns it back on.
    o.cloud.put('card', card, { uid: '04A1B2C3D4E5F6', technology: 'NTAG215', status: 'ACTIVE', employeeId: ada, validUntil: null });
    await o.synced();
    expect(o.server.cards.byId(card)?.state).toBe('ACTIVE');
  });

  it('stops a cancelled card as soon as the change arrives', async () => {
    const card = o.card(o.person('Ada'), '04A1B2C3D4E5F6');
    await o.synced();
    o.cloud.put('card', card, null);
    await o.synced();
    await o.tap('entrance', '04A1B2C3D4E5F6');
    await until('bridge queue', () => o.bridge.queue.size === 0);
    expect(punches()).toEqual([]);
  });
});

describe('signing in', () => {
  it('works offline for someone who signed in before, and ends when their access or password changes', async () => {
    expect((await o.signIn()).status).toBe(200);
    expect((await o.call('GET', '/overview')).status).toBe(200);
    await o.cloud.stop();
    await until('offline', () => o.server.sync.status.state !== 'CONNECTED');
    expect((await o.signIn()).body).toMatchObject({ offline: true });
    expect((await o.signIn('hr@kore.example', 'wrong')).status).toBe(401);
    expect((await o.signIn('new@kore.example')).status).toBe(401);
    expect(JSON.stringify(o.server.db.all('SELECT * FROM sign_in_copies'))).not.toContain(PASSWORD);

    o.operator('hr@kore.example', ids.hr, ['local.view'], 'second');
    await o.cloud.start();
    await o.synced();
    expect(o.server.db.all('SELECT * FROM sign_in_copies')).toEqual([]);
    expect((await o.call('GET', '/cards')).status).toBe(403);
    o.cloud.put('operator', ids.hr, null);
    await o.synced();
    expect((await o.call('GET', '/overview')).status).toBe(401);
  });

  it('locks after several wrong passwords', async () => {
    for (let i = 0; i < 5; i++) expect((await o.signIn('hr@kore.example', 'wrong')).status).toBe(401);
    expect((await o.signIn()).status).toBe(429);
  });

  it('refuses other websites and names it doesn’t know', async () => {
    expect((await o.call('GET', '/overview')).status).toBe(401);
    await o.signIn();
    expect((await o.call('POST', '/sync/now', {}, { 'X-Requested-With': '' })).status).toBe(403);
    const { request } = await import('node:http');
    const status = await new Promise((r) => request(`${o.base}/api/v1/state`, { headers: { Host: 'evil.example' } }, (res) => r(res.statusCode)).end());
    expect(status).toBe(403);
  });
});

describe('Device Bridge', () => {
  it('refuses a program that isn’t the paired bridge', async () => {
    const connect = (id: string, privateKey: string) => proveLink(new WebSocket(`ws://127.0.0.1:${o.server.bridge.listeningPort}/bridge`), { service: 'kore-office', id, privateKey });
    await expect(connect(randomUUID(), newKeyPair().privateKey)).rejects.toThrow();
    await expect(connect(o.server.settings.get('bridgeId')!, newKeyPair().privateKey)).rejects.toThrow();
    const again = await fetch(`http://127.0.0.1:${o.server.bridge.listeningPort}/pair`, { method: 'POST', body: JSON.stringify({ id: randomUUID(), code: 'guess', publicKey: newKeyPair().publicKey }) });
    expect(again.status).toBe(403);
    expect(o.bridge.connected).toBe(true);
  });

  it('reports a device going away and coming back', async () => {
    await o.sent();
    const states = () => o.cloud.of('device.changed').filter((e) => (e.data as { deviceKey: string }).deviceKey === 'sim:entrance').map((e) => (e.data as { state: string }).state);
    await o.server.bridge.command('simulate.state', 'sim:entrance', { state: 'OFFLINE' });
    await until('gone', () => states().at(-1) === 'OFFLINE');
    expect((await o.tap('entrance', '04A1B2C3D4E5F6')).ok).toBe(false);
    await o.server.bridge.command('simulate.state', 'sim:entrance', { state: 'READY' });
    await until('back', () => states().at(-1) === 'READY');
    expect(states()).toEqual(['READY', 'OFFLINE', 'READY']);
  });

  it('refuses a request a device can’t do', async () => {
    await expect(o.server.bridge.command('printer.print', 'sim:entrance', { jobId: randomUUID(), title: 'x', copies: 1, sides: [{ side: 'FRONT', png: '' }] })).resolves.toMatchObject({ ok: false });
    await expect(o.server.bridge.command('controller.release', 'sim:entrance', { doorId: randomUUID(), seconds: 3 })).rejects.toThrow('can’t do that');
  });
});

describe('cloud requests', () => {
  const ask = (name: string, extra: object = {}) => o.cloud.session!.ask<{ ok: boolean; detail: string }>('command', { id: randomUUID(), name, args: {}, expiresAt: new Date(Date.now() + 60_000).toISOString(), ...extra });

  it('does only what is on the list, and only in time', async () => {
    expect((await ask('shell.run')).ok).toBe(false);
    expect((await ask('sync.restart', { expiresAt: new Date(Date.now() - 1000).toISOString() })).ok).toBe(false);
    o.server.records.put('employee', randomUUID(), 1, { name: 'Left over' });
    expect((await ask('sync.restart')).ok).toBe(true);
    expect(o.server.records.all('employee')).toEqual([]);
  });

  it('notices that the cloud was put back from a backup, and sends its history again', async () => {
    const ada = o.person('Ada');
    o.card(ada, '04A1B2C3D4E5F6');
    await o.synced();
    const backup = o.cloud.seq;
    const later = o.person('Later');
    await o.synced();
    await o.device('sim:entrance', { name: 'simulate.card', args: { uid: '04A1B2C3D4E5F6', technology: 'NTAG215' } });
    await until('sent', () => o.cloud.of('attendance.recorded').length === 1 && o.server.events.waiting().count === 0);
    const { id } = o.cloud.of('attendance.recorded')[0]!;

    await o.cloud.stop();
    o.cloud.goBack(backup);
    await o.cloud.start();
    await until('sent again', () => o.cloud.of('attendance.recorded').length === 1, 15_000);
    expect(o.cloud.of('attendance.recorded')[0]!.id).toBe(id);
    await until('same as the cloud', () => o.server.sync.appliedSeq === backup && !o.server.records.get('employee', later));
    expect(o.server.records.get('employee', ada)?.name).toBe('Ada');
  });

  it('changes its security key and carries on', async () => {
    const before = o.cloud.key;
    expect((await ask('keys.rotate')).ok).toBe(true);
    await until('new key', () => o.cloud.key !== before && o.server.sync.status.state === 'CONNECTED' && !o.server.settings.get('nextKey'));
    const ada = o.person('Ada');
    await o.synced();
    expect(o.server.records.get('employee', ada)?.name).toBe('Ada');
  });
});
