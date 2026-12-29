import { randomUUID } from 'node:crypto';
import type { AttendanceRules, CardTechnology, DeviceInfo, EventData, EventKind, OfficeEvent, PunchRecord, RecordData, RecordKind } from '@kore/contracts';
import type { Database } from './database';

type Parsed<K extends RecordKind> = RecordData<K> & { id: string };

export class Settings {
  constructor(private readonly db: Database) {}
  get = (key: string) => this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? null;
  set = (key: string, value: string) => void this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  remove = (key: string) => void this.db.run('DELETE FROM settings WHERE key = ?', key);
}

/** The office's copy of what the cloud owns. Only the sync engine writes here. */
export class Records {
  constructor(private readonly db: Database) {}

  private parse = <K extends RecordKind>(r: { id: string; data: string }) => ({ id: r.id, ...(JSON.parse(r.data) as RecordData<K>) }) as Parsed<K>;

  get<K extends RecordKind>(kind: K, id: string): Parsed<K> | null {
    const r = this.db.get<{ id: string; data: string }>('SELECT id, data FROM records WHERE kind = ? AND id = ?', kind, id);
    return r ? this.parse<K>(r) : null;
  }
  all<K extends RecordKind>(kind: K): Parsed<K>[] {
    return this.db.all<{ id: string; data: string }>('SELECT id, data FROM records WHERE kind = ?', kind).map((r) => this.parse<K>(r));
  }
  put = (kind: string, id: string, seq: number, data: unknown) => void this.db.run('INSERT INTO records (kind, id, seq, data) VALUES (?, ?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET seq = excluded.seq, data = excluded.data', kind, id, seq, JSON.stringify(data));
  remove = (kind: string, id: string) => void this.db.run('DELETE FROM records WHERE kind = ? AND id = ?', kind, id);
  keys = () => this.db.all<{ kind: string; id: string }>('SELECT kind, id FROM records');

  /** This office's own details. Null until the first sync. */
  office = () => this.all('office')[0] ?? null;
  device = (key: string) => this.all('device').find((d) => d.key === key) ?? null;
  cardsWhere = (field: 'uid' | 'employeeId', value: string) => this.db.all<{ id: string; data: string }>(`SELECT id, data FROM records WHERE kind = 'card' AND json_extract(data, '$.${field}') = ?`, value).map((r) => this.parse<'card'>(r));
}

/** Events are saved in the same transaction as whatever they describe, so neither can exist without the other. */
export class Events {
  constructor(private readonly db: Database) {}
  onNew: () => void = () => undefined;

  add<K extends EventKind>(kind: K, data: EventData<K>, at = new Date().toISOString(), id: string = randomUUID()): string {
    this.db.transaction(() => {
      this.db.run('INSERT INTO events (id, kind, at, data) VALUES (?, ?, ?, ?)', id, kind, at, JSON.stringify(data));
      this.db.run('INSERT INTO outbox (event_id, next_at) VALUES (?, ?)', id, new Date().toISOString());
      this.db.afterCommit(() => this.onNew());
    });
    return id;
  }

  /** The oldest events due to be sent. */
  due(limit: number, now = new Date()): OfficeEvent[] {
    return this.db.all<{ id: string; kind: string; at: string; data: string }>('SELECT e.id, e.kind, e.at, e.data FROM outbox o JOIN events e ON e.id = o.event_id WHERE o.refused = 0 AND o.next_at <= ? ORDER BY e.n LIMIT ?', now.toISOString(), limit).map((e) => ({ ...e, data: JSON.parse(e.data) as unknown }));
  }
  sent = (id: string) => void this.db.run('DELETE FROM outbox WHERE event_id = ?', id);
  refuse = (id: string, reason: string) => void this.db.run('UPDATE outbox SET refused = 1, error = ? WHERE event_id = ?', reason, id);
  /** Waits longer after each try, up to ten minutes, so one bad event can't hold up the rest. */
  retryLater(id: string, error: string) {
    const tries = (this.db.get<{ tries: number }>('SELECT tries FROM outbox WHERE event_id = ?', id)?.tries ?? 0) + 1;
    this.db.run('UPDATE outbox SET tries = ?, error = ?, next_at = ? WHERE event_id = ?', tries, error, new Date(Date.now() + Math.min(600_000, 2_000 * 2 ** tries)).toISOString(), id);
  }
  /** Everything from the last 90 days, sent before or not. The cloud keeps one copy of each, so repeats do no harm.
   *  Old requests to open or lock a door are left out: repeating one could open a door that has been locked since. */
  sendAllNow() {
    const now = new Date();
    this.db.run('UPDATE outbox SET next_at = ?, refused = 0', now.toISOString());
    this.db.run("INSERT INTO outbox (event_id, next_at) SELECT id, ? FROM events WHERE at >= ? AND kind <> 'door.changed' ON CONFLICT DO NOTHING", now.toISOString(), new Date(now.getTime() - 90 * 86_400_000).toISOString());
  }

