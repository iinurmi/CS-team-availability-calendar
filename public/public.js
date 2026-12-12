// Public availability page (opened with a secret share link, no login).
// Shows the whole week as a calendar, with only the start times the team can play: no names, no counts.
// Opponents can tap a time to request a match, or suggest another time (docs/decisions/0016-match-requests.md).
// Plain JS, no build step. Data goes into the DOM only via textContent.

const WD_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v === false || v === null || v === undefined) continue;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid) el.append(kid);
  return el;
}
const addDays = (d, n) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const fmt = (d) => `${+d.slice(8, 10)}.${+d.slice(5, 7)}.`;
function weekNo(d) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y) / 86400000 + 1) / 7);
}

const main = document.getElementById('main');
let token = '';
const requestUrl = () => new URL(`../api/public/${encodeURIComponent(token)}/requests`, location.href);

/**
 * Request form. `slot` = { date, time } for a start time, or null for "suggest another time" (note required).
 * Shown inside `holder`; `done(message)` is called after a successful send.
 */
function requestForm(slot, holder, done, title) {
  const teamName = h('input', { type: 'text', id: 'rq-team', maxlength: 40, autocomplete: 'organization', required: true });
  const contact = h('input', { type: 'text', id: 'rq-contact', maxlength: 40, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const note = h('textarea', { id: 'rq-note', maxlength: 300, rows: 3, required: !slot });
  const error = h('p', { class: 'formerror', role: 'alert' });
  const sendBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Send request');
  const form = h('form', { class: 'reqform', onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = '';
    sendBtn.disabled = true;
    try {
      const res = await fetch(requestUrl(), {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(slot || {}), team_name: teamName.value, contact: contact.value, note: note.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sending didn’t work. Try again.');
      done();
    } catch (err) {
      error.textContent = err.message.charAt(0).toUpperCase() + err.message.slice(1);
      sendBtn.disabled = false;
    }
  } },
    h('p', { class: 'reqtitle', text: title }),
    h('label', { for: 'rq-team', text: 'Your team name' }), teamName,
    h('label', { for: 'rq-contact', text: 'Discord or other contact (optional)' }), contact,
    h('label', { for: 'rq-note', text: slot ? 'Note (optional)' : 'Which day or time would suit you?' }), note,
    slot ? h('p', { class: 'hint', text: 'For example “Could we start at 20:15?”' }) : null,
    error,
    h('div', { class: 'row' }, sendBtn, h('button', { class: 'btn', type: 'button', onclick: () => holder.replaceChildren() }, 'Cancel')));
  holder.replaceChildren(form);
  teamName.focus();
}
const message = (title, text) => main.replaceChildren(h('div', { class: 'empty' }, h('h1', { text: title }), h('p', { text })));

/** Load and draw the week. `notice` (an element) is kept at the top, e.g. "Request sent". */
async function load(notice) {
  // The page is .../p/<token>; the API is .../api/public/<token> (relative, so it also works under a sub-path).
  token = location.pathname.split('/').pop();
  let data;
  try {
    const res = await fetch(new URL(`../api/public/${encodeURIComponent(token)}`, location.href), { credentials: 'omit' });
    if (res.status === 404) return message('This link doesn’t work', 'It may have been turned off. Ask the team for a new link.');
    if (!res.ok) throw new Error();
    data = await res.json();
  } catch {
    return message('Could not load', 'Check your connection and reload the page.');
  }

  document.getElementById('teamName').textContent = data.team.name;
  document.title = `${data.team.name} · availability`;

  const byDate = Object.fromEntries(data.days.map((d) => [d.date, d]));
  const upcoming = data.days.filter((d) => !d.past);
  const shown = (d) => d.times.length + d.requested.length + d.booked.length > 0;
  const wrap = h('div', {},
    h('div', { class: 'weeknav' }, h('div', { class: 'label' },
      `Week ${weekNo(data.week_start)}`,
      h('small', { text: `${fmt(data.week_start)} – ${fmt(data.week_end)}` }))),
  );
  const sent = h('div', { class: 'sentnote', role: 'status' }, notice);
  wrap.append(sent);
  const thanks = (what) => () => {
    load(h('div', { class: 'card', text: `Request sent${what}. The team will confirm it with you.` }));
    window.scrollTo(0, 0);
  };
  if (upcoming.some((d) => d.times.length)) {
    wrap.append(h('p', { class: 'hint', text: 'We have a full team at the green times. Tap one to request a match.' }));
  } else if (upcoming.length && !upcoming.some(shown)) {
    wrap.append(h('p', { class: 'hint', text: 'No times yet this week. Check back later.' }));
  }
  // All seven days, so the page reads as a calendar even when there are no times.
  for (let i = 0; i < 7; i++) {
    const date = addDays(data.week_start, i);
    const day = byDate[date];
    const past = date < data.today;
    const status = past ? 'Past' : !day ? 'No games' : day.times.length ? 'Available' : shown(day) ? '' : 'No times yet';
    const formSlot = h('div', { class: 'formslot' });
    const label = `${WD_LONG[i + 1]} ${fmt(date)}`;
    const pills = !past && day && shown(day)
      ? h('div', { class: 'pubtimes' }, [
        ...day.times.map((t) => ({ t, kind: 'open' })),
        ...day.requested.map((t) => ({ t, kind: 'req' })),
        ...day.booked.map((t) => ({ t, kind: 'booked' })),
      ].sort((a, b) => a.t.localeCompare(b.t)).map(({ t, kind }) => (kind === 'open'
        ? h('button', { class: 'pill', type: 'button', 'aria-label': `Request a match on ${label} at ${t}`,
          onclick: () => requestForm({ date, time: t }, formSlot, thanks(` for ${label} ${t}`), `Request a match: ${label} at ${t}`) }, t)
        : h('span', { class: `pill ${kind}`, text: `${t} · ${kind === 'req' ? 'Requested' : 'Booked'}` }))))
      : null;
    wrap.append(h('div', { class: 'card pubday' + (date === data.today ? ' today' : '') + (past || !day ? ' quiet' : '') },
      h('div', { class: 'dayhead' },
        h('span', { class: 'd', text: label }),
        status ? h('span', { class: 's' + (status === 'Available' ? ' ok' : ''), text: status }) : null),
      pills, formSlot,
    ));
  }
  // A request that isn't one of the times above ("could you play Thursday?", "start at 20:15 on another day").
  const otherSlot = h('div', { class: 'formslot' });
  wrap.append(h('div', { class: 'othertime' },
    h('button', { class: 'btn', type: 'button', onclick: () => requestForm(null, otherSlot, thanks(''), 'Suggest another day or time') }, 'Suggest another time'),
    otherSlot));
  main.replaceChildren(wrap);
}

load();
