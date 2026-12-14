'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const landing = require('../netlify/landing-content.js');
const delivery = require('../public/assets/js/landing-delivery-model.js');
const read = file => fs.readFileSync(require.resolve(`../public/${file}`), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const response = (value, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => value });
const VERSION = '11111111-1111-4111-8111-111111111111';
function published(title = 'Moja opublikowana strona') {
  const model = landing.defaultModel(); model.revision = 8;
  model.sections.find(section => section.id === 'home').title = title;
  model.sections.find(section => section.id === 'home').heroVisual = 'biomolecule-banner';
  return { mode: 'netlify-blobs', version: VERSION, active: true, model };
}
function setup(t, { fetch, preview = false, cache = {} } = {}) {
  const errors = [], requests = [], messages = [];
  const virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read('index.html'), { url: `https://course.example/${preview ? '?landing-preview=1' : ''}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window, d = w.document;
  const gate = [...d.head.querySelectorAll('script:not([src])')].find(script => script.textContent.includes('dataset.landingView'));
  assert.ok(gate, 'A synchronous gate exists before deferred scripts'); w.eval(gate.textContent);
  for (const [key, value] of Object.entries(cache)) w.localStorage.setItem(key, JSON.stringify(value));
  w.fetch = async (url, options) => { requests.push({ url: String(url), options }); return fetch ? fetch(String(url), options) : Promise.reject(Error('Unexpected network request')); };
  const parent = { postMessage: (data, origin) => messages.push({ data, origin }) };
  if (preview) Object.defineProperty(w, 'parent', { value: parent });
  w.eval(read('assets/js/landing-sections.js')); w.eval(read('assets/js/landing-delivery-model.js'));
  let ready = 0; d.addEventListener('nextmed-landing-ready', () => ready++);
  const start = () => { w.eval(read('assets/js/landing-source.js')); w.eval(read('assets/js/landing-runtime.js')); };
  const startWithoutSource = () => w.eval(read('assets/js/landing-runtime.js'));
  const state = expected => {
    assert.equal(d.documentElement.dataset.landingView, expected);
    assert.equal(w.getComputedStyle(d.querySelector('main')).visibility, expected === 'ready' ? 'visible' : 'hidden');
    assert.equal(w.getComputedStyle(d.querySelector('.navbar')).visibility, expected === 'ready' ? 'visible' : 'hidden');
  };
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return { w, d, requests, messages, parent, start, startWithoutSource, state, ready: () => ready };
}

test('initial public load never reveals sample content before the correct asynchronous Blob publication', async t => {
  const gate = deferred(), publication = published();
  const h = setup(t, { fetch: async url => { assert.equal(url, delivery.BOOTSTRAP_URL); return gate.promise; } });
  const form = h.d.querySelector('form[name="contact"]'), hero = h.d.getElementById('hero-biomolecule');
  const originalTitle = h.d.querySelector('#home .text-2').textContent;
  h.state('loading'); h.start(); await tick(); h.state('loading');
  assert.equal(h.d.querySelector('#home .text-2').textContent, originalTitle);
  assert.equal(h.ready(), 0);
  gate.resolve(response({ settings: delivery.normalize(), publication })); await tick();
  h.state('ready');
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Moja opublikowana strona');
  assert.equal(h.d.getElementById('home').dataset.heroVisual, 'biomolecule-banner');
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.getElementById('hero-biomolecule'), hero);
  assert.equal(h.ready(), 1); assert.equal(h.requests.length, 1);
});

test('bootstrap failure stays neutral and explicit retry forces a new Source read without ever showing the sample', async t => {
  const retry = deferred(); let count = 0;
  const h = setup(t, { fetch: async url => {
    assert.equal(url, delivery.BOOTSTRAP_URL); count++;
    return count === 1 ? response({}, 503) : retry.promise;
  } });
  h.start(); await tick(); h.state('error');
  assert.equal(h.ready(), 0);
  assert.equal(h.d.getElementById('landing-load-retry').hidden, false);
  h.d.getElementById('landing-load-retry').click(); await tick(); h.state('loading');
  assert.equal(count, 2, 'Source.refresh bypasses the cached unavailable result');
  assert.equal(h.d.getElementById('landing-load-retry').hidden, true);
  retry.resolve(response({ settings: delivery.normalize(), publication: published('Po ponowieniu') })); await tick();
  h.state('ready'); assert.equal(h.d.querySelector('#home .text-2').textContent, 'Po ponowieniu');
  assert.equal(h.ready(), 1);
});

test('a configured static publication returning 404 remains an error instead of revealing the checked-in page', async t => {
  const settings = delivery.normalize({ target: { repository: 'school/published', ref: 'main', path: 'start.json' } });
  const h = setup(t, { fetch: async url => url === delivery.BOOTSTRAP_URL
    ? response({ settings, publication: { mode: 'static-github', version: VERSION, published: true } }) : response({}, 404) });
  h.start(); await tick(); h.state('error');
  assert.equal(h.ready(), 0);
  assert.deepEqual(h.requests.map(request => request.url), [delivery.BOOTSTRAP_URL, delivery.rawUrl(settings.target)]);
  assert.equal(h.d.getElementById('landing-load-retry').hidden, false);
});

test('confirmed absence plus a missing default JSON reveals the checked-in page once', async t => {
  const settings = delivery.normalize();
  const h = setup(t, { fetch: async url => url === delivery.BOOTSTRAP_URL
    ? response({ settings, publication: null, published: false }) : response({}, 404) });
  const originalTitle = h.d.querySelector('#home .text-2').textContent;
  h.start(); await tick(); h.state('ready');
  assert.equal(h.d.querySelector('#home .text-2').textContent, originalTitle);
  assert.equal(h.ready(), 1);
  assert.equal(h.requests.length, 2);
});

test('a saved custom static target returning 404 remains unavailable even without a publication control', async t => {
  const settings = delivery.normalize({ target: { repository: 'school/legacy-site', ref: 'main', path: 'start.json' } });
  const h = setup(t, { fetch: async url => url === delivery.BOOTSTRAP_URL
    ? response({ settings, publication: null, published: false }) : response({}, 404) });
  h.start(); await tick(); h.state('error');
  assert.equal(h.ready(), 0);
  assert.deepEqual(h.requests.map(request => request.url), [delivery.BOOTSTRAP_URL, delivery.rawUrl(settings.target)]);
  assert.equal(h.d.getElementById('landing-load-retry').hidden, false);
});

test('a failed static load cannot reuse a cached model from a different repository or publication version', async t => {
  const settings = delivery.normalize({ target: { repository: 'school/current', ref: 'main', path: 'config.json' } });
  const cache = { 'chem.landing.public.v3': { model: published('Stara strona').model, checkedAt: Date.now(), source: 'static', configUrl: 'https://other.example/config.json', publicationVersion: '22222222-2222-4222-8222-222222222222' } };
  const h = setup(t, { cache, fetch: async url => url === delivery.BOOTSTRAP_URL
    ? response({ settings, publication: { mode: 'static-github', version: VERSION, published: true } }) : response({}, 503) });
  h.start(); await tick(); h.state('error'); assert.equal(h.ready(), 0);
  assert.notEqual(h.d.querySelector('#home .text-2').textContent, 'Stara strona');
});

test('legacy Blob publication retains its exact full-banner model while route discovery is unavailable', async t => {
  const publication = { ...published('Historyczny landing'), version: null, legacy: true };
  const h = setup(t, { fetch: async () => response({ settings: { ...delivery.normalize(), unavailable: true }, publication }) });
  h.start(); await tick(); h.state('ready');
  assert.equal(h.d.getElementById('home').dataset.heroVisual, 'biomolecule-banner');
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Historyczny landing');
  assert.equal(h.requests.length, 1); assert.equal(h.ready(), 1);
});

test('an older bootstrap reporting unconfirmed null discovers the established legacy Blob before revealing content', async t => {
  const publication = published('Starszy endpoint');
  const h = setup(t, { fetch: async url => {
    if (url === delivery.BOOTSTRAP_URL) return response({ settings: delivery.normalize(), publication: null });
    if (url === delivery.ROUTE_URL) return response(delivery.normalize());
    assert.equal(url, '/.netlify/functions/landing');
    return response({ active: true, model: publication.model });
  } });
  h.start(); await tick(); h.state('ready');
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Starszy endpoint');
  assert.equal(h.d.getElementById('home').dataset.heroVisual, 'biomolecule-banner');
  assert.deepEqual(h.requests.map(request => request.url), [delivery.BOOTSTRAP_URL, delivery.ROUTE_URL, '/.netlify/functions/landing']);
  assert.equal(h.ready(), 1);
});

test('if the Source script is unavailable the real public document still resolves bootstrap rather than the sample repository', async t => {
  const h = setup(t, { fetch: async url => {
    assert.equal(url, delivery.BOOTSTRAP_URL);
    return response({ settings: delivery.normalize(), publication: published('Bez modułu Source') });
  } });
  h.startWithoutSource(); await tick(); h.state('ready');
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Bez modułu Source');
  assert.equal(h.requests.length, 1);
});

test('missing Source and delivery modules keep a clear error with retry instead of exposing a guessed default', async t => {
  const h = setup(t); delete h.w.NextMedLandingDelivery;
  h.startWithoutSource(); await tick(); h.state('error');
  assert.equal(h.ready(), 0); assert.equal(h.requests.length, 0);
  assert.equal(h.d.getElementById('landing-load-retry').hidden, false);
});

test('preview stays gated through handshake and invalid messages until its valid edited model arrives', async t => {
  const h = setup(t, { preview: true }); h.start(); await tick(); h.state('loading');
  const token = '12345678-12345678';
  const send = (data, source = h.parent, origin = h.w.location.origin) => h.w.dispatchEvent(new h.w.MessageEvent('message', { source, origin, data }));
  send({ type: 'nextmed:landing-preview:init', token });
  assert.equal(h.messages.length, 1); h.state('loading');
  send({ type: 'nextmed:landing-preview:model', token, model: {} }); h.state('loading');
  send({ type: 'nextmed:landing-preview:model', token: 'wrong-token', model: published().model }); h.state('loading');
  send({ type: 'nextmed:landing-preview:model', token, model: published('Edytowany podgląd').model });
  h.state('ready'); assert.equal(h.ready(), 1);
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Edytowany podgląd');
  assert.equal(h.requests.length, 0);
});