  waiting() {
    const r = this.db.get<{ waiting: number; oldest: string | null; refused: number }>('SELECT COUNT(*) FILTER (WHERE refused = 0) AS waiting, MIN(e.at) FILTER (WHERE refused = 0) AS oldest, COUNT(*) FILTER (WHERE refused = 1) AS refused FROM outbox o JOIN events e ON e.id = o.event_id')!;
    return { count: r.waiting, oldestAt: r.oldest, refused: r.refused };
  }
  listWaiting = (limit: number) => this.db.all<{ id: string; kind: string; at: string; tries: number; error: string | null; refused: number }>('SELECT e.id, e.kind, e.at, o.tries, o.error, o.refused FROM outbox o JOIN events e ON e.id = o.event_id ORDER BY e.n LIMIT ?', limit);

  recent = <K extends EventKind>(kind: K, limit: number) => this.db.all<{ id: string; at: string; data: string }>('SELECT id, at, data FROM events WHERE kind = ? ORDER BY at DESC LIMIT ?', kind, limit).map((e) => ({ id: e.id, at: e.at, ...(JSON.parse(e.data) as EventData<K>) }));

  /** The cloud keeps everything, so the office only needs recent history. Unsent events are never removed. */
  tidy(before: string) {
    return this.db.transaction(() => {
      this.db.run('DELETE FROM attendance WHERE at < ? AND id NOT IN (SELECT event_id FROM outbox)', before);
      return this.db.run('DELETE FROM events WHERE at < ? AND id NOT IN (SELECT event_id FROM outbox)', before);
    });
  }
}

export interface LocalCard {
  id: string;
  uid: string;
  technology: CardTechnology;
  employeeId: string | null;
  validUntil: string | null;
  state: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' | 'BLOCKED_HERE';
  /** False while the cloud hasn't confirmed what was done here. */
  confirmed: boolean;
  reason: string | null;
}

/** Cards as this office must treat them now: the cloud's copy, plus what was done here since. */
export class Cards {
  constructor(
    private readonly db: Database,
    private readonly records: Records,
  ) {}

  private block = (id: string) => this.db.get<{ reason: string }>('SELECT reason FROM card_blocks WHERE card_id = ?', id);

  private fromRecord = (c: Parsed<'card'>): LocalCard => {
    const b = this.block(c.id);
    return { id: c.id, uid: c.uid, technology: c.technology, employeeId: c.employeeId, validUntil: c.validUntil, state: b ? 'BLOCKED_HERE' : c.status, confirmed: !b, reason: b?.reason ?? null };
  };
  private fromNew = (c: { id: string; uid: string; technology: string; employee_id: string }): LocalCard => {
    const b = this.block(c.id);
    return { id: c.id, uid: c.uid, technology: c.technology as CardTechnology, employeeId: c.employee_id, validUntil: null, state: b ? 'BLOCKED_HERE' : 'ACTIVE', confirmed: false, reason: b?.reason ?? null };
  };
  private newCards = (where = '1 = 1', ...v: string[]) => this.db.all<{ id: string; uid: string; technology: string; employee_id: string }>(`SELECT * FROM new_cards WHERE ${where}`, ...v).map(this.fromNew);

  /** One that works comes first, because a replaced card can still be on file. */
  private best = (list: LocalCard[]) => list.find((c) => c.state === 'ACTIVE') ?? list[0] ?? null;
  byUid = (uid: string) => this.best([...this.newCards('uid = ?', uid), ...this.records.cardsWhere('uid', uid).map(this.fromRecord)]);
  ofEmployee = (id: string) => this.best([...this.newCards('employee_id = ?', id), ...this.records.cardsWhere('employeeId', id).map(this.fromRecord)]);
  byId = (id: string) => this.newCards('id = ?', id)[0] ?? (this.records.get('card', id) ? this.fromRecord(this.records.get('card', id)!) : null);
  all = () => [...this.newCards(), ...this.records.all('card').map(this.fromRecord)];

