// The app hosted under a sub-path, e.g. https://example.fi/cs-kalenteri
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { addDays } from '../src/logic.js';

const BP = '/cs-kalenteri';
let t, boss, alice, cookie;

before(async () => {
  t = await startTestServer({ basePath: BP });
  boss = t.addMember('Boss', 'admin');
  alice = t.addMember('Alice');
});
after(() => t.close());

test('login link and redirects stay inside the sub-path', async () => {
  const r = await t.req('GET', `${BP}/l/${alice.token}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), `${BP}/`);
  const set = r.headers.get('set-cookie');
  assert.match(set, new RegExp(`Path=${BP}(;|$)`));
  cookie = set.split(';')[0];
  const bad = await t.req('GET', `${BP}/l/nope`);
  assert.equal(bad.headers.get('location'), `${BP}/?login=invalid`);
});

test('page, assets and API are served under the sub-path', async () => {
  assert.equal((await t.req('GET', `${BP}/`)).status, 200);
  assert.equal((await t.req('GET', `${BP}/app.js`)).status, 200);
  assert.equal((await t.req('GET', `${BP}/api/me`, { cookie })).status, 200);
  const put = await t.req('PUT', `${BP}/api/my`, { cookie, body: { days: [{ date: addDays(t.today, 1), available: ['20:00'] }] } });
  assert.equal(put.status, 200, put.text);
});

test('root and bare path redirect to the app, other paths are not served', async () => {
  assert.equal((await t.req('GET', BP)).headers.get('location'), `${BP}/`);
  assert.equal((await t.req('GET', '/')).headers.get('location'), `${BP}/`);
  for (const p of ['/api/me', '/app.js', '/cs-kalenteriX/api/me', '/l/whatever']) {
    assert.equal((await t.req('GET', p, { cookie })).status, 404, p);
  }
  assert.equal((await t.req('GET', '/healthz')).status, 200);
});

test('admin-created links include the sub-path', async () => {
  const c = await t.login(boss);
  const r = await t.req('POST', `${BP}/api/admin/members`, { cookie: c, body: { name: 'Newbie' } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.link.startsWith(`${t.origin}${BP}/l/`), r.json.link);
});

test('frontend uses only relative URLs (works under any sub-path)', async () => {
  const html = (await t.req('GET', `${BP}/`)).text;
  assert.ok(!/(href|src)="\//.test(html), 'index.html has a root-absolute link');
  const manifest = (await t.req('GET', `${BP}/manifest.webmanifest`)).json;
  assert.ok(!manifest.start_url.startsWith('/') && !manifest.icons[0].src.startsWith('/'));
  const js = (await t.req('GET', `${BP}/app.js`)).text;
  assert.ok(!/fetch\(\s*['"`]\//.test(js), 'app.js fetches a root-absolute URL directly');
  assert.ok(!/location\.origin/.test(js), 'app.js builds URLs from location.origin');
});

test('HEAD works under the sub-path', async () => {
  assert.equal((await t.req('HEAD', `${BP}/`)).status, 200);
  assert.equal((await t.req('HEAD', '/')).status, 302);
});
