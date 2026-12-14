'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sections = require('../public/assets/js/landing-sections.js');
const delivery = require('../public/assets/js/landing-delivery-model.js');
const landing = require('../netlify/landing-content.js');
const endpoint = require('../netlify/functions/landing.js');
const assets = require('../netlify/site-assets.js');
const source = fs.readFileSync(require.resolve('../public/assets/js/landing-source.js'), 'utf8');
const route = delivery.normalize({ target: { repository: 'school/site', ref: 'main', path: 'landing/config.json' } });
function page(title) {
  const value = landing.defaultModel(); value.branding.brandName = 'Moja akademia';
  Object.assign(value.sections[0], { title, heroVisual: 'biomolecule-banner', backgroundColor: '#123456' });
  return value;
}
function publication(title, revision = 1) {
  const model = page(title); model.revision = revision;
  return { mode: 'netlify-blobs', version: `${String(revision).padStart(8, '0')}-1111-4111-8111-111111111111`, active: true, model };
}
function run({ cache = [], fetchImpl, blockedStorage = false, allowLegacy = false }) {
  const storage = new Map(cache), requests = [];
  const context = {
    NextMedLandingDelivery: delivery, ChemLandingSections: sections,
    URLSearchParams, AbortController, setTimeout, clearTimeout,
    location: { search: '' }, document: { querySelector: () => null },
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => { if (blockedStorage) throw new Error('Storage disabled'); storage.set(key, value); }
    },
    fetch: async (url, options) => {
      assert.ok((allowLegacy ? [delivery.BOOTSTRAP_URL, delivery.ROUTE_URL, '/.netlify/functions/landing'] : [delivery.BOOTSTRAP_URL]).includes(url));
      assert.equal(options.credentials, 'omit');
      requests.push(url);
      const result = await fetchImpl(url), status = result?.httpStatus || 200;
      return { status, ok: status < 400, json: async () => result?.httpStatus ? result.payload : result };
    }
  };
  context.window = context; context.parent = context;
  vm.runInNewContext(source, context);
  return { api: context.NextMedLandingSource, storage, requests };
}

test('a stale false-absence cache cannot hide the real legacy Blob publication from the actual bootstrap', async t => {
  const model = page('Własna starsza opublikowana strona');
  landing._test.setStoreFactory(() => ({
    getWithMetadata: async key => key === landing.PUBLISHED_KEY ? { data: JSON.stringify(model), etag: 'legacy-publication' } : null,
    set: async () => { throw new Error('Public reads must never migrate storage'); }
  }));
  t.after(() => landing._test.resetStoreFactory());
  t.mock.method(assets, 'readPublicLandingRoute', async () => route);
  const h = run({ cache: [
    ['nextmed.landing.route.v2', JSON.stringify({ settings: route, checkedAt: Date.now() })],
    ['nextmed.landing.publication.v1', JSON.stringify({ publication: null, checkedAt: Date.now() })]
  ], fetchImpl: async () => {
    const result = await endpoint.handler({ httpMethod: 'GET', queryStringParameters: { source: 'bootstrap' } });
    assert.equal(result.statusCode, 200); return JSON.parse(result.body);
  } });
  const current = await h.api.ready;
  assert.equal(h.requests.length, 1); assert.notEqual(h.api.publicationCacheKey, 'nextmed.landing.publication.v1');
  assert.equal(current.publication.legacy, true); assert.equal(current.publication.version, null); assert.equal(current.publication.active, true);
  assert.equal(current.publication.model.sections[0].title, model.sections[0].title);
  assert.equal(current.publication.model.sections[0].heroVisual, 'biomolecule-banner');
  assert.equal(current.publication.model.sections[0].backgroundColor, '#123456');
});

