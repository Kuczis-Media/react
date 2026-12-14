'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const defaults = require('../public/assets/data/landing-default.json');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const response = (value, status = 200) => ({ ok: status < 400, status, json: async () => plain(value) });

async function workspace(t, query = '', fixture = {}) {
  const errors = [], requests = [], clipboard = [], downloads = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read('members/module/studio/landing/index.html'), { url: `https://course.test/members/module/studio/landing/${query}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, d = w.document;
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, href: this.href }); };
  const blobs = new Map(); let blobId = 0;
  w.URL.createObjectURL = blob => { const url = `blob:test-${++blobId}`; blobs.set(url, blob); return url; };
  w.URL.revokeObjectURL = () => {};
  w.navigator.clipboard = { async writeText(value) { clipboard.push(value); } };
  w.confirm = () => true;
  const user = { id: 'workspace-admin', app_metadata: { roles: ['admin'] } };
  if (fixture.recovery) w.localStorage.setItem('chem.landing.builder.recovery.v3', JSON.stringify({
    userId: user.id, origin: w.location.origin, savedAt: new Date().toISOString(), model: fixture.recovery
  }));
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => user, getAccessToken: async () => 'fixture-token' };
  let resizeObservers = 0;
  w.ResizeObserver = class { constructor() { resizeObservers++; } observe() {} };
  const state = {
    draft: { ...plain(fixture.draft || defaults), revision: 3 },
    published: fixture.published || null,
    publication: { available: true, mode: 'netlify-blobs', version: 'publication-1', sha: null, routeSha: 'route-1', modes: { 'netlify-blobs': true, 'static-github': true }, ...fixture.publication },
    storage: fixture.storage || { available: true },
    settings: { externalEnabled: false, externalUrl: '', target: { repository: 'school/site', path: 'landing/config.json', ref: 'main' } },
    settingsSha: 'settings-1', failMetadata: false,
    assets: Array.from({ length: 1000 }, (_, i) => ({ filename: `obraz-${String(i).padStart(4, '0')}.svg`, path: `images/${i}.svg`, cdnUrl: `https://images.test/${i}.svg`, size: 1024, mimeType: 'image/svg+xml' }))
  };
  const metadata = () => ({ draft: state.draft, published: state.published, publication: state.publication, storage: state.storage, staticConfigUrl: 'https://images.test/config.json' });
  w.fetch = async (url, options = {}) => {
    const request = { url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null };
    requests.push(request);
    if (url === '/assets/data/landing-default.json') return response(defaults);
    if (['/index.html', '/assets/start_site/style.css', '/assets/payments/payments.css', '/assets/start_site/script.js', '/assets/js/landing-runtime.js', '/assets/js/landing-biomolecule.js', '/assets/js/landing-sections.js'].includes(url)) return { ok: true, text: async () => read(url.slice(1)) };
    if (url === '/.netlify/functions/admin-landing') {
      if (request.method === 'GET') {
        const snapshot = plain(metadata());
        if (state.beforeMetadataGet) await state.beforeMetadataGet(snapshot);
        return state.failMetadata ? response({ error: 'LANDING_STORAGE_UNAVAILABLE' }, 503) : response(snapshot);
      }
      if (request.method === 'PUT') {
        if (state.beforeDraftPut) await state.beforeDraftPut();
        state.draft = { ...plain(request.body.model), revision: state.draft.revision + 1 }; return response({ draft: state.draft });
      }
      if (request.method === 'POST') {
        state.draft = { ...plain(request.body.model), revision: state.draft.revision + 1, publishedAt: new Date().toISOString() };
        state.publication = { ...state.publication, version: fixture.nextPublicationVersion || 'publication-2', mode: request.body.publishMode };
        return response({ draft: state.draft, published: state.draft, publication: state.publication, storage: { available: true } });
      }
    }
    if (url === '/.netlify/functions/admin-site-assets') {
      if (request.method === 'GET') return response({ assets: state.assets, configuration: { repository: 'school/site', directory: 'images' } });
      const asset = { filename: request.body.filename, path: `images/${request.body.filename}`, cdnUrl: `https://images.test/${request.body.filename}`, size: 100, mimeType: request.body.mimeType };
      state.assets.unshift(asset); return response({ asset });
    }
    if (url === '/.netlify/functions/admin-landing-settings') {
      if (request.method === 'PUT') {
        if (state.beforeSettingsPut) await state.beforeSettingsPut();
        state.settings = plain(request.body.settings); state.settingsSha = 'settings-2';
        state.publication.routeSha = 'route-2';
      }
      return response({ settings: state.settings, sha: state.settingsSha, configUrl: 'https://images.test/config.json' });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  ['assets/js/landing-delivery-model.js', 'assets/js/landing-sections.js', 'assets/js/site-appearance.js', 'assets/js/admin-landing-settings.js'].forEach(file => w.eval(read(file)));
  const source = read('members/module/studio/landing/script.js').replace("  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });", '')
    .replace(/\}\)\(\);\s*$/, 'window.workspaceTest = { bootstrap, activateTab, uploadAssets, refreshPublicationMetadata, importConfiguration, writeRecoveryNow, exportStandalonePage, validationIssue, get model() { return model; }, get dirty() { return dirty; } }; })();');
  w.eval(source); await w.workspaceTest.bootstrap(); await tick();
  const input = (id, value, type = 'input') => { const node = d.getElementById(id); node.value = value; node.dispatchEvent(new w.Event(type, { bubbles: true })); return node; };
  const tab = name => d.querySelector(`[data-landing-tab="${name}"]`).click();
  return { w, d, state, requests, clipboard, blobs, downloads, api: w.workspaceTest, input, tab, get resizeObservers() { return resizeObservers; } };
}

const calls = (h, endpoint, method = 'GET') => h.requests.filter(request => request.url.endsWith(endpoint) && request.method === method);

