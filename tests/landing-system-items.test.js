'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { buildSync } = require('esbuild');
const { options } = require('../scripts/build-dashboard.cjs');
const sections = require('../public/assets/js/landing-sections.js');
const landing = require('../netlify/landing-content.js');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const itemSection = (model, id) => model.sections.find(section => section.id === id);
let bundle;

function page(t, react = false) {
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read('index.html'), { url: 'https://course.example/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.TextEncoder = TextEncoder;
  w.scrollTo = () => {};
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.eval(read('assets/js/landing-sections.js'));
  if (react) {
    bundle ||= buildSync({ ...options, write: false, logLevel: 'silent' }).outputFiles[0].text;
    w.eval(bundle);
  } else {
    const marker = d.createElement('meta'); marker.name = 'nextmed-landing-export'; d.head.append(marker);
    w.eval(read('assets/js/landing-runtime.js'));
  }
  t.after(() => { if (react) w.NextMedUI.releaseWithin(d.body); w.close(); assert.deepEqual(errors, []); });
  return { w, d, apply: model => react ? w.NextMedUI.renderLanding(d.querySelector('main'), model) : w.NextMedLanding.applyModel(model) };
}

test('system item defaults match every checked-in card and step, and legacy absence differs from an intentional empty list', () => {
  const dom = new JSDOM(read('index.html'));
  for (const [id, selector, title] of [['services', '.serv-content > .card', '.text'], ['skills', '.steps-list > li', 'strong']]) {
    const expected = [...dom.window.document.querySelectorAll(`#${id} ${selector}`)].map(node => ({ title: node.querySelector(title).textContent, body: node.querySelector('p').textContent }));
    const defaults = sections.defaultSystemItems(id);
    assert.deepEqual(defaults.map(({ title, body }) => ({ title, body })), expected);
    assert.equal(defaults.length, id === 'services' ? 6 : 3);
    defaults[0].title = 'Szkic';
    assert.equal(sections.defaultSystemItems(id)[0].title, expected[0].title, 'Each editor receives independent default items');
    const old = landing.normalizeModel(landing.defaultModel(), true);
    assert.equal(Object.hasOwn(itemSection(old, id), 'items'), false);
    assert.deepEqual(sections.normalizeSystemItems(id, undefined), sections.defaultSystemItems(id));
    assert.deepEqual(sections.normalizeSystemItems(id, []), []);
    itemSection(old, id).items = [];
    assert.deepEqual(itemSection(landing.normalizeModel(old, true), id).items, []);
  }
  dom.window.close();
});

test('system items enforce the shared limits and safe content before saving, including duplicates and hidden target links', () => {
  for (const id of sections.SYSTEM_ITEM_IDS) {
    const valid = landing.defaultModel();
    itemSection(valid, id).items = Array.from({ length: 12 }, (_, index) => ({ ...sections.createItem(), title: `Pozycja ${index + 1}`, body: 'Pełna treść' }));
    assert.equal(itemSection(landing.normalizeModel(valid, true), id).items.length, 12);
    const changes = [
      section => { section.items.push(sections.createItem()); },
      section => { section.items = null; },
      section => { section.items = {}; },
      section => { section.items[1].id = section.items[0].id; },
      section => { section.items[0].title = 'a'.repeat(121); },
      section => { section.items[0].body = 'b'.repeat(1001); },
      section => { section.items[0].unknownText = 'Do not silently remove'; }
    ];
    for (const change of changes) {
      const value = structuredClone(valid); change(itemSection(value, id));
      assert.throws(() => landing.normalizeModel(value, true), { code: 'INVALID_LANDING_MODEL' });
    }
    for (const [field, value, code] of [['imageUrl', 'javascript:alert(1)', 'INVALID_LANDING_IMAGE_URL'], ['ctaHref', '//other.example', 'INVALID_LANDING_LINK']]) {
      const invalid = structuredClone(valid); itemSection(invalid, id).items[0][field] = value;
      assert.throws(() => landing.normalizeModel(invalid, true), { code });
    }
    const invalidTarget = structuredClone(valid);
    Object.assign(itemSection(invalidTarget, id).items[0], { ctaLabel: 'Kontakt', ctaHref: '#contact' });
    itemSection(invalidTarget, 'contact').enabled = false;
    assert.throws(() => landing.normalizeModel(invalidTarget, true), { code: 'INVALID_LANDING_LINK_TARGET' });
  }
  const unsupported = landing.defaultModel(); itemSection(unsupported, 'home').items = [];
  assert.throws(() => landing.normalizeModel(unsupported, true), { code: 'INVALID_LANDING_MODEL' });
});

test('system card content, intentional blanks and empty lists survive draft, publication and reopening', async () => {
  const entries = new Map(); let etag = 0;
  const store = {
    async getWithMetadata(key) { const entry = entries.get(key); return entry ? { data: entry.data, etag: entry.etag } : null; },
    async set(key, data, options = {}) {
      const old = entries.get(key);
      if ((options.onlyIfNew && old) || (options.onlyIfMatch && options.onlyIfMatch !== old?.etag)) return { modified: false };
      entries.set(key, { data, etag: String(++etag) }); return { modified: true };
    }
  };
  const model = landing.defaultModel();
  itemSection(model, 'services').items = [{ ...sections.defaultSystemItems('services')[4], title: '', body: '', imageUrl: '/board.webp', imageAlt: 'Tablica', ctaLabel: 'Kontakt', ctaHref: '#contact' }, { ...sections.createItem(), title: 'Nowa karta', body: 'Własne wyjaśnienie' }];
  itemSection(model, 'skills').items = [];
  const draft = await landing.saveDraft(store, model, 'fixture-admin');
  const published = await landing.publish(store, draft, 'fixture-admin');
  const reopened = await landing.readEditorState(store);
  for (const value of [draft, published, reopened.draft, reopened.published, landing.publicModel(published)]) {
    assert.deepEqual(itemSection(value, 'services').items, itemSection(model, 'services').items);
    assert.deepEqual(itemSection(value, 'skills').items, []);
  }
  const restored = structuredClone(reopened.draft);
  delete itemSection(restored, 'services').items; delete itemSection(restored, 'skills').items;
  const saved = await landing.saveDraft(store, restored, 'fixture-admin');
  assert.equal(Object.hasOwn(itemSection(saved, 'services'), 'items'), false);
  assert.equal(Object.hasOwn(itemSection(saved, 'skills'), 'items'), false);
});

test('DOM renderer retains old card appearance, reconciles authored items and restores legacy defaults after explicit removal', t => {
  const h = page(t), model = landing.defaultModel();
  const services = h.d.querySelector('#services .serv-content'), steps = h.d.querySelector('#skills .steps-list');
  const originalServices = services.innerHTML, originalSteps = steps.innerHTML;
  const oldCard = services.children[1], oldStep = steps.children[1], molecule = h.d.getElementById('hero-biomolecule');
  assert.equal(h.apply(model), true);
  assert.equal(services.innerHTML, originalServices);
  assert.equal(steps.innerHTML, originalSteps);
  const cards = sections.defaultSystemItems('services'), skills = sections.defaultSystemItems('skills');
  Object.assign(cards[1], { title: 'Własny tytuł', body: 'Treść\nDrugi akapit', imageUrl: '/quiz.webp', imageAlt: 'Quiz', ctaLabel: 'Zobacz kontakt', ctaHref: '#contact' });
  itemSection(model, 'services').items = [cards[1], { ...sections.createItem(), title: '<b>Nowa karta</b>', body: 'Opis' }];
  Object.assign(itemSection(model, 'services'), { ctaLabel: 'Główny przycisk', ctaHref: '#pricing' });
  skills[1].imageUrl = '/access.webp'; skills[1].ctaLabel = 'Dostęp'; skills[1].ctaHref = '/purchase/';
  itemSection(model, 'skills').items = [skills[1]];
  assert.equal(h.apply(model), true);
  assert.equal(services.children.length, 2);
  assert.equal(services.children[0], oldCard);
  assert.equal(services.children[0].querySelector('.card-index').textContent, '01');
  assert.ok(oldCard.querySelector('.mini-answers'), 'Existing authored card keeps its original illustration');
  assert.equal(oldCard.querySelector('.landing-item-image').getAttribute('loading'), 'lazy');
  assert.equal(oldCard.querySelector('.landing-item-cta').getAttribute('href'), '#contact');
  assert.equal(h.d.querySelector('#services .max-width > .landing-section-cta').textContent, 'Główny przycisk');
  assert.equal(services.children[1].querySelector('.text').textContent, '<b>Nowa karta</b>');
  assert.equal(services.children[1].querySelector('b'), null);
  assert.equal(steps.children[0], oldStep);
  assert.equal(oldStep.querySelector('.step-number').textContent, '1');
  const image = oldCard.querySelector('.landing-item-image'), cta = oldCard.querySelector('.landing-item-cta'); cta.focus();
  itemSection(model, 'services').items.reverse(); h.apply(model);
  assert.equal(h.d.activeElement, cta);
  assert.equal(oldCard.querySelector('.landing-item-image'), image);
  itemSection(model, 'services').items = []; itemSection(model, 'skills').items = [];
  h.apply(model);
  assert.equal(services.children.length, 0); assert.equal(services.hidden, true);
  assert.equal(steps.children.length, 0); assert.equal(steps.hidden, true);
  assert.equal(h.d.getElementById('services').classList.contains('landing-no-items'), true);
  delete itemSection(model, 'services').items; delete itemSection(model, 'skills').items;
  h.apply(model);
  assert.equal(services.children.length, 6); assert.equal(steps.children.length, 3);
  assert.equal(services.children[1], oldCard); assert.equal(steps.children[1], oldStep);
  assert.equal(oldCard.querySelector('.text').textContent, 'Quizy i egzaminy');
  assert.equal(oldCard.querySelector('p').textContent, sections.defaultSystemItems('services')[1].body);
  assert.equal(image.hidden, true); assert.equal(image.getAttribute('src'), null); assert.equal(cta.hidden, true);
  assert.equal(h.d.getElementById('hero-biomolecule'), molecule);
});

test('React compatibility renders editable system cards and steps with existing decorations, lazy images and independent CTAs', t => {
  const h = page(t, true), model = landing.defaultModel();
  const services = itemSection(model, 'services'), skills = itemSection(model, 'skills');
  services.items = sections.defaultSystemItems('services');
  skills.items = sections.defaultSystemItems('skills');
  Object.assign(services.items[2], { imageUrl: '/help.webp', ctaLabel: 'Wyjaśnienie', ctaHref: '#contact' });
  Object.assign(services, { ctaLabel: 'Główny przycisk', ctaHref: '#pricing' });
  skills.items.push({ ...sections.createItem(), title: 'Czwarty krok', body: 'Własna treść', imageUrl: '/step.webp', ctaLabel: 'Zacznij', ctaHref: '/members/' });
  const form = h.d.querySelector('form[name="contact"]'), molecule = h.d.getElementById('hero-biomolecule');
  assert.equal(h.apply(model), true);
  assert.equal(h.d.querySelectorAll('#services .serv-content > article.card').length, 6);
  assert.equal(h.d.querySelectorAll('#skills .steps-list > li').length, 4);
  assert.ok(h.d.querySelector('#services .mini-conversation'));
  assert.ok(h.d.querySelector('#services .mini-files'));
  assert.equal(h.d.querySelector('#services .landing-item-image[src]').getAttribute('src'), '/help.webp');
  assert.equal(h.d.querySelector('#services .landing-item-image[src]').getAttribute('loading'), 'lazy');
  assert.equal(h.d.querySelector('#services .max-width > .landing-section-cta').textContent, 'Główny przycisk');
  assert.equal(h.d.querySelector('#services .landing-item-cta:not([hidden])').textContent, 'Wyjaśnienie');
  const card = h.d.querySelector('[data-landing-item="services-ai"]'); services.items.reverse(); h.apply(model);
  assert.equal(h.d.querySelector('[data-landing-item="services-ai"]'), card);
  services.items = []; skills.items = []; h.apply(model);
  assert.equal(h.d.querySelector('#services .serv-content').children.length, 0);
  assert.equal(h.d.querySelector('#skills .steps-list').children.length, 0);
  assert.equal(h.d.getElementById('skills').classList.contains('landing-no-items'), true);
  delete services.items; delete skills.items; h.apply(model);
  assert.equal(h.d.querySelectorAll('#services .serv-content > article').length, 6);
  assert.equal(h.d.querySelectorAll('#skills .steps-list > li').length, 3);
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.getElementById('hero-biomolecule'), molecule);
});
