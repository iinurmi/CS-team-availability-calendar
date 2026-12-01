// Admin command line:
//   npm run create-admin -- "Name"   create (or re-link) an admin and print their personal login link
//   npm run seed-demo                fill an empty database with a demo season and fake players
//   npm run backup                   write a consistent copy of the database to data/backups/
import path from 'node:path';
import fs from 'node:fs';
import { openDb } from './db.js';
import { loadConfig } from './config.js';
import { hash, newToken } from './auth.js';
import { DEFAULT_SLOTS, addDays, cleanName, mondayOf, todayIn } from './logic.js';

const config = loadConfig();
const db = openDb(config.dbFile);
const [cmd, ...args] = process.argv.slice(2);
const base = config.baseUrl.replace(/\/$/, '');

function link(memberId) {
  const token = newToken();
  db.prepare('UPDATE members SET link_hash = ? WHERE id = ?').run(hash(token), memberId);
  return `${base}/l/${token}`;
}

if (cmd === 'create-admin') {
  const name = cleanName(args.join(' ') || 'Admin');
  let m = db.prepare('SELECT id FROM members WHERE name = ?').get(name);
  if (m) db.prepare("UPDATE members SET role = 'admin', active = 1 WHERE id = ?").run(m.id);
  else m = { id: Number(db.prepare("INSERT INTO members (name, role) VALUES (?, 'admin')").run(name).lastInsertRowid) };
  console.log(`\nAdmin "${name}" ready. Personal login link (keep it secret, treat it like a password):\n\n  ${link(m.id)}\n`);
} else if (cmd === 'seed-demo') {
  if (db.prepare('SELECT COUNT(*) n FROM seasons').get().n) {
    console.log('Database already has seasons; demo seed skipped.');
    process.exit(0);
  }
  const start = mondayOf(todayIn('Europe/Helsinki'));
  const end = addDays(start, 7 * 16 - 1);
  db.prepare('INSERT INTO seasons (name, start_date, end_date, slot_times, weekdays) VALUES (?, ?, ?, ?, ?)').run(
    'Demo season', start, end, JSON.stringify(DEFAULT_SLOTS), JSON.stringify([1, 2, 3, 4, 5, 6, 7]),
  );
  const names = ['Player1', 'Player2', 'Player3', 'Player4', 'Player5', 'Player6', 'Player7'];
  const ins = db.prepare('INSERT INTO availability (member_id, date, time, status) VALUES (?, ?, ?, ?)');
  names.forEach((n, i) => {
    const r = db.prepare("INSERT OR IGNORE INTO members (name, role) VALUES (?, 'player')").run(n);
    const id = r.changes ? Number(r.lastInsertRowid) : db.prepare('SELECT id FROM members WHERE name = ?').get(n).id;
    for (let d = 0; d < 14; d++) {
      if ((d + i) % 3 === 0) continue; // leave some days unanswered
      const date = addDays(start, d);
      const from = (i + d) % DEFAULT_SLOTS.length;
      DEFAULT_SLOTS.forEach((t, k) => ins.run(id, date, t, k >= from && (d + i) % 5 ? 'yes' : 'no'));
    }
  });
  console.log(`Demo season ${start}..${end} with ${names.length} fake players created.`);
} else if (cmd === 'backup') {
  const dir = path.join(config.dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `calendar-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  console.log(`Backup written: ${file}`);
} else {
  console.log('Usage: node src/cli.js create-admin "Name" | seed-demo | backup');
  process.exit(1);
}
db.close();
