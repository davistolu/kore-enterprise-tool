import { type OfficeCommand, type OfficeHealth, type RecordKind, type OfficeAnswer, type OfficeAsk, OFFICE_ASKS } from '@kore/contracts';
import { BridgeHost } from './bridge/bridge-host';
import { pairWithCloud } from './cloud/pairing';
import { SyncEngine } from './cloud/sync-engine';
import { type Config, VERSION } from './config';
import { dailyBackup, openDatabase } from './db/database';
import { Secrets } from './db/secrets';
import { Attendance, Cards, Devices, Doors, Events, Logs, Records, Settings } from './db/stores';
import { UserError } from './errors';
import { Live } from './http/live';
import { CardDesk, type Person } from './office/card-desk';
import { DoorDesk } from './office/door-desk';
import { Machine } from './office/health';
import { PrintDesk } from './office/print-desk';
import { SignIn } from './office/sign-in';

const KEEP_DAYS = 120;
const HOUR = 3_600_000;
/** Changes that can alter who a door lets in. */
const DOOR_KINDS: RecordKind[] = ['card', 'grant', 'door', 'employee', 'office'];

/** Puts the parts together. Everything the web API or a test needs hangs off this. */
export class OfficeServer {
  readonly startedAt = new Date().toISOString();
  readonly live = new Live();
  private readonly machine = new Machine();
  private readonly timers: NodeJS.Timeout[] = [];
  readonly recovered: string | null;
  readonly db;
  readonly settings;
  readonly secrets;
  readonly records;
  readonly events;
  readonly cards;
  readonly attendance;
  readonly devices;
  readonly logs;
  readonly signIn;
  readonly desk;
  readonly doors;
  readonly doorDesk;
  readonly printing;
  readonly sync;
  readonly bridge;

  constructor(readonly config: Config) {
    const opened = openDatabase(config.dataDir);
    this.db = opened.db;
    this.recovered = opened.recovered;
    this.settings = new Settings(this.db);
    this.secrets = new Secrets(config.dataDir);
    this.records = new Records(this.db);
    this.events = new Events(this.db);
    this.cards = new Cards(this.db, this.records);
    this.attendance = new Attendance(this.db);
    this.doors = new Doors(this.db, this.records);
    this.devices = new Devices(this.db);
    this.logs = new Logs(this.db, this.events);
    const { db, settings, secrets, records, events, cards, attendance, doors, devices, logs } = this;

    this.desk = new CardDesk({
      reader: (key) => devices.get(key) ?? undefined, pretend: (key, uid) => this.bridge.command('simulate.card', key, { uid, technology: 'NTAG215' }),
      db, records, cards, attendance, events, logs,
      onTap: (t) => {
        this.live.send('tap', t);
        if (t.kind === 'recorded') this.live.changed('attendance');
      },
      onRead: (r) => this.live.send('card-on-reader', r, 'local.cards'),
    });
    this.doorDesk = new DoorDesk({ db, settings, records, cards, doors, devices, events, logs, bridge: () => this.bridge, appliedSeq: () => this.sync.appliedSeq, onChange: () => this.live.changed('door') });
    this.printing = new PrintDesk({ db, records, devices, events, logs, dataDir: config.dataDir, bridge: () => this.bridge, cloud: () => this.sync.session, onChange: () => this.live.changed('print') });
    this.bridge = new BridgeHost({
      db, settings, secrets, devices, events, logs, pairingFile: config.pairingFile, port: config.bridgePort,
      onEvent: (e, device) => {
        if (e.kind === 'card.presented') this.desk.presented(e, device);
        if (e.kind === 'door.decided') this.doorDesk.decided(e, device);
        if (e.kind === 'door.changed') this.doorDesk.changed(e, device);
      },
      onDevices: () => {
        this.live.changed('devices');
        this.doorDesk.devicesChanged();
        this.printing.look();
      },
    });
    this.sync = new SyncEngine({
      db, settings, secrets, records, events, cards, doors, logs, cloudUrl: config.cloudUrl,
      health: () => this.health(), command: (c) => this.command(c), asked: (type, body) => this.asked(type, body),
      onChanges: (kinds) => this.changed(kinds as Set<RecordKind>), onStatus: () => {
        this.live.changed('sync');
        // A job that arrived may still need its pictures.
        if (this.sync.status.state === 'CONNECTED') this.printing.look();
      },
    });
    this.signIn = new SignIn({ db, records, secrets, logs, cloud: () => this.sync.session, paired: () => this.sync.paired });
  }

  async start() {
    if (this.recovered) this.logs.write('ERROR', 'Database', this.recovered);
    this.watchClock();
    this.printing.start();
    await this.bridge.start();
    this.sync.start();
    this.look();
    this.timers.push(setInterval(() => this.look(), HOUR));
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.doorDesk.stop();
    this.printing.stop();
    this.live.close();
    this.sync.stop();
    this.bridge.stop();
    this.db.close();
  }

  private changed(kinds: Set<RecordKind>) {
    for (const k of kinds) this.live.changed(k);
    if (kinds.has('printJob')) this.printing.received();
    if (DOOR_KINDS.some((k) => kinds.has(k))) void this.doorDesk.update();
  }

