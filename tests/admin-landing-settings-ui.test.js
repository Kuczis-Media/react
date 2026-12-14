'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const delivery = require('../public/assets/js/landing-delivery-model.js');
const SHA = 'a'.repeat(40), NEXT_SHA = 'b'.repeat(40);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function waitFor(check) {
  for (let count = 0; count < 100 && !check(); count++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(check(), 'UI operation completed');
}
function fixture(t, options = {}) {
  const dom = new JSDOM(options.legacy ? read('public/members/module/studio/admin/index.html') : '<main><div id="settings"></div></main>', {
    url: 'https://course.example/members/module/studio/landing/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window, calls = [], confirmations = [], auth = [];
  let settings = delivery.normalize(options.settings || {}), sha = SHA;
  w.ChemAuth = { getAccessToken: async input => { auth.push(input); return 'test-only-token'; } };
  w.confirm = message => { confirmations.push(message); return options.confirm !== false; };
  w.fetch = async (url, input = {}) => {
    calls.push({ url, ...input, body: input.body ? JSON.parse(input.body) : null });
    if (options.request) return options.request(calls.at(-1));
    if (input.method === 'PUT') { settings = calls.at(-1).body.settings; sha = NEXT_SHA; }
    return { ok: true, json: async () => ({ settings, sha, configUrl: delivery.rawUrl(settings.target) }) };
  };
  w.eval(read('public/assets/js/landing-delivery-model.js'));
  w.eval(read('public/assets/js/admin-landing-settings.js'));
  const host = w.document.getElementById('settings');
  const controller = options.legacy ? w.NextMedAdminLanding : w.NextMedAdminLanding.mount(host, options.mount || {});
  t.after(() => w.close());
  return {
    w, d: w.document, calls, auth, confirmations, controller, host,
    submit() { w.document.getElementById('landing-delivery-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); },
    change(id, value) { const field = w.document.getElementById(id); field.value = value; field.dispatchEvent(new w.Event('input', { bubbles: true })); return field; }
  };
}

test('publication settings mount lazily and repeated tab entry shares one load without additional listeners', async t => {
  const gate = deferred(), h = fixture(t, { request: async () => { await gate.promise; return { ok: true, json: async () => ({ settings: delivery.normalize(), sha: SHA }) }; } });
  assert.equal(h.calls.length, 0, 'Mounting or showing a tab never publishes or requests settings');
  assert.equal(h.w.NextMedAdminLanding.mount(h.host), h.controller);
  assert.equal(h.d.querySelectorAll('#landing-delivery-form').length, 1);
  const first = h.controller.load(), second = h.controller.load();
  assert.equal(first, second);
  await waitFor(() => h.calls.length === 1);
  assert.equal(h.calls[0].method, 'GET');
  assert.equal(h.calls[0].credentials, 'same-origin');
  assert.equal(h.calls[0].headers.Authorization, 'Bearer test-only-token');
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, true);
  gate.resolve(); await first; await h.controller.load();
  assert.equal(h.calls.length, 1);
  assert.equal(h.controller.hasUnsavedChanges(), false);
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, false);
});

test('the legacy admin page no longer mounts or requests a second publication form', async t => {
  const h = fixture(t, { legacy: true });
  assert.equal(h.calls.length, 0);
  await h.controller.load();
  assert.equal(h.calls.length, 0);
  assert.equal(h.d.getElementById('landing-delivery-form'), null);
  assert.equal(h.controller.hasUnsavedChanges(), false);
  assert.equal(h.d.querySelector('script[src="/assets/js/admin-landing-settings.js"]'), null);
});

test('saving a new route writes the current source cache and discards stale publication control before the next page load', async t => {
  const h = fixture(t); await h.controller.load();
  const checkedAt = Date.now(), oldPublication = { mode: 'static-github', version: '11111111-1111-4111-8111-111111111111' };
  for (const key of ['nextmed.landing.route.v1', 'nextmed.landing.route.v2']) h.w.localStorage.setItem(key, JSON.stringify({ settings: delivery.normalize(), checkedAt }));
  for (const key of ['nextmed.landing.publication.v1', 'nextmed.landing.publication.v2']) h.w.localStorage.setItem(key, JSON.stringify({ publication: oldPublication, checkedAt }));
  for (const key of ['chem.landing.public.v3', 'chem.landing.public.v2', 'nextmed.site-brand.v1']) h.w.localStorage.setItem(key, '{}');
  h.change('landing-config-location', 'school/site/new-start.json'); h.submit();
  await waitFor(() => h.calls.length === 2 && !h.controller.isBusy());
  const route = JSON.parse(h.w.localStorage.getItem('nextmed.landing.route.v2'));
  assert.equal(route.settings.target.repository, 'school/site'); assert.equal(route.settings.target.path, 'new-start.json');
  for (const key of ['nextmed.landing.route.v1', 'nextmed.landing.publication.v1', 'nextmed.landing.publication.v2', 'chem.landing.public.v3', 'chem.landing.public.v2', 'nextmed.site-brand.v1']) assert.equal(h.w.localStorage.getItem(key), null, key);
  const requests = [], newPublication = { mode: 'static-github', version: '22222222-2222-4222-8222-222222222222' };
  h.w.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ settings: route.settings, publication: newPublication }) };
  };
  h.w.eval(read('public/assets/js/landing-source.js'));
  const source = await h.w.NextMedLandingSource.ready;
  assert.equal(requests.length, 1); assert.equal(requests[0].url, delivery.BOOTSTRAP_URL); assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(source.target.path, 'new-start.json'); assert.equal(source.publication.version, newPublication.version);
  assert.equal(JSON.parse(h.w.localStorage.getItem('nextmed.landing.publication.v2')).publication.version, newPublication.version);
});