test('workspace tabs preserve section edits and independent palettes while preview pauses outside the page', async t => {
  const h = await workspace(t), model = h.api.model;
  assert.equal(h.d.getElementById('landing-preview').getAttribute('src'), '/?landing-preview=1');
  assert.equal(calls(h, 'admin-site-assets').length, 0); assert.equal(calls(h, 'admin-landing-settings').length, 0);
  h.input('section-title', 'Nowy tytuł strony'); h.input('section-body', 'Pełna treść wersji roboczej.');
  h.tab('branding');
  assert.equal(h.d.getElementById('landing-preview').getAttribute('src'), 'about:blank');
  h.input('palette-scope', 'dashboard', 'change'); h.input('branding-primary', '#123456'); h.input('branding-name', 'Moja szkoła');
  h.tab('images'); await tick(); assert.equal(calls(h, 'admin-site-assets').length, 1);
  h.tab('publication'); await tick(); assert.equal(calls(h, 'admin-landing-settings').length, 1);
  h.tab('page');
  assert.equal(h.api.model, model, 'Tabs retain the same draft rather than reinitializing it');
  assert.equal(h.d.getElementById('section-title').value, 'Nowy tytuł strony');
  assert.equal(h.d.getElementById('section-body').value, 'Pełna treść wersji roboczej.');
  assert.equal(h.api.model.branding.palettes.dashboard.primaryColor, '#123456');
  assert.equal(h.api.model.branding.primaryColor, defaults.branding.primaryColor);
  assert.equal(h.api.model.branding.brandName, 'Moja szkoła'); assert.equal(h.api.dirty, true);
  assert.equal(h.resizeObservers, 1, 'Returning to preview does not attach another observer');
  h.d.getElementById('save-draft').click(); await tick();
  const saved = calls(h, 'admin-landing', 'PUT').at(-1).body.model;
  assert.equal(saved.sections[0].title, 'Nowy tytuł strony'); assert.equal(saved.branding.palettes.dashboard.primaryColor, '#123456');
  assert.equal(h.api.dirty, false); assert.equal(new URL(h.w.location.href).searchParams.get('tab'), 'page');
});

test('legacy assets link opens a bounded browsing library and upload never assigns the logo or a section', async t => {
  const h = await workspace(t, '?assets=1'), original = plain(h.api.model);
  assert.equal(new URL(h.w.location.href).searchParams.get('tab'), 'images');
  assert.equal(new URL(h.w.location.href).searchParams.has('assets'), false);
  assert.equal(h.d.getElementById('landing-preview').getAttribute('src'), null);
  assert.equal(h.d.getElementById('asset-dialog').open, false);
  assert.equal(h.d.querySelectorAll('#site-image-grid .asset-card').length, 24);
  assert.match(h.d.getElementById('site-image-pagination').textContent, /1–24 z 1000/);
  assert.equal(h.d.querySelector('#site-image-grid button').textContent, 'Kopiuj URL');
  h.d.querySelector('#site-image-grid button').click(); await tick(); assert.equal(h.clipboard[0], 'https://images.test/0.svg');
  h.d.querySelector('#site-image-pagination button:last-child').click();
  assert.match(h.d.getElementById('site-image-pagination').textContent, /25–48 z 1000/);
  const file = new h.w.File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'nowy.svg', { type: 'image/svg+xml' });
  await h.api.uploadAssets([file], 'browse');
  assert.deepEqual(plain(h.api.model), original); assert.equal(h.api.dirty, false);
  assert.equal(h.d.getElementById('asset-dialog').open, false);
  assert.equal(h.d.querySelectorAll('#site-image-grid img').length, 24);
  assert.match(h.d.getElementById('site-image-status').textContent, /pozostały bez zmian/);
  h.input('site-image-search', 'obraz-0999');
  assert.equal(h.d.querySelectorAll('#site-image-grid .asset-card').length, 24, 'Search waits for its debounce');
  await tick(190);
  assert.equal(h.d.querySelectorAll('#site-image-grid .asset-card').length, 1);
  assert.equal(h.d.querySelector('#site-image-grid strong').textContent, 'obraz-0999.svg');
  assert.equal(calls(h, 'admin-site-assets').length, 1, 'Search and pagination use the loaded index');
});

test('legacy palette entry, keyboard tab navigation and browser history keep the draft intact', async t => {
  const h = await workspace(t, '?palette=dashboard#appearance');
  assert.equal(h.d.querySelector('[aria-selected="true"]').dataset.landingTab, 'branding');
  assert.equal(h.d.getElementById('palette-scope').value, 'dashboard');
  assert.equal(h.d.getElementById('landing-preview').getAttribute('src'), null);
  h.input('branding-name', 'Nazwa przed przełączeniem');
  const branding = h.d.getElementById('landing-tab-branding'); branding.focus();
  branding.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })); await tick();
  assert.equal(h.d.activeElement.id, 'landing-tab-publication');
  assert.equal(h.d.getElementById('publication-panel').hidden, false);
  h.d.activeElement.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
  assert.equal(h.d.activeElement.id, 'landing-tab-page');
  h.w.history.replaceState({}, '', '?tab=branding&palette=studio'); h.w.dispatchEvent(new h.w.PopStateEvent('popstate'));
  assert.equal(h.d.getElementById('palette-scope').value, 'studio');
  assert.equal(h.api.model.branding.brandName, 'Nazwa przed przełączeniem');
  assert.equal(h.d.getElementById('branding-name').value, 'Nazwa przed przełączeniem');
  assert.equal(h.d.getElementById('landing-preview').getAttribute('src'), 'about:blank');
  assert.equal(h.d.querySelectorAll('[role="tab"][tabindex="0"]').length, 1);
});

test('publication settings reuse is lazy, protects unsaved settings and blocks stale metadata until a read succeeds', async t => {
  const h = await workspace(t);
  h.input('section-title', 'Szkic zachowany podczas ustawień'); h.tab('publication'); await tick();
  h.input('landing-config-location', 'school/another/landing/config.json');
  const leave = new h.w.Event('beforeunload', { cancelable: true }); h.w.dispatchEvent(leave);
  assert.equal(leave.defaultPrevented, true);
  h.state.failMetadata = true;
  const location = h.d.getElementById('landing-config-location'); location.focus();
  location.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })); await tick(20);
  assert.equal(calls(h, 'admin-landing-settings', 'PUT').length, 1);
  assert.equal(calls(h, 'admin-landing', 'PUT').length, 0, 'Settings shortcut does not save the page draft');
  assert.equal(h.d.getElementById('publish').disabled, true);
  assert.match(h.d.getElementById('landing-settings-status').textContent, /Ustawienia zapisano.*Nie udało/);
  assert.equal(h.api.model.sections[0].title, 'Szkic zachowany podczas ustawień');
  h.state.failMetadata = false; h.d.getElementById('publication-refresh').click(); await tick();
  assert.equal(h.d.getElementById('publish').disabled, false);
  assert.equal(h.api.model.sections[0].title, 'Szkic zachowany podczas ustawień');
  assert.equal(h.api.dirty, true); assert.equal(calls(h, 'admin-landing-settings', 'PUT').length, 1);
  h.tab('branding'); h.tab('publication'); await tick();
  assert.equal(calls(h, 'admin-landing-settings').length, 1, 'Returning to settings keeps its mounted controller');
});

