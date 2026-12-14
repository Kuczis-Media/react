'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const sectionsApi = require('../public/assets/js/landing-sections.js');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function model(custom = []) {
  return { version: 3, revision: 1, branding: { brandName: 'NextMed' }, sections: [
    ...sectionsApi.SYSTEM_IDS.map((id, order) => ({ id, order, enabled: true, title: id, body: '', subtitle: '', ctaLabel: '', ctaHref: '' })),
    ...custom
  ] };
}
function custom(type, suffix = type, extra = {}) {
  return sectionsApi.normalizeCustomSection({ id: `section-${suffix}`, type, order: 6, title: `${type} tytuł`, ...extra });
}
function setup(t, { source, exported, origin = '', preview = false } = {}) {
  const errors = [], requests = [];
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read('index.html'), { url: `https://course.example/${preview ? '?landing-preview=1' : ''}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const w = dom.window, d = w.document;
  const initialGate = [...d.head.querySelectorAll('script:not([src])')].find(script => script.textContent.includes('dataset.landingView'));
  if (initialGate) w.eval(initialGate.textContent);
  w.fetch = async (...args) => { requests.push(args); throw Error('Unexpected public request'); };
  w.NextMedLandingSource = { ready: source || Promise.resolve({ unavailable: true }) };
  if (exported) {
    const marker = d.createElement('meta'); marker.name = 'nextmed-landing-export'; d.head.append(marker);
    const originMeta = d.createElement('meta'); originMeta.name = 'nextmed-landing-origin'; originMeta.content = origin; d.head.append(originMeta);
    const data = d.createElement('script'); data.type = 'application/json'; data.id = 'nextmed-landing-model'; data.textContent = JSON.stringify(exported); d.body.append(data);
  }
  const messages = [], parent = { postMessage: (data, origin) => messages.push({ data, origin }) };
  if (preview) Object.defineProperty(w, 'parent', { value: parent });
  w.eval(read('assets/js/landing-sections.js'));
  const start = () => w.eval(read('assets/js/landing-runtime.js'));
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return { w, d, requests, messages, parent, start };
}

test('public runtime holds a neutral state until the chosen publication resolves and never mounts dashboard React', async t => {
  let resolve;
  const h = setup(t, { source: new Promise(done => { resolve = done; }) });
  const main = h.d.querySelector('main'), form = h.d.querySelector('form[name="contact"]');
  const title = h.d.querySelector('#home .text-2').textContent;
  let ready = 0;
  h.d.addEventListener('nextmed-landing-ready', () => ready++);
  h.w.NextMedUI = { renderLanding() { throw Error('Must not depend on React'); } };
  Object.defineProperty(h.w, 'TypeIt', { get() { throw Error('Must not wait for TypeIt'); } });
  h.start();
  assert.equal(h.d.querySelector('main'), main);
  assert.equal(h.d.querySelector('#home .text-2').textContent, title);
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.documentElement.hasAttribute('data-landing-loading'), false);
  assert.equal(main.dataset.reactView, undefined);
  assert.equal(h.d.documentElement.dataset.landingView, 'loading');
  assert.equal(h.w.getComputedStyle(main).visibility, 'hidden');
  assert.equal(ready, 0);
  const published = model(); published.sections[0].title = 'Opublikowana strona';
  resolve({ publication: { mode: 'netlify-blobs', active: true, model: published } }); await tick();
  assert.equal(ready, 1);
  assert.equal(h.d.documentElement.dataset.landingView, 'ready');
  assert.equal(h.d.querySelector('#home .text-2').textContent, 'Opublikowana strona');
  assert.equal(h.d.documentElement.dataset.landingReady, 'true');
  assert.equal(h.requests.length, 0);
});

test('custom content, images, cards, FAQ and CTA render plain text and one ordered navigation entry', async t => {
  const h = setup(t); h.start(); await tick();
  const customs = sectionsApi.CUSTOM_TYPES.map((type, index) => custom(type, type, {
    order: index, showInNav: true, navLabel: `${type} menu`, layout: 'split', body: 'Pierwszy akapit.\n<img onerror="alert(1)">',
    imageUrl: `/images/${type}.webp`, imageAlt: 'Opis ilustracji', ctaLabel: 'Sprawdź', ctaHref: '#pricing',
    items: ['cards', 'faq'].includes(type) ? [{ id: 'one', title: '<script>pytanie</script>', body: 'Odpowiedź', imageUrl: '/item.webp', ctaLabel: 'Więcej', ctaHref: '/members/' }] : []
  }));
  const value = model(customs); value.sections.slice(0, 6).forEach(section => { section.order += 5; });
  assert.equal(h.w.NextMedLanding.applyModel(value), true);
  assert.deepEqual([...h.d.querySelectorAll('main > section')].slice(0, 5).map(node => node.id), customs.map(section => section.id));
  for (const section of customs) {
    const node = h.d.getElementById(section.id);
    assert.equal(node.dataset.layout, 'split');
    assert.equal(node.querySelector('.landing-custom-body').textContent, section.body);
    assert.equal(node.querySelector('.landing-custom-body img'), null);
    assert.equal(node.querySelector('.landing-custom-image').getAttribute('loading'), 'lazy');
    assert.equal(node.querySelector('.landing-custom-image').getAttribute('decoding'), 'async');
    assert.equal(node.querySelector('.landing-section-cta').getAttribute('href'), '#pricing');
    assert.equal(h.d.querySelectorAll(`.navbar a[href="#${section.id}"]`).length, 1);
    assert.equal(h.d.querySelector(`.navbar a[href="#${section.id}"]`).textContent, section.navLabel);
  }
  assert.equal(h.d.querySelector('#section-faq summary').textContent, '<script>pytanie</script>');
  assert.equal(h.d.querySelector('#section-faq script'), null);
  assert.equal(h.d.querySelector('#section-cards article [src="/item.webp"]').getAttribute('loading'), 'lazy');
  assert.equal(h.d.querySelector('.navbar .menu').lastElementChild.querySelector('a').classList.contains('nav-login'), true);
  assert.equal(h.requests.length, 0);
});

test('preview updates preserve native controls, focus, loaded image nodes and keyed FAQ disclosure state', async t => {
  const h = setup(t); h.start(); await tick();
  const faq = custom('faq', 'faq', { items: [{ id: 'one', title: 'Pierwsze', body: 'Opis', imageUrl: '/one.webp' }, { id: 'two', title: 'Drugie' }] });
  const value = model([faq]);
  assert.equal(h.w.NextMedLanding.applyModel(value), true);
  const form = h.d.querySelector('form[name="contact"]'), molecule = h.d.getElementById('hero-biomolecule'), pricing = h.d.querySelector('[data-pricing]');
  const email = form.querySelector('textarea');
  email.value = 'Szkic wiadomości'; email.focus(); email.setSelectionRange(2, 7);
  assert.equal(h.w.NextMedLanding.applyModel(value), true);
  assert.equal(h.d.activeElement, email);
  const section = h.d.getElementById(faq.id), disclosure = section.querySelector('details'), image = disclosure.querySelector('img');
  disclosure.open = true;
  const changes = [];
  const observer = new h.w.MutationObserver(records => changes.push(...records));
  observer.observe(image, { attributes: true, attributeFilter: ['src'] });
  faq.title = 'Nowy tytuł'; faq.items[0].body = 'Nowa odpowiedź';
  value.sections.forEach(section => section.order++); value.sections.find(section => section.id === 'contact').order = 0;
  assert.equal(h.w.NextMedLanding.applyModel(value), true); await tick();
  assert.equal(h.d.getElementById(faq.id), section);
  assert.equal(section.querySelector('details'), disclosure);
  assert.equal(disclosure.open, true);
  assert.equal(disclosure.querySelector('img'), image);
  assert.equal(changes.length, 0, 'Unchanged image URLs never restart loading');
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.getElementById('hero-biomolecule'), molecule);
  assert.equal(h.d.querySelector('[data-pricing]'), pricing);
  assert.equal(email.value, 'Szkic wiadomości');
  assert.equal(h.d.activeElement, email);
  assert.equal(email.selectionStart, 2);
  assert.equal(email.selectionEnd, 7);
  const summary = disclosure.querySelector('summary'); summary.focus();
  faq.items.reverse(); h.w.NextMedLanding.applyModel(value);
  assert.equal(h.d.activeElement, summary);
  assert.equal(disclosure.open, true);
  assert.equal(section.querySelector('details:last-child'), disclosure);
  observer.disconnect();
});

test('navigation visibility, duplicate links, cleared labels and removed or changed custom sections reconcile cleanly', async t => {
  const h = setup(t); h.start(); await tick();
  const value = model([custom('cards', 'courses', { showInNav: true, navLabel: 'Kursy', items: [{ id: 'one', title: 'Lekcje' }] })]);
  const homeLink = h.d.querySelector('.navbar a[href="#home"]'), homeLabel = homeLink.textContent;
  value.sections[0].navLabel = 'Początek';
  h.w.NextMedLanding.applyModel(value);
  assert.equal(homeLink.textContent, 'Początek');
  const link = h.d.querySelector('.navbar a[href="#section-courses"]'); link.closest('li').after(link.closest('li').cloneNode(true));
  value.sections[0].navLabel = ''; value.sections[1].showInNav = false;
  h.w.NextMedLanding.applyModel(value);
  assert.equal(homeLink.textContent, homeLabel);
  assert.equal(h.d.querySelector('.navbar a[href="#about"]').closest('li').hidden, true);
  assert.equal(h.d.querySelectorAll('.navbar a[href="#section-courses"]').length, 1);
  value.sections[6].enabled = false;
  h.w.NextMedLanding.applyModel(value);
  assert.equal(h.d.getElementById('section-courses').hidden, true);
  assert.equal(link.closest('li').hidden, true);
  Object.assign(value.sections[6], { type: 'faq', enabled: true, showInNav: false });
  h.w.NextMedLanding.applyModel(value);
  assert.equal(h.d.getElementById('section-courses').querySelectorAll('article').length, 0);
  assert.equal(h.d.getElementById('section-courses').querySelectorAll('details').length, 1);
  assert.equal(link.closest('li').hidden, true);
  value.sections.pop(); h.w.NextMedLanding.applyModel(value);
  assert.equal(h.d.getElementById('section-courses'), null);
  assert.equal(h.d.querySelector('.navbar a[href="#section-courses"]'), null);
});

test('standalone custom sections use embedded content without React or network and resolve local assets against their source', t => {
  const value = model([custom('image', 'image', { imageUrl: '/image.webp', ctaLabel: 'Kurs', ctaHref: '/members/' })]);
  const h = setup(t, { exported: value, origin: 'https://course.example' });
  let ready = 0; h.d.addEventListener('nextmed-landing-ready', () => ready++);
  h.start();
  assert.equal(h.d.querySelector('#section-image img').getAttribute('src'), 'https://course.example/image.webp');
  assert.equal(h.d.querySelector('#section-image a').getAttribute('href'), 'https://course.example/members/');
  assert.equal(h.d.querySelector('main').dataset.reactView, undefined);
  assert.equal(ready, 1);
  assert.equal(h.d.documentElement.dataset.landingReady, 'true');
  assert.equal(h.requests.length, 0);
});

test('same-origin preview handshake can scroll custom sections but rejects other senders and unsafe destinations', t => {
  const h = setup(t, { preview: true }); h.start();
  const value = model([custom('content', 'intro', { ctaLabel: 'Kurs', ctaHref: 'https://course.example/members/' })]);
  let scrolled = '';
  h.w.HTMLElement.prototype.scrollIntoView = function() { scrolled = this.id; };
  const token = '12345678-12345678';
  const send = (data, source = h.parent, origin = h.w.location.origin) => h.w.dispatchEvent(new h.w.MessageEvent('message', { source, origin, data }));
  send({ type: 'nextmed:landing-preview:init', token }, {}, 'https://other.example');
  send({ type: 'nextmed:landing-preview:model', token, model: value, scroll: true, selectedId: 'section-intro' });
  assert.equal(h.d.getElementById('section-intro'), null);
  send({ type: 'nextmed:landing-preview:init', token });
  assert.equal(h.messages.length, 1);
  send({ type: 'nextmed:landing-preview:model', token, model: value, scroll: true, selectedId: 'section-intro' });
  assert.equal(scrolled, 'section-intro');
  assert.equal(h.d.documentElement.dataset.landingReady, 'true');
  const externalClick = new h.w.MouseEvent('click', { bubbles: true, cancelable: true });
  h.d.querySelector('#section-intro a').dispatchEvent(externalClick);
  assert.equal(externalClick.defaultPrevented, true);
  const invalid = structuredClone(value); invalid.sections[6].imageUrl = 'https://user:pass@example.test/private.webp';
  assert.equal(h.w.NextMedLanding.applyModel(invalid), false);
  assert.equal(h.requests.length, 0);
});

test('invalid custom section shapes cannot partially replace the last valid publication', async t => {
  const h = setup(t); h.start(); await tick();
  const value = model([custom('content', 'intro', { body: 'Bezpieczna treść' })]);
  h.w.NextMedLanding.applyModel(value);
  const cases = [
    next => next.sections.push({ ...next.sections[6] }),
    next => { next.sections[6].id = 'section-" onmouseover="bad'; },
    next => { next.sections[6].imageUrl = 'javascript:alert(1)'; },
    next => { next.sections[6].ctaHref = '//other.example'; },
    next => { next.sections[6].items = [{ id: 'not-allowed', title: 'Nie' }]; },
    next => { next.sections[6].title = 'Za długi'.repeat(30); }
  ];
  for (const change of cases) {
    const next = structuredClone(value); next.sections[0].title = 'Nie zapisuj tego'; change(next);
    assert.equal(h.w.NextMedLanding.applyModel(next), false);
    assert.equal(h.d.querySelector('#home .text-2').textContent, 'home');
    assert.equal(h.d.querySelector('#section-intro .landing-custom-body').textContent, 'Bezpieczna treść');
  }
});
