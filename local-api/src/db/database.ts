import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { MIGRATIONS } from './schema';

type Row = Record<string, unknown>;

/** Everything the rest of the server needs from a database. Stores use only this, so another engine can take SQLite's place. */
export interface Database {
  all<T = Row>(sql: string, ...values: SQLInputValue[]): T[];
  get<T = Row>(sql: string, ...values: SQLInputValue[]): T | undefined;
  run(sql: string, ...values: SQLInputValue[]): number;
  /** All or nothing. Calls inside each other join the outer one. */
  transaction<T>(work: () => T): T;
  /** Runs once the current transaction is safely saved, or at once when there is none. Dropped if it fails. */
  afterCommit(work: () => void): void;
}

export class SqliteDatabase implements Database {
  private readonly statements = new Map<string, StatementSync>();
  private depth = 0;
  private waiting: (() => void)[] = [];

  constructor(private readonly db: DatabaseSync) {}

  private prepare(sql: string) {
    let s = this.statements.get(sql);
    if (!s) this.statements.set(sql, (s = this.db.prepare(sql)));
    return s;
  }
  all = <T>(sql: string, ...v: SQLInputValue[]) => this.prepare(sql).all(...v) as T[];
  get = <T>(sql: string, ...v: SQLInputValue[]) => this.prepare(sql).get(...v) as T | undefined;
  run = (sql: string, ...v: SQLInputValue[]) => Number(this.prepare(sql).run(...v).changes);

  transaction<T>(work: () => T): T {
    if (this.depth) return work();
    this.db.exec('BEGIN IMMEDIATE');
    this.depth++;
    let out: T;
    try {
      out = work();
      this.db.exec('COMMIT');
    } catch (e) {
      this.waiting = [];
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth--;
    }
    const after = this.waiting;
    this.waiting = [];
    for (const fn of after) fn();
    return out;
  }

  afterCommit(work: () => void) {
    if (this.depth) this.waiting.push(work);
    else work();
  }

  /** A complete copy, safe to take while the server is working. */
  backup(to: string) {
    rmSync(to, { force: true });
    this.db.prepare('VACUUM INTO ?').run(to);
  }

  close = () => this.db.close();
}

function open(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    // FULL waits for the disk on every save, so a power cut can't lose a tap that was accepted.
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return db;
  } catch (e) {
    // Windows won't let a damaged file be set aside while it is still open.
    db.close();
    throw e;
  }
}

function migrate(db: DatabaseSync) {
  const at = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  if (at > MIGRATIONS.length) throw new Error('This data was made by a newer version of the office server. Install that version again.');
  for (let i = at; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}; COMMIT`);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

const healthy = (db: DatabaseSync) => (db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check === 'ok';
const backupsIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => /^office-[\dT-]+\.db$/.test(f)).sort().reverse() : []);

export interface Opened {
  db: SqliteDatabase;
  /** Set when the file was damaged. Says in plain words what was done. */
  recovered: string | null;
}

/** Opens the office database. A damaged file is set aside, never deleted, and the newest good backup takes its place. */
export function openDatabase(dataDir: string): Opened {
  mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'office.db');
  try {
    const db = open(file);
    try {
      if (healthy(db)) {
        migrate(db);
        return { db: new SqliteDatabase(db), recovered: null };
      }
    } catch (e) {
      db.close();
      throw e;
    }
    db.close();
  } catch (e) {
    // Only damage leads to recovery. Anything else, such as a full disk, should stop the server and be seen.
    if (!/malformed|not a database|corrupt/i.test((e as Error).message)) throw e;
  }

  const damaged = path.join(dataDir, `damaged-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  renameSync(file, damaged);
  for (const end of ['-wal', '-shm']) if (existsSync(file + end)) renameSync(file + end, damaged + end);

  const backups = path.join(dataDir, 'backups');
  let from: string | null = null;
  for (const name of backupsIn(backups)) {
    try {
      copyFileSync(path.join(backups, name), file);
      const test = open(file);
      const ok = healthy(test);
      test.close();
      if (ok) {
        from = name;
        break;
      }
    } catch {
      // This backup is damaged too. Try the one before it.
    }
    for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
  }
  const db = open(file);
  migrate(db);
  const saved = salvage(new SqliteDatabase(db), damaged);
  return { db: new SqliteDatabase(db), recovered: `The database was damaged. ${from ? `The backup ${from} was put in its place` : 'There was no good backup, so a new one was started'}, and ${saved} later events were rescued from the damaged file, which was kept as ${path.basename(damaged)}.` };
}

/** Reads whatever events can still be read from a damaged file. Those the cloud already has are recognised there by ID. */
function salvage(db: SqliteDatabase, damaged: string): number {
  let saved = 0;
  try {
    const old = new DatabaseSync(damaged, { readOnly: true });
    try {
      for (const e of old.prepare('SELECT id, kind, at, data FROM events ORDER BY n').iterate() as Iterable<{ id: string; kind: string; at: string; data: string }>) {
        db.transaction(() => {
          if (!db.run('INSERT OR IGNORE INTO events (id, kind, at, data) VALUES (?, ?, ?, ?)', e.id, e.kind, e.at, e.data)) return;
          db.run('INSERT INTO outbox (event_id, next_at) VALUES (?, ?)', e.id, e.at);
          if (e.kind === 'attendance.recorded') {
            const d = JSON.parse(e.data) as { employeeId: string; punch: string; workDay: string; method: string; device: string | null; by: { name: string } | null; note: string | null; simulated: boolean };
            db.run('INSERT INTO attendance (id, employee_id, punch, at, work_day, method, device, by_name, note, simulated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', e.id, d.employeeId, d.punch, e.at, d.workDay, d.method, d.device, d.by?.name ?? null, d.note, Number(d.simulated));
          }
          saved++;
        });
      }
    } finally {
      old.close();
    }
  } catch {
    // The rest can't be read. What was rescued so far is kept.
  }
  return saved;
}

/** Makes today's backup if there isn't one, and keeps the newest `keep`. */
export function dailyBackup(db: SqliteDatabase, dataDir: string, now: Date, keep = 14): string | null {
  const dir = path.join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const name = `office-${now.toISOString().slice(0, 10)}.db`;
  if (existsSync(path.join(dir, name))) return null;
  // Written under another name first, so a power cut can't leave half a backup that looks whole.
  const part = path.join(dir, 'unfinished.tmp');
  db.backup(part);
  renameSync(part, path.join(dir, name));
  for (const old of backupsIn(dir).slice(keep)) rmSync(path.join(dir, old), { force: true });
  return name;
}