test('import, recovery and JSON export preserve all palettes and section details across tabs', async t => {
  const h = await workspace(t, '?tab=branding');
  const imported = plain(defaults); imported.sections[0].heroVisual = 'biomolecule-banner'; imported.sections[0].imageUrl = 'https://images.test/hero.svg';
  imported.sections.find(section => section.id === 'contact').fieldBackgroundColor = '#123456';
  imported.branding.palettes = { dashboard: { primaryColor: '#112233' }, studio: { primaryColor: '#334455' }, account: { primaryColor: '#556677' } };
  await h.api.importConfiguration({ size: 1000, async text() { return JSON.stringify({ model: imported }); } });
  h.tab('images'); await tick(); h.tab('publication'); await tick();
  assert.equal(h.api.writeRecoveryNow(), true);
  const recovery = JSON.parse(h.w.localStorage.getItem('chem.landing.builder.recovery.v3'));
  assert.equal(recovery.model.sections[0].heroVisual, 'biomolecule-banner');
  h.d.getElementById('export-config').click();
  const download = h.downloads.at(-1), blob = h.blobs.get(download.href);
  const json = await new Promise((resolve, reject) => { const reader = new h.w.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsText(blob); });
  const artifact = JSON.parse(json);
  assert.equal(artifact.model.sections[0].imageUrl, 'https://images.test/hero.svg');
  assert.equal(artifact.model.sections.find(section => section.id === 'contact').fieldBackgroundColor, '#123456');
  for (const [area, color] of [['dashboard', '#112233'], ['studio', '#334455'], ['account', '#556677']]) assert.equal(artifact.model.branding.palettes[area].primaryColor, color);
  const ids = [...h.d.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length, 'Moving fields into tabs does not duplicate controls');
});

test('publication cannot start while destination fields are unsaved or a settings write is in flight', async t => {
  const h = await workspace(t, '?tab=publication'); await tick();
  assert.equal(h.d.getElementById('publish').disabled, false);
  h.input('landing-config-location', 'school/another/landing/config.json');
  assert.equal(h.d.getElementById('publish').disabled, true, 'An unsaved destination has to be resolved before publishing');
  let release;
  h.state.beforeSettingsPut = () => new Promise(resolve => { release = resolve; });
  h.d.getElementById('landing-delivery-form').requestSubmit(); await tick();
  assert.equal(typeof release, 'function');
  assert.equal(h.d.getElementById('publish').disabled, true);
  h.d.getElementById('publish').click();
  assert.equal(calls(h, 'admin-landing', 'POST').length, 0);
  release(); await tick(20);
  assert.equal(h.d.getElementById('publish').disabled, false, 'Only the successful settings write and metadata read unblock publication');
  assert.equal(calls(h, 'admin-landing-settings', 'PUT').length, 1);
  assert.equal(calls(h, 'admin-landing', 'POST').length, 0);
});

test('uploading through a fresh logo picker does not mark its partial list as the complete image library', async t => {
  const h = await workspace(t, '?tab=branding');
  h.d.querySelector('[data-open-assets="logo"]').click();
  const file = new h.w.File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg', { type: 'image/svg+xml' });
  await h.api.uploadAssets([file]);
  assert.equal(calls(h, 'admin-site-assets').length, 0);
  assert.match(h.api.model.branding.logoUrl, /logo-/);
  h.tab('images'); await tick();
  assert.equal(calls(h, 'admin-site-assets').length, 1);
  assert.match(h.d.getElementById('site-image-pagination').textContent, /z 1001/);
  assert.equal(h.d.querySelectorAll('#site-image-grid .asset-card').length, 24);
});

test('settings save waits for an older metadata read and then reads the new route before publication', async t => {
  const h = await workspace(t, '?tab=publication'); await tick();
  const reads = [];
  h.state.beforeMetadataGet = snapshot => new Promise(resolve => reads.push({ snapshot, resolve }));
  h.d.getElementById('publication-refresh').click(); await tick();
  assert.equal(reads.length, 1); assert.equal(reads[0].snapshot.publication.routeSha, 'route-1');
  h.input('landing-config-location', 'school/another/landing/config.json');
  h.d.getElementById('landing-delivery-form').requestSubmit(); await tick();
  assert.equal(calls(h, 'admin-landing-settings', 'PUT').length, 1);
  assert.equal(reads.length, 1, 'The settings callback waits for the already running read');
  assert.equal(h.d.getElementById('publish').disabled, true);
  reads[0].resolve(); await tick();
  assert.equal(reads.length, 2, 'The pre-write read cannot replace the required post-write read');
  assert.equal(reads[1].snapshot.publication.routeSha, 'route-2');
  assert.equal(h.d.getElementById('publish').disabled, true, 'The old response never unblocks publication');
  h.d.getElementById('publish').click(); assert.equal(calls(h, 'admin-landing', 'POST').length, 0);
  reads[1].resolve(); await tick();
  assert.equal(h.d.getElementById('publish').disabled, false);
  h.d.getElementById('publish').click(); await tick();
  assert.equal(calls(h, 'admin-landing', 'POST').at(-1).body.expectedRouteSha, 'route-2');
  assert.equal(reads.length, 2, 'Publishing itself does not fetch another route revision');
});

test('a delayed import cannot replace edits made in another section and palette while its file is being read', async t => {
  const h = await workspace(t, '?tab=publication'); let release;
  const reading = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  h.tab('page'); h.d.querySelector('[data-section-id="contact"] .section-select').click();
  h.input('section-title', 'Nowszy kontakt'); h.tab('branding');
  h.input('palette-scope', 'studio', 'change'); h.input('branding-primary', '#123456');
  release(JSON.stringify({ model: defaults })); await reading;
  assert.equal(h.api.model.sections.find(section => section.id === 'contact').title, 'Nowszy kontakt');
  assert.equal(h.api.model.branding.palettes.studio.primaryColor, '#123456');
  assert.equal(h.d.getElementById('palette-scope').value, 'studio');
  h.tab('page'); assert.equal(h.d.getElementById('editor-title').textContent, 'Kontakt');
  assert.equal(h.d.getElementById('section-title').value, 'Nowszy kontakt');
  assert.equal(h.api.dirty, true);
});

test('a later import wins even when an older file read completes last', async t => {
  const h = await workspace(t, '?tab=publication'); let release;
  const old = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  const latest = plain(defaults); latest.sections[0].title = 'Drugi wybrany plik';
  await h.api.importConfiguration({ size: 1000, async text() { return JSON.stringify({ model: latest }); } });
  release(JSON.stringify({ model: defaults })); await old;
  assert.equal(h.api.model.sections[0].title, 'Drugi wybrany plik');
  assert.equal(h.api.dirty, true);
});

