import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BRIDGE_COMMANDS, type BridgeEvent, bridgeCommandSchema, type CommandResult } from '@kore/contracts';
import { LinkClient, type LinkSession, newKeyPair } from '@kore/link';
import { z } from 'zod';
import { type Adapter, type AdapterHost, type Command, type Device, failed } from './adapter';
import { EventQueue } from './queue';

export const VERSION = '0.1.0';
const PAIR_CHECK_MS = 2_000;
const COMMAND_LIMIT = 30;

const identitySchema = z.object({ id: z.uuid(), publicKey: z.string(), privateKey: z.string(), port: z.number().int().nullable(), serverPublicKey: z.string().nullable() });
type Identity = z.infer<typeof identitySchema>;
const pairingSchema = z.object({ port: z.number().int(), code: z.string(), publicKey: z.string() });

export interface BridgeOptions {
  dataDir: string;
  /** The file the office server writes when it is ready for a bridge. */
  pairingFile: string;
  adapters: Adapter[];
  log: (message: string) => void;
  /** Shorter waits in tests. */
  minWaitMs?: number;
}

/**
 * Finds devices, passes on what they report and carries out a fixed list of commands. It holds nothing about
 * people: it knows card numbers and devices, and the office server decides what they mean.
 */
export class Bridge {
  readonly queue: EventQueue;
  private readonly devices = new Map<string, Device>();
  private identity: Identity;
  private client: LinkClient | null = null;
  private pairTimer?: NodeJS.Timeout;
  private stopped = false;
  private pairing = false;
  private sending = false;
  private sendAgain = false;
  private reportTimer?: NodeJS.Timeout;
  private retryTimer?: NodeJS.Timeout;
  private readonly lines = new Map<string, Promise<unknown>>();
  private recent: number[] = [];

  constructor(private readonly o: BridgeOptions) {
    mkdirSync(o.dataDir, { recursive: true });
    this.queue = new EventQueue(o.dataDir);
    this.identity = this.loadIdentity();
  }

  private get identityFile() {
    return path.join(this.o.dataDir, 'identity.json');
  }
  private loadIdentity(): Identity {
    if (existsSync(this.identityFile)) return identitySchema.parse(JSON.parse(readFileSync(this.identityFile, 'utf8')));
    const fresh = { id: randomUUID(), ...newKeyPair(), port: null, serverPublicKey: null };
    this.saveIdentity(fresh);
    return fresh;
  }
  private saveIdentity(i: Identity) {
    writeFileSync(`${this.identityFile}.tmp`, JSON.stringify(i), { mode: 0o600 });
    renameSync(`${this.identityFile}.tmp`, this.identityFile);
    this.identity = i;
  }

  get connected() {
    return this.client?.session?.open ?? false;
  }

