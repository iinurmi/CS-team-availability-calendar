// Pure helpers: dates, validation and the team availability overview.
// Kept free of HTTP so they are easy to unit-test and to reuse (e.g. by a reminder bot).

export const DEFAULT_SLOTS = ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'];
export const MAX_SEASON_DAYS = 200; // a season is "max ~4 months"; allow some slack

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (msg) => new HttpError(400, msg);

export function isDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export const isTime = (s) => typeof s === 'string' && TIME_RE.test(s);

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}
/** ISO weekday 1=Mon..7=Sun */
export function isoWeekday(date) {
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  return wd === 0 ? 7 : wd;
}
export function mondayOf(date) {
  return addDays(date, 1 - isoWeekday(date));
}
export function todayIn(timezone, now = new Date()) {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return typeof tz === 'string' && tz.length < 64;
  } catch {
    return false;
  }
}

export const MAX_AWAY_NOTE = 80;
/**
 * Optional note on an "away" day (e.g. "wedding"). Missing or blank means no note (null).
 * Control characters are stripped and whitespace collapsed, like names.
 */
export function cleanAwayNote(note) {
  if (note === undefined || note === null) return null;
  if (typeof note !== 'string') throw bad('note must be text');
  const n = note.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.length > MAX_AWAY_NOTE) throw bad(`note must be at most ${MAX_AWAY_NOTE} characters`);
  return n || null;
}

export const MAX_REQUEST_TEAM = 40;
export const MAX_REQUEST_CONTACT = 40;
export const MAX_REQUEST_NOTE = 300;
/** Free text from the public form: control characters removed, whitespace collapsed, length checked. Empty = null. */
function cleanPublicText(value, field, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw bad(`${field} must be text`);
  const v = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (v.length > max) throw bad(`${field} must be at most ${max} characters`);
  return v || null;
}
/**
 * A match request from the public page. Either a start time (date + time, note optional)
 * or "another time" (no date or time, note required). Team name is required, contact optional.
 */
export function cleanMatchRequest(body) {
  const team_name = cleanPublicText(body.team_name, 'team name', MAX_REQUEST_TEAM);
  if (!team_name) throw bad('team name is required');
  const contact = cleanPublicText(body.contact, 'contact', MAX_REQUEST_CONTACT);
  const note = cleanPublicText(body.note, 'note', MAX_REQUEST_NOTE);
  const hasSlot = body.date != null || body.time != null;
  if (hasSlot) {
    if (!isDate(body.date)) throw bad('date must be YYYY-MM-DD');
    if (!isTime(body.time)) throw bad('time must be HH:MM');
    return { date: body.date, time: body.time, team_name, contact, note };
  }
  if (!note) throw bad('a note is required when suggesting another time');
  return { date: null, time: null, team_name, contact, note };
}

export function cleanName(name) {
  if (typeof name !== 'string') throw bad('name is required');
  // strip control characters, collapse whitespace
  const n = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (n.length < 1 || n.length > 32) throw bad('name must be 1-32 characters');
  return n;
}

/** A member's name. A leading "@" is dropped: the app adds it when copying names for Discord. */
export function cleanMemberName(name) {
  return cleanName(typeof name === 'string' ? name.trim().replace(/^@+/, '') : name);
}

/**
 * A Discord username (the unique one, e.g. "_mahboy", not the display name).
 * Returns null to clear it. Rules: 2-32 characters, a-z 0-9 _ . and no "..". A typed "@" and capitals are accepted.
 */
export function cleanDiscordUsername(input) {
  if (input === null) return null;
  if (typeof input !== 'string') throw bad('discord_username must be text');
  const u = input.trim().replace(/^@+/, '').toLowerCase();
  if (u === '') return null;
  if (!/^[a-z0-9_.]{2,32}$/.test(u) || u.includes('..')) {
    throw bad('Discord username must be 2-32 characters: letters a-z, numbers, _ and . (like _mahboy)');
  }
  return u;
}

