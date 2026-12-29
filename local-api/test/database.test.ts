import { mkdtempSync, readdirSync, rmSync, writeFileSync, openSync, writeSync, closeSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dailyBackup, openDatabase } from '../src/db/database';
import { Secrets } from '../src/db/secrets';
import { Events, Settings } from '../src/db/stores';

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), 'kore-db-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const log = (message: string) => ({ level: 'INFO' as const, area: 'Test', message, by: null });

it('puts the backup back when the file is damaged, and keeps the damaged one', () => {
  let { db } = openDatabase(dir);
  new Settings(db).set('serverId', 'abc');
  new Events(db).add('log.written', log('before the backup'));
  expect(dailyBackup(db, dir, new Date())).not.toBeNull();
  expect(dailyBackup(db, dir, new Date())).toBeNull();
  db.close();
  writeFileSync(path.join(dir, 'office.db'), Buffer.from('this is not a database at all '.repeat(500)));
  const again = openDatabase(dir);
  db = again.db;
  expect(again.recovered).toContain('backup office-');
  expect(new Settings(db).get('serverId')).toBe('abc');
  expect(new Events(db).waiting().count).toBe(1);
  expect(readdirSync(dir).some((f) => f.startsWith('damaged-'))).toBe(true);
  db.close();
});

it('rescues events recorded after the last backup when they can still be read', () => {
  const first = openDatabase(dir);
  const events = new Events(first.db);
  events.add('log.written', log('one'));
  dailyBackup(first.db, dir, new Date());
  const later = events.add('log.written', log('after the backup'));
  // Something large at the end of the file, for the damage to land on.
  for (let i = 0; i < 400; i++) new Settings(first.db).set(`filler${i}`, 'x'.repeat(900));
  first.db.close();
  const file = path.join(dir, 'office.db');
  const f = openSync(file, 'r+');
  writeSync(f, Buffer.alloc(8192, 0xff), 0, 8192, statSync(file).size - 8192 * 6);
  closeSync(f);
  const { db, recovered } = openDatabase(dir);
  expect(recovered).toContain('1 later events were rescued');
  expect(new Events(db).due(10).map((e) => e.id)).toContain(later);
  db.close();
});

it('undoes everything when a step fails, and never deletes an unsent event', () => {
  const { db } = openDatabase(dir);
  const events = new Events(db);
  let told = 0;
  events.onNew = () => told++;
  expect(() =>
    db.transaction(() => {
      events.add('log.written', log('lost'));
      throw new Error('power cut');
    }),
  ).toThrow('power cut');
  expect(events.waiting().count).toBe(0);
  expect(told).toBe(0);
  const id = events.add('log.written', log('kept'));
  expect(told).toBe(1);
  expect(events.tidy('2999-01-01')).toBe(0);
  events.sent(id);
  expect(events.tidy('2999-01-01')).toBe(1);
  db.close();
});

it('locks secrets so a copy of the database gives nothing away', () => {
  const s = new Secrets(dir);
  const locked = s.lock('private', 'a');
  expect(locked).not.toContain('private');
  expect(s.unlock(locked, 'a')).toBe('private');
  expect(() => s.unlock(locked, 'b')).toThrow();
});