test('Gitea metadata and raw URLs survive editing the destination and copying its address', async t => {
  const settings = { target: { provider: 'gitea', baseUrl: 'https://git.example', repository: 'school/site', ref: 'main', path: 'landing/config.json' } };
  const h = fixture(t, { settings }); await h.controller.load();
  h.change('landing-config-location', 'school/site/pages/home.json');
  h.change('landing-config-ref', 'release/site');
  assert.equal(h.d.getElementById('landing-config-url').value, 'https://git.example/school/site/raw/branch/release%2Fsite/pages/home.json');
  const copied = []; Object.defineProperty(h.w.navigator, 'clipboard', { value: { writeText: async value => copied.push(value) } });
  h.d.getElementById('landing-config-copy').click();
  assert.equal(copied[0], h.d.getElementById('landing-config-url').value);
  h.submit(); await waitFor(() => h.calls.length === 2 && !h.d.getElementById('landing-delivery-fields').disabled);
  assert.equal(h.calls[1].body.settings.target.provider, 'gitea');
  assert.equal(h.calls[1].body.settings.target.baseUrl, 'https://git.example');
  assert.ok(h.calls.every(call => call.url === '/.netlify/functions/admin-landing-settings'));
});

test('saving settings awaits metadata refresh, preserves the exact SHA and never saves or publishes a page', async t => {
  const refreshed = deferred(), saved = [];
  const h = fixture(t, { mount: { onSaved: async payload => { saved.push(payload); await refreshed.promise; } } });
  await h.controller.load();
  h.change('landing-config-location', 'school/site/pages/home.json');
  h.submit(); h.submit();
  await waitFor(() => saved.length === 1);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].body.expectedSha, SHA);
  assert.deepEqual(Object.keys(h.calls[1].body).sort(), ['expectedSha', 'settings']);
  assert.equal(h.auth[1].forceRefresh, true);
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, true);
  assert.equal(saved[0].sha, NEXT_SHA);
  refreshed.resolve(); await waitFor(() => !h.d.getElementById('landing-delivery-fields').disabled);
  assert.equal(h.controller.hasUnsavedChanges(), false);
  assert.match(h.d.getElementById('landing-settings-status').textContent, /treść szkicu pozostaje bez zmian/);
  assert.ok(h.calls.every(call => call.url === '/.netlify/functions/admin-landing-settings'));
});

