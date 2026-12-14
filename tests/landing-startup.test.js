'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const landing = require('../netlify/landing-content.js');
const assets = require('../netlify/site-assets.js');
const endpoint = require('../netlify/functions/landing.js');
const delivery = require('../public/assets/js/landing-delivery-model.js');
const sections = require('../public/assets/js/landing-sections.js');
const read = file => fs.readFileSync(require.resolve(`../public/${file}`), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('public bootstrap resolves route and publication concurrently without exposing draft or account details', async t => {
  const routeGate = deferred(), publicationGate = deferred(); let routeStarted = false, publicationStarted = false;
  t.mock.method(assets, 'readPublicLandingRoute', async (_, options) => {
    assert.equal(options.timeoutMs, 1800); routeStarted = true; await routeGate.promise;
    return delivery.normalize({ target: { repository: 'school/site', ref: 'main', path: 'start.json' } });
  });
  t.mock.method(landing, 'getLandingStore', () => ({}));
  t.mock.method(landing, 'readPublication', async () => {
    publicationStarted = true; await publicationGate.promise;
    return { mode: 'netlify-blobs', version: '11111111-1111-4111-8111-111111111111', model: { ...landing.defaultModel(), updatedBy: 'private-admin' } };
  });
  const request = endpoint.handler({ httpMethod: 'GET', queryStringParameters: { source: 'bootstrap' } });
  assert.equal(routeStarted, true); assert.equal(publicationStarted, true);
  routeGate.resolve(); publicationGate.resolve(); const response = await request, data = JSON.parse(response.body);
  assert.equal(response.statusCode, 200); assert.equal(data.settings.target.repository, 'school/site');
  assert.equal(data.publication.mode, 'netlify-blobs'); assert.equal(data.publication.model.updatedBy, undefined);
  assert.equal(data.draft, undefined); assert.match(response.headers['Cache-Control'], /public/);
});

test('bootstrap keeps a valid Blob publication usable during a route outage and a valid route during a storage outage', async t => {
  let routeFails = true;
  t.mock.method(assets, 'readPublicLandingRoute', async () => {
    if (routeFails) throw Error('route offline');
    return delivery.normalize({ target: { repository: 'school/site', ref: 'main', path: 'start.json' } });
  });
  t.mock.method(landing, 'getLandingStore', () => { if (!routeFails) throw Error('storage offline'); return {}; });
  t.mock.method(landing, 'readPublication', async () => ({ mode: 'netlify-blobs', version: '11111111-1111-4111-8111-111111111111', model: landing.defaultModel() }));
  const unavailableRoute = await endpoint.handler({ httpMethod: 'GET', queryStringParameters: { source: 'bootstrap' } });
  assert.equal(unavailableRoute.headers['Cache-Control'], 'no-store', 'A temporary route failure is not cached for every visitor');
  let data = JSON.parse(unavailableRoute.body);
  assert.equal(data.settings.unavailable, true); assert.equal(data.publication.active, true);
  routeFails = false;
  data = JSON.parse((await endpoint.handler({ httpMethod: 'GET', queryStringParameters: { source: 'bootstrap' } })).body);
  assert.equal(data.settings.target.repository, 'school/site'); assert.equal(data.publication, null); assert.equal(data.publicationUnavailable, true);
});

async function source(fetch, storage = new Map()) {
  const context = {
    URLSearchParams, AbortController, setTimeout, clearTimeout, NextMedLandingDelivery: delivery, ChemLandingSections: sections,
    location: { search: '' }, document: { querySelector: () => null }, fetch,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }
  };
  context.window = context; context.parent = context;
  vm.runInNewContext(read('assets/js/landing-source.js'), context);
  return { route: JSON.parse(JSON.stringify(await context.NextMedLandingSource.ready)), storage };
}

test('one bootstrap request supports dynamic sections and both caches eliminate requests on the next visit', async () => {
  const model = landing.defaultModel(); model.sections.push(sections.createCustomSection('faq'));
  const publication = { mode: 'netlify-blobs', version: '11111111-1111-4111-8111-111111111111', active: true, model };
  let calls = 0;
  const first = await source(async (url, options) => {
    calls++; assert.equal(url, delivery.BOOTSTRAP_URL); assert.equal(options.credentials, 'omit');
    return { ok: true, status: 200, json: async () => ({ settings: delivery.normalize(), publication }) };
  });
  assert.equal(calls, 1); assert.equal(first.route.publication.model.sections.length, 7);
  const second = await source(async () => { throw Error('Fresh cache must not request the network'); }, first.storage);
  assert.equal(second.route.publication.model.sections.length, 7);
});

test('an older server without bootstrap falls back to the established route and publication endpoints', async () => {
  const calls = [];
  const result = await source(async url => {
    calls.push(url);
    return { ok: url !== delivery.BOOTSTRAP_URL, status: url === delivery.BOOTSTRAP_URL ? 404 : 200,
      json: async () => url === delivery.ROUTE_URL ? delivery.normalize({ target: { repository: 'school/site', ref: 'main', path: 'old.json' } }) : { active: false } };
  });
  assert.equal(result.route.target.path, 'old.json');
  assert.deepEqual(calls, [delivery.BOOTSTRAP_URL, delivery.ROUTE_URL, '/.netlify/functions/landing']);
});

