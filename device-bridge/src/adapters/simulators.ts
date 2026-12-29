import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type AccessEntry, assuranceOf, type CardTechnology, type Capability, decideAccess, type DeviceInfo, type DeviceKind, type DoorRules } from '@kore/contracts';
import { type Adapter, type AdapterHost, type Command, type Device, failed, ok } from '../core/adapter';
import { CardError, identify, PretendNtag, readUid, readUrl, writeUrl } from './ntag215';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Shared by every pretend device. Each can be unplugged or broken on request, like a real one. */
abstract class Simulated implements Device {
  info: DeviceInfo;

  constructor(
    protected readonly host: AdapterHost,
    key: string,
    name: string,
    kind: DeviceKind,
    capabilities: Capability[],
  ) {
    this.info = { key: `sim:${key}`, name, kind, adapter: 'Simulator', simulated: true, capabilities: [...capabilities, 'status.report', 'simulate'], state: 'READY', detail: null };
  }

  protected set(state: DeviceInfo['state'], detail: string | null) {
    this.info = { ...this.info, state, detail };
    this.host.changed();
  }

  async run(c: Command) {
    if (c.name === 'simulate.state') {
      this.set(c.args.state, c.args.state === 'READY' ? null : c.args.state === 'OFFLINE' ? 'Unplugged by someone testing.' : 'Broken by someone testing.');
      return ok();
    }
    if (this.info.state === 'OFFLINE') return failed('The device isn’t connected.');
    if (this.info.state === 'ERROR') return failed('The device reported a fault.');
    if (c.name === 'device.test') return ok('The simulated device answered. No real hardware was used.');
    return this.act(c);
  }

  protected abstract act(c: Command): ReturnType<Device['run']>;
}

/** Card contents last as long as the program runs, like cards in a drawer. */
const drawer = new Map<string, PretendNtag>();
const cardOf = (uid: string) => drawer.get(uid) ?? drawer.set(uid, new PretendNtag(uid)).get(uid)!;

class SimulatedReader extends Simulated {
  private card: PretendNtag | null = null;

  constructor(host: AdapterHost, key: string, name: string) {
    super(host, key, name, 'READER', ['card.detect', 'card.uid', 'card.read', 'card.write']);
  }

  protected async act(c: Command) {
    switch (c.name) {
      case 'simulate.card': {
        // Anything that isn't an NTAG215 goes through the same checks a real unknown card would.
        const secure = c.args.technology !== 'NTAG215' ? c.args.technology : null;
        const card = c.args.technology === 'NTAG215' ? cardOf(c.args.uid) : new PretendNtag(c.args.uid, 0x12);
        this.card = card;
        const uid = await readUid(card.transmit);
        const found = secure ? { technology: secure, detail: null } : await identify(card.transmit, uid);
        this.host.emit(this.info.key, 'card.presented', { uid, ...found, secretChecked: false });
        return ok();
      }
      case 'card.read':
      case 'card.write':
        if (!this.card) return failed('Place a card on the reader first.');
        try {
          if (c.name === 'card.read') return ok(null, { uid: this.card.uid, url: await readUrl(this.card.transmit) });
          await writeUrl(this.card.transmit, c.args.url);
          return ok('Written and checked.');
        } catch (e) {
          if (e instanceof CardError) return failed(e.message);
          throw e;
        }
      default:
        return failed('This reader can’t do that.');
    }
  }
}

/** Saves each "printed" side as a picture, so the result can be looked at. */
class SimulatedPrinter extends Simulated {
  constructor(host: AdapterHost) {
    super(host, 'printer', 'Card printer', 'PRINTER', ['print.color', 'print.duplex']);
  }

