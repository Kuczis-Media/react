'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const landing = require('../netlify/landing-content.js');
const endpoint = require('../netlify/functions/landing.js');
const admin = require('../netlify/functions/admin-landing.js');
const assets = require('../netlify/site-assets.js');
const delivery = require('../public/assets/js/landing-delivery-model.js');

class MemoryStore {
  constructor() { this.entries = new Map(); this.reads = []; this.writes = []; this.revision = 0; this.failedKeys = new Set(); }
  seed(key, value) { this.entries.set(key, { data: JSON.stringify(value), etag: `seed-${++this.revision}` }); }
  async getWithMetadata(key) { this.reads.push(key); if (this.failedKeys.has(key)) throw new Error('Storage unavailable'); return this.entries.get(key) || null; }
  async set(key, data, options = {}) {
    const old = this.entries.get(key);
    if ((options.onlyIfNew && old) || (options.onlyIfMatch && old?.etag !== options.onlyIfMatch)) return { modified: false };
    this.writes.push(key); this.entries.set(key, { data, etag: `saved-${++this.revision}` }); return { modified: true };
  }
}
function ownPage(version = 3, title = 'Moja opublikowana strona') {
  const model = landing.defaultModel(); model.version = version; model.revision = 7;
  model.branding.brandName = 'Moja akademia'; model.branding.primaryColor = '#123456'; model.branding.backgroundColor = '#e0e1e2';
  model.updatedBy = 'private-admin-identity'; model.publishedAt = '2026-12-01T10:00:00.000Z';
  Object.assign(model.sections[0], { title, subtitle: 'Własny tekst autora', body: 'Pełny opis autora\nKolejny akapit', heroVisual: 'biomolecule-banner', backgroundColor: '#112233', textColor: '#eeeeee' });
  return model;
}
const route = delivery.normalize({ target: { repository: 'school/site', ref: 'main', path: 'landing/config.json' } });
const body = response => JSON.parse(response.body);
const bootstrap = () => endpoint.handler({ httpMethod: 'GET', queryStringParameters: { source: 'bootstrap' } });
function fixture(t, store = new MemoryStore()) {
  landing._test.setStoreFactory(() => store);
  const user = { id: 'legacy-editor-admin', app_metadata: { roles: ['admin'] } };
  const context = { clientContext: { user, identity: { url: 'https://course.test/.netlify/identity' } } };
  const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.test', host: 'course.test', 'x-forwarded-proto': 'https' };
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify(user), { status: 200 }));
  t.mock.method(assets, 'readPublicLandingRoute', async () => route);
  t.mock.method(assets, 'readLandingRoute', async () => ({ settings: route, sha: null }));
  t.mock.method(assets, 'readLandingConfig', async () => ({ exists: true, model: ownPage(3, 'Zdalny szablon nie może zastąpić Blobs'), sha: 'a'.repeat(40) }));
  return { store, context, headers,
    open: () => admin.handler({ httpMethod: 'GET', headers }, context),
    publish: value => admin.handler({ httpMethod: 'POST', headers, body: JSON.stringify({ action: 'publish', ...value }) }, context) };
}
test.afterEach(() => landing._test.resetStoreFactory());

for (const version of [1, 2, 3]) test(`legacy version ${version} Blob publication wins in public bootstrap and admin without any migration writes`, async t => {
  const h = fixture(t), model = ownPage(version);
  h.store.seed(landing.PUBLISHED_KEY, model);
  const draft = ownPage(3, 'PRYWATNY SZKIC — nigdy publiczny'); draft.revision = 9; h.store.seed(landing.DRAFT_KEY, draft);
  const expected = landing.publicModel(landing.normalizeModel(model, true));
  for (const result of [body(await endpoint.handler({ httpMethod: 'GET' })), body(await bootstrap()).publication]) {
    assert.equal(result.mode, 'netlify-blobs'); assert.equal(result.legacy, true); assert.equal(result.version, null); assert.equal(result.active, true);
    assert.deepEqual(result.model, expected);
    assert.doesNotMatch(JSON.stringify(result), /PRYWATNY SZKIC|private-admin-identity|updatedBy/);
    assert.equal(result.model.sections[0].heroVisual, 'biomolecule-banner');
    assert.equal(result.model.branding.backgroundColor, '#e0e1e2');
  }
  const opened = body(await h.open());
  assert.equal(opened.publication.mode, 'netlify-blobs'); assert.equal(opened.publication.activeMode, 'netlify-blobs');
  assert.equal(opened.publication.legacy, true); assert.equal(opened.publication.version, null);
  assert.equal(opened.published.sections[0].title, model.sections[0].title);
  assert.equal(opened.draft.sections[0].title, draft.sections[0].title);
  assert.equal(h.store.writes.length, 0); assert.equal(h.store.entries.has(landing.PUBLICATION_KEY), false);
});

