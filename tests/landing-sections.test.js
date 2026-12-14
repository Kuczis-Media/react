'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sections = require('../public/assets/js/landing-sections.js');
const landing = require('../netlify/landing-content.js');
const assets = require('../netlify/site-assets.js');
const endpoint = require('../netlify/functions/admin-landing.js');
const publicEndpoint = require('../netlify/functions/landing.js');

class MemoryStore {
  constructor() { this.entries = new Map(); this.revision = 0; }
  async getWithMetadata(key) { const entry = this.entries.get(key); return entry ? { data: entry.data, etag: entry.etag } : null; }
  async set(key, data, options = {}) {
    const current = this.entries.get(key);
    if ((options.onlyIfNew && current) || (options.onlyIfMatch && current?.etag !== options.onlyIfMatch)) return { modified: false };
    this.entries.set(key, { data, etag: `revision-${++this.revision}` }); return { modified: true };
  }
}
function expandedModel() {
  const model = landing.defaultModel();
  for (const type of sections.CUSTOM_TYPES) {
    const section = sections.createCustomSection(type, model.sections);
    Object.assign(section, { title: `Sekcja ${type}`, body: 'Pełna treść\nDrugi akapit: ąęł. $x^2$', subtitle: 'Wprowadzenie', imageUrl: '/assets/example.webp', imageAlt: 'Opis zdjęcia',
      ctaLabel: 'Kontakt', ctaHref: '#contact', navLabel: `Menu ${type}`, showInNav: true, layout: 'split', backgroundColor: '#123abc' });
    section.items.forEach(item => Object.assign(item, { title: 'Pytanie lub karta', body: 'Odpowiedź autora\nKolejny akapit', imageUrl: 'https://images.example/card.webp', imageAlt: 'Opis ilustracji', ctaLabel: 'Więcej', ctaHref: '#about' }));
    model.sections.push(section);
  }
  return model;
}
function largeModel() {
  const model = landing.defaultModel();
  for (let index = 0; index < 24; index++) {
    const section = sections.createCustomSection('cards', model.sections);
    section.body = 'ą'.repeat(2000);
    section.items = Array.from({ length: 4 }, () => ({ ...sections.createItem(), title: 'Karta', body: 'ź'.repeat(1000) }));
    model.sections.push(section);
  }
  return model;
}
const own = model => model.sections.filter(section => sections.isCustomSectionId(section.id));
const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
test.afterEach(() => { landing._test.resetStoreFactory(); assets._test.resetPublicCheck(); });

test('one shared UMD contract preserves custom shapes and legacy system defaults in Node and browser', () => {
  const model = expandedModel(), normalized = landing.normalizeModel(model, true);
  assert.equal(normalized.version, 3); assert.equal(normalized.sections.length, 11);
  assert.deepEqual(own(normalized), own(model));
  assert.ok(normalized.sections.filter(section => sections.SYSTEM_IDS.includes(section.id)).every(section => section.showInNav === true));
  for (const version of [1, 2, 3]) {
    const old = landing.defaultModel(); old.version = version;
    assert.deepEqual(landing.normalizeModel(old, true).sections.map(section => section.id), sections.SYSTEM_IDS);
  }
  const context = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(require.resolve('../public/assets/js/landing-sections.js'), 'utf8'), context);
  const browser = context.ChemLandingSections;
  assert.equal(JSON.stringify(browser.normalizeCustomSection(model.sections[8], { strict: true })), JSON.stringify(sections.normalizeCustomSection(model.sections[8], { strict: true })));
  assert.equal(browser.validateSections(model.sections), true);
  assert.deepEqual(sections.normalizeSectionExtras({}), { navLabel: '', showInNav: false, layout: 'centered' });
});

