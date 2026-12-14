'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('public/members/dashboard.js');
const destination = '/members/module/studio/landing/?tab=publication';
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

async function navigation(t, { admin = true, dashboard = false, query = '?tab=landing' } = {}) {
  const errors = [], redirects = [], requests = [], console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const page = dashboard ? 'public/members/index.html' : 'public/members/module/studio/admin/index.html';
  const base = dashboard ? '/members/' : '/members/module/studio/admin/';
  const dom = new JSDOM(read(page), { url: `https://course.test${base}${query}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} }); w.scrollTo = () => {};
  const user = { id: 'navigation-user', email: 'person@example.test', app_metadata: { roles: [admin ? 'admin' : 'active'] }, user_metadata: {}, jwt: async () => 'fixture-token' };
  w.ChemAuth = { ready: Promise.resolve({ available: true, authenticated: true, session: { ok: true } }), getUser: () => user, getAccessToken: async () => 'fixture-token' };
  w.testRedirect = url => redirects.push(url);
  w.NextMedAdminLanding = { load() { throw new Error('Legacy publication form must never load'); } };
  w.fetch = async url => {
    requests.push(String(url));
    return { ok: true, status: 200, json: async () => ({ users: [], forms: [], total: 0, pagination: { hasMore: false } }) };
  };
  const instrumented = source.replace(/window\.location\.(?:replace|assign)\(/g, 'window.testRedirect(')
    .replace(/  if \(document\.readyState === 'loading'\) document\.addEventListener\('DOMContentLoaded', init, \{ once: true \}\);\s*else init\(\);/, '  window.adminNavigationTest = { init, openAdminPanel };');
  assert.notEqual(instrumented, source); w.eval(instrumented); await w.adminNavigationTest.init(); await tick();
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return { w, d: w.document, requests, redirects };
}

test('the legacy Studio publication URL redirects to the unified workspace without loading another admin tool', async t => {
  const h = await navigation(t);
  assert.deepEqual(h.redirects, [destination]); assert.deepEqual(h.requests, []);
  assert.equal(h.d.querySelector('[data-admin-tab="landing"]'), null);
  assert.equal(h.d.querySelector('[data-admin-panel="landing"]'), null);
  assert.equal(h.d.getElementById('landing-delivery-form'), null);
  assert.equal(h.d.querySelector('script[src="/assets/js/admin-landing-settings.js"]'), null);
});

test('a student cannot use the legacy publication entry to bypass the administrator check', async t => {
  const h = await navigation(t, { admin: false });
  assert.deepEqual(h.redirects, []); assert.deepEqual(h.requests, []);
  assert.match(h.d.getElementById('studio-admin-access').textContent, /Brak dostępu/);
  assert.notEqual(h.d.body.dataset.adminReady, 'true');
});

test('the old dashboard publication link and programmatic admin entry go straight to the same workspace', async t => {
  const h = await navigation(t, { dashboard: true, query: '?admin=landing' });
  assert.deepEqual(h.redirects, [destination]); assert.deepEqual(h.requests, []);
  h.w.adminNavigationTest.openAdminPanel({ adminTab: 'landing' });
  assert.deepEqual(h.redirects, [destination, destination]); assert.deepEqual(h.requests, []);
});

test('remaining admin tabs keep keyboard navigation and legacy history entries still redirect', async t => {
  const h = await navigation(t, { query: '?tab=users' });
  assert.equal(h.d.querySelectorAll('[data-admin-tab]').length, 5);
  assert.equal(h.requests.length, 1); assert.match(h.requests[0], /admin-users/);
  h.d.getElementById('admin-tab-users').dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); await tick();
  assert.equal(h.w.location.search, '?tab=forms'); assert.equal(h.d.activeElement.id, 'admin-tab-forms');
  assert.equal(h.d.getElementById('admin-tab-forms').getAttribute('aria-selected'), 'true'); assert.equal(h.d.getElementById('admin-panel-forms').hidden, false);
  assert.equal(h.requests.length, 2); assert.match(h.requests[1], /admin-forms/);
  h.w.history.replaceState(null, '', '?tab=landing'); h.w.dispatchEvent(new h.w.PopStateEvent('popstate')); await tick();
  assert.deepEqual(h.redirects, [destination]); assert.equal(h.requests.length, 2);
});
