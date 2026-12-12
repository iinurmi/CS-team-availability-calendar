// Frontend: plain JS, no build step. All user data goes into the DOM via textContent (never innerHTML) to avoid XSS.

const WD = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WD_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ALL_TIMES = [];
for (let h = 12; h <= 23; h++) for (const m of ['00', '30']) ALL_TIMES.push(`${String(h).padStart(2, '0')}:${m}`);

const S = {
  me: null, team: null, today: null,
  seasons: [], seasonId: null, weekStart: null,
  tab: 'my', editMemberId: null, members: [],
  myDays: {}, myAway: {}, overview: null, pick: new Map(), openCell: null,
};

// ---------- tiny helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (id) => document.getElementById(id);
let toastTimer;
function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), err ? 3500 : 1400);
}
// API paths are written as "/api/..." but requested relative to the page, so the app also works
// under a sub-path like https://example.fi/cs-kalenteri/.
const appUrl = (p) => new URL(p.replace(/^\//, ''), document.baseURI).href;
async function api(method, url, body) {
  const res = await fetch(appUrl(url), {
    method,
    credentials: 'same-origin',
    headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : method !== 'GET' ? '{}' : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}
const addDays = (d, n) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const isoWd = (d) => ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const mondayOf = (d) => addDays(d, 1 - isoWd(d));
const fmt = (d) => `${+d.slice(8, 10)}.${+d.slice(5, 7)}.`;
function weekNo(d) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y) / 86400000 + 1) / 7);
}
const season = () => S.seasons.find((s) => s.id === S.seasonId);
function weekDates() {
  const s = season();
  if (!s) return [];
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(S.weekStart, i);
    if (d >= s.start_date && d <= s.end_date && s.weekdays.includes(isoWd(d))) out.push(d);
  }
  return out;
}
// Two-tap confirmation instead of window.confirm() (which in-app browsers / home-screen apps often block).
function confirmButton(label, sureLabel, cls, action) {
  let armed = false;
  let timer;
  const b = h('button', { type: 'button', class: cls, onclick: (e) => {
    if (!armed) {
      armed = true;
      b.textContent = sureLabel;
      b.classList.add('armed');
      timer = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('armed'); }, 4000);
      return;
    }
    clearTimeout(timer);
    armed = false;
    b.textContent = label;
    b.classList.remove('armed');
    action(e);
  } }, label);
  return b;
}
const canEdit = (d) => S.me.role === 'admin' || d >= S.today;

// ---------- boot ----------
async function boot() {
  try {
    const me = await api('GET', '/api/me');
    Object.assign(S, { me: me.member, team: me.team, today: me.today, discord: me.discord || { enabled: false, connected: false }, openRequests: me.open_requests || 0 });
  } catch (e) {
    if (e.status === 401) return renderLogin();
    return renderError(e);
  }
  $('teamName').textContent = S.team.name;
  showWho();
  $('tabs').hidden = false;
  $('mylinkBtn').hidden = false;
  $('mylinkBtn').addEventListener('click', () => setTab('profile'));
  $('adminTab').hidden = S.me.role !== 'admin';
  setRequestCount(S.openRequests);
  for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => setTab(b.dataset.tab));
  // Result of "Connect Discord" (the server sends us back with ?discord=...)
  const discordMsg = {
    connected: ['Discord connected ✓ Next time you can log in with Discord.', false],
    taken: ['That Discord account is already connected to another member.', true],
    cancelled: ['Connecting Discord was cancelled.', true],
    failed: ['Connecting Discord didn’t work. Try again.', true],
  }[new URLSearchParams(location.search).get('discord')];
  // e.g. an already logged-in member opened an old invite: say so instead of silently ignoring it
  const loginMsg = LOGIN_TITLES[new URLSearchParams(location.search).get('login')];
  history.replaceState(null, '', location.pathname);
  await loadSeasons();
  setTab(location.hash === '#team' ? 'team' : 'my');
  if (discordMsg) toast(...discordMsg);
  else if (loginMsg) toast(loginMsg, true);
}

async function loadSeasons(keepWeek = false) {
  const r = await api('GET', '/api/seasons');
  S.seasons = r.seasons;
  S.activeSeasonId = r.active_season_id;
  const changed = S.seasonId !== r.current_id;
  S.seasonId = r.current_id; // always follow the season the admin made active (or the automatic one)
  if (season() && (changed || !keepWeek || !S.weekStart)) S.weekStart = defaultWeek(season());
}

/** This week if the season is running, otherwise the season's first week. */
function defaultWeek(s) {
  const running = S.today >= s.start_date && S.today <= s.end_date;
  return mondayOf(running ? S.today : s.start_date);
}

/** Admin tab shows how many match requests wait for an answer, e.g. "Admin (2)". */
function setRequestCount(n) {
  $('adminTab').textContent = n > 0 ? `Admin (${n})` : 'Admin';
}

function setTab(tab) {
  S.tab = tab;
  window.scrollTo(0, 0);
  for (const b of $('tabs').querySelectorAll('button')) b.classList.toggle('active', b.dataset.tab === tab);
  $('mylinkBtn').classList.toggle('active', tab === 'profile');
  if (tab === 'profile') $('mylinkBtn').setAttribute('aria-current', 'page'); else $('mylinkBtn').removeAttribute('aria-current');
  render();
}

async function render() {
  const main = $('main');
  try {
    if (S.tab === 'admin') return main.replaceChildren(await adminView());
    if (S.tab === 'profile') return main.replaceChildren(profileView());
    if (!season()) return main.replaceChildren(noSeason());
    await loadWeekData();
    main.replaceChildren(S.tab === 'my' ? myView() : teamView());
    if (S.scrollToWeek) {
      S.scrollToWeek = false;
      $('weektop')?.scrollIntoView({ block: 'start' });
    }
  } catch (e) {
    renderError(e);
  }
}

async function loadWeekData() {
  const s = season();
  const from = S.weekStart;
  const to = addDays(S.weekStart, 6);
  const memberQ = S.editMemberId ? `&member_id=${S.editMemberId}` : '';
  const [my, ov] = await Promise.all([
    api('GET', `/api/my?season=${s.id}${memberQ}`),
    api('GET', `/api/overview?season=${s.id}&from=${from}&to=${to}`),
  ]);
  S.myDays = my.days;
  S.myAway = my.away || {};
  S.overview = ov;
}

// Messages for ?login=... (the server sends the browser back with these after a link, invite or Discord step).
const LOGIN_TITLES = {
  invalid: 'That link is not valid anymore',
  'discord-unknown': 'That Discord account isn’t connected yet',
  'discord-failed': 'Discord login didn’t work',
  'discord-cancelled': 'Discord login was cancelled',
  'discord-taken': 'That Discord account is already used by another member',
  'invite-invalid': 'This invite has expired or was already used',
  'invite-cancelled': 'Discord was cancelled',
};