test('saving the current draft invalidates an older pending import without resurrecting dirty or recovery data', async t => {
  const h = await workspace(t); h.input('section-title', 'Właśnie zapisany szkic'); let release;
  const reading = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  h.d.getElementById('save-draft').click(); await tick();
  assert.equal(h.api.dirty, false); const revision = h.api.model.revision;
  release(JSON.stringify({ model: defaults })); await reading;
  assert.equal(h.api.model.sections[0].title, 'Właśnie zapisany szkic');
  assert.equal(h.api.model.revision, revision); assert.equal(h.api.dirty, false);
  assert.equal(h.w.localStorage.getItem('chem.landing.builder.recovery.v3'), null);
});

test('recovery and restore keep the selected section and palette and supersede any older import', async t => {
  const recovered = plain(defaults), published = plain(defaults);
  recovered.sections[0].title = 'Kopia odzyskana'; published.sections[0].title = 'Wersja opublikowana';
  const h = await workspace(t, '?tab=branding', { recovery: recovered, published });
  h.input('palette-scope', 'account', 'change'); h.tab('page');
  h.d.querySelector('[data-section-id="contact"] .section-select').click();
  let release;
  const importing = () => h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  const first = importing(); h.d.getElementById('recover-local').click();
  const recoveryStatus = h.d.getElementById('status').textContent;
  release(JSON.stringify({ model: defaults })); await first;
  assert.equal(h.api.model.sections[0].title, 'Kopia odzyskana');
  assert.equal(h.d.getElementById('status').textContent, recoveryStatus);
  assert.equal(h.d.getElementById('editor-title').textContent, 'Kontakt');
  h.tab('branding'); assert.equal(h.d.getElementById('palette-scope').value, 'account');
  const second = importing(); h.d.getElementById('restore-published').click();
  const restoreStatus = h.d.getElementById('status').textContent;
  release(JSON.stringify({ model: defaults })); await second;
  assert.equal(h.api.model.sections[0].title, 'Wersja opublikowana');
  assert.equal(h.d.getElementById('status').textContent, restoreStatus);
  assert.equal(h.d.getElementById('palette-scope').value, 'account');
  h.tab('page'); assert.equal(h.d.getElementById('editor-title').textContent, 'Kontakt');
});

test('a pending import is discarded after publication and an older read error cannot replace a newer import result', async t => {
  const h = await workspace(t); h.input('section-title', 'Opublikowana nowa treść'); let release;
  const pending = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  h.d.getElementById('publish').click(); await tick();
  release(JSON.stringify({ model: defaults })); await pending;
  assert.equal(h.api.model.sections[0].title, 'Opublikowana nowa treść'); assert.equal(h.api.dirty, false);
  let reject;
  const failed = h.api.importConfiguration({ size: 1000, text: () => new Promise((resolve, fail) => { reject = fail; }) });
  const latest = plain(defaults); latest.sections[0].title = 'Najnowszy import';
  await h.api.importConfiguration({ size: 1000, async text() { return JSON.stringify({ model: latest }); } });
  const status = h.d.getElementById('status').textContent;
  reject(new Error('Stary plik jest nieczytelny')); await failed;
  assert.equal(h.api.model.sections[0].title, 'Najnowszy import'); assert.equal(h.d.getElementById('status').textContent, status);
});

test('changing only tabs, section and palette scope during an import retains those choices when the file finishes', async t => {
  const h = await workspace(t, '?tab=publication'); let release;
  const pending = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  h.tab('page'); h.d.querySelector('[data-section-id="contact"] .section-select').click();
  h.tab('branding'); h.input('palette-scope', 'account', 'change');
  const imported = plain(defaults); imported.sections.find(section => section.id === 'contact').title = 'Importowany kontakt';
  release(JSON.stringify({ model: imported })); await pending;
  assert.equal(h.d.getElementById('branding-panel').hidden, false); assert.equal(h.d.getElementById('palette-scope').value, 'account');
  h.tab('page'); assert.equal(h.d.getElementById('editor-title').textContent, 'Kontakt');
  assert.equal(h.d.getElementById('section-title').value, 'Importowany kontakt');
});

test('an unfinished color code is not erased by a file read started before the user typed it', async t => {
  const h = await workspace(t, '?tab=branding'); h.d.getElementById('edit-contact-colors').click(); let release;
  const pending = h.api.importConfiguration({ size: 1000, text: () => new Promise(resolve => { release = resolve; }) });
  h.input('contact-field-background-hex', '#12');
  release(JSON.stringify({ model: defaults })); await pending;
  assert.equal(h.d.getElementById('contact-field-background-hex').value, '#12');
  assert.equal(h.d.getElementById('contact-field-background-hex').validity.valid, false);
  assert.match(h.d.getElementById('status').textContent, /Bieżące zmiany zachowano/);
});

test('manual settings reload reads fresh publication metadata without replacing the draft and keeps publication blocked if that read fails', async t => {
  const h = await workspace(t, '?tab=publication'); await tick();
  h.tab('page'); h.input('section-title', 'Nowszy lokalny szkic'); h.tab('publication'); await tick();
  h.state.settings.target.path = 'landing/another.json'; h.state.settingsSha = 'settings-external'; h.state.publication.routeSha = 'route-external';
  h.state.failMetadata = true;
  h.d.getElementById('landing-settings-reload').click(); await tick();
  assert.equal(h.d.getElementById('landing-config-location').value, 'school/site/landing/another.json');
  assert.equal(h.d.getElementById('publish').disabled, true);
  assert.match(h.d.getElementById('landing-settings-status').textContent, /Nie udało.*publikacji/);
  assert.equal(h.api.model.sections[0].title, 'Nowszy lokalny szkic');
  h.state.failMetadata = false; h.d.getElementById('publication-refresh').click(); await tick();
  assert.equal(h.d.getElementById('publish').disabled, false);
  h.d.getElementById('publish').click(); await tick();
  assert.equal(calls(h, 'admin-landing', 'POST').at(-1).body.expectedRouteSha, 'route-external');
  assert.equal(calls(h, 'admin-landing', 'POST').at(-1).body.model.sections[0].title, 'Nowszy lokalny szkic');
});