for (const blockedStorage of [false, true]) test(`refresh failure retains the latest successful page rather than the initial snapshot (${blockedStorage ? 'blocked' : 'working'} storage)`, async () => {
  let failed = false;
  const old = publication('Stara opublikowana strona', 1), latest = publication('Bieżąca opublikowana strona', 2);
  const h = run({ blockedStorage, cache: [
    ['nextmed.landing.route.v2', JSON.stringify({ settings: route, checkedAt: Date.now() - 300_001 })],
    ['nextmed.landing.publication.v2', JSON.stringify({ publication: old, checkedAt: Date.now() - 300_001 })]
  ], fetchImpl: async () => { if (failed) throw new Error('Offline'); return { settings: route, publication: latest, publicationUnavailable: false }; } });
  assert.equal((await h.api.ready).publication.model.sections[0].title, latest.model.sections[0].title);
  failed = true;
  const retried = await h.api.refresh();
  assert.equal(retried.publication.model.sections[0].title, latest.model.sections[0].title);
  assert.equal(retried.publication.version, latest.version); assert.equal(retried.publicationUnavailable, true);
  assert.equal(h.requests.length, 2);
});

test('a current explicit static control replaces an expired legacy Blob cache', async () => {
  const legacy = { mode: 'netlify-blobs', legacy: true, version: null, active: true, model: page('Starsza publikacja Blobs') };
  const control = { mode: 'static-github', version: '22222222-1111-4111-8111-111111111111', active: false };
  const h = run({ cache: [
    ['nextmed.landing.route.v2', JSON.stringify({ settings: route, checkedAt: Date.now() - 300_001 })],
    ['nextmed.landing.publication.v2', JSON.stringify({ publication: legacy, checkedAt: Date.now() - 300_001 })]
  ], fetchImpl: async () => ({ settings: route, publication: control, publicationUnavailable: false }) });
  const current = await h.api.ready;
  assert.equal(current.publication.mode, 'static-github'); assert.equal(current.publication.version, control.version); assert.equal(current.publication.model, undefined);
});

test('null-version data without the explicit active legacy contract remains unavailable', async () => {
  for (const invalid of [
    { mode: 'netlify-blobs', version: null, active: true, model: page('Niepełny kontrakt') },
    { mode: 'netlify-blobs', version: null, legacy: true, active: false, model: page('Nieaktywna publikacja') },
    { mode: 'netlify-blobs', version: null, legacy: true, active: true, model: {} }
  ]) {
    const h = run({ fetchImpl: async () => ({ settings: route, publication: invalid, publicationUnavailable: false }) });
    const current = await h.api.ready;
    assert.equal(current.publication, undefined); assert.equal(current.publicationUnavailable, true);
  }
});

test('an older null bootstrap checks the legacy endpoint and retains its real published Blob model', async () => {
  const model = page('Własna strona z poprzedniego endpointu');
  const h = run({ allowLegacy: true, fetchImpl: async url => url === delivery.BOOTSTRAP_URL
    ? { settings: route, publication: null, publicationUnavailable: false }
    : url === delivery.ROUTE_URL ? route : { active: true, model } });
  const result = await h.api.ready;
  assert.deepEqual(h.requests, [delivery.BOOTSTRAP_URL, delivery.ROUTE_URL, '/.netlify/functions/landing']);
  assert.equal(result.publication.mode, 'netlify-blobs'); assert.equal(result.publication.legacy, true); assert.equal(result.publication.version, null);
  assert.equal(result.publication.model.sections[0].title, model.sections[0].title); assert.equal(result.publication.model.sections[0].heroVisual, 'biomolecule-banner');
});

test('a missing legacy endpoint does not confirm that no Blob publication exists', async () => {
  const h = run({ allowLegacy: true, fetchImpl: async url => url === delivery.BOOTSTRAP_URL
    ? { settings: route, publication: null, publicationUnavailable: false }
    : url === delivery.ROUTE_URL ? route : { httpStatus: 404 } });
  const result = await h.api.ready;
  assert.equal(result.publicationUnavailable, true); assert.equal(result.publication, undefined);
});

test('explicit absence from the new bootstrap requires no legacy requests', async () => {
  const h = run({ fetchImpl: async () => ({ settings: route, publication: null, publicationUnavailable: false, active: false, published: false }) });
  const result = await h.api.ready;
  assert.equal(h.requests.length, 1); assert.equal(result.publication, undefined); assert.equal(result.publicationUnavailable, undefined);
});