async function renderLogin() {
  const login = new URLSearchParams(location.search).get('login');
  // With Discord login on, Discord is the main way in; the personal link text is only for servers without it.
  const discord = await api('GET', '/api/auth/options').then((o) => o.discord, () => false);
  // The admin password form is hidden from players; admins open the login page with "?admin" to see it.
  const showPassword = new URLSearchParams(location.search).has('admin');
  const notes = {
    'discord-taken': 'Each Discord account can be connected to one member only. Use your own Discord account, or ask your admin.',
    'invite-invalid': 'Ask your admin for a new invite. If you already connected Discord, just tap Log in with Discord.',
    'invite-cancelled': 'Open the invite link again to connect your Discord. It still works.',
    'discord-unknown': 'Ask your team admin for a Discord invite link. Open it once, and after that Log in with Discord works on any device.',
    'discord-failed': 'Try again in a moment.',
  };
  const intro = discord
    ? 'Discord account connected? Tap Log in with Discord. Not yet? Ask your team admin for a Discord invite link.'
    : 'Each player has a personal login link. Ask your team admin for yours, open it on your phone, then "Add to Home Screen".';
  $('main').replaceChildren(
    h('div', { class: 'empty' },
      h('h1', { text: LOGIN_TITLES[login] || (discord ? 'Log in' : 'Open your personal link') }),
      notes[login] ? h('p', { text: notes[login] }) : h('p', { text: intro }),
      discord ? h('div', { class: 'discordlogin' }, h('a', { class: 'btn primary', href: 'auth/discord/start?mode=login' }, 'Log in with Discord')) : null,
      showPassword ? adminLoginForm() : null,
    ),
  );
}

// Admin password login (only works for admins who have set a password on the server).
function adminLoginForm() {
  const name = h('input', { type: 'text', autocomplete: 'username', maxlength: 64, required: true, 'aria-label': 'Admin nickname' });
  const pw = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, required: true, 'aria-label': 'Password' });
  const msg = h('p', { class: 'hint' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Log in');
  const form = h('form', { class: 'card loginform', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    msg.textContent = '';
    try {
      await api('POST', '/api/login', { name: name.value, password: pw.value });
      pw.value = '';
      location.replace(location.pathname);
    } catch (err) {
      msg.textContent = err.message;
      pw.value = '';
      pw.focus();
    } finally {
      btn.disabled = false;
    }
  } },
    h('label', { text: 'Admin nickname' }), name,
    h('label', { text: 'Password' }), pw,
    msg,
    h('div', { class: 'row' }, h('span', { class: 'spacer' }), btn));
  return h('details', { class: 'adminlogin', open: true }, h('summary', { text: 'Admin login with password' }), form);
}
function renderError(e) {
  $('main').replaceChildren(h('div', { class: 'empty' }, h('h1', { text: 'Something went wrong' }), h('p', { text: e.message })));
}
function noSeason() {
  return h('div', { class: 'empty' },
    h('h1', { text: 'No season yet' }),
    h('p', { text: S.me.role === 'admin' ? 'Create the first season in the Admin tab.' : 'Your admin has not created a season yet.' }),
  );
}

// ---------- week navigation (shared) ----------
// Week switcher. Shown at the top and again at the bottom of the week, so a player who scrolled
// down can move on to the next week. Switching always jumps back to the start of the new week.
function weekNav(position = 'top') {
  const s = season();
  const prevOk = addDays(S.weekStart, -1) >= s.start_date;
  const nextOk = addDays(S.weekStart, 7) <= s.end_date;
  const go = (n) => { S.weekStart = addDays(S.weekStart, 7 * n); S.openCell = null; S.scrollToWeek = true; render(); };
  const isThisWeek = mondayOf(S.today) === S.weekStart;
  return h('div', { class: 'weeknav' + (position === 'bottom' ? ' weeknav-bottom' : ''), id: position === 'top' ? 'weektop' : null },
    h('button', { class: 'iconbtn', 'aria-label': 'Previous week', disabled: !prevOk, onclick: () => go(-1) }, '‹'),
    h('div', { class: 'label weekpick' },
      `Week ${weekNo(S.weekStart)}${isThisWeek ? ' · this week' : ''} ▾`,
      h('small', { text: `${fmt(S.weekStart)} – ${fmt(addDays(S.weekStart, 6))} · ${s.name}` }),
      weekSelect(s),
    ),
    h('button', { class: 'iconbtn', 'aria-label': 'Next week', disabled: !nextOk, onclick: () => go(1) }, '›'),
  );
}

// Invisible native <select> laid over the week title: tapping the title opens the phone's own picker
// with every week of the season.
function weekSelect(s) {
  const thisWeek = mondayOf(S.today);
  const weeks = [];
  for (let w = mondayOf(s.start_date); w <= s.end_date; w = addDays(w, 7)) weeks.push(w);
  return h('select', {
    class: 'weekselect',
    'aria-label': 'Jump to week',
    onchange: (e) => { S.weekStart = e.target.value; S.openCell = null; S.scrollToWeek = true; render(); },
  }, weeks.map((w) => h('option', { value: w, selected: w === S.weekStart },
    `Week ${weekNo(w)} · ${fmt(w)}–${fmt(addDays(w, 6))}${w === thisWeek ? ' · this week' : ''}`)));
}

// ---------- My times ----------
function dayState(date) {
  const s = season();
  if (S.myAway[date]) return { kind: 'away', yes: [], note: S.myAway[date].note };
  const d = S.myDays[date];
  if (!d) return { kind: 'none', yes: [] };
  const yes = s.slot_times.filter((t) => d[t] === 'yes');
  if (!yes.length) return { kind: 'no', yes };
  const first = s.slot_times.indexOf(yes[0]);
  const contiguousToEnd = s.slot_times.slice(first).every((t) => d[t] === 'yes');
  if (contiguousToEnd) return { kind: 'from', yes };
  const contiguous = s.slot_times.slice(first, first + yes.length).every((t) => d[t] === 'yes');
  return { kind: contiguous ? 'range' : 'custom', yes };
}

// Saves from My times go out one at a time, in order (e.g. a note saved on leaving the field, then a tapped time).
let putQueue = Promise.resolve();
const putMy = (body) => (putQueue = putQueue.catch(() => {}).then(() => api('PUT', '/api/my', body)));

async function saveDays(days) {
  const prev = structuredClone(S.myDays);
  const prevAway = structuredClone(S.myAway);
  const s = season();
  for (const { date, available, away, note } of days) {
    clearTimeout(noteTimers.get(date));
    noteTimers.delete(date);
    delete S.myAway[date];
    if (away) {
      delete S.myDays[date];
      S.myAway[date] = { note: note || null };
    } else if (available === null) delete S.myDays[date];
    else S.myDays[date] = Object.fromEntries(s.slot_times.map((t) => [t, available.includes(t) ? 'yes' : 'no']));
  }
  $('main').replaceChildren(myView());
  try {
    const body = { days };
    if (S.editMemberId) body.member_id = S.editMemberId;
    await putMy(body);
    toast('Saved ✓');
    S.overview = await api('GET', `/api/overview?season=${s.id}&from=${S.weekStart}&to=${addDays(S.weekStart, 6)}`);
    if (S.tab === 'my') $('main').replaceChildren(myView());
  } catch (e) {
    S.myDays = prev;
    S.myAway = prevAway;
    $('main').replaceChildren(myView());
    toast(e.message, true);
  }
}