function addCustom(h, type) {
  h.d.getElementById('add-section').click();
  assert.equal(h.d.getElementById('section-template-dialog').open, true);
  h.d.querySelector(`[data-section-template="${type}"]`).click();
  const id = h.d.getElementById('section-anchor').value.slice(1);
  return h.api.model.sections.find(section => section.id === id);
}
function selectSection(h, id) { h.d.querySelector(`[data-section-id="${id}"] .section-select`).click(); }
function itemRow(h, id) { return h.d.querySelector(`[data-item-id="${id}"]`); }
function itemInput(h, id, key, value) {
  const node = itemRow(h, id).querySelector(`[data-item-field="${key}"]`);
  node.value = value; node.dispatchEvent(new h.w.Event('input', { bubbles: true })); return node;
}
async function blobText(h, blob) {
  return new Promise((resolve, reject) => { const reader = new h.w.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsText(blob); });
}

test('all five section templates create focused editable sections, preserve six system sections and enforce the custom limit', async t => {
  const h = await workspace(t), shared = h.w.ChemLandingSections;
  for (const type of shared.CUSTOM_TYPES) {
    const section = addCustom(h, type);
    assert.equal(section.type, type); assert.equal(section.enabled, true); assert.equal(section.showInNav, false);
    assert.equal(h.d.activeElement.id, 'section-title'); assert.equal(h.d.getElementById('section-template-dialog').open, false);
    h.input('section-title', `Własny szablon ${type}`);
    assert.equal(h.d.getElementById('editor-title').textContent, `Własny szablon ${type}`);
    if (type === 'image') assert.equal(section.layout, 'split');
  }
  while (h.api.model.sections.length < shared.MAX_SECTIONS) addCustom(h, 'content');
  assert.equal(h.d.getElementById('add-section').disabled, true); assert.equal(h.d.getElementById('duplicate-section').disabled, true);
  assert.equal(h.api.model.sections.length, 30);
  assert.deepEqual(plain(h.api.model.sections.map(section => section.order)), Array.from({ length: 30 }, (_, i) => i));
  for (const id of shared.SYSTEM_IDS) assert.ok(h.api.model.sections.some(section => section.id === id));
  selectSection(h, 'about'); assert.equal(h.d.getElementById('custom-section-actions').hidden, true);
  h.d.getElementById('remove-section').click(); assert.equal(h.api.model.sections.length, 30, 'System sections cannot be removed');
  h.d.getElementById('section-enabled').click(); assert.equal(h.api.model.sections.find(section => section.id === 'about').enabled, false);
});

test('card and FAQ items edit without replacing focused fields, keep image ownership and stable IDs during ordering', async t => {
  const h = await workspace(t), section = addCustom(h, 'cards'), first = section.items[0].id;
  const textarea = itemInput(h, first, 'body', 'Pierwszy argument'); textarea.focus(); textarea.setSelectionRange(5, 5);
  for (let i = 0; i < 10; i++) itemInput(h, first, 'body', `Argument ${i}`);
  assert.equal(itemRow(h, first).querySelector('textarea'), textarea); assert.equal(h.d.activeElement, textarea);
  assert.equal(textarea.maxLength, 1000);
  itemInput(h, first, 'title', 'Obraz w pierwszej karcie');
  itemRow(h, first).querySelector('details').open = true;
  itemRow(h, first).querySelector('[data-item-pick]').click();
  assert.match(h.d.getElementById('asset-dialog-title').textContent, /pierwszej karcie/);
  h.input('asset-url', 'https://images.test/item-one.svg'); h.d.getElementById('asset-use-url').click();
  assert.equal(section.items[0].imageUrl, 'https://images.test/item-one.svg');
  assert.equal(itemRow(h, first).querySelector('textarea'), textarea, 'Selecting an image updates the item in place');
  h.d.getElementById('add-section-item').click(); const second = section.items[1].id;
  assert.equal(h.d.activeElement, itemRow(h, second).querySelector('[data-item-field="title"]'));
  itemInput(h, second, 'title', 'Druga karta');
  itemRow(h, first).querySelector('[data-item-move="down"]').click();
  assert.deepEqual(plain(section.items.map(item => item.id)), [second, first]);
  assert.equal(section.items.find(item => item.id === first).imageUrl, 'https://images.test/item-one.svg');
  assert.equal(section.items.find(item => item.id === second).imageUrl, '');
  assert.ok(h.d.activeElement.closest('[data-item-id]'), 'Reordering at the edge leaves focus inside the moved item');
  itemRow(h, second).querySelector('.danger-action').click(); assert.deepEqual(plain(section.items.map(item => item.id)), [first]);
  while (section.items.length < 12) h.d.getElementById('add-section-item').click();
  assert.equal(h.d.getElementById('add-section-item').disabled, true); assert.equal(new Set(section.items.map(item => item.id)).size, 12);
  const faq = addCustom(h, 'faq');
  assert.match(itemRow(h, faq.items[0].id).querySelector('[data-item-field="title"]').parentElement.textContent, /Pytanie/);
  assert.match(itemRow(h, faq.items[0].id).querySelector('[data-item-field="body"]').parentElement.textContent, /Odpowiedź/);
});

test('duplicating custom sections preserves content but assigns new section and item IDs', async t => {
  const h = await workspace(t), original = addCustom(h, 'cards');
  h.input('section-title', 'Moja oferta'); h.input('section-nav-label', 'Oferta');
  h.d.getElementById('section-show-in-nav').click(); h.input('section-layout', 'split', 'change');
  itemInput(h, original.items[0].id, 'title', 'Biologia'); itemInput(h, original.items[0].id, 'body', 'Pełny opis\nDrugie zdanie.');
  itemInput(h, original.items[0].id, 'imageUrl', 'https://images.test/biology.svg');
  const previous = plain(original); h.d.getElementById('duplicate-section').click();
  const copied = h.api.model.sections.find(section => section.id === h.d.getElementById('section-anchor').value.slice(1));
  assert.notEqual(copied.id, original.id); assert.notEqual(copied.items[0].id, original.items[0].id);
  const clean = value => { const result = plain(value); delete result.id; delete result.order; result.items.forEach(item => delete item.id); return result; };
  assert.deepEqual(clean(copied), clean(previous)); assert.equal(h.d.activeElement.id, 'section-title');
  assert.equal(h.api.model.sections.findIndex(section => section.id === copied.id), h.api.model.sections.findIndex(section => section.id === original.id) + 1);
});