  addNew = (id: string, uid: string, technology: CardTechnology, employeeId: string, at: string) => void this.db.run('INSERT INTO new_cards (id, uid, technology, employee_id, at) VALUES (?, ?, ?, ?, ?)', id, uid, technology, employeeId, at);
  dropNew = (id: string) => void this.db.run('DELETE FROM new_cards WHERE id = ?', id);
  addBlock = (id: string, eventId: string, reason: string, at: string) => void this.db.run('INSERT OR IGNORE INTO card_blocks (card_id, event_id, reason, at) VALUES (?, ?, ?, ?)', id, eventId, reason, at);
  /** The cloud has the block. Anything it sends numbered above `latest` was decided knowing about it. */
  blockReceived = (eventId: string, latest: number) => void this.db.run('UPDATE card_blocks SET settled_seq = ? WHERE event_id = ?', latest, eventId);

  /** Called for each card change from the cloud. An older "active" never lifts a block made here. */
  cloudChanged(id: string, seq: number, status: string | null) {
    this.dropNew(id);
    if (status !== 'ACTIVE') this.db.run('DELETE FROM card_blocks WHERE card_id = ?', id);
    else this.db.run('DELETE FROM card_blocks WHERE card_id = ? AND settled_seq IS NOT NULL AND settled_seq < ?', id, seq);
  }
}

export type DoorMode = RecordData<'door'>['mode'];
export interface LocalDoor {
  id: string;
  name: string;
  location: string | null;
  needs: 'BASIC' | 'STRONG';
  mode: DoorMode;
  modeReason: string | null;
  /** False while the cloud hasn't confirmed what was done here. */
  confirmed: boolean;
  controllerKey: string | null;
  controllerDoor: number;
}
export interface DoorEventRow { id: string; at: string; kind: 'access.decided' | 'door.changed'; data: EventData<'access.decided'> | EventData<'door.changed'> }

/** Doors as this office must treat them now: the cloud's copy, plus any emergency started here since. */
export class Doors {
  constructor(
    private readonly db: Database,
    private readonly records: Records,
  ) {}

  private apply = (d: Parsed<'door'>): LocalDoor => {
    const here = this.db.get<{ mode: DoorMode; reason: string; settled_seq: number | null }>('SELECT mode, reason, settled_seq FROM door_modes WHERE door_id = ?', d.id);
    return { id: d.id, name: d.name, location: d.location, needs: d.needs, mode: here?.mode ?? d.mode, modeReason: here ? here.reason : d.modeReason, confirmed: !here || here.settled_seq !== null, controllerKey: d.controllerKey, controllerDoor: d.controllerDoor };
  };
  all = () => this.records.all('door').map(this.apply).sort((a, b) => a.name.localeCompare(b.name));
  get(id: string): LocalDoor | null {
    const d = this.records.get('door', id);
    return d && this.apply(d);
  }

  setMode = (id: string, eventId: string, mode: DoorMode, reason: string, by: string, at: string) => void this.db.run('INSERT OR REPLACE INTO door_modes (door_id, event_id, mode, reason, by_name, at, settled_seq) VALUES (?, ?, ?, ?, ?, ?, NULL)', id, eventId, mode, reason, by, at);
  /** The cloud has it. Anything it sends numbered above `latest` was decided knowing about it. */
  modeReceived = (eventId: string, latest: number) => void this.db.run('UPDATE door_modes SET settled_seq = ? WHERE event_id = ?', latest, eventId);
  cloudChanged(id: string, seq: number, gone: boolean) {
    if (gone) this.db.run('DELETE FROM door_modes WHERE door_id = ?', id);
    else this.db.run('DELETE FROM door_modes WHERE door_id = ? AND settled_seq IS NOT NULL AND settled_seq < ?', id, seq);
  }

  events = (limit: number, doorId: string | null = null): DoorEventRow[] =>
    this.db.all<{ id: string; at: string; kind: DoorEventRow['kind']; data: string }>("SELECT id, at, kind, data FROM events WHERE kind IN ('access.decided', 'door.changed') AND (? IS NULL OR json_extract(data, '$.doorId') = ?) ORDER BY at DESC, n DESC LIMIT ?", doorId, doorId, limit).map((e) => ({ ...e, data: JSON.parse(e.data) as DoorEventRow['data'] }));
  /** Open, closed or forced, as the door last reported. */
  lastState(id: string) {
    const r = this.db.get<{ at: string; state: string }>("SELECT at, json_extract(data, '$.state') AS state FROM events WHERE kind = 'door.changed' AND json_extract(data, '$.doorId') = ? AND json_extract(data, '$.state') IN ('OPENED', 'CLOSED', 'FORCED', 'HELD_OPEN') ORDER BY at DESC, n DESC LIMIT 1", id);
    return r ? { state: r.state, at: r.at } : null;
  }
}

