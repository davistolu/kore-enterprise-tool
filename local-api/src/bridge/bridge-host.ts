import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { type BridgeCommandArgs, type BridgeCommandName, BRIDGE_COMMANDS, BRIDGE_EVENTS, type BridgeEvent, bridgeEventSchema, type CommandResult, commandResultSchema, type DeviceInfo, deviceSchema } from '@kore/contracts';
import { acceptLink, isPublicKey, type LinkSession, newKeyPair } from '@kore/link';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import type { Database } from '../db/database';
import { type Secrets, sha256 } from '../db/secrets';
import type { Devices, Events, Logs, Settings } from '../db/stores';
import { UserError } from '../errors';

const SERVICE = 'kore-office';
const report = z.object({ version: z.string().max(40), devices: z.array(deviceSchema).max(200) });
const push = z.object({ events: z.array(bridgeEventSchema).min(1).max(100) });

export interface BridgeHostDeps {
  db: Database;
  settings: Settings;
  secrets: Secrets;
  devices: Devices;
  events: Events;
  logs: Logs;
  pairingFile: string;
  port: number;
  /** Runs inside the transaction that records the event as received. */
  onEvent: (e: BridgeEvent, device: DeviceInfo) => void;
  onDevices: () => void;
}

/**
 * The end of the line the Device Bridge connects to. It listens on this computer only, so nothing on the
 * office network can reach it. Both sides prove who they are each time they connect.
 */
export class BridgeHost {
  private server?: Server;
  private session: LinkSession | null = null;
  private offlineTimer?: NodeJS.Timeout;
  version: string | null = null;
  readonly publicKey: string;
  private readonly privateKey: string;

  constructor(private readonly d: BridgeHostDeps) {
    if (!d.settings.get('bridgeHostKey')) {
      const k = newKeyPair();
      d.db.transaction(() => {
        d.settings.set('bridgeHostKey', d.secrets.lock(k.privateKey, 'bridge-host-key'));
        d.settings.set('bridgeHostPublicKey', k.publicKey);
      });
    }
    this.privateKey = d.secrets.unlock(d.settings.get('bridgeHostKey')!, 'bridge-host-key');
    this.publicKey = d.settings.get('bridgeHostPublicKey')!;
  }

  get online() {
    return this.session?.open ?? false;
  }
  get paired() {
    return this.d.settings.get('bridgeKey') !== null;
  }
  private get pairingFile() {
    return this.d.pairingFile;
  }