test('redirect changes require confirmation and invalid or looping URLs never reach the server', async t => {
  const h = fixture(t, { confirm: false }); await h.controller.load();
  const enabled = h.d.getElementById('landing-external-enabled'); enabled.checked = true;
  h.change('landing-external-url', 'https://start.example');
  h.submit();
  assert.equal(h.calls.length, 1);
  assert.match(h.confirmations[0], /Odwiedzający stronę główną zostaną przekierowani na https:\/\/start\.example\//);
  assert.equal(h.controller.hasUnsavedChanges(), true);
  h.w.confirm = () => true;
  h.change('landing-external-url', 'https://course.example'); h.submit();
  assert.equal(h.calls.length, 1); assert.match(h.d.getElementById('landing-settings-status').textContent, /pętlę/);
  h.change('landing-external-url', 'javascript:alert(1)'); h.submit();
  assert.equal(h.calls.length, 1); assert.match(h.d.getElementById('landing-settings-status').textContent, /HTTPS/);
});

test('a conflict preserves the settings draft and reloading only discards it after confirmation', async t => {
  let reads = 0;
  const h = fixture(t, { request: async call => call.method === 'PUT'
    ? { ok: false, json: async () => ({ error: 'LANDING_CONFLICT' }) }
    : { ok: true, json: async () => ({ settings: delivery.normalize(), sha: ++reads === 1 ? SHA : NEXT_SHA }) } });
  await h.controller.load();
  const location = h.change('landing-config-location', 'school/site/unsaved.json');
  h.submit(); await waitFor(() => h.d.getElementById('landing-settings-status').textContent.includes('innej karcie'));
  assert.equal(location.value, 'school/site/unsaved.json');
  assert.equal(h.controller.hasUnsavedChanges(), true);
  h.w.confirm = () => false; h.d.getElementById('landing-settings-reload').click();
  assert.equal(reads, 1); assert.equal(location.value, 'school/site/unsaved.json');
  h.w.confirm = () => true; h.d.getElementById('landing-settings-reload').click(); await waitFor(() => reads === 2 && !h.d.getElementById('landing-delivery-fields').disabled);
  assert.equal(h.controller.hasUnsavedChanges(), false);
  h.submit(); await waitFor(() => h.calls.length === 4);
  assert.equal(h.calls[3].body.expectedSha, NEXT_SHA);
});

test('an optional repository failure is retryable and metadata-refresh failure never claims that the successful PUT failed', async t => {
  let fail = true;
  const h = fixture(t, { request: async call => fail
    ? { ok: false, json: async () => ({ error: 'SITE_ASSETS_NOT_CONFIGURED' }) }
    : { ok: true, json: async () => ({ settings: delivery.normalize(), sha: call.method === 'PUT' ? NEXT_SHA : SHA }) },
    mount: { onSaved: async () => { throw Error('metadata offline'); } } });
  await h.controller.load();
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, true);
  assert.match(h.d.getElementById('landing-settings-status').textContent, /Publikacja na platformie może działać/);
  fail = false; await h.controller.load(true);
  h.change('landing-config-location', 'school/site/config.json'); h.submit();
  await waitFor(() => h.d.getElementById('landing-settings-status').textContent.includes('Ustawienia zapisano. Nie udało się odświeżyć'));
  assert.equal(h.controller.hasUnsavedChanges(), false);
  assert.equal(h.d.getElementById('landing-settings-status').dataset.state, 'error');
  assert.equal(h.calls.filter(call => call.method === 'PUT').length, 1);
});

test('state notifications synchronously expose dirty fields and hold busy through the complete settings and metadata write', async t => {
  const get = deferred(), put = deferred(), metadata = deferred(), states = [];
  let h, metadataStarted = false;
  h = fixture(t, {
    request: async call => {
      await (call.method === 'GET' ? get.promise : put.promise);
      return { ok: true, json: async () => ({ settings: call.body?.settings || delivery.normalize(), sha: call.method === 'GET' ? SHA : NEXT_SHA }) };
    },
    mount: {
      onStateChange() { states.push({ busy: h.controller.isBusy(), dirty: h.controller.hasUnsavedChanges() }); },
      async onSaved() { metadataStarted = true; await metadata.promise; }
    }
  });
  const opening = h.controller.load();
  assert.deepEqual(states.at(-1), { busy: true, dirty: false });
  assert.equal(h.w.NextMedAdminLanding.isBusy(), true);
  get.resolve(); await opening;
  assert.deepEqual(states.at(-1), { busy: false, dirty: false });

  const input = h.change('landing-config-location', 'school/site/new.json');
  assert.deepEqual(states.at(-1), { busy: false, dirty: true }, 'The parent can disable publication in the same input event');
  input.value = 'Kuczis-Media/logo/landing/config.json';
  input.dispatchEvent(new h.w.Event('change', { bubbles: true }));
  assert.deepEqual(states.at(-1), { busy: false, dirty: false });
  h.change('landing-config-location', 'school/site/new.json');
  h.submit();
  assert.deepEqual(states.at(-1), { busy: true, dirty: true }, 'Publication must be blocked before auth or fetch can yield');
  put.resolve(); await waitFor(() => metadataStarted);
  assert.deepEqual(states.at(-1), { busy: true, dirty: false }, 'A saved baseline cannot enable publication before metadata is refreshed');
  assert.equal(h.controller.isBusy(), true);
  metadata.resolve(); await waitFor(() => !h.controller.isBusy());
  assert.deepEqual(states.at(-1), { busy: false, dirty: false });
});