test('a legacy publication is also the editor draft source when no private draft exists', async t => {
  const h = fixture(t), model = ownPage(); h.store.seed(landing.PUBLISHED_KEY, model);
  const opened = body(await h.open());
  assert.equal(opened.draft.sections[0].title, model.sections[0].title);
  assert.equal(opened.draft.sections[0].heroVisual, 'biomolecule-banner');
  assert.equal(opened.published.branding.brandName, model.branding.brandName);
  assert.equal(h.store.writes.length, 0);
});

for (const legacy of [false, true]) test(`a failed private draft cannot replace the ${legacy ? 'legacy' : 'current'} Blob publication with a remote template`, async t => {
  const h = fixture(t), model = ownPage();
  if (legacy) h.store.seed(landing.PUBLISHED_KEY, model);
  else await landing.setPublication(h.store, { mode: 'netlify-blobs', model }, null);
  h.store.seed(landing.DRAFT_KEY, ownPage(3, 'Nieodczytany prywatny szkic')); h.store.failedKeys.add(landing.DRAFT_KEY);
  h.store.writes = [];
  const opened = await h.open(); assert.equal(opened.statusCode, 200);
  const result = body(opened);
  assert.equal(result.draft.sections[0].title, model.sections[0].title); assert.equal(result.published.sections[0].title, model.sections[0].title);
  assert.equal(result.publication.mode, 'netlify-blobs'); assert.equal(result.publication.activeMode, 'netlify-blobs');
  assert.equal(result.publication.legacy === true, legacy); assert.equal(result.publication.modes['netlify-blobs'], false);
  assert.deepEqual(result.storage, { available: false, error: 'LANDING_DRAFT_UNAVAILABLE' });
  const attemptedWrite = await admin.handler({ httpMethod: 'PUT', headers: h.headers, body: JSON.stringify({ model: result.draft }) }, h.context);
  assert.equal(attemptedWrite.statusCode, 503); assert.equal(h.store.writes.length, 0);
  h.store.reads = [];
  assert.equal(body(await bootstrap()).publication.model.sections[0].title, model.sections[0].title);
  assert.equal(h.store.reads.includes(landing.DRAFT_KEY), false);
});

test('the first explicit Blob publish upgrades only the control, retaining the current page and exact CAS contract', async t => {
  const h = fixture(t), model = ownPage(); h.store.seed(landing.PUBLISHED_KEY, model);
  const historical = h.store.entries.get(landing.PUBLISHED_KEY).data;
  const opened = body(await h.open()); opened.draft.sections[0].body = 'Jawna nowa publikacja';
  const saved = await h.publish({ model: opened.draft, publishMode: 'netlify-blobs', expectedPublicationVersion: null });
  assert.equal(saved.statusCode, 200, saved.body);
  const result = body(saved); assert.match(result.publication.version, /^[a-f0-9-]{36}$/i);
  const publicPage = body(await bootstrap()).publication;
  assert.equal(publicPage.version, result.publication.version); assert.equal(publicPage.legacy, undefined);
  assert.equal(publicPage.model.sections[0].body, 'Jawna nowa publikacja');
  assert.equal(publicPage.model.sections[0].heroVisual, 'biomolecule-banner');
  assert.equal(h.store.entries.get(landing.PUBLISHED_KEY).data, historical, 'Read compatibility never rewrites the older publication');
  const stale = await h.publish({ model: result.draft, publishMode: 'netlify-blobs', expectedPublicationVersion: null });
  assert.equal(stale.statusCode, 409); assert.equal(body(stale).error, 'LANDING_DESTINATION_CHANGED');
});