test('the public document starts with a neutral state before remote configuration and does not download the Studio bundle', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /dashboard-react\.js|class="landing-loading-state"/);
  const gate = html.indexOf("dataset.landingView = 'loading'");
  assert.ok(gate > 0 && gate < html.indexOf('landing-source.js'), 'The gate runs before source discovery or a page paint');
  assert.match(html, /html\[data-landing-view="loading"\] body > :not\(#landing-load-state\)/);
  assert.match(html, /id="landing-load-retry"[^>]*hidden/);
  assert.doesNotMatch(html, /<link[^>]+payments\/payments\.css/);
  assert.match(html, /<h1 class="text-2">[^<]+<\/h1>/);
});

test('pricing waits until nearby, loads its stylesheet once, and dynamic navigation closes the mobile menu', async t => {
  const dom = new JSDOM(read('index.html'), { url: 'https://course.test', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const w = dom.window, d = w.document, observers = [];
  w.matchMedia = () => ({ matches: true, addEventListener() {} });
  w.NextMedLandingSource = { ready: Promise.resolve(delivery.normalize()) };
  w.IntersectionObserver = class { constructor(callback, options) { this.callback = callback; this.options = options; observers.push(this); } observe() {} disconnect() {} unobserve() {} };
  w.eval(read('assets/start_site/script.js')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(d.querySelector('script[src="/assets/payments/payments.js"]'), null);
  assert.equal(d.querySelector('link[data-landing-pricing-style]'), null);
  const observer = observers.find(item => item.options.rootMargin === '300px'); assert.ok(observer);
  d.getElementById('pricing').hidden = true; observer.callback([{ isIntersecting: true }]);
  assert.equal(d.querySelector('script[src="/assets/payments/payments.js"]'), null);
  d.getElementById('pricing').hidden = false; observer.callback([{ isIntersecting: true }]); observer.callback([{ isIntersecting: true }]);
  assert.equal(d.querySelectorAll('script[src="/assets/payments/payments.js"]').length, 1);
  assert.equal(d.querySelectorAll('link[data-landing-pricing-style]').length, 1);
  const menu = d.querySelector('.navbar .menu'); menu.classList.add('active'); d.querySelector('.menu-toggle').setAttribute('aria-expanded', 'true');
  const link = d.createElement('a'); link.href = '#section-new'; link.textContent = 'Nowa sekcja'; menu.append(link); link.click();
  assert.equal(menu.classList.contains('active'), false); assert.equal(d.querySelector('.menu-toggle').getAttribute('aria-expanded'), 'false');
});

test('landing links follow the visible Studio order, update the active section and skip duplicate pricing actions', async t => {
  const dom = new JSDOM(read('index.html'), { url: 'https://course.test', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  t.after(() => w.close());
  w.matchMedia = () => ({ matches: true });
  w.NextMedLandingSource = { ready: new Promise(() => {}) };
  const frame = () => new Promise(resolve => w.requestAnimationFrame(resolve));
  const refresh = () => d.dispatchEvent(new w.Event('chemdisk-landing-applied'));
  const hero = d.querySelector('#home');
  const custom = d.createElement('section');
  custom.id = 'section-test';
  hero.after(custom);
  const li = d.createElement('li');
  li.innerHTML = '<a href="#section-test">Kurs</a>';
  d.querySelector('#nav-home').after(li);
  let y = 0;
  [...d.querySelectorAll('main section')].forEach((node, i) => {
    node.getBoundingClientRect = () => ({ top: i * 500 - y });
  });
  w.eval(read('assets/start_site/script.js'));
  await frame();
  assert.equal(d.querySelector('.hero-bottom a').hash, '#section-test');
  assert.equal(d.querySelector('.menu a[aria-current]').hash, '#home');
  y = 415;
  w.dispatchEvent(new w.Event('scroll'));
  await frame();
  assert.equal(d.querySelector('.menu a[aria-current]').hash, '#section-test');
  assert.equal(d.querySelectorAll('.menu a[aria-current]').length, 1);
  custom.hidden = d.querySelector('#pricing').hidden = d.querySelector('#about').hidden = true;
  refresh();
  assert.equal(d.querySelector('.hero-bottom a').hash, '#services');
  assert.equal(d.querySelector('.hero-secondary').hidden, true);
  d.querySelector('#pricing').hidden = false;
  d.querySelector('#login-cta').setAttribute('href', '#pricing');
  refresh();
  assert.equal(d.querySelector('.hero-secondary').hidden, true);
  d.querySelector('#login-cta').href = '/members/';
  hero.hidden = true;
  refresh();
  assert.equal(d.querySelector('.hero-secondary').hidden, false);
  assert.equal(d.querySelector('.skip-link').hash, '#services');
  assert.equal(d.querySelector('.footer-bottom a[href^="#"]').hash, '#services');
  hero.hidden = false;
  d.querySelector('main').append(hero);
  refresh();
  assert.equal(d.querySelector('.hero-bottom a').hidden, true);
});

test('landing mobile menu respects hidden items, keyboard focus, escape and outside clicks', t => {
  const dom = new JSDOM(read('index.html'), { url: 'https://course.test', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  t.after(() => w.close());
  w.matchMedia = () => ({ matches: true });
  w.NextMedLandingSource = { ready: new Promise(() => {}) };
  d.querySelector('#nav-home').hidden = true;
  w.eval(read('assets/start_site/script.js'));
  const toggle = d.querySelector('.menu-toggle');
  toggle.click();
  assert.equal(d.activeElement, d.querySelector('#nav-about a'));
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(d.activeElement, toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  d.querySelector('main').click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  d.querySelector('#login-cta').focus();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});