test('30 sections round-trip without dropping content and only the six system sections are required', () => {
  const model = largeModel(), value = landing.normalizeModel(model, true);
  assert.equal(value.sections.length, 30); assert.equal(own(value).length, 24);
  assert.equal(value.sections.at(-1).items[3].body.length, 1000);
  const over = structuredClone(model); over.sections.push({ ...over.sections.at(-1), id: 'section-over-limit' });
  assert.throws(() => landing.normalizeModel(over, true), { code: 'INVALID_LANDING_MODEL' });
  const missing = expandedModel(); missing.sections.splice(0, 1);
  assert.throws(() => landing.normalizeModel(missing, true), { code: 'INVALID_LANDING_MODEL' });
  const disabled = expandedModel(); disabled.sections.forEach(section => { section.enabled = false; });
  assert.equal(landing.normalizeModel(disabled, true).sections.length, 11);
});

test('strict custom validation rejects malformed or oversized fields and duplicate IDs without mutating input', () => {
  const mutations = [
    section => { section.id = 'section-ABC'; }, section => { section.type = 'html'; },
    section => { section.title = 'a'.repeat(121); }, section => { section.body = 'b'.repeat(2001); },
    section => { section.navLabel = 'n'.repeat(61); }, section => { section.showInNav = 'false'; },
    section => { section.layout = 'grid'; }, section => { section.enabled = 0; }, section => { section.order = 0.1; },
    section => { section.unknownAuthorData = 'must not silently disappear'; },
    section => { section.items = null; }, section => { section.items = Array.from({ length: 13 }, () => sections.createItem()); },
    section => { section.items[0].id = ''; }, section => { section.items[0].id = 'a'.repeat(41); },
    section => { section.items.push({ ...section.items[0] }); }, section => { section.items[0].body = 'x'.repeat(1001); },
    section => { section.items[0].title = false; }, section => { section.items[0].script = 'unused'; },
    section => { section.items[0].body = 'text\u0000data'; }
  ];
  for (const mutate of mutations) {
    const model = expandedModel(), section = own(model).find(section => section.type === 'cards'); mutate(section);
    const snapshot = structuredClone(model);
    assert.throws(() => landing.normalizeModel(model, true), { code: 'INVALID_LANDING_MODEL' });
    assert.deepEqual(model, snapshot);
  }
  const duplicate = expandedModel(); duplicate.sections.push(structuredClone(duplicate.sections.at(-1)));
  assert.throws(() => landing.normalizeModel(duplicate, true), { code: 'INVALID_LANDING_MODEL' });
  const dataLoss = expandedModel(); own(dataLoss)[0].items = [sections.createItem()];
  assert.throws(() => landing.normalizeModel(dataLoss, true), { code: 'INVALID_LANDING_MODEL' });
});

test('custom links, colors and images use the existing safe URL contract and active CTA targets including items', () => {
  for (const field of ['imageUrl', 'ctaHref']) {
    for (const value of ['javascript:alert(1)', '//evil.example/image', '/\\evil.example/image', 'https://user:secret@example.com/x', 'http://example.com', 'https://example.com/' + 'a'.repeat(1000)]) {
      const model = expandedModel(), section = own(model).find(section => section.type === 'cards'); section.items[0][field] = value;
      assert.throws(() => landing.normalizeModel(model, true), { code: field === 'imageUrl' ? 'INVALID_LANDING_IMAGE_URL' : 'INVALID_LANDING_LINK' });
    }
  }
  const unsafe = expandedModel(); own(unsafe)[0].backgroundColor = '#fff;display:none';
  assert.throws(() => landing.normalizeModel(unsafe, true), { code: 'INVALID_LANDING_COLOR' });
  const model = expandedModel(), card = own(model).find(section => section.type === 'cards'), target = own(model)[0];
  card.items[0].ctaHref = `#${target.id}`;
  assert.equal(landing.normalizeModel(model, true).sections.length, 11);
  target.enabled = false;
  assert.throws(() => landing.normalizeModel(model, true), { code: 'INVALID_LANDING_LINK_TARGET' });
  card.enabled = false;
  assert.equal(landing.normalizeModel(model, true).sections.length, 11, 'Hidden cards do not expose links to hidden content');
});

