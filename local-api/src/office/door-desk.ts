import { randomUUID } from 'node:crypto';
import { type AccessEntry, type BridgeCommandArgs, type BridgeEvent, type DeviceInfo, REFUSALS, type Refusal } from '@kore/contracts';
import type { BridgeHost } from '../bridge/bridge-host';
import type { Database } from '../db/database';
import { sha256 } from '../db/secrets';
import { type Cards, type Devices, type DoorMode, type Doors, type Events, type Logs, officeRules, type Records, type Settings } from '../db/stores';
import { UserError } from '../errors';
import type { Person } from './card-desk';

type List = Omit<BridgeCommandArgs<'controller.load'>, 'version'>;
/** How the last attempt to update a controller went. */
export interface ListReport { ok: boolean; detail: string | null; entries: number; upTo: number; hash: string; at: string }

const RETRY_MS = 30_000;
const STATE: Record<DoorMode, 'LOCKED_DOWN' | 'EMERGENCY_OPEN' | 'NORMAL'> = { LOCKED: 'LOCKED_DOWN', OPEN: 'EMERGENCY_OPEN', NORMAL: 'NORMAL' };
const WORDS: Record<DoorMode, string> = { LOCKED: 'was locked down', OPEN: 'was opened to everyone', NORMAL: 'went back to normal' };

/**
 * Doors at this office. The controller decides who gets in, from its own list. This keeps that list right,
 * records what the controller reports, and lets people here act in an emergency without the internet.
 */