function myView() {
  const s = season();
  const dates = weekDates();
  const ovByDate = Object.fromEntries((S.overview?.days || []).map((d) => [d.date, d]));
  const wrap = h('div');

  if (S.me.role === 'admin' && S.members.length === 0) {
    api('GET', '/api/admin/members').then((r) => { S.members = r.members.filter((m) => m.active); if (S.tab === 'my') $('main').replaceChildren(myView()); }).catch(() => {});
  }
  if (S.me.role === 'admin' && S.members.length) {
    const sel = h('select', { 'aria-label': 'Edit availability of', onchange: (e) => { S.editMemberId = Number(e.target.value) === S.me.id ? null : Number(e.target.value); render(); } },
      S.members.map((m) => h('option', { value: m.id, selected: (S.editMemberId || S.me.id) === m.id }, m.id === S.me.id ? `${m.name} (me)` : m.name)));
    wrap.append(h('label', { text: 'Editing availability of' }), sel);
  }

  wrap.append(weekNav());
  // Help text, closed by default so the week stays at the top. The browser opens and closes <details> itself.
  wrap.append(h('details', { class: 'help' }, h('summary', { text: 'How it works' }),
    h('p', { class: 'hint', text: 'Tap the earliest start time that works. Later times fill in. Use “From–to” to pick a first and last time. Can’t play a day? Tap Away, and add a note if you like. Numbers show players available.' })));

  const upcoming = dates.filter((d) => d >= S.today);
  // Away days are deliberate one-offs: "copy" and "rest of week" leave them alone.
  const unanswered = upcoming.filter((d) => !S.myDays[d] && !S.myAway[d]);
  const prevWeekHasData = dates.some((d) => S.myDays[addDays(d, -7)]);
  wrap.append(h('div', { class: 'row weekactions' },
    prevWeekHasData && h('button', { class: 'btn small', onclick: () => {
      const days = upcoming.filter((d) => !S.myAway[d]).flatMap((d) => {
        const p = S.myDays[addDays(d, -7)];
        return p ? [{ date: d, available: s.slot_times.filter((t) => p[t] === 'yes') }] : [];
      });
      if (days.length) saveDays(days);
    } }, '⧉ Copy last week'),
    unanswered.length > 0 && h('button', { class: 'btn small', onclick: () => saveDays(unanswered.map((d) => ({ date: d, away: true }))) }, `Rest of week: away (${unanswered.length})`),
  ));

  if (!dates.length) wrap.append(h('div', { class: 'empty', text: 'No game days this week.' }));

  for (const date of dates) {
    const st = dayState(date);
    const editable = canEdit(date);
    // "From–to" mode: S.pick maps date → the first start time tapped (null = waiting for the first tap).
    const picking = S.pick.has(date);
    const rangeStart = S.pick.get(date) ?? null;
    const status =
      st.kind === 'none' ? h('span', { class: 'badge todo', text: 'Not filled' })
        : st.kind === 'away' ? h('span', { class: 'badge away', text: 'Away' })
        : st.kind === 'no' ? h('span', { class: 'badge', text: "Can't play" })
        : st.kind === 'from' ? h('span', { class: 'badge ok', text: `From ${st.yes[0]}` })
        : st.kind === 'range' ? h('span', { class: 'badge ok', text: st.yes.length === 1 ? `Only ${st.yes[0]}` : `${st.yes[0]}–${st.yes.at(-1)}` })
        : h('span', { class: 'badge ok', text: `${st.yes.length} slots` });

    const tools = editable ? h('div', { class: 'tools' },
      h('button', { class: 'btn small' + (picking ? ' on' : ''), 'aria-pressed': picking ? 'true' : 'false', onclick: () => { picking ? S.pick.delete(date) : S.pick.set(date, null); $('main').replaceChildren(myView()); } }, 'From–to'),
      // Away = can't play this day (the note is optional). Clear only shows when the day has an answer.
      h('button', { class: 'btn small awaybtn' + (st.kind === 'away' ? ' awayon' : ''), 'aria-label': `Away on ${date}`, 'aria-pressed': st.kind === 'away' ? 'true' : 'false', onclick: () => saveDays([st.kind === 'away' ? { date, available: null } : { date, away: true }]) }, 'Away'),
      st.kind !== 'none' && h('button', { class: 'btn small ghost', 'aria-label': `Clear ${date}`, onclick: () => saveDays([{ date, available: null }]) }, 'Clear'),
    ) : null;

    const ov = ovByDate[date];
    const slots = h('div', { class: 'slots' },
      s.slot_times.map((t, i) => {
        const v = S.myDays[date]?.[t];
        const count = ov?.slots.find((x) => x.time === t)?.count ?? 0;
        return h('button', {
          class: 'slot' + (v === 'yes' ? ' yes' : v === 'no' ? ' no' : '') + (rangeStart === t ? ' start' : ''),
          disabled: !editable,
          'aria-label': `${date} ${t}: ${v === 'yes' ? 'available' : v === 'no' ? 'not available' : 'not answered'}`,
          onclick: () => {
            if (picking && rangeStart === null) {
              S.pick.set(date, t);
              return $('main').replaceChildren(myView());
            }
            let available = s.slot_times.slice(i);
            if (picking) {
              // Second tap: everything between the two taps (either order), the rest of the day is "can't play".
              const [a, b] = [s.slot_times.indexOf(rangeStart), i].sort((x, y) => x - y);
              available = s.slot_times.slice(a, b + 1);
              S.pick.delete(date);
            }
            saveDays([{ date, available }]);
          },
        }, h('span', { class: 't', text: t }), h('span', { class: 'c', text: `${count}/${S.team.min_players}` }));
      }),
    );

    wrap.append(h('div', { class: 'card' + (date < S.today ? ' past' : '') + (date === S.today ? ' today' : '') + (st.kind === 'away' ? ' away' : '') },
      h('div', { class: 'dayhead' }, h('div', { class: 'dayinfo' }, h('span', { class: 'd', text: `${WD[isoWd(date)]} ${fmt(date)}` }), status), tools),
      st.kind === 'away' && (editable
        ? awayNoteField(date, st.note)
        : h('div', { class: 'awaynote', text: st.note ? `Away: ${st.note}` : 'Can’t play this day.' })),
      picking && editable && h('div', { class: 'pickhint', role: 'status', text: rangeStart === null
        ? 'Tap the first time you can start.'
        : `From ${rangeStart}. Now tap the last time you can start (same time again = only ${rangeStart}).` }),
      slots,
    ));
  }
  wrap.append(weekNav('bottom'));
  return wrap;
}

// Optional note on an away day. Saved by itself shortly after typing stops (and when leaving the field),
// without redrawing the page, so the keyboard stays open.
const noteTimers = new Map();
function awayNoteField(date, note) {
  const id = `awaynote-${date}`;
  const input = h('input', { type: 'text', id, maxlength: 80, value: note || '', placeholder: 'e.g. wedding, travelling', autocomplete: 'off' });
  let saved = note || '';
  const save = async () => {
    clearTimeout(noteTimers.get(date));
    noteTimers.delete(date);
    const n = input.value.trim();
    if (n === saved || !S.myAway[date]) return; // unchanged, or the day is no longer away
    saved = n;
    S.myAway[date] = { note: n || null };
    try {
      const body = { days: [n ? { date, away: true, note: n } : { date, away: true }] };
      if (S.editMemberId) body.member_id = S.editMemberId;
      await putMy(body);
      toast('Note saved ✓');
    } catch (e) {
      toast(e.message, true);
    }
  };
  input.addEventListener('input', () => { clearTimeout(noteTimers.get(date)); noteTimers.set(date, setTimeout(save, 800)); });
  input.addEventListener('blur', save);
  return h('div', { class: 'awayform' },
    h('label', { for: id, text: 'Note (optional, only you and admins see it)' }), input);
}