test('deleting a custom section names incoming section and item links and never silently retargets them', async t => {
  const h = await workspace(t), target = addCustom(h, 'content'); h.input('section-title', 'Ważny opis');
  const source = addCustom(h, 'cta'); h.input('section-title', 'Przycisk oferty'); h.input('section-cta-label', 'Przeczytaj opis'); h.input('section-cta-href', `#${target.id}`);
  const cards = addCustom(h, 'cards'); h.input('section-title', 'Karty oferty');
  itemInput(h, cards.items[0].id, 'title', 'Biologia'); itemInput(h, cards.items[0].id, 'ctaLabel', 'Zobacz'); itemInput(h, cards.items[0].id, 'ctaHref', `#${target.id}`);
  selectSection(h, target.id); let warning;
  h.w.confirm = text => { warning = text; return false; }; h.d.getElementById('remove-section').click();
  assert.ok(h.api.model.sections.some(section => section.id === target.id));
  assert.match(warning, /Przycisk oferty/); assert.match(warning, /Biologia/);
  h.w.confirm = () => true; h.d.getElementById('remove-section').click();
  assert.equal(h.api.model.sections.some(section => section.id === target.id), false);
  assert.equal(source.ctaHref, `#${target.id}`); assert.equal(cards.items[0].ctaHref, `#${target.id}`);
  h.d.getElementById('save-draft').click(); await tick();
  assert.equal(calls(h, 'admin-landing', 'PUT').length, 0);
  assert.match(h.d.getElementById('status').textContent, /prowadzi do wyłączonej sekcji|usuniętej lub ukrytej sekcji/);
});

test('custom sections and item media survive tabs, draft save, publication, recovery and JSON roundtrip', async t => {
  const h = await workspace(t), section = addCustom(h, 'faq');
  h.input('section-title', 'Pytania o kurs'); h.input('section-nav-label', 'FAQ'); h.d.getElementById('section-show-in-nav').click();
  itemInput(h, section.items[0].id, 'title', 'Jak rozpocząć?'); itemInput(h, section.items[0].id, 'body', 'Załóż konto i wybierz kurs.');
  itemInput(h, section.items[0].id, 'imageUrl', 'https://images.test/help.svg');
  const id = section.id, itemId = section.items[0].id;
  h.tab('branding'); h.input('palette-scope', 'account', 'change'); h.input('branding-primary', '#123456'); h.tab('page');
  h.d.getElementById('save-draft').click(); await tick();
  assert.equal(h.api.model.sections.find(section => section.id === id).items[0].id, itemId);
  assert.equal(calls(h, 'admin-landing', 'PUT').at(-1).body.model.sections.find(section => section.id === id).showInNav, true);
  h.tab('publication'); await tick(); h.d.getElementById('export-config').click();
  const artifact = JSON.parse(await blobText(h, h.blobs.get(h.downloads.at(-1).href)));
  await h.api.importConfiguration({ size: 10000, async text() { return JSON.stringify(artifact); } });
  assert.equal(h.api.model.sections.find(section => section.id === id).items[0].imageUrl, 'https://images.test/help.svg');
  h.api.writeRecoveryNow(); const recovery = JSON.parse(h.w.localStorage.getItem('chem.landing.builder.recovery.v3'));
  assert.equal(recovery.model.sections.find(section => section.id === id).items[0].body, 'Załóż konto i wybierz kurs.');
  h.d.getElementById('publish').click(); await tick();
  assert.equal(h.api.model.sections.find(section => section.id === id).items[0].id, itemId);
  assert.equal(calls(h, 'admin-landing', 'POST').at(-1).body.model.branding.palettes.account.primaryColor, '#123456');
  const restored = await workspace(t, '?tab=page', { recovery: recovery.model }); restored.d.getElementById('recover-local').click();
  assert.equal(restored.api.model.sections.find(section => section.id === id).items[0].id, itemId);
});

test('standalone HTML embeds the shared section model before the runtime and retains custom content', async t => {
  const h = await workspace(t), section = addCustom(h, 'cards'); h.input('section-title', 'Eksportowana oferta');
  itemInput(h, section.items[0].id, 'title', 'Karta eksportu'); itemInput(h, section.items[0].id, 'body', 'Treść zachowana w samodzielnym HTML.');
  await h.api.exportStandalonePage();
  const download = h.downloads.at(-1); assert.equal(download.name, 'index.html');
  const html = await blobText(h, h.blobs.get(download.href));
  const exported = new JSDOM(html, { runScripts: 'outside-only' }); t.after(() => exported.window.close());
  const model = JSON.parse(exported.window.document.getElementById('nextmed-landing-model').textContent);
  assert.equal(model.sections.find(value => value.id === section.id).items[0].body, 'Treść zachowana w samodzielnym HTML.');
  const scripts = [...exported.window.document.querySelectorAll('script')].map(script => script.textContent);
  const helperIndex = scripts.findIndex(text => text.includes('function exposeLandingSections')), runtimeIndex = scripts.findIndex(text => text.includes('function applyPublishedLanding'));
  assert.ok(helperIndex >= 0 && runtimeIndex >= 0 && helperIndex < runtimeIndex);
});

test('import rejects an oversized JSON file without reading or changing the current model', async t => {
  const h = await workspace(t), before = plain(h.api.model); let reads = 0;
  await h.api.importConfiguration({ size: h.w.ChemLandingSections.MAX_MODEL_BYTES + 1, async text() { reads++; return '{}'; } });
  assert.equal(reads, 0); assert.deepEqual(plain(h.api.model), before); assert.match(h.d.getElementById('status').textContent, /2 MB/);
});

test('a save started with the keyboard in a modal cannot discard a section or image added before its acknowledgement', async t => {
  const h = await workspace(t); h.input('section-title', 'Tytuł zapisywany na serwerze');
  let release;
  h.state.beforeDraftPut = () => new Promise(resolve => { release = resolve; });
  h.d.getElementById('add-section').click();
  const template = h.d.querySelector('[data-section-template="cards"]');
  template.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })); await tick();
  assert.equal(calls(h, 'admin-landing', 'PUT').length, 1); assert.equal(template.disabled, true);
  template.dispatchEvent(new h.w.MouseEvent('click', { bubbles: true }));
  assert.equal(h.api.model.sections.length, 6, 'The template cannot mutate the draft while an older version is being saved');
  release(); await tick(); template.click();
  const sectionId = h.d.getElementById('section-anchor').value.slice(1);
  assert.equal(h.api.model.sections.length, 7); assert.equal(h.api.dirty, true);
  h.d.querySelector('[data-open-assets="section"]').click();
  const url = h.d.getElementById('asset-url'); url.value = 'https://images.test/after-save.png';
  url.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })); await tick();
  assert.equal(calls(h, 'admin-landing', 'PUT').length, 2); assert.equal(h.d.getElementById('asset-use-url').disabled, true);
  url.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(h.api.model.sections.find(section => section.id === sectionId).imageUrl, '');
  assert.equal(h.d.getElementById('asset-dialog').open, true);
  release(); await tick(); h.d.getElementById('asset-use-url').click();
  assert.equal(h.api.model.sections.find(section => section.id === sectionId).imageUrl, 'https://images.test/after-save.png');
  assert.equal(h.api.dirty, true); assert.equal(h.d.getElementById('asset-dialog').open, false);
});