export class DoorDesk {
  /** Contents each controller is known to hold since it last connected. */
  private readonly holds = new Map<string, string>();
  private running = false;
  private again = false;
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly d: { db: Database; settings: Settings; records: Records; cards: Cards; doors: Doors; devices: Devices; events: Events; logs: Logs; bridge: () => BridgeHost; appliedSeq: () => number; onChange: () => void },
  ) {}

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  // What the controllers report

  decided(e: BridgeEvent, device: DeviceInfo) {
    const data = e.data as { doorId: string; uid: string | null; granted: boolean; reason: string | null };
    const card = data.uid ? this.d.cards.byUid(data.uid) : null;
    const reason = data.reason && Object.hasOwn(REFUSALS, data.reason) ? (data.reason as Refusal) : null;
    this.d.events.add('access.decided', { doorId: data.doorId, uid: data.uid, cardId: card?.id ?? null, employeeId: card?.employeeId ?? null, granted: data.granted, reason, decidedBy: 'CONTROLLER', by: null, simulated: device.simulated }, e.at, e.id);
    this.d.db.afterCommit(this.d.onChange);
  }

  changed(e: BridgeEvent, device: DeviceInfo) {
    const data = e.data as { doorId: string; state: 'OPENED' | 'CLOSED' | 'FORCED' | 'HELD_OPEN' };
    this.d.events.add('door.changed', { doorId: data.doorId, state: data.state, by: null, reason: null, simulated: device.simulated }, e.at, e.id);
    if (data.state === 'FORCED') this.d.logs.write('ERROR', 'Doors', `${this.d.doors.get(data.doorId)?.name ?? 'A door'} was forced open.`);
    this.d.db.afterCommit(this.d.onChange);
  }

  // What people here can do

  /** Opens a door once. Used when someone has to be let in by hand. */
  async release(by: Person, doorId: string, reason: string) {
    const door = this.d.doors.get(doorId);
    if (!door) throw new UserError(404, 'That door isn’t at this office.');
    if (!door.controllerKey) throw new UserError(409, `${door.name} isn’t connected to a door controller.`);
    if (door.mode === 'LOCKED') throw new UserError(409, `${door.name} is locked down. Put it back to normal first.`);
    const r = await this.d.bridge().command('controller.release', door.controllerKey, { doorId, seconds: 5 });
    if (!r.ok) throw new UserError(502, r.detail ?? 'The door didn’t open.');
    this.d.db.transaction(() => {
      this.d.events.add('access.decided', { doorId, uid: null, cardId: null, employeeId: null, granted: true, reason: null, decidedBy: 'OPERATOR', by, simulated: this.d.devices.get(door.controllerKey!)?.simulated ?? false });
      this.d.logs.write('INFO', 'Doors', `${door.name} was opened by hand: ${reason}`, by);
    });
    this.d.onChange();
  }

  /** Locks down, opens or restores doors. Works with no internet, and stands until someone changes it. */
  setMode(by: Person, doorIds: string[] | null, mode: DoorMode, reason: string) {
    const chosen = this.d.doors.all().filter((d) => (doorIds ? doorIds.includes(d.id) : true));
    if (!chosen.length) throw new UserError(404, doorIds ? 'That door isn’t at this office.' : 'There are no doors at this office.');
    this.d.db.transaction(() => {
      for (const door of chosen.filter((d) => d.mode !== mode)) {
        const at = new Date().toISOString();
        const simulated = door.controllerKey ? (this.d.devices.get(door.controllerKey)?.simulated ?? false) : false;
        const id = this.d.events.add('door.changed', { doorId: door.id, state: STATE[mode], by, reason, simulated }, at, randomUUID());
        this.d.doors.setMode(door.id, id, mode, reason, by.name, at);
        this.d.logs.write('WARNING', 'Doors', `${door.name} ${WORDS[mode]}: ${reason}`, by);
      }
    });
    this.d.onChange();
    return this.update();
  }

  // Keeping the controllers' lists right

  listFor(key: string): List {
    const doors = this.d.doors.all().filter((d) => d.controllerKey === key);
    const here = new Set(doors.map((d) => d.id));
    const cards = Map.groupBy(this.d.cards.all().filter((c) => c.state === 'ACTIVE' && c.employeeId), (c) => c.employeeId!);
    const entries: AccessEntry[] = [];
    for (const g of this.d.records.all('grant')) {
      if (!here.has(g.doorId) || this.d.records.get('employee', g.employeeId)?.status !== 'ACTIVE') continue;
      for (const c of cards.get(g.employeeId) ?? []) {
        const ends = [g.validUntil, c.validUntil].filter((v): v is string => v !== null).sort()[0] ?? null;
        entries.push({ uid: c.uid, doorId: g.doorId, windows: g.windows, validFrom: g.validFrom, validUntil: ends });
      }
    }
    entries.sort((a, b) => `${a.uid}${a.doorId}`.localeCompare(`${b.uid}${b.doorId}`));
    return { timeZone: officeRules(this.d.records).timeZone, doors: doors.map((d) => ({ id: d.id, number: d.controllerDoor, needs: d.needs, mode: d.mode })), entries };
  }

  report = (key: string): ListReport | null => JSON.parse(this.d.settings.get(`list:${key}`) ?? 'null') as ListReport | null;

  /** Called when a controller comes and goes. One that was away may have been reset, so it is given its list again. */
  devicesChanged() {
    const controllers = this.controllers();
    for (const key of [...this.holds.keys()]) if (!controllers.some((c) => c.key === key && c.state !== 'OFFLINE')) this.holds.delete(key);
    if (controllers.some((c) => c.state === 'READY' && !this.holds.has(c.key))) void this.update();
  }

  private controllers = () => this.d.devices.all().filter((c) => c.capabilities.includes('door.list'));

  /** Gives every controller its current list. One run at a time, and never misses a change made during one. */
  async update(force = false): Promise<{ ok: boolean; detail: string | null }> {
    if (force) this.holds.clear();
    if (this.running) {
      this.again = true;
      return { ok: true, detail: 'The doors are being updated now.' };
    }
    this.running = true;
    let failed: string[] = [];
    try {
      do {
        this.again = false;
        failed = [];
        for (const c of this.controllers()) if (!(await this.give(c))) failed.push(c.name);
      } while (this.again && !this.stopped);
    } finally {
      this.running = false;
    }
    clearTimeout(this.timer);
    if (failed.length && !this.stopped) this.timer = setTimeout(() => void this.update(), RETRY_MS);
    if (!this.stopped) this.d.onChange();
    return failed.length ? { ok: false, detail: `${failed.join(', ')} couldn’t be updated. It will be tried again.` } : { ok: true, detail: 'Every door controller has the latest list.' };
  }

  private async give(c: DeviceInfo): Promise<boolean> {
    // Read together, so the number says exactly which changes the list includes.
    const [list, upTo] = this.d.db.transaction(() => [this.listFor(c.key), this.d.appliedSeq()] as const);
    const hash = sha256(JSON.stringify(list));
    if (this.holds.get(c.key) !== hash) {
      const error = await this.send(c, list);
      if (this.stopped) return false;
      if (error) {
        this.save(c, { ok: false, detail: error, entries: list.entries.length, upTo, hash });
        return false;
      }
      this.holds.set(c.key, hash);
    }
    this.save(c, { ok: true, detail: null, entries: list.entries.length, upTo, hash });
    return true;
  }

  private async send(c: DeviceInfo, list: List): Promise<string | null> {
    if (c.state === 'OFFLINE') return 'The door controller isn’t connected.';
    // Always higher than any list this controller has had, even if this server was set up again from nothing.
    const version = Math.max(Number(this.d.settings.get('listVersion') ?? 0) + 1, Date.now());
    this.d.settings.set('listVersion', String(version));
    try {
      const r = await this.d.bridge().command('controller.load', c.key, { version, ...list });
      return r.ok ? null : (r.detail ?? 'The door controller refused the list.');
    } catch (e) {
      return (e as Error).message;
    }
  }

  /** The cloud is only told when something is different from the last time. */
  private save(c: DeviceInfo, now: Omit<ListReport, 'at'>) {
    const last = this.report(c.key);
    if (last && last.ok === now.ok && last.upTo === now.upTo && last.hash === now.hash && last.detail === now.detail) return;
    const at = new Date().toISOString();
    this.d.db.transaction(() => {
      this.d.settings.set(`list:${c.key}`, JSON.stringify({ ...now, at }));
      this.d.events.add('controller.updated', { deviceKey: c.key, entries: now.entries, upTo: now.upTo, ok: now.ok, detail: now.detail }, at);
      if (!now.ok && last?.ok !== false) this.d.logs.write('WARNING', 'Doors', `${this.d.records.device(c.key)?.name ?? c.name} couldn’t be given the latest access list: ${now.detail}`);
    });
  }
}