// ---------- Team ----------
function teamView() {
  const ov = S.overview;
  const min = ov.min_players;
  const wrap = h('div', {}, weekNav());

  // Players with no available time on any day of this week (not answered, or "can't play" everywhere).
  if (ov.days.length) {
    const everyone = new Set(ov.days.flatMap((d) => [...d.answered, ...d.not_answered]));
    const someTime = new Set(ov.days.flatMap((d) => d.slots.flatMap((x) => x.available)));
    const none = [...everyone].filter((n) => !someTime.has(n)).sort((a, b) => a.localeCompare(b));
    const weekText = `Week ${weekNo(S.weekStart)} (${fmt(S.weekStart)}–${fmt(addDays(S.weekStart, 6))})`;
    wrap.append(h('div', { class: 'card notimes' },
      h('div', { class: 'info' },
        h('div', { class: 'title', text: none.length ? `No times this week (${none.length})` : 'Everyone has times this week' }),
        none.length ? h('div', { class: 'who', text: none.join(', ') }) : null),
      none.length ? h('button', { class: 'btn small', onclick: () => copyText(`${weekText} – no times available: ${mentions(none)}`) }, 'Copy') : null));
  }

  // Agreed matches come first; days that have one don't list their other playable times up here.
  const matches = (ov.requests || []).filter((r) => r.status === 'accepted' && r.date).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const matchDays = new Set(matches.map((m) => m.date));
  if (matches.length) {
    wrap.append(h('h2', { text: matches.length === 1 ? 'Match this week' : 'Matches this week' }),
      h('div', { class: 'best' }, matches.map((m) => h('span', { class: 'pill match' }, h('b', { text: `${WD[isoWd(m.date)]} ${fmt(m.date)} ${m.time}` }), ` · vs ${m.team_name}`))));
  }
  const best = ov.best_slots.filter((b) => !matchDays.has(b.date)).slice(0, 8);
  if (best.length) {
    wrap.append(h('h2', { text: `Slots with ${min}+ players` }),
      h('div', { class: 'best' }, best.map((b) => h('span', { class: 'pill' }, h('b', { text: `${WD[isoWd(b.date)]} ${fmt(b.date)} ${b.time}` }), ` · ${b.count}`))));
  } else if (!matches.length) {
    wrap.append(h('h2', { text: `No slot with ${min}+ players yet this week` }));
  }

  for (const day of ov.days) {
    const bookedAt = new Map((ov.requests || []).filter((r) => r.date === day.date && r.status === 'accepted').map((r) => [r.time, r.team_name]));
    const grid = h('div', { class: 'heat' });
    for (const slot of day.slots) {
      const lvl = slot.count >= min ? 'l3' : slot.count >= min - 1 ? 'l2' : slot.count > 0 ? 'l1' : '';
      const key = `${day.date}|${slot.time}`;
      const booked = bookedAt.get(slot.time);
      grid.append(h('button', {
        class: `cell ${lvl}${booked ? ' booked' : ''}${S.openCell === key ? ' sel' : ''}`,
        'aria-label': `${day.date} ${slot.time}: ${slot.count} available` + (booked ? `, match booked vs ${booked}` : ''),
        onclick: () => { S.openCell = S.openCell === key ? null : key; $('main').replaceChildren(teamView()); },
      }, h('span', { class: 'n', text: slot.count }), h('span', { class: 't', text: slot.time })));
    }
    const open = day.slots.find((x) => S.openCell === `${day.date}|${x.time}`);
    const details = h('div', { class: 'names' },
      open && h('div', { class: 'slotnames' },
        h('div', {}, h('b', { text: `${open.time} available (${open.count}): ` }), open.available.join(', ') || 'nobody yet'),
        open.count > 0 && h('button', { class: 'btn small', onclick: () => copyText(`${WD[day.weekday]} ${fmt(day.date)} ${open.time} – available (${open.count}): ${mentions(open.available)}`) }, 'Copy names')),
      ...(ov.requests || []).filter((r) => r.date === day.date).map((r) => h('div', { class: 'matchline' + (r.status === 'accepted' ? ' booked' : '') },
        h('b', { text: r.status === 'accepted' ? 'Match booked: ' : 'Match requested: ' }),
        `${r.time} vs ${r.team_name}` + (r.status !== 'accepted' && r.note ? ` · “${r.note}”` : ''))),
      day.away?.length > 0 && h('div', { class: 'awaynames' }, h('b', { text: 'Away: ' }), day.away.join(', ')),
      day.not_answered.length > 0 && h('div', {}, h('b', { text: 'Not answered: ' }), day.not_answered.join(', ')),
    );
    wrap.append(h('div', { class: 'card' + (day.date < S.today ? ' past' : '') + (day.date === S.today ? ' today' : '') },
      h('div', { class: 'dayhead' },
        h('span', { class: 'd', text: `${WD_LONG[day.weekday]} ${fmt(day.date)}` }),
        bookedAt.size ? h('span', { class: 'badge playable booked', text: `Match ${[...bookedAt.keys()].sort().join(', ')}` })
          : day.slots.some((x) => x.enough) ? h('span', { class: 'badge ok playable', text: 'Playable' }) : null,
      ),
      grid, details,
    ));
  }
  if (!ov.days.length) wrap.append(h('div', { class: 'empty', text: 'No game days this week.' }));
  wrap.append(weekNav('bottom'));
  return wrap;
}

/**
 * Names for pasting in Discord: "@_mahboy" for members with a Discord username (pings them),
 * the plain name for the rest (an @ that doesn't match a username wouldn't ping anyway).
 */
const mentions = (names) => names.map((n) => (S.overview?.discord_usernames?.[n] ? `@${S.overview.discord_usernames[n]}` : n)).join(', ');

