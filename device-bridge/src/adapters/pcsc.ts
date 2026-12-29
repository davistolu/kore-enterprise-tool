import { createHash } from 'node:crypto';
import type { DeviceInfo } from '@kore/contracts';
import { type Adapter, type AdapterHost, type Command, type Device, failed, ok } from '../core/adapter';
import { CardError, identify, readUid, readUrl, type Transmit, writeUrl } from './ntag215';
import { type CardService, openCardService } from './winscard';

const LOOK_EVERY_MS = 250;
const FIND_EVERY_MS = 3_000;

/** Contact slots and secure modules also show up as readers, but no staff card ever reaches them. */
const notContactless = (name: string) => /\bSAM\b|contact(?!less)/i.test(name);

/** One reader plugged into this computer. */
class PcscReader implements Device {
  info: DeviceInfo;
  present = false;
  /** Stops a reading from starting while a card is being written to. */
  private work: Promise<unknown> = Promise.resolve();

  constructor(
    readonly reader: string,
    private readonly service: CardService,
    private readonly host: AdapterHost,
  ) {
    this.info = {
      key: `pcsc:${createHash('sha256').update(reader).digest('hex').slice(0, 16)}`, name: reader, kind: 'READER', adapter: 'PC/SC card reader', simulated: false,
      capabilities: ['card.detect', 'card.uid', 'card.read', 'card.write', 'status.report'], state: 'READY', detail: null,
    };
  }

  set(state: DeviceInfo['state'], detail: string | null) {
    if (this.info.state === state && this.info.detail === detail) return;
    this.info = { ...this.info, state, detail };
    this.host.changed();
  }

  private withCard<T>(use: (t: Transmit) => Promise<T>): Promise<T> {
    const next = this.work.then(async () => {
      const card = await this.service.connect(this.reader);
      try {
        return await use(card.transmit);
      } finally {
        await card.close();
      }
    });
    this.work = next.catch(() => undefined);
    return next;
  }

  async arrived() {
    try {
      const found = await this.withCard(async (t) => {
        const uid = await readUid(t);
        return { uid, ...(await identify(t, uid)) };
      });
      // A card number alone proves nothing, so it never counts as a checked secret.
      this.host.emit(this.info.key, 'card.presented', { ...found, secretChecked: false });
    } catch {
      this.host.emit(this.info.key, 'card.unreadable', { detail: 'The card was moved too quickly. Hold it still for a second.' });
    }
  }

  async run(c: Command) {
    if (this.info.state === 'OFFLINE') return failed('The reader isn’t plugged in.');
    if (c.name === 'device.test') return ok('The reader is connected and answering.');
    if (c.name !== 'card.read' && c.name !== 'card.write') return failed('This reader can’t do that.');
    if (!this.present) return failed('Place a card on the reader first.');
    try {
      if (c.name === 'card.write') {
        await this.withCard((t) => writeUrl(t, c.args.url));
        return ok('Written and checked.');
      }
      return ok(null, await this.withCard(async (t) => ({ uid: await readUid(t), url: await readUrl(t) })));
    } catch (e) {
      return failed(e instanceof CardError ? e.message : 'The card was moved away too soon.');
    }
  }
}

/**
 * USB card readers that follow the PC/SC standard, through the card service built into Windows.
 * NOT YET TESTED WITH A REAL READER. The card commands are tested against a pretend NTAG215.
 */
export class PcscAdapter implements Adapter {
  readonly name = 'pcsc';
  private readonly readers = new Map<string, PcscReader>();
  private service: CardService | null = null;
  private timer?: NodeJS.Timeout;
  private lastFind = 0;
  private stopped = false;
  private said = '';

  async start(host: AdapterHost) {
    const look = () => {
      if (this.stopped) return;
      try {
        this.look(host);
        this.said = '';
      } catch (e) {
        // The card service restarts when readers come and go. Drop it and open it again on the next look.
        this.service?.close();
        this.service = null;
        for (const r of this.readers.values()) r.set('OFFLINE', 'It isn’t plugged in, or the card service in Windows isn’t running.');
        const message = (e as Error).message;
        if (message !== this.said) host.log(message);
        this.said = message;
      }
      this.timer = setTimeout(look, this.service && this.readers.size ? LOOK_EVERY_MS : FIND_EVERY_MS);
    };
    look();
  }

  private look(host: AdapterHost) {
    this.service ??= openCardService();
    const service = this.service;
    if (Date.now() - this.lastFind >= FIND_EVERY_MS) {
      this.lastFind = Date.now();
      const names = service.readers().filter((n) => !notContactless(n));
      for (const n of names) {
        const known = this.readers.get(n);
        if (known) {
          known.set('READY', null);
          continue;
        }
        const r = new PcscReader(n, service, host);
        this.readers.set(n, r);
        host.add(r);
      }
      for (const [n, r] of this.readers) if (!names.includes(n)) {
        r.present = false;
        r.set('OFFLINE', 'It isn’t plugged in.');
        // A fresh one is made when it returns, holding the service that is open then.
        this.readers.delete(n);
      }
    }
    for (const [name, r] of this.readers) {
      const present = service.cardPresent(name);
      if (present && !r.present) void r.arrived();
      r.present = present;
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.service?.close();
  }
}
