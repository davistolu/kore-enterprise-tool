/** Each step runs once, in order. Never edit a step that has shipped: add another. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  -- The office's copy of what the cloud owns.
  CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, id)) STRICT;
  CREATE INDEX records_card_uid ON records (json_extract(data, '$.uid')) WHERE kind = 'card';
  CREATE INDEX records_card_employee ON records (json_extract(data, '$.employeeId')) WHERE kind = 'card';

  -- Cards given out here that the cloud hasn't confirmed yet, and cards blocked here. A block always wins.
  CREATE TABLE new_cards (id TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE, technology TEXT NOT NULL, employee_id TEXT NOT NULL UNIQUE, at TEXT NOT NULL) STRICT;
  -- Cloud changes numbered at or below settled_seq were made before the cloud knew about the block.
  CREATE TABLE card_blocks (card_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL, settled_seq INTEGER) STRICT;

  -- Everything that happened here. Contents never change.
  CREATE TABLE events (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL) STRICT;
  CREATE INDEX events_kind_at ON events (kind, at);
  -- Events the cloud hasn't confirmed. The row goes once it has.
  CREATE TABLE outbox (event_id TEXT PRIMARY KEY REFERENCES events (id), tries INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL, error TEXT, refused INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TRIGGER events_permanent BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are a permanent record'); END;
  CREATE TRIGGER events_unsent BEFORE DELETE ON events WHEN EXISTS (SELECT 1 FROM outbox WHERE event_id = OLD.id) BEGIN SELECT RAISE(ABORT, 'this event has not been sent yet'); END;

  CREATE TABLE attendance (id TEXT PRIMARY KEY REFERENCES events (id), employee_id TEXT NOT NULL, punch TEXT NOT NULL, at TEXT NOT NULL, work_day TEXT NOT NULL, method TEXT NOT NULL, device TEXT, by_name TEXT, note TEXT, simulated INTEGER NOT NULL) STRICT;
  CREATE INDEX attendance_person ON attendance (employee_id, at);
  CREATE INDEX attendance_day ON attendance (work_day);
  CREATE TRIGGER attendance_permanent BEFORE UPDATE ON attendance BEGIN SELECT RAISE(ABORT, 'attendance is a permanent record'); END;

  -- What the Device Bridge has already handed over, so a repeat is recognised.
  CREATE TABLE bridge_inbox (id TEXT PRIMARY KEY, at TEXT NOT NULL) STRICT;
  CREATE TABLE devices (key TEXT PRIMARY KEY, data TEXT NOT NULL, changed_at TEXT NOT NULL) STRICT;

  -- Lets people sign in while the internet is down.
  CREATE TABLE sign_in_copies (operator_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, secret TEXT NOT NULL, stamp TEXT NOT NULL, saved_at TEXT NOT NULL) STRICT;
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, operator_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL) STRICT;

  CREATE TABLE logs (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL, area TEXT NOT NULL, message TEXT NOT NULL, by_name TEXT) STRICT;
  `,
  `
  -- Doors locked down or opened here. Stands until the cloud, knowing about it, says something newer.
  CREATE TABLE door_modes (door_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, mode TEXT NOT NULL, reason TEXT NOT NULL, by_name TEXT NOT NULL, at TEXT NOT NULL, settled_seq INTEGER) STRICT;
  CREATE INDEX events_door ON events (json_extract(data, '$.doorId'), at) WHERE kind IN ('access.decided', 'door.changed');
  `,
  `
  -- Cards to print. A job stays here once it has arrived, whatever happens to the internet.
  CREATE TABLE print_jobs (id TEXT PRIMARY KEY, device_key TEXT NOT NULL, title TEXT NOT NULL, copies INTEGER NOT NULL, sides TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('WAITING', 'PRINTING', 'COMPLETED', 'FAILED', 'CANCELLED')), detail TEXT, at TEXT NOT NULL, finished_at TEXT) STRICT;
  CREATE INDEX print_jobs_waiting ON print_jobs (state, at);
  `,
];
