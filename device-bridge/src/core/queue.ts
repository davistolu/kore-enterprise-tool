import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BridgeEvent } from '@kore/contracts';

const MAX_WAITING = 200_000;

/** Keeps every event on disk until the office server confirms it. */
export class EventQueue {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dataDir, 'bridge.db'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; CREATE TABLE IF NOT EXISTS queue (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, event TEXT NOT NULL) STRICT;');
  }

  add(e: BridgeEvent) {
    this.db.prepare('INSERT INTO queue (id, event) VALUES (?, ?)').run(e.id, JSON.stringify(e));
  }
  next = (limit: number) => (this.db.prepare('SELECT event FROM queue ORDER BY n LIMIT ?').all(limit) as { event: string }[]).map((r) => JSON.parse(r.event) as BridgeEvent);
  remove(ids: string[]) {
    const s = this.db.prepare('DELETE FROM queue WHERE id = ?');
    for (const id of ids) s.run(id);
  }
  get size() {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM queue').get() as { n: number }).n;
  }
  get full() {
    return this.size >= MAX_WAITING;
  }
  close = () => this.db.close();
}
