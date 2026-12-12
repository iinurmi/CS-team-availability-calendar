import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOverview, cleanAwayNote, cleanMatchRequest, cleanDiscordUsername, cleanMemberName, isDate, mondayOf, publicDays, publicWeekStart, seasonDates, validateSeason } from '../src/logic.js';
import { startTestServer } from './helpers.js';
import { addDays } from '../src/logic.js';

test('date helpers', () => {
  assert.ok(isDate('2026-08-03'));
  assert.ok(!isDate('2026-02-30'));
  assert.equal(mondayOf('2026-08-09'), '2026-08-03'); // Sunday -> Monday
});

test('season validation', () => {
  const s = validateSeason({ name: 'Fall', start_date: '2026-08-03', end_date: '2026-11-30', slot_times: ['21:00', '19:00'] });
  assert.deepEqual(s.slot_times, ['19:00', '21:00']);
  assert.throws(() => validateSeason({ name: 'x', start_date: '2026-08-03', end_date: '2026-01-01' }));
  assert.throws(() => validateSeason({ name: 'x', start_date: '2026-01-01', end_date: '2027-12-01' }));
});

test('season dates respect weekdays', () => {
  const s = { start_date: '2026-08-03', end_date: '2026-08-16', weekdays: [7], slot_times: ['20:00'] };
  assert.deepEqual(seasonDates(s), ['2026-08-09', '2026-08-16']);
});

test('overview counts players and finds best slots', () => {
  const season = { start_date: '2026-08-03', end_date: '2026-08-03', weekdays: [1], slot_times: ['19:00', '20:00'] };
  const members = [1, 2, 3].map((id) => ({ id, name: 'P' + id }));
  const rows = [
    { member_id: 1, date: '2026-08-03', time: '20:00', status: 'yes' },
    { member_id: 2, date: '2026-08-03', time: '20:00', status: 'yes' },
    { member_id: 2, date: '2026-08-03', time: '19:00', status: 'no' },
  ];
  const ov = buildOverview({ season, members, rows, from: '2026-08-03', to: '2026-08-03', minPlayers: 2 });
  assert.equal(ov.days[0].slots[1].count, 2);
  assert.deepEqual(ov.days[0].not_answered, ['P3']);
  assert.equal(ov.best_slots[0].time, '20:00');
});

test('overview: away members count as answered and are listed separately', () => {
  const season = { start_date: '2026-08-03', end_date: '2026-08-04', weekdays: [1, 2], slot_times: ['19:00', '20:00'] };
  const members = [1, 2, 3].map((id) => ({ id, name: 'P' + id }));
  const rows = [{ member_id: 1, date: '2026-08-03', time: '20:00', status: 'yes' }];
  const away = [{ member_id: 2, date: '2026-08-03' }];
  const ov = buildOverview({ season, members, rows, away, from: '2026-08-03', to: '2026-08-04', minPlayers: 2 });
  assert.deepEqual(ov.days[0].away, ['P2']);
  assert.deepEqual(ov.days[0].answered, ['P1', 'P2']);
  assert.deepEqual(ov.days[0].not_answered, ['P3']);
  assert.equal(ov.days[0].slots[1].count, 1);
  assert.deepEqual(ov.days[1].away, []); // only that day
  assert.deepEqual(ov.days[1].not_answered, ['P1', 'P2', 'P3']);
});

test('away note: optional, trimmed, max 80 characters', () => {
  assert.equal(cleanAwayNote(undefined), null);
  assert.equal(cleanAwayNote(null), null);
  assert.equal(cleanAwayNote('   '), null);
  assert.equal(cleanAwayNote(' wedding\n\tday '), 'wedding day');
  assert.equal(cleanAwayNote('x'.repeat(80)).length, 80);
  assert.throws(() => cleanAwayNote('x'.repeat(81)));
  assert.throws(() => cleanAwayNote(42));
});

test('admin season lifecycle: create, edit, overlap rejected', async () => {
  const t = await startTestServer();
  try {
    const admin = t.addMember('Boss', 'admin');
    const c = await t.login(admin);
    const start = addDays(t.seasonStart, 200);
    const created = await t.req('POST', '/api/admin/seasons', { cookie: c, body: { name: 'Next', start_date: start, end_date: addDays(start, 110) } });
    assert.equal(created.status, 200, created.text);
    const id = created.json.season.id;
    const edited = await t.req('PATCH', `/api/admin/seasons/${id}`, { cookie: c, body: { slot_times: ['20:00', '21:00'], weekdays: [5, 6, 7] } });
    assert.deepEqual(edited.json.season.slot_times, ['20:00', '21:00']);
    const overlap = await t.req('POST', '/api/admin/seasons', { cookie: c, body: { name: 'Clash', start_date: addDays(start, 10), end_date: addDays(start, 20) } });
    assert.equal(overlap.status, 409);
  } finally {
    await t.close();
  }
});