for (const mode of ['static-github', 'netlify-blobs']) test(`explicit ${mode} control always wins over a broken historical publication`, async t => {
  const h = fixture(t), model = ownPage(3, 'Bieżąca jawna publikacja');
  h.store.seed(landing.PUBLISHED_KEY, {}); h.store.failedKeys.add(landing.PUBLISHED_KEY);
  const control = await landing.setPublication(h.store, { mode, ...(mode === 'netlify-blobs' ? { model } : {}) }, null);
  h.store.writes = [];
  const result = body(await bootstrap()).publication;
  assert.equal(result.mode, mode); assert.equal(result.version, control.version); assert.equal(result.legacy, undefined);
  if (mode === 'netlify-blobs') assert.equal(result.model.sections[0].title, model.sections[0].title);
  else { assert.equal(result.active, false); assert.equal(result.model, undefined); }
  const opened = body(await h.open());
  assert.equal(opened.publication.activeMode, mode);
  assert.equal(opened.published.sections[0].title, mode === 'netlify-blobs' ? model.sections[0].title : 'Zdalny szablon nie może zastąpić Blobs');
  assert.equal(h.store.reads.includes(landing.PUBLISHED_KEY), false, 'An explicit control never consults obsolete data');
  assert.equal(h.store.writes.length, 0);
});

test('an explicit switch to static delivery retires the legacy Blob instead of resurrecting it on the next public read', async t => {
  const h = fixture(t), model = ownPage(); h.store.seed(landing.PUBLISHED_KEY, model);
  t.mock.method(assets, 'publishLandingConfig', async input => ({ model: landing.publicModel(input), sha: 'b'.repeat(40), commitSha: 'c'.repeat(40) }));
  const result = await h.publish({ model, publishMode: 'static-github', expectedPublicationVersion: null, expectedPublishedSha: null, expectedRouteSha: null });
  assert.equal(result.statusCode, 200, result.body);
  const current = body(await bootstrap()).publication;
  assert.equal(current.mode, 'static-github'); assert.equal(current.active, false); assert.equal(current.model, undefined);
  assert.equal(h.store.entries.has(landing.PUBLISHED_KEY), true);
});

test('confirmed absence is explicit and public reads never inspect or expose a private draft', async t => {
  const h = fixture(t); h.store.seed(landing.DRAFT_KEY, ownPage(3, 'TAJNY NIEOPUBLIKOWANY SZKIC'));
  assert.deepEqual(body(await endpoint.handler({ httpMethod: 'GET' })), { active: false, published: false });
  const result = body(await bootstrap());
  assert.equal(result.publication, null); assert.equal(result.publicationUnavailable, false);
  assert.equal(result.active, false); assert.equal(result.published, false);
  assert.equal(h.store.reads.includes(landing.DRAFT_KEY), false); assert.equal(h.store.writes.length, 0);
  assert.doesNotMatch(JSON.stringify(result), /TAJNY NIEOPUBLIKOWANY SZKIC/);
});

for (const failure of ['read-control', 'read-published', 'invalid-published']) test(`${failure} remains an unavailable publication instead of claiming absence or returning defaults`, async t => {
  const h = fixture(t); h.store.seed(landing.DRAFT_KEY, ownPage(3, 'PRYWATNY SZKIC'));
  if (failure === 'read-control') h.store.failedKeys.add(landing.PUBLICATION_KEY);
  if (failure === 'read-published') h.store.failedKeys.add(landing.PUBLISHED_KEY);
  if (failure === 'invalid-published') h.store.seed(landing.PUBLISHED_KEY, {});
  const direct = await endpoint.handler({ httpMethod: 'GET' });
  assert.equal(direct.statusCode, 503); assert.equal(direct.headers['Cache-Control'], 'no-store');
  assert.equal(body(direct).publicationUnavailable, true); assert.equal(body(direct).active, undefined); assert.equal(body(direct).published, undefined);
  const boot = await bootstrap(), result = body(boot);
  assert.equal(result.publicationUnavailable, true); assert.equal(result.publication, null);
  assert.equal(result.active, undefined); assert.equal(result.published, undefined); assert.equal(boot.headers['Cache-Control'], 'no-store');
  assert.equal(h.store.reads.includes(landing.DRAFT_KEY), false); assert.equal(h.store.writes.length, 0);
  assert.doesNotMatch(boot.body, /PRYWATNY SZKIC|Ta matura/);
});