test('failed reads and writes notify the parent after clearing busy and retain unsaved settings on failure', async t => {
  const states = []; let h, failRead = true;
  h = fixture(t, {
    request: async call => call.method === 'PUT' || failRead
      ? { ok: false, json: async () => ({ error: 'SITE_ASSETS_TIMEOUT' }) }
      : { ok: true, json: async () => ({ settings: delivery.normalize(), sha: SHA }) },
    mount: { onStateChange() { states.push({ busy: h.controller.isBusy(), dirty: h.controller.hasUnsavedChanges() }); } }
  });
  await h.controller.load();
  assert.deepEqual(states, [{ busy: true, dirty: false }, { busy: false, dirty: false }]);
  failRead = false; await h.controller.load(true);
  h.change('landing-config-location', 'school/site/unsaved.json');
  h.submit(); await waitFor(() => !h.controller.isBusy());
  assert.deepEqual(states.at(-1), { busy: false, dirty: true });
  assert.equal(h.d.getElementById('landing-config-location').value, 'school/site/unsaved.json');
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, false);
});

test('explicit settings reload waits for fresh metadata before acknowledging the new route baseline', async t => {
  const metadata = deferred(), loaded = []; let reads = 0;
  const h = fixture(t, {
    request: async () => ({ ok: true, json: async () => ({ settings: delivery.normalize({ target: {
      repository: 'school/site', ref: 'main', path: ++reads === 1 ? 'old.json' : 'new.json'
    } }), sha: reads === 1 ? SHA : NEXT_SHA }) }),
    mount: { async onLoaded(payload) { loaded.push(payload); if (loaded.length === 2) await metadata.promise; } }
  });
  await h.controller.load();
  assert.equal(loaded.length, 1);
  const reload = h.controller.load(true);
  await waitFor(() => loaded.length === 2);
  assert.equal(loaded[1].sha, NEXT_SHA);
  assert.equal(h.d.getElementById('landing-config-location').value, 'school/site/new.json');
  assert.equal(h.controller.isBusy(), true, 'A clean loaded form cannot enable publishing against old metadata');
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, true);
  metadata.resolve(); await reload;
  assert.equal(h.controller.isBusy(), false);
  assert.equal(h.calls.filter(call => call.method === 'PUT').length, 0);
});

test('a failed metadata refresh after a settings read is reported without losing the loaded fields', async t => {
  const h = fixture(t, { mount: { async onLoaded() { throw Error('metadata unavailable'); } } });
  await h.controller.load();
  assert.equal(h.controller.isBusy(), false);
  assert.equal(h.d.getElementById('landing-config-location').value, 'Kuczis-Media/logo/landing/config.json');
  assert.match(h.d.getElementById('landing-settings-status').textContent, /Wczytano ustawienia.*Nie udało się odświeżyć/);
  assert.equal(h.d.getElementById('landing-settings-status').dataset.state, 'error');
  assert.equal(h.d.getElementById('landing-delivery-fields').disabled, false);
});

test('a lost PUT response keeps publication blocked even when every field matches the old baseline, until a confirmed read', async t => {
  let sha = SHA; const loaded = [];
  const h = fixture(t, {
    request: async call => {
      if (call.method === 'PUT') { sha = NEXT_SHA; throw new TypeError('Network response lost after commit'); }
      return { ok: true, json: async () => ({ settings: delivery.normalize(), sha }) };
    },
    mount: { onLoaded(payload) { loaded.push(payload.sha); } }
  });
  await h.controller.load();
  h.submit(); await waitFor(() => !h.controller.isBusy());
  assert.equal(h.controller.hasUnsavedChanges(), true, 'Unknown write outcome is distinct from unchanged text fields');
  assert.match(h.d.getElementById('landing-settings-status').textContent, /Nie potwierdzono aktualnej wersji ustawień/);
  h.change('landing-config-location', 'Kuczis-Media/logo/landing/config.json');
  assert.equal(h.controller.hasUnsavedChanges(), true, 'Reverting fields must not acknowledge an unconfirmed remote write');
  h.d.getElementById('landing-settings-reload').click(); await waitFor(() => loaded.length === 2 && !h.controller.isBusy());
  assert.deepEqual(loaded, [SHA, NEXT_SHA]);
  assert.equal(h.controller.hasUnsavedChanges(), false);
  assert.equal(h.calls.filter(call => call.method === 'PUT').length, 1);
});