test('standalone model keeps platform-relative images and navigation absolute without changing the editable draft', async t => {
  const h = await workspace(t);
  h.api.model.branding.logoUrl = '/assets/logo.svg'; h.api.model.branding.faviconUrl = '/assets/favicon.svg';
  for (const type of h.w.ChemLandingSections.CUSTOM_TYPES) {
    const section = addCustom(h, type);
    section.imageUrl = `/assets/${type}.webp`; section.ctaLabel = 'Otwórz kurs'; section.ctaHref = `/members/?section=${type}`;
    if (section.items?.length) {
      section.items[0].imageUrl = `/assets/${type}-item.webp`;
      section.items[0].ctaLabel = 'Więcej'; section.items[0].ctaHref = type === 'faq' ? '#contact' : '/members/course/';
    }
  }
  const home = h.api.model.sections.find(section => section.id === 'home'); home.ctaHref = '#contact';
  const before = plain(h.api.model);
  await h.api.exportStandalonePage();
  const html = await blobText(h, h.blobs.get(h.downloads.at(-1).href));
  const exported = new JSDOM(html, { runScripts: 'outside-only' }); t.after(() => exported.window.close());
  const model = JSON.parse(exported.window.document.getElementById('nextmed-landing-model').textContent);
  assert.equal(model.branding.logoUrl, 'https://course.test/assets/logo.svg'); assert.equal(model.branding.faviconUrl, 'https://course.test/assets/favicon.svg');
  for (const type of h.w.ChemLandingSections.CUSTOM_TYPES) {
    const section = model.sections.find(section => section.type === type);
    assert.equal(section.imageUrl, `https://course.test/assets/${type}.webp`); assert.equal(section.ctaHref, `https://course.test/members/?section=${type}`);
    if (section.items?.length) {
      assert.equal(section.items[0].imageUrl, `https://course.test/assets/${type}-item.webp`);
      assert.equal(section.items[0].ctaHref, type === 'faq' ? '#contact' : 'https://course.test/members/course/');
    }
  }
  assert.equal(model.sections.find(section => section.id === 'home').ctaHref, '#contact');
  assert.deepEqual(plain(h.api.model), before, 'Export URL changes are isolated to the embedded copy');
});

test('existing platform tiles and getting-started steps can be edited in place with images, links and stable ordering', async t => {
  const h = await workspace(t);
  assert.equal(h.api.dirty, false);
  for (const [sectionId, count, heading, buttonLabel] of [['services', 6, 'Kafelki platformy', 'Dodaj kartę'], ['skills', 3, 'Kroki', 'Dodaj krok']]) {
    selectSection(h, sectionId);
    const section = h.api.model.sections.find(section => section.id === sectionId), original = section.items.map(item => item.id);
    assert.equal(section.items.length, count); assert.equal(h.d.getElementById('section-items-editor').hidden, false);
    assert.equal(h.d.getElementById('section-items-title').textContent, heading); assert.equal(h.d.getElementById('add-section-item').textContent, buttonLabel);
    const first = original[0], body = itemRow(h, first).querySelector('[data-item-field="body"]'); body.focus();
    itemInput(h, first, 'body', `Nowy opis sekcji ${sectionId}`); itemInput(h, first, 'title', `Nowa pozycja ${sectionId}`);
    assert.equal(itemRow(h, first).querySelector('[data-item-field="body"]'), body); assert.equal(h.d.activeElement, body);
    itemInput(h, first, 'ctaLabel', 'Otwórz'); itemInput(h, first, 'ctaHref', '/members/');
    itemRow(h, first).querySelector('details').open = true; itemRow(h, first).querySelector('[data-item-pick]').click();
    h.input('asset-url', `https://images.test/${sectionId}.webp`); h.d.getElementById('asset-use-url').click();
    assert.equal(section.items[0].imageUrl, `https://images.test/${sectionId}.webp`);
    const other = h.api.model.sections.find(value => value.id === (sectionId === 'services' ? 'skills' : 'services'));
    assert.ok(other.items.every(item => item.imageUrl !== `https://images.test/${sectionId}.webp`), 'The picker changes only the chosen item');
    itemRow(h, first).querySelector('[data-item-move="down"]').click();
    assert.deepEqual(plain(section.items.slice(0, 2).map(item => item.id)), [original[1], first]);
    h.d.getElementById('add-section-item').click(); const added = section.items.at(-1);
    assert.equal(h.d.activeElement, itemRow(h, added.id).querySelector('[data-item-field="title"]'));
    itemInput(h, added.id, 'title', ''); itemInput(h, added.id, 'body', '');
    itemRow(h, original.at(-1)).querySelector('.danger-action').click();
    assert.equal(section.items.length, count); assert.equal(section.items.at(-1).id, added.id);
  }
  const edited = plain(h.api.model);
  h.d.getElementById('save-draft').click(); await tick();
  h.d.getElementById('publish').click(); await tick();
  for (const id of ['services', 'skills']) assert.deepEqual(plain(calls(h, 'admin-landing', 'POST').at(-1).body.model.sections.find(section => section.id === id).items), edited.sections.find(section => section.id === id).items);
  const reopened = await workspace(t, '', { draft: h.state.draft });
  for (const id of ['services', 'skills']) {
    selectSection(reopened, id);
    assert.deepEqual(plain(reopened.api.model.sections.find(section => section.id === id).items), edited.sections.find(section => section.id === id).items);
    assert.equal(reopened.d.getElementById('section-items-editor').hidden, false);
  }
});

test('explicitly empty system tiles stay empty after saving and reopening and share the twelve-item limit', async t => {
  const draft = plain(defaults);
  for (const id of ['services', 'skills']) draft.sections.find(section => section.id === id).items = [];
  const h = await workspace(t, '', { draft });
  for (const id of ['services', 'skills']) {
    selectSection(h, id); assert.equal(h.d.querySelectorAll('[data-item-id]').length, 0);
    const section = h.api.model.sections.find(section => section.id === id);
    for (let index = 0; index < 12; index++) h.d.getElementById('add-section-item').click();
    assert.equal(section.items.length, 12); assert.equal(h.d.getElementById('add-section-item').disabled, true);
    for (const item of [...section.items]) itemRow(h, item.id).querySelector('.danger-action').click();
    assert.equal(section.items.length, 0); assert.equal(h.d.getElementById('add-section-item').disabled, false);
  }
  h.d.getElementById('save-draft').click(); await tick();
  const reopened = await workspace(t, '', { draft: h.state.draft });
  for (const id of ['services', 'skills']) {
    selectSection(reopened, id); assert.deepEqual(plain(reopened.api.model.sections.find(section => section.id === id).items), []);
    assert.equal(reopened.d.querySelectorAll('[data-item-id]').length, 0, 'Removing all items does not bring back template content');
  }
});

