// Public availability page (opened with a secret share link, no login).
// Shows only which start times the team can play in one week: no names, no counts.
// Plain JS, no build step. Data goes into the DOM only via textContent.

const WD_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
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
const message = (title, text) => main.replaceChildren(h('div', { class: 'empty' }, h('h1', { text: title }), h('p', { text })));

async function load() {
  // The page is .../p/<token>; the API is .../api/public/<token> (relative, so it also works under a sub-path).
  const token = location.pathname.split('/').pop();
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

  const wrap = h('div', {},
    h('div', { class: 'weeknav' }, h('div', { class: 'label' },
      `Week ${weekNo(data.week_start)}`,
      h('small', { text: `${fmt(data.week_start)} – ${fmt(data.week_end)}` }))),
    h('p', { class: 'hint', text: `Times we can start a match (HH:MM, ${data.team.timezone} time).` }),
  );
  if (!data.days.length) {
    wrap.append(h('div', { class: 'empty', text: 'No game days left this week.' }));
  } else if (!data.days.some((d) => d.times.length)) {
    wrap.append(h('div', { class: 'card', text: 'No available times this week yet.' }));
  }
  for (const day of data.days) {
    wrap.append(h('div', { class: 'card' + (day.date === data.today ? ' today' : '') },
      h('div', { class: 'dayhead' }, h('span', { class: 'd', text: `${WD_LONG[day.weekday]} ${fmt(day.date)}` })),
      day.times.length
        ? h('div', { class: 'pubtimes' }, day.times.map((t) => h('span', { class: 'pill', text: t })))
        : h('div', { class: 'names', text: 'No times available' }),
    ));
  }
  main.replaceChildren(wrap);
}

load();
