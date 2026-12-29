import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PRINT_PIECE_BYTES, type RecordData } from '@kore/contracts';
import type { LinkSession } from '@kore/link';
import type { BridgeHost } from '../bridge/bridge-host';
import type { Database } from '../db/database';
import type { Devices, Events, Logs, Records } from '../db/stores';
import { UserError } from '../errors';
import type { Person } from './card-desk';

type State = 'WAITING' | 'PRINTING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
type Sides = RecordData<'printJob'>['sides'];
export interface PrintRow { id: string; deviceKey: string; title: string; copies: number; sides: Sides; state: State; detail: string | null; at: string; finishedAt: string | null }

const PRINT_MS = 3 * 60_000;
const RETRY_MS = 60_000;

/**
 * Prints the cards the cloud has asked for. A job is copied here first, pictures and all, so it still prints
 * if the internet then goes down. A job is never tried twice by itself: that could waste a card.
 */
export class PrintDesk {
  private readonly dir: string;
  private readonly busy = new Set<string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private stopped = false;

  constructor(
    private readonly d: { db: Database; records: Records; devices: Devices; events: Events; logs: Logs; dataDir: string; bridge: () => BridgeHost; cloud: () => LinkSession | null | undefined; onChange: () => void },
  ) {
    this.dir = path.join(d.dataDir, 'print');
  }

  start() {
    mkdirSync(this.dir, { recursive: true });
    // Switched off in the middle: nobody knows whether the card came out, so a person has to look.
    for (const j of this.rows("state = 'PRINTING'")) this.finish(j, 'FAILED', 'This server was switched off while the card was printing. Check the printer before trying again.');
    const live = new Set(this.rows("state = 'WAITING'").map((j) => j.id));
    for (const f of readdirSync(this.dir)) if (!live.has(f.slice(0, 36))) rmSync(path.join(this.dir, f), { force: true });
    this.received();
  }
  stop() {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
  }

  private rows = (where: string, ...args: string[]): PrintRow[] =>
    this.d.db.all<Omit<PrintRow, 'sides' | 'deviceKey' | 'finishedAt'> & { sides: string; device_key: string; finished_at: string | null }>(`SELECT * FROM print_jobs WHERE ${where}`, ...args).map(({ device_key, finished_at, ...j }) => ({ ...j, deviceKey: device_key, finishedAt: finished_at, sides: JSON.parse(j.sides) as Sides }));
  private get = (id: string) => this.rows('id = ?', id)[0] as PrintRow | undefined;
  list = () => this.rows('1 = 1 ORDER BY at DESC LIMIT 100').map(({ sides: _, ...j }) => j);
  tidy = (before: string) => void this.d.db.run("DELETE FROM print_jobs WHERE state NOT IN ('WAITING', 'PRINTING') AND at < ?", before);

  /** The cloud's list changed: take in new jobs, and drop waiting ones it no longer wants. */
  received() {
    const wanted = new Map(this.d.records.all('printJob').map((j) => [j.id, j]));
    for (const j of wanted.values()) this.d.db.run("INSERT OR IGNORE INTO print_jobs (id, device_key, title, copies, sides, state, at) VALUES (?, ?, ?, ?, ?, 'WAITING', ?)", j.id, j.deviceKey, j.title, j.copies, JSON.stringify(j.sides), new Date().toISOString());
    for (const j of this.rows("state = 'WAITING'")) if (!wanted.has(j.id)) this.finish(j, 'CANCELLED', 'Cancelled in Korè Enterprise', false);
    this.d.onChange();
    this.look();
  }

  cancel(by: Person, id: string) {
    const j = this.get(id);
    if (!j) throw new UserError(404, 'That print job isn’t here.');
    if (j.state !== 'WAITING') throw new UserError(409, j.state === 'PRINTING' ? 'It’s already printing, so it can’t be stopped.' : 'This one is already finished.');
    this.finish(j, 'CANCELLED', `Cancelled at the office by ${by.name}`);
    this.d.logs.write('INFO', 'Printing', `${j.title} was cancelled.`, by);
  }

  /** Starts whatever can start. Each printer does one card at a time, and one stuck printer doesn't hold up another. */
  look() {
    if (this.stopped) return;
    for (const key of new Set(this.rows("state = 'WAITING'").map((j) => j.deviceKey))) if (!this.busy.has(key)) void this.work(key);
  }