/** Copy text to the clipboard; falls back to a hidden text box where the Clipboard API isn't available. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { readonly: true, class: 'copybuffer' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) return toast('Could not copy on this device', true);
  }
  toast('Copied ✓');
}

// Shows a login link with Copy / Share / Hide inside `slot`.
function linkBox(name, link, slot, hint, shareText) {
  const field = h('input', { type: 'text', readonly: true, value: link, class: 'linkfield', 'aria-label': `Login link for ${name}`, onfocus: (e) => e.target.select() });
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast('Copied ✓'); }
    catch { field.focus(); field.select(); toast('Selected, now copy it (⌘C / long-press)'); }
  };
  const share = navigator.share ? h('button', { class: 'btn small', onclick: () => navigator.share({ title: 'Team calendar login', text: shareText || `Your personal team calendar link (${name}). Keep it private.`, url: link }).catch(() => {}) }, 'Share…') : null;
  const box = h('div', { class: 'linkbox' },
    h('div', { class: 'linkhint', text: hint || `Login link for ${name}. Send it privately, it works like a password.` }), field,
    h('div', { class: 'row' }, h('button', { class: 'btn small primary', onclick: copy }, 'Copy'), share,
      h('button', { class: 'btn small', onclick: () => slot.replaceChildren() }, 'Hide')));
  slot.replaceChildren(box);
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// A one-time Discord invite link inside `slot`.
const dayMonth = (iso) => { const d = new Date(iso); return `${d.getDate()}.${d.getMonth() + 1}.`; };
function inviteBox(name, invite, expires, slot) {
  linkBox(name, invite, slot,
    `Discord invite for ${name}. Send it privately. It works once and expires on ${dayMonth(expires)} They open it, approve on Discord, and are logged in. Their personal link (Show link) stays as a backup.`,
    `Join the team calendar (${name}): open this and log in with Discord. Works once, keep it private.`);
}

function showWho() {
  $('who').textContent = S.me.name + (S.me.role === 'admin' ? ' · admin' : '');
}

/**
 * Form for someone's name and Discord username. Calls `save({ name, discord_username })`;
 * shows the error and keeps the form open if it fails.
 */
function nameForm(member, hint, save, onClose) {
  const name = h('input', { type: 'text', value: member.name, maxlength: 33, required: true, autocomplete: 'off', spellcheck: false });
  const discord = h('input', { type: 'text', value: member.discord_username || '', maxlength: 33, placeholder: 'e.g. _mahboy', autocomplete: 'off', autocapitalize: 'none', spellcheck: false });
  return h('form', { class: 'linkbox namebox', onsubmit: async (e) => {
    e.preventDefault();
    try { await save({ name: name.value, discord_username: discord.value }); } catch (err) { toast(err.message, true); }
  } },
    hint && h('div', { class: 'linkhint', text: hint }),
    h('label', { text: 'Name in the calendar' }), name,
    h('label', { text: 'Discord username' }),
    h('div', { class: 'linkhint', text: 'The unique username (Discord → profile → under the display name). Used by “Copy names” for easier pings in Discord.' }),
    discord,
    h('div', { class: 'row' }, h('button', { class: 'btn small primary', type: 'submit' }, 'Save'),
      onClose && h('button', { class: 'btn small', type: 'button', onclick: onClose }, 'Close')));
}

// Profile page: the signed-in member's own name, Discord login, login link and Log out. Same page for players and admins.
function profileView() {
  const hint = S.me.role === 'admin' ? 'If you log in with a password, use your new name after changing it.' : '';
  const linkSlot = h('div', { class: 'linkslot' });
  return h('div', { class: 'profile' },
    h('h2', { text: 'Profile' }),
    h('div', { class: 'card' }, nameForm(S.me, hint, async (change) => {
      const r = await api('PATCH', '/api/me', change);
      Object.assign(S.me, r.member); S.members = [];
      showWho(); toast('Saved ✓'); render();
    })),
    S.discord?.enabled ? h('h2', { text: 'Discord login' }) : null,
    S.discord?.enabled ? h('div', { class: 'card' }, discordBox()) : null,
    h('h2', { text: 'Login link' }),
    h('div', { class: 'card' },
      h('p', { class: 'hint', text: 'Your personal link logs you in on another device. It works like a password: copy or share it only to yourself.' }),
      h('button', { class: 'btn small', onclick: () => (linkSlot.firstChild ? linkSlot.replaceChildren() : showMyLink(linkSlot)) }, 'Show my link'),
      linkSlot),
    h('div', { class: 'logoutrow' }, h('button', { class: 'btn', onclick: async () => {
      try { await api('POST', '/api/logout'); } catch {}
      location.replace(location.pathname);
    } }, 'Log out')));
}

// "Connect Discord" / "Disconnect" in Profile (only when the server has Discord login turned on).
function discordBox() {
  if (!S.discord?.enabled) return null;
  const box = h('div', { class: 'linkbox discordbox' });
  const tip = S.me.role === 'admin' ? ' As an admin, turn on two-step login in Discord (User Settings → My Account).' : '';
  if (S.discord.connected) {
    box.append(
      h('div', { class: 'linkhint', text: `Discord login is on ✓ You can log in with Discord on any device. Your personal link still works too.${tip}` }),
      h('details', { class: 'risky' }, h('summary', { text: 'More actions' }),
        h('p', { class: 'hint', text: 'Disconnecting turns off Discord login. You then need your personal link to log in.' }),
        h('div', { class: 'row' }, confirmButton('Disconnect Discord', 'Disconnect?', 'btn small danger', async () => {
        try {
          await api('DELETE', '/api/me/discord');
          S.discord.connected = false;
          box.replaceWith(discordBox() || '');
          toast('Discord disconnected');
        } catch (e) { toast(e.message, true); }
      }))));
  } else {
    box.append(
      h('div', { class: 'linkhint', text: `Connect your Discord account to log in with Discord on any device, without your link.${tip}` }),
      h('div', { class: 'row' }, h('a', { class: 'btn small primary', href: 'auth/discord/start?mode=connect' }, 'Connect Discord')));
  }
  return box;
}

async function showMyLink(slot) {
  try {
    const { link } = await api('GET', '/api/me/link');
    if (link) return linkBox(S.me.name, link, slot, 'Send it only to yourself, for example to your own phone or computer. Anyone with this link can log in as you.', 'My personal team calendar login link. Only for me, don’t forward it.');
    slot.replaceChildren(h('div', { class: 'linkbox' },
      h('div', { class: 'linkhint', text: 'Your link was created before links could be shown again. Create a new one: your old link stops working, but devices where you are logged in stay logged in.' }),
      h('div', { class: 'row' },
        confirmButton('Create new link', 'Old link stops working. Sure?', 'btn small primary', async () => {
          try {
            const r = await api('POST', '/api/me/link');
            linkBox(S.me.name, r.link, slot, 'Send it only to yourself, for example to your own phone or computer. Anyone with this link can log in as you.', 'My personal team calendar login link. Only for me, don’t forward it.');
          } catch (e) { toast(e.message, true); }
        }),
        h('button', { class: 'btn small', onclick: () => slot.replaceChildren() }, 'Hide'))));
  } catch (e) {
    toast(e.message, true);
  }
}