  async start() {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
    this.server = createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/pair') return void res.writeHead(404).end();
      let body = '';
      req.on('data', (c: Buffer) => {
        body += c.toString();
        if (body.length > 4_000) req.destroy();
      });
      req.on('end', () => {
        const ok = this.pair(body);
        res.writeHead(ok ? 200 : 403, { 'Content-Type': 'application/json' }).end(ok ? JSON.stringify({ publicKey: this.publicKey }) : '{}');
      });
    });
    this.server.on('upgrade', (req, socket, head) => {
      if (req.url !== '/bridge') return void socket.destroy();
      wss.handleUpgrade(req, socket, head, (ws) => {
        acceptLink(ws, { service: SERVICE, keysOf: (id) => Promise.resolve(id === this.d.settings.get('bridgeId') ? [this.d.settings.get('bridgeKey')!] : null), privateKey: this.privateKey })
          .then(({ session }) => this.connected(session))
          .catch(() => this.d.logs.write('WARNING', 'Device Bridge', 'A program on this computer tried to connect as the Device Bridge and was refused.'));
      });
    });
    await new Promise<void>((ok, fail) => this.server!.once('error', fail).listen(this.d.port, '127.0.0.1', ok));
    const address = this.server.address();
    if (!this.paired) this.newPairing(typeof address === 'object' && address ? address.port : this.d.port);
    // Nothing is known about devices until the bridge reports in.
    this.offlineTimer = setTimeout(() => this.markOffline(), 5_000);
  }

  stop() {
    clearTimeout(this.offlineTimer);
    const s = this.session;
    this.session = null;
    s?.close(1001, 'stopping');
    this.server?.close();
    this.server?.closeAllConnections();
  }

  get listeningPort() {
    const a = this.server?.address();
    return typeof a === 'object' && a ? a.port : this.d.port;
  }

  /**
   * Lets one bridge join. The code goes in a file inside this server's own data folder, which only
   * administrators and these services can read, so nobody has to copy it by hand.
   */
  newPairing(port = this.listeningPort) {
    const code = randomBytes(24).toString('base64url');
    this.d.settings.set('bridgePairing', sha256(code));
    mkdirSync(path.dirname(this.pairingFile), { recursive: true });
    writeFileSync(this.pairingFile, JSON.stringify({ port, code, publicKey: this.publicKey }), { mode: 0o600 });
  }

  private pair(raw: string): boolean {
    const p = z.object({ id: z.uuid(), code: z.string(), publicKey: z.string() }).safeParse(this.json(raw));
    const wanted = this.d.settings.get('bridgePairing');
    if (!p.success || !wanted || sha256(p.data.code) !== wanted || !isPublicKey(p.data.publicKey)) return false;
    this.d.db.transaction(() => {
      this.d.settings.set('bridgeId', p.data.id);
      this.d.settings.set('bridgeKey', p.data.publicKey);
      this.d.settings.remove('bridgePairing');
    });
    rmSync(this.pairingFile, { force: true });
    this.session?.close(4401, 'replaced');
    this.d.logs.write('INFO', 'Device Bridge', 'The Device Bridge was connected to this server.');
    return true;
  }

  private json(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private connected(session: LinkSession) {
    this.session?.close(4000, 'replaced by a newer connection');
    this.session = session;
    clearTimeout(this.offlineTimer);
    session.onClose(() => {
      if (this.session !== session) return;
      this.session = null;
      // A quick restart shouldn't fill the history with devices going away and coming back.
      this.offlineTimer = setTimeout(() => this.markOffline(), 5_000);
      this.d.onDevices();
    });
    session.listen({
      ask: async (type, body) => {
        if (type === 'devices.report') return this.reported(report.parse(body));
        if (type === 'events.push') return this.received(push.parse(body).events);
        throw new Error('Unknown request.');
      },
    });
  }

  private reported(r: z.infer<typeof report>) {
    this.version = r.version;
    this.d.db.transaction(() => {
      const seen = new Set(r.devices.map((d) => d.key));
      for (const d of r.devices) this.saveState(d);
      for (const old of this.d.devices.all()) if (!seen.has(old.key)) this.saveState({ ...old, state: 'OFFLINE', detail: 'The Device Bridge can’t find it.' });
    });
    this.d.onDevices();
    return {};
  }

  private markOffline() {
    if (this.online) return;
    this.d.db.transaction(() => {
      for (const d of this.d.devices.all()) if (d.state !== 'OFFLINE') this.saveState({ ...d, state: 'OFFLINE', detail: 'The Device Bridge isn’t running.' });
    });
    this.d.onDevices();
  }

  private saveState({ key, name, kind, adapter, capabilities, simulated, state, detail }: DeviceInfo) {
    const now: DeviceInfo = { key, name, kind, adapter, capabilities, simulated, state, detail };
    const before = this.d.devices.get(key);
    // Being busy for a moment isn't worth a line in the history.
    const steady = (s: string) => (s === 'BUSY' ? 'READY' : s);
    const same = before && steady(before.state) === steady(state) && before.name === name && before.detail === detail && before.capabilities.join() === capabilities.join();
    if (!same || before.state !== state) this.d.devices.put(now);
    if (!same) this.d.events.add('device.changed', { deviceKey: key, name, kind, adapter, capabilities, state: steady(state), detail, simulated });
  }

  /** Each event is handled once. One that fails is left with the bridge, which keeps it and sends it again. */
  private received(list: BridgeEvent[]) {
    const saved: string[] = [];
    for (const e of list) {
      try {
        this.d.db.transaction(() => {
          if (!this.d.db.run('INSERT OR IGNORE INTO bridge_inbox (id, at) VALUES (?, ?)', e.id, e.at)) return;
          const device = this.d.devices.get(e.deviceKey);
          const checked = BRIDGE_EVENTS[e.kind].safeParse(e.data);
          if (!device || !checked.success) return this.d.logs.write('ERROR', 'Device Bridge', `An unreadable ${e.kind} event from ${e.deviceKey} was set aside.`);
          this.d.onEvent({ ...e, data: checked.data }, device);
        });
        saved.push(e.id);
      } catch (err) {
        this.d.logs.write('ERROR', 'Device Bridge', `An event will be tried again: ${(err as Error).message}`);
      }
    }
    return { saved };
  }

  /** Asks a device to do one thing from the fixed list, and only if it says it can. */
  async command<K extends BridgeCommandName>(name: K, deviceKey: string, args: BridgeCommandArgs<K>, timeoutMs = 20_000): Promise<CommandResult> {
    const device = this.d.devices.get(deviceKey);
    if (!device) throw new UserError(404, 'That device isn’t connected here.');
    if (!device.capabilities.includes(BRIDGE_COMMANDS[name].needs)) throw new UserError(409, `${device.name} can’t do that.`);
    if (!this.session) throw new UserError(503, 'The Device Bridge isn’t running on the office computer.');
    const checked = BRIDGE_COMMANDS[name].args.parse(args);
    try {
      return commandResultSchema.parse(await this.session.ask('command', { id: randomUUID(), name, deviceKey, args: checked, expiresAt: new Date(Date.now() + timeoutMs).toISOString() }, timeoutMs));
    } catch (e) {
      if (e instanceof z.ZodError) throw e;
      throw new UserError(504, `${device.name} didn’t answer.`);
    }
  }

  reconnect() {
    this.session?.close(1000, 'reconnect asked for');
  }
}
