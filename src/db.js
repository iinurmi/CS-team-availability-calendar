// SQLite storage using Node's built-in driver (no native dependencies).
// The whole app state lives in ONE file (DATA_DIR/calendar.db): to move servers, copy that file.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  // v1
  `
  CREATE TABLE team (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL DEFAULT 'Our team',
    min_players INTEGER NOT NULL DEFAULT 5,
    timezone TEXT NOT NULL DEFAULT 'Europe/Helsinki'
  );
  INSERT INTO team (id) VALUES (1);

  CREATE TABLE members (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('admin','player')),
    active INTEGER NOT NULL DEFAULT 1,
    link_hash TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE seasons (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    slot_times TEXT NOT NULL,      -- JSON array of "HH:MM" start times
    weekdays TEXT NOT NULL,        -- JSON array of ISO weekdays 1=Mon..7=Sun
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- One row per member/date/time. Missing row = not answered yet.
  CREATE TABLE availability (
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('yes','no')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (member_id, date, time)
  );
  CREATE INDEX availability_date ON availability(date);

  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT
  );
  `,
  // v2: optional admin password (scrypt hash, see auth.js). NULL = password login off for that member.
  `
  ALTER TABLE members ADD COLUMN password_hash TEXT;
  `,
  // v3: login link token, encrypted (see linkcrypto.js), so it can be shown again. NULL = not viewable.
  `
  ALTER TABLE members ADD COLUMN link_enc TEXT;
  `,
  // v4: season chosen by an admin as the active one. NULL = automatic (by date).
  `
  ALTER TABLE team ADD COLUMN active_season_id INTEGER REFERENCES seasons(id) ON DELETE SET NULL;
  `,
  // v5: optional Discord username (e.g. "_mahboy"), used when copying names as @mentions. Stored lowercase.
  `
  ALTER TABLE members ADD COLUMN discord_username TEXT;
  CREATE UNIQUE INDEX members_discord_username ON members(discord_username) WHERE discord_username IS NOT NULL;
  `,
  // v6: Discord account connected for "Log in with Discord" (numeric Discord user ID). NULL = not connected.
  `
  ALTER TABLE members ADD COLUMN discord_id TEXT;
  CREATE UNIQUE INDEX members_discord_id ON members(discord_id) WHERE discord_id IS NOT NULL;
  `,
  // v7: one-time Discord invite link (SHA-256 hash of the token + expiry in ms). NULL = no open invite.
  `
  ALTER TABLE members ADD COLUMN invite_hash TEXT;
  ALTER TABLE members ADD COLUMN invite_expires INTEGER;
  CREATE UNIQUE INDEX members_invite_hash ON members(invite_hash) WHERE invite_hash IS NOT NULL;
  `,
  // v8: public availability link (no names). Token stored as a hash (to check it) and encrypted (to show it to admins).
  // public_week = Monday of the week the page shows; NULL = automatic (this week).
  `
  ALTER TABLE team ADD COLUMN public_hash TEXT;
  ALTER TABLE team ADD COLUMN public_enc TEXT;
  ALTER TABLE team ADD COLUMN public_week TEXT;
  `,
  // v9: "away" days: a member deliberately marks a whole day as "can't play", with an optional private note.
  // Separate from availability (see docs/decisions/0013-away-days.md). A day is either away OR has slot answers.
  `
  CREATE TABLE away_days (
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    note TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (member_id, date)
  );
  CREATE INDEX away_days_date ON away_days(date);
  `,
  // v10: match requests from the public link (see docs/decisions/0016-match-requests.md).
  // date + time = the requested start time; both NULL = "suggest another time" (the note says what).
  `
  CREATE TABLE match_requests (
    id INTEGER PRIMARY KEY,
    date TEXT,
    time TEXT,
    team_name TEXT NOT NULL,
    contact TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT,
    decided_by INTEGER REFERENCES members(id) ON DELETE SET NULL
  );
  CREATE INDEX match_requests_date ON match_requests(date);
  CREATE INDEX match_requests_status ON match_requests(status);
  `,
];

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