test('the full-banner 3D option reaches live preview and survives save, publication, tabs and reopening', async t => {
  const h = await workspace(t), messages = [], frame = h.d.getElementById('landing-preview');
  frame.contentWindow.postMessage = message => messages.push(plain(message)); frame.dispatchEvent(new h.w.Event('load'));
  const init = messages.find(message => message.type === 'nextmed:landing-preview:init'); assert.ok(init);
  h.w.dispatchEvent(new h.w.MessageEvent('message', { source: frame.contentWindow, origin: h.w.location.origin, data: { type: 'nextmed:landing-preview:ready', token: init.token } }));
  h.input('section-image', 'https://images.test/preserved-hero.webp'); h.input('section-hero-visual', 'biomolecule-banner', 'change'); await tick(30);
  assert.equal(messages.filter(message => message.type === 'nextmed:landing-preview:model').at(-1).model.sections.find(section => section.id === 'home').heroVisual, 'biomolecule-banner');
  h.tab('branding'); h.input('palette-scope', 'studio', 'change'); h.input('branding-primary', '#123456'); h.tab('page');
  assert.equal(h.d.getElementById('section-hero-visual').value, 'biomolecule-banner');
  h.d.getElementById('save-draft').click(); await tick(); h.d.getElementById('publish').click(); await tick();
  const savedHero = h.state.draft.sections.find(section => section.id === 'home');
  assert.equal(savedHero.heroVisual, 'biomolecule-banner'); assert.equal(savedHero.imageUrl, 'https://images.test/preserved-hero.webp');
  const reopened = await workspace(t, '', { draft: h.state.draft });
  assert.equal(reopened.d.getElementById('section-hero-visual').value, 'biomolecule-banner');
  assert.equal(reopened.api.model.branding.palettes.studio.primaryColor, '#123456');
  reopened.input('section-hero-visual', 'biomolecule', 'change'); reopened.input('section-hero-visual', 'biomolecule-banner', 'change');
  assert.equal(reopened.api.model.sections.find(section => section.id === 'home').imageUrl, 'https://images.test/preserved-hero.webp');
});

test('an unreadable draft explains the published fallback and keeps server writes paused until a successful reread', async t => {
  const published = plain(defaults); published.sections[0].title = 'Opublikowana własna strona';
  const h = await workspace(t, '', { draft: published, published, storage: { available: false, error: 'LANDING_DRAFT_UNAVAILABLE' }, publication: { modes: { 'netlify-blobs': false, 'static-github': true } } });
  const status = h.d.getElementById('status');
  assert.equal(h.d.getElementById('section-title').value, 'Opublikowana własna strona');
  assert.match(status.textContent, /Nie udało się odczytać szkicu\. Pokazujemy opublikowaną stronę; zapis serwerowy wstrzymany/);
  assert.equal(status.dataset.state, 'warning'); assert.equal(h.d.getElementById('publish').disabled, true);
  assert.equal(h.d.querySelector('#publication-mode option[value="netlify-blobs"]').textContent, 'Na platformie (Netlify Blobs)');
  h.input('section-title', 'Lokalna zmiana pozostaje'); h.d.getElementById('save-draft').click(); await tick();
  assert.equal(calls(h, 'admin-landing', 'PUT').length, 0, 'Saving locally never attempts to overwrite an unread server draft');
  await h.api.refreshPublicationMetadata();
  assert.equal(status.dataset.state, 'warning'); assert.match(status.textContent, /Nie udało się odczytać szkicu/); assert.equal(h.d.getElementById('publish').disabled, true);
  h.state.storage = { available: true }; h.state.publication.modes['netlify-blobs'] = true;
  h.d.getElementById('publication-refresh').click(); await tick();
  assert.equal(status.dataset.state, 'success'); assert.equal(h.d.getElementById('publish').disabled, false);
  assert.equal(h.api.model.sections[0].title, 'Lokalna zmiana pozostaje');
  assert.equal(calls(h, 'admin-landing', 'POST').length, 0);
});

test('a confirmed publication replaces an earlier null v2 source cache and opens the new Blob page immediately', async t => {
  const version = '22222222-2222-4222-8222-222222222222', h = await workspace(t, '', { nextPublicationVersion: version });
  const settings = h.w.NextMedLandingDelivery.normalize(), checkedAt = Date.now();
  h.w.localStorage.setItem('nextmed.landing.route.v2', JSON.stringify({ settings, checkedAt }));
  h.w.localStorage.setItem('nextmed.landing.publication.v2', JSON.stringify({ publication: null, checkedAt }));
  h.w.localStorage.setItem('nextmed.landing.publication.v1', JSON.stringify({ publication: null, checkedAt }));
  h.input('section-title', 'Nowa strona po publikacji'); h.input('section-hero-visual', 'biomolecule-banner', 'change');
  h.d.getElementById('publish').click(); await tick();
  const cached = JSON.parse(h.w.localStorage.getItem('nextmed.landing.publication.v2'));
  assert.equal(cached.publication.version, version); assert.equal(cached.publication.mode, 'netlify-blobs'); assert.equal(cached.publication.active, true);
  assert.equal(h.w.localStorage.getItem('nextmed.landing.publication.v1'), null);
  assert.equal(cached.checkedAt, JSON.parse(h.w.localStorage.getItem('chem.landing.public.v3')).checkedAt);
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const page = new JSDOM(read('index.html'), { url: 'https://course.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  t.after(() => { page.window.close(); assert.deepEqual(errors, []); });
  const w = page.window; let network = 0;
  for (let index = 0; index < h.w.localStorage.length; index++) { const key = h.w.localStorage.key(index); w.localStorage.setItem(key, h.w.localStorage.getItem(key)); }
  w.fetch = async () => { network++; throw Error('A confirmed local publication must not require another request'); };
  ['assets/js/landing-sections.js', 'assets/js/landing-delivery-model.js', 'assets/js/landing-source.js', 'assets/js/landing-runtime.js'].forEach(file => w.eval(read(file)));
  await w.NextMedLandingSource.ready; await tick();
  assert.equal(network, 0); assert.equal(w.document.documentElement.dataset.landingView, 'ready');
  assert.equal(w.document.querySelector('#home .text-2').textContent, 'Nowa strona po publikacji');
  assert.equal(w.document.getElementById('home').dataset.heroVisual, 'biomolecule-banner');
});