  async start() {
    const host: AdapterHost = {
      dataDir: this.o.dataDir, log: this.o.log,
      add: (d) => {
        this.devices.set(d.info.key, d);
        this.o.log(`Found ${d.info.name}`);
        this.reportSoon();
      },
      changed: () => this.reportSoon(),
      emit: (deviceKey, kind, data) => {
        // A door can still be finishing its movement while the bridge shuts down.
        if (this.stopped) return;
        if (this.queue.full) return this.o.log('Too many events are waiting for the office server. New ones are being lost.');
        this.queue.add({ id: randomUUID(), at: new Date().toISOString(), deviceKey, kind, data } as BridgeEvent);
        void this.send();
      },
    };
    for (const a of this.o.adapters) {
      try {
        await a.start(host);
      } catch (e) {
        // One faulty kind of device mustn't stop the others.
        this.o.log(`${a.name} could not start: ${(e as Error).message}`);
      }
    }
    await this.pairIfAsked();
    if (this.identity.port && !this.client) this.connect();
    this.pairTimer = setInterval(() => void this.pairIfAsked(), PAIR_CHECK_MS);
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.pairTimer);
    clearTimeout(this.reportTimer);
    clearTimeout(this.retryTimer);
    this.client?.stop();
    for (const a of this.o.adapters) await a.stop();
    this.queue.close();
  }

  /** The office server's file means it wants a bridge. A working connection is left alone. */
  private async pairIfAsked() {
    if (this.pairing || this.stopped || this.connected || !existsSync(this.o.pairingFile)) return;
    this.pairing = true;
    try {
      const p = pairingSchema.parse(JSON.parse(readFileSync(this.o.pairingFile, 'utf8')));
      const res = await fetch(`http://127.0.0.1:${p.port}/pair`, { method: 'POST', body: JSON.stringify({ id: this.identity.id, code: p.code, publicKey: this.identity.publicKey }), signal: AbortSignal.timeout(5_000) });
      // The file and the program answering must agree, or something else is on that port.
      const answer = res.ok ? ((await res.json()) as { publicKey?: string }) : null;
      if (answer?.publicKey !== p.publicKey) return;
      this.saveIdentity({ ...this.identity, port: p.port, serverPublicKey: p.publicKey });
      this.o.log('Connected to this computer’s office server');
      this.connect();
    } catch {
      // The server may still be starting. Tried again shortly.
    } finally {
      this.pairing = false;
    }
  }

  private connect() {
    if (this.stopped) return;
    // Two connections with one identity would keep pushing each other out.
    this.client?.stop();
    this.client = new LinkClient({
      url: `ws://127.0.0.1:${this.identity.port}/bridge`, minWaitMs: this.o.minWaitMs, maxWaitMs: 15_000,
      identity: () => ({ service: 'kore-office', id: this.identity.id, privateKey: this.identity.privateKey, serverPublicKey: this.identity.serverPublicKey! }),
      onOpen: (s) => this.opened(s),
      onStatus: (status, detail) => {
        if (status === 'REFUSED') this.o.log(`The office server refused this bridge: ${detail}`);
      },
    });
    this.client.start();
  }

  private async opened(s: LinkSession) {
    const seen = new Map<string, Promise<CommandResult>>();
    s.listen({
      ask: async (type, body) => {
        if (type !== 'command') throw new Error('Unknown request.');
        const id = (body as { id?: string } | null)?.id ?? '';
        if (!seen.has(id)) seen.set(id, this.command(body));
        return seen.get(id);
      },
    });
    // Devices go first: the server only accepts events from devices it has been told about.
    await this.report();
    void this.send();
  }

  /** Commands for one device run one after another. Different devices don't wait for each other. */
  private async command(raw: unknown): Promise<CommandResult> {
    const c = bridgeCommandSchema.safeParse(raw);
    if (!c.success) return failed('The Device Bridge doesn’t know that request. It may need an update.');
    const now = Date.now();
    this.recent = this.recent.filter((t) => t > now - 10_000);
    if (this.recent.push(now) > COMMAND_LIMIT) return failed('Too many requests at once. Wait a moment.');
    if (Date.parse(c.data.expiresAt) < now) return failed('The request arrived too late.');
    const device = this.devices.get(c.data.deviceKey);
    if (!device) return failed('That device isn’t connected.');
    const rule = BRIDGE_COMMANDS[c.data.name];
    if (!device.info.capabilities.includes(rule.needs)) return failed(`${device.info.name} can’t do that.`);
    const args = rule.args.safeParse(c.data.args);
    if (!args.success) return failed('The request had the wrong details.');
    // Pulling a pretend plug has to work in the middle of a job, just as it would for real.
    const before = c.data.name === 'simulate.state' ? undefined : this.lines.get(device.info.key);
    const run = (before ?? Promise.resolve()).then(async () => {
      if (Date.parse(c.data.expiresAt) < Date.now()) return failed('The device was busy for too long.');
      try {
        return await device.run({ name: c.data.name, args: args.data } as Command);
      } catch (e) {
        this.o.log(`${device.info.name}: ${(e as Error).message}`);
        return failed('The device had a problem. Check it and try again.');
      }
    });
    if (c.data.name !== 'simulate.state') this.lines.set(device.info.key, run);
    return run;
  }

  /** Several changes close together make one report. */
  private reportSoon() {
    clearTimeout(this.reportTimer);
    if (!this.stopped) this.reportTimer = setTimeout(() => void this.report().catch(() => undefined), 50);
  }
  private async report() {
    await this.client?.session?.ask('devices.report', { version: VERSION, devices: [...this.devices.values()].map((d) => d.info) });
  }

  private async send() {
    if (this.sending) return void (this.sendAgain = true);
    this.sending = true;
    try {
      do {
        this.sendAgain = false;
        for (let s = this.client?.session, list = this.queue.next(50); s && list.length; s = this.client?.session, list = this.queue.next(50)) {
          const { saved } = await s.ask<{ saved: string[] }>('events.push', { events: list });
          this.queue.remove(saved);
          if (saved.length < list.length) {
            clearTimeout(this.retryTimer);
            this.retryTimer = setTimeout(() => void this.send(), 3_000);
            break;
          }
        }
      } while (this.sendAgain);
    } catch {
      // The connection dropped. Everything is still queued and goes when it returns.
    } finally {
      this.sending = false;
    }
  }
}