  protected async act(c: Command) {
    if (c.name !== 'printer.print') return failed('This printer can’t do that.');
    this.set('BUSY', null);
    const dir = path.join(this.host.dataDir, 'printed');
    mkdirSync(dir, { recursive: true });
    await wait(1_200);
    // Unplugged while it was working.
    if ((this.info.state as string) !== 'BUSY') return failed('The printer stopped before the card was finished.');
    for (const s of c.args.sides) writeFileSync(path.join(dir, `${c.args.jobId}-${s.side.toLowerCase()}.png`), Buffer.from(s.png, 'base64'));
    this.set('READY', null);
    return ok('Saved as a picture. Nothing was printed on a real card.');
  }
}

interface Stored {
  /** Goes up with every list, so an older one is never taken in its place. */
  version: number;
  timeZone: string;
  doors: DoorRules[];
  entries: AccessEntry[];
}

/**
 * Stands in for a door controller. Like a real one, it keeps its own access list and decides by itself,
 * whether or not the office server or the internet is there.
 */
class SimulatedController extends Simulated {
  private stored: Stored = { version: 0, timeZone: 'Africa/Lagos', doors: [], entries: [] };
  private readonly file: string;

  constructor(host: AdapterHost) {
    super(host, 'controller', 'Door controller', 'CONTROLLER', ['door.list', 'door.release', 'door.mode']);
    this.file = path.join(host.dataDir, 'simulated-controller.json');
    if (existsSync(this.file)) this.stored = { ...this.stored, ...(JSON.parse(readFileSync(this.file, 'utf8')) as Stored) };
  }

  private tap(uid: string, technology: CardTechnology | null, doorId: string) {
    const door = this.stored.doors.find((d) => d.id === doorId);
    if (!door) return failed('This controller has no such door.');
    // The simulated secure card is taken to have passed its secret check. A real one would have to.
    const assurance = technology ? assuranceOf(technology, technology !== 'NTAG215') : 'BASIC';
    const d = decideAccess(uid, assurance, door, this.stored.entries, new Date(), this.stored.timeZone);
    this.host.emit(this.info.key, 'door.decided', { doorId, uid, granted: d.granted, reason: d.reason });
    if (d.granted) void this.open(doorId, 3);
    return ok(d.granted ? 'The door opened.' : 'The door stayed shut.');
  }

  private async open(doorId: string, seconds: number) {
    this.host.emit(this.info.key, 'door.changed', { doorId, state: 'OPENED' });
    await wait(seconds * 1000);
    this.host.emit(this.info.key, 'door.changed', { doorId, state: 'CLOSED' });
  }

  protected async act(c: Command) {
    switch (c.name) {
      case 'controller.load': {
        // Never go back to an older list, which might still let in someone who has been removed.
        if (c.args.version < this.stored.version) return failed('The controller already has a newer list.');
        this.stored = c.args;
        writeFileSync(`${this.file}.tmp`, JSON.stringify(this.stored));
        renameSync(`${this.file}.tmp`, this.file);
        return ok(null, { entries: this.stored.entries.length, version: this.stored.version });
      }
      case 'controller.release':
        if (!this.stored.doors.some((d) => d.id === c.args.doorId)) return failed('This controller has no such door.');
        void this.open(c.args.doorId, c.args.seconds);
        return ok('The door was released.');
      case 'simulate.card':
        return c.args.doorId ? this.tap(c.args.uid, c.args.technology, c.args.doorId) : failed('Choose a door.');
      case 'simulate.door':
        this.host.emit(this.info.key, 'door.changed', c.args);
        return ok();
      default:
        return failed('This controller can’t do that.');
    }
  }
}

export class SimulatorAdapter implements Adapter {
  readonly name = 'simulators';
  async start(host: AdapterHost) {
    host.add(new SimulatedReader(host, 'entrance', 'Entrance reader'));
    host.add(new SimulatedReader(host, 'canteen', 'Canteen reader'));
    host.add(new SimulatedReader(host, 'desk', 'Desk reader'));
    host.add(new SimulatedPrinter(host));
    host.add(new SimulatedController(host));
  }
  async stop() {}
}