test('create and duplicate preserve stable IDs through editing and reject the section limit explicitly', () => {
  const model = expandedModel(), source = own(model).find(section => section.type === 'cards');
  const duplicate = sections.duplicateCustomSection(source, model.sections);
  assert.notEqual(duplicate.id, source.id); assert.notEqual(duplicate.items[0].id, source.items[0].id);
  assert.equal(duplicate.items[0].body, source.items[0].body);
  duplicate.items[0].body = 'Nowa odpowiedź';
  assert.equal(sections.normalizeCustomSection(duplicate, { strict: true }).items[0].id, duplicate.items[0].id);
  assert.notEqual(source.items[0].body, duplicate.items[0].body);
  assert.throws(() => sections.createCustomSection('cards', largeModel().sections), { code: 'INVALID_LANDING_MODEL' });
});

test('custom sections survive large draft save, Blob publication, public read and reopening through actual handlers', async t => {
  const store = new MemoryStore(), user = { id: 'admin-sections-fixture', app_metadata: { roles: ['admin'] } };
  landing._test.setStoreFactory(() => store);
  t.mock.method(global, 'fetch', async () => response(user));
  t.mock.method(assets, 'readLandingRoute', async () => { throw new Error('No external repository'); });
  const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.test', host: 'course.test', 'x-forwarded-proto': 'https' };
  const context = { clientContext: { user, identity: { url: 'https://course.test/.netlify/identity' } } };
  const model = largeModel(); assert.ok(Buffer.byteLength(JSON.stringify(model)) > 64_000);
  const save = await endpoint.handler({ httpMethod: 'PUT', headers, body: JSON.stringify({ model }) }, context);
  assert.equal(save.statusCode, 200, save.body);
  const draft = JSON.parse(save.body).draft;
  const publish = await endpoint.handler({ httpMethod: 'POST', headers, body: JSON.stringify({ action: 'publish', model: draft, publishMode: 'netlify-blobs', expectedPublicationVersion: null }) }, context);
  assert.equal(publish.statusCode, 200, publish.body);
  const publicModel = JSON.parse((await publicEndpoint.handler({ httpMethod: 'GET' })).body).model;
  const reopen = JSON.parse((await endpoint.handler({ httpMethod: 'GET', headers }, context)).body);
  for (const value of [draft, publicModel, reopen.draft, reopen.published]) assert.deepEqual(own(value), own(model));
  assert.doesNotMatch(JSON.stringify(publicModel), /updatedBy|admin-sections-fixture/);
});

for (const provider of ['github', 'gitea']) test(`${provider} stores and reopens custom sections above the old 64k artifact limit`, async () => {
  const model = largeModel(), files = new Map(), sha = 'a'.repeat(40), commit = 'b'.repeat(40);
  const env = provider === 'github' ? { GIT_PROVIDER: 'github', GITHUB_SITE_ASSETS_REPOSITORY: 'school/public', GITHUB_SITE_ASSETS_TOKEN: 'fixture-git' }
    : { GIT_PROVIDER: 'gitea', GITEA_BASE_URL: 'https://git.example.test', GITEA_SITE_ASSETS_REPOSITORY: 'school/public', GITEA_SITE_ASSETS_TOKEN: 'fixture-git' };
  const fetchImpl = async (rawUrl, options = {}) => {
    const url = new URL(rawUrl);
    if (['PUT', 'POST'].includes(options.method)) {
      const body = JSON.parse(options.body); files.set(url.pathname, { type: 'file', encoding: 'base64', content: body.content, sha });
      return response({ content: { sha }, commit: { sha: commit } });
    }
    if (url.pathname.includes('/contents/')) return response(files.get(url.pathname) || {}, files.has(url.pathname) ? 200 : 404);
    if (url.pathname.includes('/branches/')) return response({ commit: { sha: commit } });
    return response({ private: false });
  };
  const published = await assets.publishLandingConfig(model, env, { fetchImpl, expectedSha: null });
  const reopened = await assets.readLandingConfig(env, { fetchImpl });
  assert.equal(reopened.sha, sha); assert.deepEqual(own(published.model), own(model)); assert.deepEqual(own(reopened.model), own(model));
  assert.ok(Buffer.from([...files.values()][0].content, 'base64').length > 64_000);
});

