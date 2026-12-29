import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CardTechnology, LocalPermission, RecordData } from '@kore/contracts';
import { SimulatorAdapter } from '../../../device-bridge/src/adapters/simulators';
import { Bridge } from '../../../device-bridge/src/core/bridge';
import { readConfig } from '../../src/config';
import { webServer } from '../../src/http/web';
import { OfficeServer } from '../../src/office-server';
import { CODE, FakeCloud, ids } from './fake-cloud';

export const PASSWORD = 'Copper-Meadow-17';

/** Waits for something to become true, so tests don't guess how long it takes. */
export async function until<T>(what: string, check: () => T | Promise<T>, ms = 8_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Still waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A real office server and a real Device Bridge with simulated devices, joined to a stand-in cloud. */
export class Office {
  readonly dir = mkdtempSync(path.join(tmpdir(), 'kore-office-'));
  readonly cloud = new FakeCloud();
  server!: OfficeServer;
  bridge!: Bridge;
  web!: ReturnType<typeof webServer>;
  base = '';
  cookie = '';

  static async create() {
    const o = new Office();
    await o.cloud.start();
    const c = o.cloud;
    c.put('office', ids.branch, { name: 'Lagos', code: 'LAG', organisation: 'Korè', timeZone: 'Africa/Lagos', repeatTapSeconds: 5, forgottenAfterHours: 16, holidays: [] });
    c.put('shift', ids.shift, { name: 'Day', start: '08:00', end: '17:00', breakMinutes: 60, days: [1, 2, 3, 4, 5, 6, 7], lateAfterMinutes: 10, earlyBeforeMinutes: 10, overtimeAfterMinutes: 30 });
    o.operator('hr@kore.example', ids.hr, ['local.view', 'local.cards', 'local.attendance', 'local.devices', 'local.access']);
    for (const [key, purpose] of [['entrance', 'ATTENDANCE'], ['canteen', 'BREAK'], ['desk', 'REGISTRATION']] as const) c.put('device', randomUUID(), { key: `sim:${key}`, name: key, purpose, location: null, doorId: null, enabled: true });
    await o.startServer();
    await o.startBridge();
    await o.server.pair(CODE);
    await until('first sync', () => c.applied === c.seq && o.server.records.office());
    await until('devices', () => o.server.devices.all().length === 5);
    return o;
  }

  operator(email: string, id: string, permissions: LocalPermission[], signInStamp = 'first') {
    this.cloud.passwords.set(email, { id, password: PASSWORD });
    this.cloud.put('operator', id, { name: email.split('@')[0], email, permissions, signInStamp });
  }

  person(name: string, startsOn = '2020-01-01') {
    const id = randomUUID();
    this.cloud.put('employee', id, { staffNumber: `KOR-${name}`, name, department: 'Operations', position: null, status: 'ACTIVE', shiftId: ids.shift, startsOn, away: [] });
    return id;
  }

  /** A door on the simulated controller. */
  door(name: string, extra: Partial<RecordData<'door'>> = {}) {
    const id = randomUUID();
    this.cloud.put('door', id, { name, location: null, needs: 'BASIC', mode: 'NORMAL', modeReason: null, controllerKey: 'sim:controller', controllerDoor: 1, ...extra });
    return id;
  }
  grant(employeeId: string, doorId: string, extra: Partial<RecordData<'grant'>> = {}) {
    const id = randomUUID();
    this.cloud.put('grant', id, { employeeId, doorId, windows: [], validFrom: null, validUntil: null, ...extra });
    return id;
  }
  /** A card to print, with pictures larger than one piece. */
  print(title: string, device = 'sim:printer') {
    const id = randomUUID();
    const sides = (['FRONT', 'BACK'] as const).map((side) => {
      const picture = randomBytes(300_000);
      this.cloud.pictures.set(`${id}-${side}`, picture);
      return { side, size: picture.length, sha256: createHash('sha256').update(picture).digest('hex') };
    });
    this.cloud.put('printJob', id, { deviceKey: device, title, copies: 1, sides });
    return id;
  }
  /** Straight to a pretend device, without going through the office server. */
  device(key: string, command: object) {
    return (this.bridge as unknown as { devices: Map<string, { run: (c: unknown) => Promise<unknown> }> }).devices.get(key)!.run(command);
  }

  /** Holds a card to a door, straight at the controller, as if the office server weren't there. */
  tryDoor(doorId: string, uid: string, technology: CardTechnology = 'NTAG215') {
    const c = (this.bridge as unknown as { devices: Map<string, { run: (c: unknown) => Promise<{ ok: boolean; detail: string | null }> }> }).devices.get('sim:controller')!;
    return c.run({ name: 'simulate.card', args: { uid, technology, doorId } });
  }

  card(employeeId: string, uid: string, status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') {
    const id = randomUUID();
    this.cloud.put('card', id, { uid, technology: 'NTAG215', status, employeeId, validUntil: null });
    return id;
  }

  synced = () => until('sync', () => this.cloud.applied === this.cloud.seq && this.server.sync.appliedSeq === this.cloud.seq);
  sent = () => until('events to be sent', () => this.server.events.waiting().count === 0);

  async startServer() {
    this.server = new OfficeServer(readConfig({ KORE_OFFICE_DATA: this.dir, KORE_CLOUD_URL: `http://127.0.0.1:${this.cloud.port}`, KORE_BRIDGE_PORT: String(this.bridgePort) }));
    await this.server.start();
    this.bridgePort = this.server.bridge.listeningPort;
    this.web = webServer(this.server);
    await new Promise<void>((ok) => this.web.listen(0, '127.0.0.1', ok));
    this.base = `http://127.0.0.1:${(this.web.address() as AddressInfo).port}`;
  }
  private bridgePort = 0;

  async startBridge() {
    this.bridge = new Bridge({ dataDir: path.join(this.dir, 'bridge'), pairingFile: path.join(this.dir, 'bridge-pairing.json'), adapters: [new SimulatorAdapter()], log: () => undefined, minWaitMs: 50 });
    await this.bridge.start();
    await until('bridge', () => this.bridge.connected || !this.server);
  }

  stopServer() {
    this.web.closeAllConnections();
    this.web.close();
    this.server.stop();
  }

  async close() {
    await this.bridge.stop().catch(() => undefined);
    this.stopServer();
    await this.cloud.stop().catch(() => undefined);
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
  }

  /** Holds a card to a simulated reader. */
  tap = (reader: 'entrance' | 'canteen' | 'desk', uid: string, technology: CardTechnology | null = 'NTAG215') => this.server.bridge.command('simulate.card', `sim:${reader}`, { uid, technology });

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.base}/api/v1${path}`, { method, headers: { 'X-Requested-With': 'kore-enterprise', 'Content-Type': 'application/json', Cookie: this.cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as never as { [k: string]: never } & { error?: { message: string; code: string } }, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  }

  async signIn(email = 'hr@kore.example', password = PASSWORD) {
    const r = await this.call('POST', '/session', { email, password });
    if (r.status === 200) this.cookie = r.cookie;
    return r;
  }
}