test('cleanMemberName drops a leading @ and keeps the rest', () => {
  assert.equal(cleanMemberName('@Ruutana'), 'Ruutana');
  assert.equal(cleanMemberName('  @@Super-Seppo  '), 'Super-Seppo');
  assert.equal(cleanMemberName('Mr@x'), 'Mr@x');
  assert.throws(() => cleanMemberName('@'));
  assert.throws(() => cleanMemberName(42));
});

test('cleanDiscordUsername follows Discord username rules', () => {
  assert.equal(cleanDiscordUsername('@_Mahboy'), '_mahboy');
  assert.equal(cleanDiscordUsername('super.seppo_99'), 'super.seppo_99');
  assert.equal(cleanDiscordUsername('  '), null);
  assert.equal(cleanDiscordUsername(null), null);
  for (const bad of ['a', 'x'.repeat(33), 'has space', 'a..b', 'ruu-tana', 'name#1234', 42]) {
    assert.throws(() => cleanDiscordUsername(bad), String(bad));
  }
});

test('public week: admin choice, else this week; past choices fall back', () => {
  const today = '2026-12-03'; // Thursday
  assert.equal(publicWeekStart(null, today), '2026-11-30');
  assert.equal(publicWeekStart('2026-12-14', today), '2026-12-14');
  assert.equal(publicWeekStart('2026-11-23', today), '2026-11-30'); // passed
  assert.equal(publicWeekStart('2026-11-30', today), '2026-11-30');
  assert.equal(publicWeekStart('2026-12-16', today), '2026-12-14'); // snapped to Monday
  assert.equal(publicWeekStart('nope', today), '2026-11-30');
});

test('public days keep only enough-player times, mark past days without times, and drop names', () => {
  const days = [
    { date: '2026-12-02', weekday: 3, slots: [{ time: '19:00', count: 5, available: ['A'], enough: true }], answered: ['A'], not_answered: [] },
    { date: '2026-12-03', weekday: 4, slots: [
      { time: '19:00', count: 5, available: ['A', 'B'], enough: true },
      { time: '19:30', count: 4, available: ['A'], enough: false },
    ], answered: ['A'], not_answered: ['C'] },
  ];
  assert.deepEqual(publicDays(days, '2026-12-03'), [
    { date: '2026-12-02', weekday: 3, past: true, times: [], requested: [], booked: [] },
    { date: '2026-12-03', weekday: 4, past: false, times: ['19:00'], requested: [], booked: [] },
  ]);
});

test('public days move requested and booked times out of the open times', () => {
  const slot = (time) => ({ time, count: 5, available: ['A'], enough: true });
  const days = [{ date: '2026-12-03', weekday: 4, slots: [slot('19:00'), slot('20:00'), slot('21:00')], answered: [], not_answered: [] }];
  const requests = [
    { date: '2026-12-03', time: '20:00', status: 'open' },
    { date: '2026-12-03', time: '21:00', status: 'accepted' },
    { date: '2026-12-03', time: '21:00', status: 'open' }, // booked wins
    { date: '2026-12-04', time: '19:00', status: 'open' }, // other day
  ];
  assert.deepEqual(publicDays(days, '2026-12-03', requests), [
    { date: '2026-12-03', weekday: 4, past: false, times: ['19:00'], requested: ['20:00'], booked: ['21:00'] },
  ]);
});

test('match requests: team name required, contact optional, note required only for another time', () => {
  assert.deepEqual(cleanMatchRequest({ team_name: ' Team  X ', date: '2026-12-03', time: '20:00' }),
    { date: '2026-12-03', time: '20:00', team_name: 'Team X', contact: null, note: null });
  assert.deepEqual(cleanMatchRequest({ team_name: 'Team X', contact: '_tx', note: 'Thursday instead?' }),
    { date: null, time: null, team_name: 'Team X', contact: '_tx', note: 'Thursday instead?' });
  assert.throws(() => cleanMatchRequest({ date: '2026-12-03', time: '20:00' }), /team name/);
  assert.throws(() => cleanMatchRequest({ team_name: '   ', date: '2026-12-03', time: '20:00' }), /team name/);
  assert.throws(() => cleanMatchRequest({ team_name: 'X' }), /note is required/);
  assert.throws(() => cleanMatchRequest({ team_name: 'X', date: '2026-12-03' }), /time/);
  assert.throws(() => cleanMatchRequest({ team_name: 'X', date: 'soon', time: '20:00' }), /date/);
  assert.throws(() => cleanMatchRequest({ team_name: 'x'.repeat(41), note: 'n' }), /at most 40/);
  assert.throws(() => cleanMatchRequest({ team_name: 'X', note: 'n'.repeat(301) }), /at most 300/);
  assert.throws(() => cleanMatchRequest({ team_name: 'X', note: 5 }), /text/);
});