// ---------- Admin ----------
// ---------- match requests from the public link (admins) ----------
const sentAt = (sqlUtc) => {
  const d = new Date(sqlUtc.replace(' ', 'T') + 'Z');
  return `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const REQUEST_STATUS = { open: 'New', accepted: 'Booked', declined: 'Declined', cancelled: 'Cancelled' };
/** Handled = nothing left to do: declined, cancelled, or an "another time" request marked done. */
const isHandled = (r) => r.status === 'declined' || r.status === 'cancelled' || (r.status === 'accepted' && !r.time);

/** One request: when, who, contact, note, and what an admin can do with it. */
function requestRow(r) {
  const setStatus = (status, msg) => async () => {
    try {
      await api('PATCH', `/api/admin/requests/${r.id}`, { status });
      toast(msg);
      render();
    } catch (e) { toast(e.message, true); }
  };
  const when = r.time ? `${WD[isoWd(r.date)]} ${fmt(r.date)} ${r.time}` : 'Another time';
  const label = r.status === 'accepted' && !r.time ? 'Done' : REQUEST_STATUS[r.status];
  return h('div', { class: 'reqrow' + (isHandled(r) ? ' done' : '') },
    h('div', { class: 'reqhead' }, h('b', { text: when }), h('span', { class: `badge req-${r.status}`, text: label })),
    h('div', { class: 'reqteam', text: r.team_name }),
    h('div', { class: 'reqmeta', text: (r.contact ? `Contact: ${r.contact}` : 'No contact given') + ` · Sent ${sentAt(r.created_at)}` + (r.decided_by ? ` · ${label} by ${r.decided_by}` : '') }),
    r.note ? h('div', { class: 'reqnote', text: `“${r.note}”` }) : null,
    !isHandled(r) && h('div', { class: 'row' },
      r.status === 'open' && h('button', { class: 'btn small primary', onclick: setStatus('accepted', r.time ? 'Booked ✓' : 'Done ✓') }, r.time ? 'Accept' : 'Mark done'),
      r.status === 'open' && confirmButton('Decline', 'Decline?', 'btn small', setStatus('declined', 'Declined')),
      r.status === 'accepted' && r.time && confirmButton('Cancel booking', 'Cancel it?', 'btn small danger', setStatus('cancelled', 'Booking cancelled')),
      r.contact && h('button', { class: 'btn small', onclick: () => copyText(r.contact) }, 'Copy contact')));
}

/** "Match requests" at the top of Admin. Hidden when the public link is off and there's nothing to show. */
/** "Add booking": for a match agreed somewhere else (e.g. Discord). Any date and start time, e.g. 20:15. */
function bookingForm(slot) {
  const button = () => h('button', { class: 'btn small', type: 'button', onclick: () => {
    slot.replaceChildren(form());
    slot.querySelector('input')?.focus();
  } }, 'Add booking');
  const form = () => {
    const team = h('input', { type: 'text', id: 'bk-team', maxlength: 40, required: true, autocomplete: 'off' });
    const date = h('input', { type: 'date', id: 'bk-date', required: true, value: S.today });
    const time = h('input', { type: 'text', id: 'bk-time', required: true, placeholder: '20:00', maxlength: 5, pattern: '[0-2][0-9]:[0-5][0-9]', autocomplete: 'off' });
    const note = h('input', { type: 'text', id: 'bk-note', maxlength: 300, autocomplete: 'off' });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('POST', '/api/admin/requests', { team_name: team.value, date: date.value, time: time.value.trim(), note: note.value });
        toast('Booked ✓');
        render();
      } catch (err) { toast(err.message, true); }
    } },
      h('label', { for: 'bk-team', text: 'Opponent team' }), team,
      h('label', { for: 'bk-date', text: 'Date' }), date,
      h('label', { for: 'bk-time', text: 'Start time (HH:MM)' }), time,
      h('label', { for: 'bk-note', text: 'Note (optional)' }), note,
      h('div', { class: 'row formactions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => slot.replaceChildren(button()) }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit' }, 'Book')));
  };
  slot.replaceChildren(button());
  return slot;
}

async function requestsSection() {
  const { requests } = await api('GET', '/api/admin/requests');
  setRequestCount(requests.filter((r) => r.status === 'open').length);
  const active = requests.filter((r) => !isHandled(r));
  const done = requests.filter(isHandled);
  return h('div', {},
    h('h2', { text: 'Matches' }),
    h('div', { class: 'card' },
      active.length ? active.map(requestRow) : h('p', { class: 'hint', text: 'No open requests or bookings. Other teams send requests from the public link.' }),
      done.length ? h('details', { class: 'help' }, h('summary', { text: `Recently handled (${done.length})` }), done.map(requestRow)) : null,
      bookingForm(h('div', { class: 'addmember' }))));
}

async function adminView() {
  const [{ members, discord_login: discordLogin }, { keys }, pub] = await Promise.all([api('GET', '/api/admin/members'), api('GET', '/api/admin/api-keys'), api('GET', '/api/admin/public-link'), loadSeasons(true)]);
  S.members = members.filter((m) => m.active);
  const wrap = h('div');
  const refresh = async () => { await loadSeasons(true); render(); };
  const run = (fn) => async (e) => { e?.preventDefault?.(); try { await fn(e); } catch (err) { toast(err.message, true); } };

  wrap.append(await requestsSection());

  // Team settings: rarely changed, so shown as a short summary with an Edit button.
  const teamSlot = h('div');
  const teamSummary = () => h('div', { class: 'card teamsummary' },
    h('div', { class: 'info' },
      h('div', { class: 'title', text: S.team.name }),
      h('div', { class: 'who', text: `${S.team.min_players} players per match · ${S.team.timezone}` })),
    h('button', { class: 'btn small', onclick: () => teamSlot.replaceChildren(teamForm()) }, 'Edit'));
  const teamForm = () => {
    const tName = h('input', { type: 'text', id: 'team-name', value: S.team.name, maxlength: 32 });
    const tMin = h('input', { type: 'number', id: 'team-min', min: 1, max: 20, value: S.team.min_players });
    const tTz = h('input', { type: 'text', id: 'team-tz', value: S.team.timezone });
    return h('form', { class: 'card', onsubmit: run(async () => {
      const r = await api('PATCH', '/api/admin/team', { name: tName.value, min_players: Number(tMin.value), timezone: tTz.value });
      S.team = r.team; $('teamName').textContent = S.team.name; toast('Team saved ✓');
      teamSlot.replaceChildren(teamSummary());
    }) },
      h('label', { for: 'team-name', text: 'Team name' }), tName,
      h('label', { for: 'team-min', text: 'Players needed for a match' }), tMin,
      h('p', { class: 'hint formhint', text: 'A start time counts as playable when this many players are available.' }),
      h('label', { for: 'team-tz', text: 'Time zone' }), tTz,
      h('div', { class: 'row formactions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => teamSlot.replaceChildren(teamSummary()) }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit' }, 'Save')),
    );
  };
  teamSlot.append(teamSummary());
  wrap.append(h('h2', { text: 'Team' }), teamSlot);

  // Members
  // "Add new player" opens the form only when needed.
  const addSlot = h('div', { class: 'addmember' });
  const addButton = () => h('button', { class: 'btn small', type: 'button', onclick: () => {
    addSlot.replaceChildren(addForm());
    addSlot.querySelector('input')?.focus();
  } }, 'Add new player');
  const addForm = () => {
    const newName = h('input', { type: 'text', id: 'new-member-name', maxlength: 32, required: true, autocomplete: 'off' });
    const newRole = h('select', { id: 'new-member-role' }, h('option', { value: 'player' }, 'Player'), h('option', { value: 'admin' }, 'Admin'));
    return h('form', { onsubmit: run(async () => {
      const r = await api('POST', '/api/admin/members', { name: newName.value, role: newRole.value });
      S.members = [];
      S.pendingLink = { id: r.member.id, link: r.link, invite: r.invite, invite_expires: r.invite_expires };
      await render();
    }) },
      h('label', { for: 'new-member-name', text: 'Nickname' }), newName,
      h('label', { for: 'new-member-role', text: 'Role' }), newRole,
      h('div', { class: 'row formactions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => addSlot.replaceChildren(addButton()) }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit' }, 'Add')));
  };
  addSlot.append(addButton());
  const pending = S.pendingLink;
  S.pendingLink = null;
  const afterRender = [];
  const memberCard = h('div', { class: 'card' },
    members.map((m) => {
      const slot = h('div', { class: 'linkslot' });
      if (pending && pending.id === m.id) {
        afterRender.push(() => (pending.invite ? inviteBox(m.name, pending.invite, pending.invite_expires, slot) : linkBox(m.name, pending.link, slot)));
      }
      const inviteOpen = m.invite_expires && !m.discord_connected;
      const isMe = m.id === S.me.id;
      return h('div', { class: 'member' + (m.active ? '' : ' inactive') },
        h('span', { class: 'nm' }, m.name + (isMe ? ' (you)' : '') + (m.role === 'admin' ? ' ★' : '') + (m.has_password ? ' 🔑' : ''),
          h('span', { class: 'discord' + (m.discord_username ? '' : ' missing'), text: m.discord_username ? `@${m.discord_username}` : 'no Discord username' }),
          m.discord_connected ? h('span', { class: 'dlogin', text: 'Discord login connected' }) : null,
          inviteOpen ? h('span', { class: 'dlogin', text: `Discord invite open until ${dayMonth(m.invite_expires)}` }) : null),
        // Your own name, link and Discord live in Profile, so your row only links there.
        isMe && h('button', { class: 'btn small', onclick: () => setTab('profile') }, 'Edit in Profile'),
        // Everyday actions first. Ones that log someone out or change their access sit under "More actions".
        !isMe && h('button', { class: 'btn small', onclick: () => {
          if (slot.firstChild?.classList?.contains('namebox')) return slot.replaceChildren();
          slot.replaceChildren(nameForm(m, '', async (change) => {
            const r = await api('PATCH', `/api/admin/members/${m.id}`, change);
            if (m.id === S.me.id) { Object.assign(S.me, r.member); showWho(); }
            S.members = []; toast('Saved ✓'); render();
          }, () => slot.replaceChildren()));
        } }, 'Edit name'),
        !isMe && m.active && h('button', { class: 'btn small', onclick: run(async () => {
          if (slot.firstChild && !slot.firstChild.classList?.contains('namebox')) return slot.replaceChildren();
          const r = await api('GET', `/api/admin/members/${m.id}/link`);
          if (r.link) linkBox(m.name, r.link, slot);
          else slot.replaceChildren(h('div', { class: 'linkbox' }, h('div', { class: 'linkhint', text: `${m.name}'s link was created before links could be shown again. Use "New link" to make one (this logs them out everywhere).` })));
        }) }, 'Show link'),
        discordLogin && m.active && !isMe ? confirmButton(m.discord_connected ? 'New invite' : 'Discord invite', 'Make invite?', 'btn small', run(async () => {
          const r = await api('POST', `/api/admin/members/${m.id}/invite`);
          inviteBox(m.name, r.invite, r.invite_expires, slot);
        })) : null,
        !m.active && h('button', { class: 'btn small', onclick: run(async () => { await api('PATCH', `/api/admin/members/${m.id}`, { active: true }); S.members = []; render(); }) }, 'Activate'),
        h('details', { class: 'risky' }, h('summary', { text: 'More actions' }),
          h('p', { class: 'hint', text: 'These can log someone out or change what they can do.' }),
          h('div', { class: 'row' },
            m.role === 'admin'
              // Taking away admin rights also removes their admin password, so ask first.
              ? confirmButton('Make player', m.id === S.me.id ? 'Remove YOUR admin?' : 'Remove admin?', 'btn small', run(async () => {
                await api('PATCH', `/api/admin/members/${m.id}`, { role: 'player' });
                if (m.id === S.me.id) return location.replace(location.pathname); // you are no longer an admin
                render();
              }))
              : h('button', { class: 'btn small', onclick: run(async () => { await api('PATCH', `/api/admin/members/${m.id}`, { role: 'admin' }); render(); }) }, 'Make admin'),
            m.has_password ?confirmButton('Password off', 'Turn off password?', 'btn small', run(async () => {
              await api('PATCH', `/api/admin/members/${m.id}`, { password_off: true }); render();
            })) : null,
            m.discord_connected ? confirmButton('Disconnect Discord', 'Disconnect?', 'btn small danger', run(async () => {
              await api('DELETE', `/api/admin/members/${m.id}/discord`); render();
            })) : null,
            m.active && confirmButton('New link', 'Old link stops working. Sure?', 'btn small danger', run(async () => {
              const r = await api('POST', `/api/admin/members/${m.id}/link`); linkBox(m.name, r.link, slot);
            })),
            m.active && confirmButton('Deactivate', 'Log them out?', 'btn small danger', run(async () => {
              await api('PATCH', `/api/admin/members/${m.id}`, { active: false }); S.members = []; render();
            })),
            !m.active && confirmButton('Delete', 'Delete forever?', 'btn small danger', run(async () => {
              await api('DELETE', `/api/admin/members/${m.id}`); render();
            }))),
        ),
        slot,
      );
    }),
    addSlot,
  );
  wrap.append(h('h2', { text: 'Members' }), h('p', { class: 'hint', text: 'Deactivated members are hidden from the calendar and cannot log in. Their history is kept until you delete them.' }), memberCard);
  setTimeout(() => afterRender.forEach((f) => f()), 0);

  // Seasons
  wrap.append(h('h2', { text: 'Seasons' }));
  if (S.seasons.length) {
    const auto = S.activeSeasonId === null;
    const current = season();
    const pick = h('select', { 'aria-label': 'Active season', onchange: run(async (e) => {
      const v = e.target.value;
      await api('PATCH', '/api/admin/team', { active_season_id: v === 'auto' ? null : Number(v) });
      toast('Active season saved ✓');
      await refresh();
    }) },
      h('option', { value: 'auto', selected: auto }, `Automatic by date${auto && current ? ` (now: ${current.name})` : ''}`),
      S.seasons.map((x) => h('option', { value: x.id, selected: !auto && x.id === S.activeSeasonId }, `${x.name} (${fmt(x.start_date)}${x.start_date.slice(0, 4)} – ${fmt(x.end_date)}${x.end_date.slice(0, 4)})`)));
    wrap.append(h('div', { class: 'card' },
      h('label', { text: 'Active season (what everyone sees, and what bots read)' }), pick,
      h('p', { class: 'hint', text: 'Automatic picks the season running today, or the next one coming. Choose a season to switch everyone to it, e.g. to start filling in next season early.' })));
  }
  for (const s of S.seasons) wrap.append(seasonForm(s, refresh, run));
  const last = S.seasons[S.seasons.length - 1];
  const nextStart = last ? addDays(last.end_date, 1) : mondayOf(S.today);
  wrap.append(h('details', { class: 'card' }, h('summary', { text: '＋ New season' }),
    seasonForm({ name: '', start_date: nextStart, end_date: addDays(nextStart, 7 * 16 - 1), slot_times: last?.slot_times || ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'], weekdays: last?.weekdays || [1, 2, 3, 4, 5, 6, 7] }, refresh, run)));

  wrap.append(publicLinkSection(pub, run));

  // API keys
  const keyName = h('input', { type: 'text', placeholder: 'e.g. Discord reminder bot', maxlength: 32, required: true });
  const keyOut = h('div');
  wrap.append(h('h2', { text: 'API keys (bots / AI)' }),
    h('p', { class: 'hint', text: 'Read-only keys for reminder bots or an AI assistant. They can read the team overview, nothing else.' }),
    h('div', { class: 'card' },
      keys.map((k) => h('div', { class: 'member' },
        h('span', { class: 'nm', text: k.name }), h('span', { class: 'badge', text: k.last_used_at ? `used ${k.last_used_at.slice(0, 10)}` : 'never used' }),
        confirmButton('Revoke', 'Revoke key?', 'btn small danger', run(async () => { await api('DELETE', `/api/admin/api-keys/${k.id}`); render(); })))),
      h('form', { class: 'row', onsubmit: run(async () => {
        const r = await api('POST', '/api/admin/api-keys', { name: keyName.value });
        keyName.value = '';
        keyOut.replaceChildren(h('div', { class: 'linkbox' }, h('div', { text: 'Copy now, it is shown only once:' }), h('div', { text: r.key }),
          h('pre', { class: 'code', text: `curl -H "Authorization: Bearer ${r.key}" ${appUrl('/api/v1/reminders')}` })));
      }) }, h('div', { class: 'spacer' }, keyName), h('button', { class: 'btn primary', type: 'submit' }, 'Create')),
      keyOut));
  return wrap;
}

// Admin: the public availability link. Anyone with it sees which start times have enough players
// in one week (no names). The admin picks the week, or leaves it on automatic (this week).
function publicLinkSection(pub, run) {
  const card = h('div', { class: 'card' });
  const draw = (p) => {
    const thisWeek = mondayOf(S.today);
    const lastDay = S.seasons.reduce((m, x) => (x.end_date > m ? x.end_date : m), S.today);
    const weeks = [];
    for (let w = thisWeek; w <= lastDay && weeks.length < 60; w = addDays(w, 7)) weeks.push(w);
    if (p.week && p.week > thisWeek && !weeks.includes(p.week)) weeks.push(p.week);
    const weekLabel = (w) => `Week ${weekNo(w)} · ${fmt(w)}–${fmt(addDays(w, 6))}`;
    const auto = !p.week || p.week <= thisWeek;
    const pick = h('select', { 'aria-label': 'Week shown on the public page', onchange: run(async (e) => {
      const v = e.target.value;
      draw(await api('PATCH', '/api/admin/public-link', { week: v === 'auto' ? null : v }));
      toast('Week saved ✓');
    }) },
      h('option', { value: 'auto', selected: auto }, `Automatic: this week (${weekLabel(thisWeek)})`),
      weeks.filter((w) => w !== thisWeek).map((w) => h('option', { value: w, selected: !auto && w === p.week }, weekLabel(w))));

    const make = async () => { draw(await api('POST', '/api/admin/public-link')); toast('Link ready ✓'); };
    let linkPart;
    if (!p.enabled) {
      linkPart = h('div', { class: 'row' }, h('span', { class: 'hint spacer', text: 'Off. Nobody outside the team can see your times.' }),
        h('button', { class: 'btn primary', onclick: run(make) }, 'Create link'));
    } else {
      const field = p.link ? h('input', { type: 'text', readonly: true, value: p.link, class: 'linkfield', 'aria-label': 'Public availability link', onfocus: (e) => e.target.select() }) : null;
      linkPart = h('div', {},
        field || h('p', { class: 'hint', text: 'The link is on, but it can’t be shown on this server. Make a new link to see it.' }),
        h('div', { class: 'row' },
          p.link ? h('button', { class: 'btn small primary', onclick: () => copyText(p.link) }, 'Copy') : null,
          p.link && navigator.share ? h('button', { class: 'btn small', onclick: () => navigator.share({ title: `${S.team.name} availability`, url: p.link }).catch(() => {}) }, 'Share…') : null,
          p.link ? h('a', { class: 'btn small', href: p.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null,
          h('span', { class: 'spacer' }),
          confirmButton('New link', 'Old link stops working. Sure?', 'btn small', run(make)),
          confirmButton('Turn off', 'Turn off link?', 'btn small danger', run(async () => { draw(await api('DELETE', '/api/admin/public-link')); toast('Link turned off'); }))));
    }
    card.replaceChildren(
      h('p', { class: 'hint', text: `Share this with other teams. It shows only the start times when ${S.team.min_players}+ players are available, for one week. No names.` }),
      linkPart,
      h('label', { text: 'Week shown' }), pick,
    );
  };
  draw(pub);
  return h('div', {}, h('h2', { text: 'Public availability link' }), card);
}

function seasonForm(s, refresh, run) {
  const isNew = !s.id;
  const name = h('input', { type: 'text', value: s.name, placeholder: 'e.g. Spring 2027', maxlength: 32, required: true });
  const start = h('input', { type: 'date', value: s.start_date, required: true });
  const end = h('input', { type: 'date', value: s.end_date, required: true });
  const times = new Set(s.slot_times);
  const days = new Set(s.weekdays);
  const timeChips = h('div', { class: 'chips' });
  const drawTimes = () => timeChips.replaceChildren(...ALL_TIMES.map((t) => h('button', { type: 'button', class: 'chip' + (times.has(t) ? ' on' : ''), onclick: () => { times.has(t) ? times.delete(t) : times.add(t); drawTimes(); } }, t)));
  drawTimes();
  const dayChips = h('div', { class: 'chips' });
  const drawDays = () => dayChips.replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map((d) => h('button', { type: 'button', class: 'chip' + (days.has(d) ? ' on' : ''), onclick: () => { days.has(d) ? days.delete(d) : days.add(d); drawDays(); } }, WD[d])));
  drawDays();
  const body = () => ({ name: name.value, start_date: start.value, end_date: end.value, slot_times: [...times].sort(), weekdays: [...days].sort() });
  const heading = isNew ? null : h('div', { class: 'dayhead' },
    h('span', { class: 'd', text: s.name }),
    s.id === S.seasonId ? h('span', { class: 'badge ok', text: S.activeSeasonId === null ? 'Active (automatic)' : 'Active' }) : null);
  const form = h('form', { class: isNew ? '' : 'card', onsubmit: run(async () => {
    if (isNew) await api('POST', '/api/admin/seasons', body());
    else await api('PATCH', `/api/admin/seasons/${s.id}`, body());
    toast('Season saved ✓');
    await refresh();
  }) },
    heading,
    h('label', { text: 'Name' }), name,
    h('div', { class: 'grid2' }, h('div', {}, h('label', { text: 'Starts' }), start), h('div', {}, h('label', { text: 'Ends' }), end)),
    h('label', { text: 'Game days' }), dayChips,
    h('label', { text: 'Start times' }), timeChips,
    h('div', { class: 'row' },
      !isNew && confirmButton('Delete', 'Delete season?', 'btn danger', run(async () => {
        await api('DELETE', `/api/admin/seasons/${s.id}`); await refresh();
      })),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary', type: 'submit' }, isNew ? 'Create season' : 'Save')),
  );
  return form;
}

boot();
