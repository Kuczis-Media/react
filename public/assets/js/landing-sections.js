(function exposeLandingSections(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ChemLandingSections = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function landingSections(root) {
  'use strict';
  const SYSTEM_IDS = Object.freeze(['home', 'about', 'services', 'pricing', 'skills', 'contact']);
  const CUSTOM_TYPES = Object.freeze(['content', 'image', 'cards', 'faq', 'cta']);
  const TYPE_LABELS = Object.freeze({ content: 'Treść', image: 'Obraz i tekst', cards: 'Karty', faq: 'Pytania i odpowiedzi', cta: 'Wezwanie do działania' });
  const MAX_CUSTOM_SECTIONS = 24, MAX_SECTIONS = 30, MAX_ITEMS = 12, MAX_MODEL_BYTES = 2 * 1024 * 1024;
  const SYSTEM_ITEM_IDS = Object.freeze(['services', 'skills']);
  // Stable IDs let edits retain the existing visual details of each card.
  // A missing items field means these checked-in defaults; [] means none.
  const SYSTEM_ITEMS = Object.freeze({
    services: Object.freeze([
      { id: 'services-lessons', title: 'Uporządkowane lekcje', body: 'Materiały podzielone na działy, z jasną kolejnością i wygodną wyszukiwarką.' },
      { id: 'services-assessments', title: 'Quizy i egzaminy', body: 'Sprawdzaj wiedzę, wracaj do odpowiedzi i obserwuj realny postęp.' },
      { id: 'services-ai', title: 'Inteligentne wsparcie', body: 'Proś o wyjaśnienie następnego kroku wtedy, kiedy naprawdę tego potrzebujesz.' },
      { id: 'services-formats', title: 'PDF, slajdy i filmy', body: 'Wszystkie formaty otwierają się bezpośrednio przy właściwym dziale kursu.' },
      { id: 'services-whiteboards', title: 'Tablice do zadań', body: 'Rozpisuj obliczenia, szkicuj i zachowuj własny tok rozumowania.' },
      { id: 'services-progress', title: 'Widoczny postęp', body: 'Wiesz, co już umiesz, do czego wrócić i jaki jest następny krok.' }
    ].map(Object.freeze)),
    skills: Object.freeze([
      { id: 'skills-account', title: 'Utwórz konto', body: 'Podaj e-mail i wybierz hasło.' },
      { id: 'skills-access', title: 'Wybierz pakiet', body: 'Od razu widzisz cenę i zakres dostępu.' },
      { id: 'skills-start', title: 'Zacznij naukę', body: 'Otwórz pierwszy dział i działaj według planu.' }
    ].map(Object.freeze))
  });
  const TEXT_LIMITS = Object.freeze({ title: 120, subtitle: 180, body: 2000, imageAlt: 180, ctaLabel: 80, navLabel: 60 });
  const ITEM_LIMITS = Object.freeze({ title: 120, body: 1000, imageAlt: 180, ctaLabel: 80 });
  const COLORS = Object.freeze(['backgroundColor', 'textColor', 'accentColor']);
  const SECTION_FIELDS = new Set(['id', 'type', 'order', 'enabled', ...Object.keys(TEXT_LIMITS), 'imageUrl', 'ctaHref', ...COLORS, 'showInNav', 'layout', 'items']);
  const ITEM_FIELDS = new Set(['id', ...Object.keys(ITEM_LIMITS), 'imageUrl', 'ctaHref']);
  const has = (source, key) => Object.prototype.hasOwnProperty.call(source, key);
  const plainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const isCustomSectionId = id => typeof id === 'string' && /^section-[a-z0-9-]{1,72}$/.test(id);
  function failure(code = 'INVALID_LANDING_MODEL') { const error = new Error(code); error.code = code; error.status = 400; throw error; }
  function text(value, max, strict) {
    if (value === undefined) return '';
    if (strict && (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))) failure();
    return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '';
  }
  function safeUrl(value, kind = 'link', strict = false) {
    const code = kind === 'image' ? 'INVALID_LANDING_IMAGE_URL' : 'INVALID_LANDING_LINK';
    const checked = result => { if (strict && result.length > 1000) failure(code); return result; };
    if (strict && value !== undefined && (typeof value !== 'string' || value.length > 1000)) failure(code);
    if (typeof value === 'string' && /[\\\u0000-\u001f\u007f]/.test(value)) { if (strict) failure(code); return ''; }
    const raw = typeof value === 'string' ? value.trim().slice(0, 1000) : '';
    if (!raw) return '';
    if (kind === 'link' && /^#[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(raw)) return raw;
    if (/^\/(?!\/)[^\s\\]*$/.test(raw)) return raw;
    try {
      const url = new URL(raw);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        if (kind === 'image') {
          const parts = url.pathname.split('/').filter(Boolean);
          if (url.hostname === 'github.com' && parts.length >= 5 && parts[2] === 'blob') {
            const [owner, repository, , ref, ...path] = parts;
            return checked(`https://cdn.jsdelivr.net/gh/${owner}/${repository}@${ref}/${path.join('/')}`);
          }
          if (url.hostname === 'raw.githubusercontent.com' && parts.length >= 4) {
            const [owner, repository, ref, ...path] = parts;
            return checked(`https://cdn.jsdelivr.net/gh/${owner}/${repository}@${ref}/${path.join('/')}`);
          }
        }
        return checked(url.toString());
      }
    } catch (error) { if (error?.code === code) throw error; }
    if (strict) failure(code);
    return '';
  }
  function safeColor(value, strict = false) {
    if (strict && value !== undefined && typeof value !== 'string') failure();
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return '';
    if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase();
    if (strict) failure('INVALID_LANDING_COLOR');
    return '';
  }
  function normalizeSectionExtras(raw, { strict = false, system = false } = {}) {
    const source = plainObject(raw) ? raw : {};
    if (strict && (!plainObject(raw) || (has(source, 'showInNav') && typeof source.showInNav !== 'boolean')
      || (has(source, 'layout') && !['centered', 'split'].includes(source.layout)))) failure();
    return {
      navLabel: text(source.navLabel, 60, strict),
      showInNav: has(source, 'showInNav') ? source.showInNav === true : system,
      layout: source.layout === 'split' ? 'split' : 'centered'
    };
  }
  function normalizeItem(raw, { strict = false } = {}) {
    const source = plainObject(raw) ? raw : {};
    if (strict && (!plainObject(raw) || Object.keys(source).some(key => !ITEM_FIELDS.has(key))
      || typeof source.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(source.id))) failure();
    const result = { id: text(source.id, 40, strict) };
    for (const [key, max] of Object.entries(ITEM_LIMITS)) result[key] = text(source[key], max, strict);
    result.imageUrl = safeUrl(source.imageUrl, 'image', strict);
    result.ctaHref = safeUrl(source.ctaHref, 'link', strict);
    return result;
  }
  function supportsSystemItems(id) { return SYSTEM_ITEM_IDS.includes(id); }
  function defaultSystemItems(id) { return (supportsSystemItems(id) ? SYSTEM_ITEMS[id] : []).map(item => normalizeItem(item)); }
  function normalizeSystemItems(id, raw, { strict = false } = {}) {
    if (!supportsSystemItems(id)) { if (strict && raw !== undefined) failure(); return []; }
    if (raw === undefined) return defaultSystemItems(id);
    if (strict && (!Array.isArray(raw) || raw.length > MAX_ITEMS)) failure();
    const items = (Array.isArray(raw) ? raw : []).slice(0, MAX_ITEMS).map(item => normalizeItem(item, { strict }));
    if (strict && new Set(items.map(item => item.id)).size !== items.length) failure();
    return items;
  }
  function normalizeSystemSectionItems(raw, { strict = false } = {}) {
    if (!plainObject(raw)) { if (strict) failure(); return {}; }
    if (!has(raw, 'items')) return {};
    if (!supportsSystemItems(raw.id) || (strict && !Array.isArray(raw.items))) { if (strict) failure(); return {}; }
    return { items: normalizeSystemItems(raw.id, raw.items, { strict }) };
  }
  function normalizeCustomSection(raw, { strict = false, fallbackOrder = 6 } = {}) {
    const source = plainObject(raw) ? raw : {};
    if (strict && (!plainObject(raw) || !isCustomSectionId(source.id) || !CUSTOM_TYPES.includes(source.type)
      || Object.keys(source).some(key => !SECTION_FIELDS.has(key))
      || (has(source, 'enabled') && typeof source.enabled !== 'boolean')
      || (has(source, 'order') && (!Number.isSafeInteger(source.order) || source.order < 0))
      || (has(source, 'items') && (!Array.isArray(source.items) || source.items.length > MAX_ITEMS)))) failure();
    const type = CUSTOM_TYPES.includes(source.type) ? source.type : 'content';
    const rawItems = Array.isArray(source.items) ? source.items : [];
    if (strict && !['cards', 'faq'].includes(type) && rawItems.length) failure();
    const items = ['cards', 'faq'].includes(type) ? rawItems.slice(0, MAX_ITEMS).map(item => normalizeItem(item, { strict })) : [];
    if (strict && new Set(items.map(item => item.id)).size !== items.length) failure();
    const result = {
      id: text(source.id, 80, strict), type,
      order: Number.isSafeInteger(source.order) && source.order >= 0 ? source.order : fallbackOrder,
      enabled: source.enabled !== false
    };
    for (const [key, max] of Object.entries(TEXT_LIMITS)) if (key !== 'navLabel') result[key] = text(source[key], max, strict);
    result.imageUrl = safeUrl(source.imageUrl, 'image', strict); result.ctaHref = safeUrl(source.ctaHref, 'link', strict);
    for (const key of COLORS) result[key] = safeColor(source[key], strict);
    return { ...result, ...normalizeSectionExtras(source, { strict }), items };
  }
  function validateSections(sections) {
    if (!Array.isArray(sections) || sections.length < SYSTEM_IDS.length || sections.length > MAX_SECTIONS) failure();
    const ids = new Set();
    for (const section of sections) {
      if (!plainObject(section) || typeof section.id !== 'string' || ids.has(section.id)) failure();
      ids.add(section.id);
      if (isCustomSectionId(section.id)) { normalizeCustomSection(section, { strict: true }); continue; }
      if (!SYSTEM_IDS.includes(section.id) || (has(section, 'enabled') && typeof section.enabled !== 'boolean')
        || (has(section, 'order') && (!Number.isSafeInteger(section.order) || section.order < 0))) failure();
      normalizeSectionExtras(section, { strict: true, system: true });
      normalizeSystemSectionItems(section, { strict: true });
      for (const [key, max] of Object.entries(TEXT_LIMITS)) if (has(section, key)) text(section[key], max, true);
      for (const key of COLORS) if (has(section, key)) safeColor(section[key], true);
      if (has(section, 'imageUrl')) safeUrl(section.imageUrl, 'image', true);
      if (has(section, 'ctaHref')) safeUrl(section.ctaHref, 'link', true);
    }
    if (!SYSTEM_IDS.every(id => ids.has(id))) failure();
    return true;
  }
  function validateLinkTargets(sections) {
    const enabledIds = new Set(sections.filter(section => section.enabled !== false).map(section => section.id));
    for (const section of sections) {
      if (section.enabled === false) continue;
      for (const source of [section, ...(Array.isArray(section.items) ? section.items : [])]) {
        const target = /^#([A-Za-z][A-Za-z0-9_-]{0,79})$/.exec(source.ctaHref || '');
        if (source.ctaLabel && target && !enabledIds.has(target[1])) failure('INVALID_LANDING_LINK_TARGET');
      }
    }
    return true;
  }
  function uniqueId(prefix, entries, max) {
    const occupied = new Set(entries.map(entry => typeof entry === 'string' ? entry : entry.id));
    let id;
    do { id = `${prefix}-${root?.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`.slice(0, max); } while (occupied.has(id));
    return id;
  }
  function createItem(existingItems = []) { return normalizeItem({ id: uniqueId('item', existingItems, 40) }); }
  function createCustomSection(type = 'content', existingSections = []) {
    if (!CUSTOM_TYPES.includes(type) || existingSections.filter(section => isCustomSectionId(section.id)).length >= MAX_CUSTOM_SECTIONS) failure();
    return normalizeCustomSection({ id: uniqueId('section', existingSections, 80), type, order: existingSections.length,
      items: ['cards', 'faq'].includes(type) ? [createItem()] : [] });
  }
  function duplicateCustomSection(section, existingSections = []) {
    const created = createCustomSection(section.type, existingSections);
    const value = normalizeCustomSection(section, { strict: true });
    const items = [];
    for (const item of value.items) items.push({ ...item, id: uniqueId('item', [...value.items, ...items], 40) });
    return { ...value, id: created.id, order: existingSections.length, items };
  }
  return Object.freeze({ SYSTEM_IDS, SYSTEM_ITEM_IDS, CUSTOM_TYPES, TYPE_LABELS, MAX_CUSTOM_SECTIONS, MAX_SECTIONS, MAX_ITEMS, MAX_MODEL_BYTES,
    TEXT_LIMITS, ITEM_LIMITS, isCustomSectionId, normalizeCustomSection, normalizeItem, normalizeSectionExtras, validateSections,
    supportsSystemItems, defaultSystemItems, normalizeSystemItems, normalizeSystemSectionItems,
    validateLinkTargets, safeUrl, safeColor, createItem, createCustomSection, duplicateCustomSection });
});