export function validateSeason(input, existing = {}) {
  const s = { ...existing, ...input };
  const name = cleanName(s.name ?? '');
  if (!isDate(s.start_date) || !isDate(s.end_date)) throw bad('start_date and end_date must be YYYY-MM-DD');
  const len = daysBetween(s.start_date, s.end_date);
  if (len < 0) throw bad('end_date must be on or after start_date');
  if (len > MAX_SEASON_DAYS) throw bad(`season can be at most ${MAX_SEASON_DAYS} days`);
  let slots = s.slot_times ?? DEFAULT_SLOTS;
  if (typeof slots === 'string') slots = JSON.parse(slots);
  if (!Array.isArray(slots) || slots.length < 1 || slots.length > 48 || !slots.every(isTime)) {
    throw bad('slot_times must be 1-48 times like "19:30"');
  }
  slots = [...new Set(slots)].sort();
  let weekdays = s.weekdays ?? [1, 2, 3, 4, 5, 6, 7];
  if (typeof weekdays === 'string') weekdays = JSON.parse(weekdays);
  if (!Array.isArray(weekdays) || weekdays.length < 1 || !weekdays.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) {
    throw bad('weekdays must be a list of 1 (Mon) .. 7 (Sun)');
  }
  weekdays = [...new Set(weekdays)].sort();
  return { name, start_date: s.start_date, end_date: s.end_date, slot_times: slots, weekdays };
}

export function seasonRow(row) {
  if (!row) return null;
  return { ...row, slot_times: JSON.parse(row.slot_times), weekdays: JSON.parse(row.weekdays) };
}

/** Dates of a season that are playable (inside range and on an enabled weekday). */
export function seasonDates(season, from = season.start_date, to = season.end_date) {
  const start = from > season.start_date ? from : season.start_date;
  const end = to < season.end_date ? to : season.end_date;
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (season.weekdays.includes(isoWeekday(d))) out.push(d);
  }
  return out;
}

/**
 * Build the team overview: for every date and start time, who is available.
 * rows: availability rows {member_id, date, time, status}
 * away: away-day rows {member_id, date} (whole day "can't play"; notes are private and never included here)
 * members: active members [{id, name}]
 * A member who is away counts as answered, and is listed in `away` (not in `not_answered`).
 */
export function buildOverview({ season, members, rows, away = [], from, to, minPlayers }) {
  const dates = seasonDates(season, from, to);
  const byKey = new Map();
  for (const r of rows) byKey.set(`${r.member_id}|${r.date}|${r.time}`, r.status);
  const awaySet = new Set(away.map((a) => `${a.member_id}|${a.date}`));
  const days = dates.map((date) => {
    const isAway = (m) => awaySet.has(`${m.id}|${date}`);
    const answered = members.filter((m) => isAway(m) || season.slot_times.some((t) => byKey.has(`${m.id}|${date}|${t}`)));
    const slots = season.slot_times.map((time) => {
      const available = members.filter((m) => byKey.get(`${m.id}|${date}|${time}`) === 'yes').map((m) => m.name);
      return { time, count: available.length, available, enough: available.length >= minPlayers };
    });
    return {
      date,
      weekday: isoWeekday(date),
      slots,
      answered: answered.map((m) => m.name),
      away: members.filter(isAway).map((m) => m.name),
      not_answered: members.filter((m) => !answered.includes(m)).map((m) => m.name),
    };
  });
  const best = days
    .flatMap((d) => d.slots.map((s) => ({ date: d.date, time: s.time, count: s.count, available: s.available })))
    .filter((s) => s.count >= minPlayers)
    .sort((a, b) => b.count - a.count || a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return { min_players: minPlayers, slot_times: season.slot_times, days, best_slots: best };
}

/** Monday of the week the public page shows: the admin's choice, or this week if none is chosen or it has passed. */
export function publicWeekStart(chosen, today) {
  const thisWeek = mondayOf(today);
  return isDate(chosen) && mondayOf(chosen) > thisWeek ? mondayOf(chosen) : thisWeek;
}

/**
 * The public view of overview days: only the start times with enough players.
 * No names and no counts, so it is safe to show to anyone. Past days stay in (so the page reads as a
 * whole week) but are marked `past` and have no times.
 * `requests` (open or accepted, with date + time) turn a time into `requested` or `booked`; who asked is never included.
 * `times` = start times that can still be requested.
 */
export function publicDays(days, today, requests = []) {
  return days.map((d) => {
    const past = d.date < today;
    if (past) return { date: d.date, weekday: d.weekday, past, times: [], requested: [], booked: [] };
    const mine = requests.filter((r) => r.date === d.date && r.time);
    const booked = [...new Set(mine.filter((r) => r.status === 'accepted').map((r) => r.time))].sort();
    const requested = [...new Set(mine.filter((r) => r.status === 'open' && !booked.includes(r.time)).map((r) => r.time))].sort();
    const taken = new Set([...booked, ...requested]);
    const times = d.slots.filter((s) => s.enough && !taken.has(s.time)).map((s) => s.time);
    return { date: d.date, weekday: d.weekday, past, times, requested, booked };
  });
}