  async pair(code: string) {
    if (this.sync.paired && this.sync.status.state !== 'REFUSED') throw new UserError(409, 'This server is already connected to Korè Enterprise.');
    const answer = await pairWithCloud({ db: this.db, settings: this.settings, secrets: this.secrets, cloudUrl: this.config.cloudUrl }, code);
    this.logs.write('INFO', 'Set-up', `This server was connected to Korè Enterprise as ${answer.name}.`);
    this.sync.stop();
    this.sync.start();
    return answer;
  }

  async health(): Promise<OfficeHealth> {
    const w = this.events.waiting();
    return {
      version: VERSION, bridgeVersion: this.bridge.version, bridgeOnline: this.bridge.online, startedAt: this.startedAt, ...(await this.machine.read(this.config.dataDir)),
      waiting: w.count, oldestWaitingAt: w.oldestAt, problems: w.refused, appliedSeq: this.sync.appliedSeq,
      devices: this.devices.all().map((d) => ({ key: d.key, name: this.records.device(d.key)?.name ?? d.name, kind: d.kind, state: d.state, simulated: d.simulated })),
    };
  }

  /** Someone at the cloud's screens using a reader here. They wait for the answer, so nothing is kept for later. */
  private async asked(type: OfficeAsk, raw: unknown): Promise<OfficeAnswer> {
    try {
      if (type === 'card.scan') return { ok: true, read: await this.desk.startScan(OFFICE_ASKS[type].parse(raw).deviceKey) };
      if (type === 'card.scan-stop') {
        this.desk.stopScan(OFFICE_ASKS[type].parse(raw).deviceKey);
        return { ok: true };
      }
      const { by, ...give } = OFFICE_ASKS[type].parse(raw);
      return { ok: true, cardId: this.giveCard(by, give) };
    } catch (e) {
      if (e instanceof UserError) return { ok: false, code: e.code, detail: e.message };
      this.logs.write('ERROR', 'Cards', `A request from Korè Enterprise failed: ${(e as Error).message}`);
      return { ok: false, code: 'failed', detail: 'The office server couldn’t do that. Try again.' };
    }
  }

  giveCard(by: Person, o: { employeeId: string; readId: string; replace: boolean }) {
    const { id } = this.desk.register(by, o);
    this.live.changed('card');
    void this.doorDesk.update();
    return id;
  }

  /** The whole list of what the cloud may ask for. */
  private async command(c: OfficeCommand): Promise<{ ok: boolean; detail: string | null }> {
    try {
      switch (c.name) {
        case 'sync.restart':
          await this.sync.restart();
          return { ok: true, detail: 'Everything was sent again.' };
        case 'devices.refresh': {
          if (!this.bridge.online) return { ok: false, detail: 'The Device Bridge isn’t running.' };
          this.bridge.reconnect();
          return { ok: true, detail: 'Looking for devices.' };
        }
        case 'bridge.reconnect':
          this.bridge.reconnect();
          return { ok: true, detail: null };
        case 'keys.rotate':
          await this.sync.changeKey();
          return { ok: true, detail: 'The new key is used from the next connection.' };
        case 'controllers.update':
          if (!this.devices.all().some((d) => d.kind === 'CONTROLLER')) return { ok: false, detail: 'There are no door controllers at this office.' };
          return await this.doorDesk.update(true);
      }
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  }

  /** Attendance is only as good as the clock, so a clock set back is written down where people will see it. */
  private watchClock() {
    const last = this.settings.get('clockSeen');
    if (last && Date.parse(last) > Date.now() + 2 * 60_000) this.logs.write('WARNING', 'Clock', 'This computer’s clock is behind the last time it was seen. Check the date and time.');
  }

  private watchCertificate() {
    const until = this.config.tls?.expires;
    const days = until ? Math.floor((Date.parse(until) - Date.now()) / (24 * HOUR)) : Infinity;
    if (days > 45 || this.settings.get('certificateWarned') === new Date().toISOString().slice(0, 10)) return;
    this.settings.set('certificateWarned', new Date().toISOString().slice(0, 10));
    this.logs.write('WARNING', 'Security', `The security certificate ${days < 0 ? 'ran out' : 'runs out'} on ${until}. Run the installer again on this computer and choose Repair to renew it.`);
  }

  private look() {
    this.watchCertificate();
    this.settings.set('clockSeen', new Date().toISOString());
    const before = new Date(Date.now() - KEEP_DAYS * 24 * HOUR).toISOString();
    this.events.tidy(before);
    this.logs.tidy(before);
    this.db.run('DELETE FROM bridge_inbox WHERE at < ?', before);
    this.printing.tidy(before);
    try {
      if (dailyBackup(this.db, this.config.dataDir, new Date())) this.settings.set('lastBackupAt', new Date().toISOString());
    } catch (e) {
      this.logs.write('ERROR', 'Backup', `Today’s backup couldn’t be made: ${(e as Error).message}`);
    }
  }
}