export interface AttendanceRow {
  id: string;
  employeeId: string;
  punch: PunchRecord['punch'];
  at: string;
  workDay: string;
  method: string;
  device: string | null;
  by: string | null;
  note: string | null;
  simulated: boolean;
}
interface RawAttendance { id: string; employee_id: string; punch: PunchRecord['punch']; at: string; work_day: string; method: string; device: string | null; by_name: string | null; note: string | null; simulated: number }

export class Attendance {
  constructor(private readonly db: Database) {}
  private row = (r: RawAttendance): AttendanceRow => ({ id: r.id, employeeId: r.employee_id, punch: r.punch, at: r.at, workDay: r.work_day, method: r.method, device: r.device, by: r.by_name, note: r.note, simulated: Boolean(r.simulated) });

  add = (r: AttendanceRow) => void this.db.run('INSERT INTO attendance (id, employee_id, punch, at, work_day, method, device, by_name, note, simulated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', r.id, r.employeeId, r.punch, r.at, r.workDay, r.method, r.device, r.by, r.note, Number(r.simulated));
  lastOf(employeeId: string): PunchRecord | null {
    const r = this.db.get<RawAttendance>('SELECT * FROM attendance WHERE employee_id = ? ORDER BY at DESC, rowid DESC LIMIT 1', employeeId);
    return r ? { punch: r.punch, at: new Date(r.at), workDay: r.work_day } : null;
  }
  day = (workDay: string) => this.db.all<RawAttendance>('SELECT * FROM attendance WHERE work_day = ? ORDER BY at', workDay).map(this.row);
  recent = (limit: number) => this.db.all<RawAttendance>('SELECT * FROM attendance ORDER BY at DESC, rowid DESC LIMIT ?', limit).map(this.row);
}

export class Devices {
  constructor(private readonly db: Database) {}
  all = () => this.db.all<{ data: string; changed_at: string }>('SELECT data, changed_at FROM devices ORDER BY key').map((r) => ({ ...(JSON.parse(r.data) as DeviceInfo), changedAt: r.changed_at }));
  get = (key: string) => this.all().find((d) => d.key === key) ?? null;
  put = (d: DeviceInfo) => void this.db.run('INSERT INTO devices (key, data, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data, changed_at = excluded.changed_at', d.key, JSON.stringify(d), new Date().toISOString());
}

export type LogLevel = 'INFO' | 'WARNING' | 'ERROR';

export class Logs {
  constructor(
    private readonly db: Database,
    private readonly events: Events,
  ) {}
  /** Kept here and sent to the cloud. Never include passwords, keys or card contents. */
  write(level: LogLevel, area: string, message: string, by: { id: string; name: string } | null = null) {
    const text = message.slice(0, 500);
    this.db.transaction(() => {
      this.db.run('INSERT INTO logs (at, level, area, message, by_name) VALUES (?, ?, ?, ?, ?)', new Date().toISOString(), level, area, text, by?.name ?? null);
      this.events.add('log.written', { level, area, message: text, by });
    });
  }
  list = (o: { before?: number; level?: string; limit: number }) => this.db.all<{ n: number; at: string; level: LogLevel; area: string; message: string; by_name: string | null }>('SELECT * FROM logs WHERE n < ? AND (? IS NULL OR level = ?) ORDER BY n DESC LIMIT ?', o.before ?? Number.MAX_SAFE_INTEGER, o.level ?? null, o.level ?? null, o.limit);
  tidy = (before: string) => void this.db.run('DELETE FROM logs WHERE at < ?', before);
}

export const officeRules = (records: Records): AttendanceRules & { timeZone: string; holidays: string[] } => {
  const o = records.office();
  return { repeatTapSeconds: o?.repeatTapSeconds ?? 60, forgottenAfterHours: o?.forgottenAfterHours ?? 16, timeZone: o?.timeZone ?? 'Africa/Lagos', holidays: o?.holidays ?? [] };
};