  private async work(key: string) {
    this.busy.add(key);
    clearTimeout(this.timers.get(key));
    try {
      for (;;) {
        // Checked first: once stopped, the database is closed.
        if (this.stopped) return;
        const j = this.rows("state = 'WAITING' AND device_key = ? ORDER BY at LIMIT 1", key)[0];
        if (!j) return;
        const holdUp = await this.ready(j);
        if (this.stopped) return;
        if (holdUp) {
          if (this.get(j.id)?.state === 'WAITING' && j.detail !== holdUp) this.d.db.run('UPDATE print_jobs SET detail = ? WHERE id = ?', holdUp, j.id);
          this.d.onChange();
          this.timers.set(key, setTimeout(() => this.look(), RETRY_MS));
          return;
        }
        // Someone may have cancelled it while its pictures were on their way.
        if (this.get(j.id)?.state === 'WAITING') await this.print(j);
      }
    } finally {
      this.busy.delete(key);
    }
  }

  private file = (j: PrintRow, side: string) => path.join(this.dir, `${j.id}-${side}.png`);

  /** Says what the job is waiting for, or null when it can go. */
  private async ready(j: PrintRow): Promise<string | null> {
    try {
      for (const s of j.sides) if (!existsSync(this.file(j, s.side))) await this.fetch(j, s);
    } catch (e) {
      return (e as Error).message;
    }
    const printer = this.d.devices.get(j.deviceKey);
    if (!printer || printer.state === 'OFFLINE') return 'Waiting for the printer to be connected.';
    if (printer.state === 'ERROR') return `The printer needs attention${printer.detail ? `: ${printer.detail}` : '.'}`;
    return null;
  }

  private async fetch(j: PrintRow, s: Sides[number]) {
    const cloud = this.d.cloud();
    if (!cloud) throw new Error('Waiting for the internet, to fetch the card’s picture.');
    const pieces: Buffer[] = [];
    for (let got = 0; got < s.size; got += PRINT_PIECE_BYTES) {
      const { data } = await cloud.ask<{ data: string | null }>('print.file', { jobId: j.id, side: s.side, offset: got }).catch(() => {
        throw new Error('The card’s picture couldn’t be fetched yet. It will be tried again.');
      });
      if (!data) throw new Error('Korè Enterprise no longer has the card’s picture.');
      pieces.push(Buffer.from(data, 'base64'));
    }
    const whole = Buffer.concat(pieces);
    if (createHash('sha256').update(whole).digest('hex') !== s.sha256) throw new Error('The card’s picture arrived damaged. It will be fetched again.');
    writeFileSync(`${this.file(j, s.side)}.part`, whole, { mode: 0o600 });
    renameSync(`${this.file(j, s.side)}.part`, this.file(j, s.side));
  }

  private async print(j: PrintRow) {
    this.d.db.transaction(() => {
      this.d.db.run("UPDATE print_jobs SET state = 'PRINTING', detail = NULL WHERE id = ?", j.id);
      this.report(j, 'PROCESSING', null);
    });
    this.d.onChange();
    try {
      const sides = j.sides.map((s) => ({ side: s.side, png: readFileSync(this.file(j, s.side)).toString('base64') }));
      const r = await this.d.bridge().command('printer.print', j.deviceKey, { jobId: j.id, title: j.title, copies: j.copies, sides }, PRINT_MS);
      if (!this.stopped) this.finish(j, r.ok ? 'COMPLETED' : 'FAILED', r.detail);
    } catch (e) {
      if (!this.stopped) this.finish(j, 'FAILED', `${(e as Error).message} Check the printer before trying again.`);
    }
  }

  private report = (j: PrintRow, status: 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED', detail: string | null) =>
    this.d.events.add('print.changed', { jobId: j.id, status, detail, simulated: this.d.devices.get(j.deviceKey)?.simulated ?? false });

  private finish(j: PrintRow, state: 'COMPLETED' | 'FAILED' | 'CANCELLED', detail: string | null, tell = true) {
    this.d.db.transaction(() => {
      this.d.db.run('UPDATE print_jobs SET state = ?, detail = ?, finished_at = ? WHERE id = ?', state, detail, new Date().toISOString(), j.id);
      if (tell) this.report(j, state, detail);
      if (state === 'FAILED') this.d.logs.write('WARNING', 'Printing', `${j.title} didn’t print: ${detail}`);
    });
    // They show a face and a name, so they don't stay on this computer.
    for (const s of j.sides) rmSync(this.file(j, s.side), { force: true });
    this.d.onChange();
  }
}