test('GitHub files above 1 MiB reopen through their immutable trusted blob, with size and SHA guards', async () => {
  const model = largeModel();
  for (const section of own(model)) section.items = Array.from({ length: 12 }, () => ({ ...sections.createItem(), body: 'ź'.repeat(1000),
    imageUrl: 'https://images.example/' + 'a'.repeat(900), ctaHref: 'https://course.example/' + 'b'.repeat(900) }));
  const artifact = JSON.stringify({ active: true, model: landing.publicModel(model) }), bytes = Buffer.from(artifact), sha = 'a'.repeat(40);
  assert.ok(bytes.length > 1024 * 1024); assert.ok(bytes.length < landing.MAX_MODEL_BYTES);
  let contentsSize = bytes.length, blobSha = sha, blobReads = 0;
  const env = { GIT_PROVIDER: 'github', GITHUB_SITE_ASSETS_REPOSITORY: 'school/public', GITHUB_SITE_ASSETS_TOKEN: 'fixture-git' };
  const fetchImpl = async rawUrl => {
    const url = new URL(rawUrl); assert.equal(url.origin, 'https://api.github.com');
    if (url.pathname.includes('/contents/')) return response({ sha, size: contentsSize, type: 'file', encoding: 'none', content: '', download_url: 'https://untrusted.example/secret' });
    if (url.pathname.includes('/git/blobs/')) {
      blobReads++; assert.ok(url.pathname.endsWith(`/${sha}`)); assert.equal(url.search, '');
      return response({ sha: blobSha, size: bytes.length, encoding: 'base64', content: bytes.toString('base64') });
    }
    if (url.pathname.includes('/branches/')) return response({ commit: { sha } });
    return response({ private: false });
  };
  const opened = await assets.readLandingConfig(env, { fetchImpl });
  assert.deepEqual(own(opened.model), own(model)); assert.equal(opened.sha, sha); assert.equal(blobReads, 1);
  contentsSize = landing.MAX_MODEL_BYTES + 64 * 1024 + 1;
  await assert.rejects(() => assets.readLandingConfig(env, { fetchImpl }), { code: 'LANDING_CONFIG_TOO_LARGE', status: 413 });
  assert.equal(blobReads, 1, 'An oversized metadata entry is rejected before downloading its blob');
  contentsSize = bytes.length; blobSha = 'b'.repeat(40);
  await assert.rejects(() => assets.readLandingConfig(env, { fetchImpl }), { code: 'LANDING_STATIC_CONFIG_INVALID' });
});

test('oversized UTF-8 models are rejected explicitly before a draft or Git mutation', async () => {
  const model = expandedModel(); model.unrecognizedPadding = 'ą'.repeat(sections.MAX_MODEL_BYTES / 2);
  assert.throws(() => landing.normalizeModel(model, true), { code: 'LANDING_CONFIG_TOO_LARGE', status: 413 });
  const store = new MemoryStore(); await assert.rejects(() => landing.saveDraft(store, model, 'fixture'), { code: 'LANDING_CONFIG_TOO_LARGE' });
  assert.equal(store.entries.size, 0);
  let requests = 0;
  await assert.rejects(() => assets.publishLandingConfig(model, { GITHUB_SITE_ASSETS_TOKEN: 'fixture' }, { expectedSha: null, fetchImpl: async () => { requests++; } }), { code: 'LANDING_CONFIG_TOO_LARGE' });
  assert.equal(requests, 0);
});
