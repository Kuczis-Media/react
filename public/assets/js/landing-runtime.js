(function applyPublishedLanding() {
  'use strict';

  const FUNCTION_ENDPOINT = '/.netlify/functions/landing';
  const CACHE_KEY = 'chem.landing.public.v3';
  const LEGACY_CACHE_KEY = 'chem.landing.public.v2';
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const REQUEST_TIMEOUT_MS = 3_000;
  const COPY_TARGETS = {
    home: { title: '.text-2', subtitle: '.text-1', body: '.text-3', image: 'background', cta: '#login-cta' },
    about: { title: '.title', subtitle: '.column.right .text', body: '.column.right p', image: '.column.left img', cta: '.column.right a' },
    services: { title: '.title', subtitle: '.landing-section-subtitle', body: '.landing-section-body', image: 'managed', cta: '.landing-section-cta' },
    pricing: { title: '.title', subtitle: '.landing-section-subtitle', body: '.pricing-intro', image: 'managed', cta: '.landing-section-cta' },
    skills: { title: '.title', subtitle: '.column.left .text', body: '.column.left p', image: 'managed', cta: '.column.left a' },
    contact: { title: '.title', subtitle: '.column.left .text', body: '.column.left > p', image: 'managed', cta: '.landing-section-cta' }
  };
  const SECTION_IDS = Object.keys(COPY_TARGETS);
  let currentModel = null;
  let resolvedConfigUrl = '';
  let publicationVersion = '';
  const customSections = new Map();
  const customRecords = new WeakMap();
  const systemItemRecords = new WeakMap();
  const navigationLabels = new Map();
  const previewMode = /(?:^|[?&])landing-preview=1(?:&|$)/.test(window.location?.search || '') && window.parent !== window;
  const exportMode = Boolean(document.querySelector('meta[name="nextmed-landing-export"]'));
  const exportOrigin = exportMode ? document.querySelector('meta[name="nextmed-landing-origin"]')?.content || '' : '';
  window.NextMedLanding = Object.freeze({ applyModel: safelyApply });

  const retryButton = document.getElementById('landing-load-retry');
  retryButton?.addEventListener('click', () => {
    showLoading();
    if (window.NextMedLandingSource) void initializeFromSource(window.NextMedLandingSource.refresh());
    else void initializeWithoutSource();
  });

  if (previewMode) {
    initializePreview();
    return;
  }
  if (exportMode) {
    try {
      if (!safelyApply(JSON.parse(document.getElementById('nextmed-landing-model')?.textContent || 'null'))) showLoadError();
    } catch { showLoadError(); }
    return;
  }

  if (window.NextMedLandingSource) void initializeFromSource(window.NextMedLandingSource.ready);
  else void initializeWithoutSource();

  async function initializeWithoutSource() {
    if (document.getElementById('landing-load-state')) {
      // If the source script failed to load, do not assume that the sample
      // repository is authoritative. Resolve the real publication first.
      if (!window.NextMedLandingDelivery) { showLoadError(); return; }
      const result = await fetchPayload(window.NextMedLandingDelivery.BOOTSTRAP_URL, 'default');
      if (result.status !== 'ok' || !result.payload?.settings
        || !result.payload.publication && result.payload.published !== false) { showLoadError(); return; }
      await initializeFromSource(Promise.resolve({ ...result.payload.settings,
        publication: result.payload.publication, publicationUnavailable: result.payload.publicationUnavailable }));
      return;
    }
    const cached = readCache();
    if (cached?.model && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
      safelyApply(cached.model);
      return;
    }
    const result = await refresh(cached?.model);
    finishStaticLoad(result, cached, false);
  }

  async function initializeFromSource(sourcePromise) {
    try {
      const route = await sourcePromise;
      publicationVersion = route.publication?.version || '';
      const blobPublication = route.publication?.mode === 'netlify-blobs' && usablePayload(route.publication);
      // A failure is not proof that no edited page exists. Keep a neutral
      // loading/error view rather than reveal the checked-in sample page.
      if (!blobPublication && (route.unavailable || route.publicationUnavailable
        || route.publication?.mode === 'netlify-blobs')) { showLoadError(); return; }
      resolvedConfigUrl = blobPublication ? FUNCTION_ENDPOINT : window.NextMedLandingDelivery.rawUrl(route.target);
      if (route.externalEnabled && route.externalUrl) {
        const target = new URL(route.externalUrl);
        // Never forward login tokens, query strings or fragments to another domain.
        const authHash = /(?:^|[#&])(?:invite_token|recovery_token|confirmation_token|email_change_token|access_token|token|error|error_description|type)=/i.test(location.hash || '');
        if (target.hostname !== location.hostname && !authHash) { location.replace(target.href); return; }
      }
      if (blobPublication) {
        if (safelyApply(route.publication.model)) writeCache(route.publication.model, 'netlify-blobs');
        else showLoadError();
        return;
      }
      const cached = readCache();
      const matchingVersion = !publicationVersion || cached?.publicationVersion === publicationVersion;
      if (cached?.model && matchingVersion && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
        if (!safelyApply(cached.model)) showLoadError();
        return;
      }
      const fallback = matchingVersion ? cached : null;
      const result = await refresh(fallback?.model);
      const selectedCustomSource = resolvedConfigUrl !== window.NextMedLandingDelivery.rawUrl(window.NextMedLandingDelivery.DEFAULT_TARGET);
      finishStaticLoad(result, fallback, route.publication?.mode === 'static-github' || selectedCustomSource);
    } catch { showLoadError(); }
  }

  function finishStaticLoad(result, cached, explicitPublication) {
    if (result === 'applied') return;
    if (result === 'inactive' || result === 'missing' && !explicitPublication) {
      clearPublishedCache();
      markLandingReady();
    } else if (cached?.model && safelyApply(cached.model)) {
      // This cache belongs to the same selected source and publication.
    } else showLoadError();
  }

  function showLoading() {
    document.documentElement.dataset.landingView = 'loading';
    const message = document.getElementById('landing-load-message');
    if (message) message.textContent = 'Wczytywanie strony…';
    if (retryButton) retryButton.hidden = true;
  }

  function showLoadError() {
    document.documentElement.dataset.landingView = 'error';
    const message = document.getElementById('landing-load-message');
    if (message) message.textContent = 'Nie udało się wczytać strony. Sprawdź połączenie i spróbuj ponownie.';
    if (retryButton) retryButton.hidden = false;
  }

  function markLandingReady() {
    const firstReady = document.documentElement.dataset.landingReady !== 'true';
    delete document.documentElement.dataset.landingLoading;
    document.documentElement.dataset.landingView = 'ready';
    document.documentElement.dataset.landingReady = 'true';
    if (firstReady) document.dispatchEvent(new CustomEvent('nextmed-landing-ready'));
  }

  async function refresh(cachedModel = null) {
    const staticUrl = staticConfigUrl();
    const source = staticUrl ? 'static' : 'function';
    const result = await fetchPayload(staticUrl || FUNCTION_ENDPOINT, staticUrl ? 'no-cache' : 'default');
    if (result.status !== 'ok') return result.status;
    const payload = result.payload;
    if (payload?.active === false) return 'inactive';
    if (!usablePayload(payload)) return 'unavailable';
    const incoming = payload.model;
    const previous = currentModel || cachedModel;
    if (previous && modelRevision(incoming) < modelRevision(previous)) {
      if (!currentModel && !safelyApply(previous)) return 'unavailable';
      writeCache(previous, source);
      return 'applied';
    }
    if (!safelyApply(incoming)) return 'unavailable';
    writeCache(incoming, source);
    return 'applied';
  }

  function initializePreview() {
    let token = '';
    window.addEventListener('message', (event) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'nextmed:landing-preview:init' && typeof data.token === 'string' && data.token.length >= 16) {
        token = data.token;
        window.parent.postMessage({ type: 'nextmed:landing-preview:ready', token }, event.origin);
      } else if (token && data.token === token && data.type === 'nextmed:landing-preview:model') {
        if (!safelyApply(data.model)) return;
        markLandingReady();
        if (currentModel.sections.some(section => section.id === data.selectedId) && data.scroll === true) document.getElementById(data.selectedId)?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
      }
    });
    document.addEventListener('click', (event) => {
      const anchor = event.target?.closest?.('a');
      if (anchor && !String(anchor.getAttribute('href') || '').startsWith('#')) event.preventDefault();
    }, true);
    document.addEventListener('submit', (event) => event.preventDefault(), true);
  }

  async function fetchPayload(url, cacheMode) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        cache: cacheMode,
        credentials: 'omit',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (response.status === 404) return { status: 'missing' };
      if (!response.ok) return { status: 'unavailable' };
      return { status: 'ok', payload: await response.json() };
    } catch {
      return { status: 'unavailable' };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function staticConfigUrl() {
    if (resolvedConfigUrl) return resolvedConfigUrl;
    const value = document.querySelector('meta[name="nextmed-landing-config"]')?.content;
    return safeImageUrl(value);
  }

  function usablePayload(payload) {
    return payload?.active === true && validModel(payload.model);
  }

  function validModel(model) {
    if (!model || typeof model !== 'object' || Array.isArray(model) || !Array.isArray(model.sections)) return false;
    if (window.ChemLandingSections) {
      try { window.ChemLandingSections.validateSections(model.sections); return true; } catch { return false; }
    }
    const ids = new Set();
    for (const section of model.sections) {
      if (!section || typeof section !== 'object' || Array.isArray(section) || !SECTION_IDS.includes(section.id) || ids.has(section.id)) return false;
      ids.add(section.id);
    }
    return ids.size === SECTION_IDS.length;
  }

  function safelyApply(model) {
    if (!validModel(model)) return false;
    try {
      applyModel(model);
      currentModel = model;
      markLandingReady();
      return true;
    } catch {
      return false;
    }
  }

  function applyModel(model) {
    const main = document.querySelector('main');
    // Keep the original HTML and its native form, pricing and 3D nodes.
    // Public rendering never waits for the dashboard's optional React bundle.
    applyBranding(model.branding || {});
    const ordered = [...model.sections].sort((left, right) => safeOrder(left.order) - safeOrder(right.order));
    const enabledSectionIds = new Set(ordered.filter((section) => section.enabled !== false).map((section) => section.id));
    for (const [id, section] of customSections) {
      if (enabledSectionIds.has(id) || ordered.some(config => config.id === id)) continue;
      section.remove(); customSections.delete(id);
      document.querySelector(`.navbar .menu a[href="#${id}"]`)?.closest('li')?.remove();
    }
    ordered.forEach((config, index) => {
      const custom = !Object.hasOwn(COPY_TARGETS, config.id);
      const section = custom ? renderCustomSection(config, enabledSectionIds) : document.getElementById(config.id);
      if (!section) return;
      section.hidden = config.enabled === false;
      section.dataset.landingManaged = 'true';
      setStyle(section, 'background-color', safeColor(config.backgroundColor));
      setStyle(section, 'color', safeColor(config.textColor));
      setStyle(section, '--landing-text', safeColor(config.textColor));
      setStyle(section, '--landing-background', safeColor(config.backgroundColor));
      setStyle(section, '--landing-accent', safeColor(config.accentColor));
      if (config.id === 'contact') {
        const fields = { formBackgroundColor: '--contact-form-background', fieldBackgroundColor: '--contact-field-background', fieldTextColor: '--contact-field-text', fieldBorderColor: '--contact-field-border', fieldFocusColor: '--contact-field-focus', labelTextColor: '--contact-label-text' };
        Object.entries(fields).forEach(([key, variable]) => setStyle(section, variable, safeColor(config[key])));
        // Set explicit field colors on the actual controls as well: neither a
        // page palette nor an older cached stylesheet may cover a custom value.
        section.querySelectorAll('form input:not([type="hidden"]):not([type="submit"]), form textarea').forEach((input) => {
          setStyle(input, 'background-color', safeColor(config.fieldBackgroundColor));
          setStyle(input, 'color', safeColor(config.fieldTextColor));
        });
      }
      const targets = COPY_TARGETS[config.id];
      if (!custom) {
        setText(section, targets.title, config.title);
        setText(section, targets.subtitle, config.subtitle);
        setText(section, targets.body, config.body);
        applyImage(section, targets.image, config);
        renderSystemItems(section, config, enabledSectionIds);
        applyCta(section, targets.cta, config, enabledSectionIds);
      }
      syncNavigation(config);
      if (main) placeNode(main, section, index);
    });
    reorderNavigation(ordered);
    const firstVisible = ordered.find((section) => section.enabled !== false);
    const navbar = document.querySelector('.navbar');
    navbar?.classList.toggle('landing-solid', needsSolidNavbar(firstVisible));
    navbar?.classList.toggle('over-hero-image', firstVisible?.id === 'home' && (firstVisible.heroVisual === 'biomolecule-banner' || (firstVisible.heroVisual === 'image' && Boolean(safeImageUrl(firstVisible.imageUrl)))));
    document.documentElement.dataset.landingPublished = 'true';
    document.dispatchEvent(new CustomEvent('chemdisk-landing-applied', { detail: { revision: modelRevision(model) } }));
  }

  function createNode(tag, className, parent) {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.append(node);
    return node;
  }

  function placeNode(parent, node, index) {
    const target = parent.children[index] || null;
    if (target === node) return;
    // Modern browsers can move connected custom elements without restarting
    // their 3D/canvas lifecycle. Preserve focused fields in the fallback too.
    if (typeof parent.moveBefore === 'function' && node.parentNode === parent) {
      parent.moveBefore(node, target);
      return;
    }
    const active = document.activeElement;
    const restore = active && node.contains?.(active);
    const selection = restore && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
    parent.insertBefore(node, target);
    if (restore && active.isConnected && document.activeElement !== active) {
      active.focus({ preventScroll: true });
      if (selection) active.setSelectionRange?.(...selection);
    }
  }

  function updateText(node, value) {
    const text = cleanText(value);
    if (node.textContent !== text) node.textContent = text;
    node.hidden = !text;
  }

  function updateImage(image, config) {
    const url = safeImageUrl(config.imageUrl);
    image.hidden = !url;
    image.alt = cleanText(config.imageAlt);
    if (url && image.getAttribute('src') !== url) image.setAttribute('src', url);
    else if (!url) image.removeAttribute('src');
  }

  function createImage(className, parent) {
    const image = createNode('img', className, parent);
    image.width = 1200; image.height = 675;
    image.setAttribute('loading', 'lazy'); image.setAttribute('decoding', 'async');
    image.setAttribute('fetchpriority', 'low');
    return image;
  }

  function updateLink(link, config, enabledSectionIds) {
    const label = cleanText(config.ctaLabel);
    const href = safeHref(config.ctaHref, enabledSectionIds);
    updateText(link, label);
    link.hidden = !label || !href;
    if (href && label) link.setAttribute('href', href);
    else link.removeAttribute('href');
  }

  function createItemRecord(type) {
    const node = createNode(type === 'faq' ? 'details' : 'article', `landing-custom-${type === 'faq' ? 'faq-item' : 'card'}`);
    // A native disclosure keeps keyboard support and its open state while the
    // same keyed item is edited or moved in the Studio preview.
    const title = createNode(type === 'faq' ? 'summary' : 'h3', 'landing-custom-item-title', node);
    const content = createNode('div', 'landing-custom-item-content', node);
    const image = createImage('landing-custom-item-image', content);
    const body = createNode('p', 'landing-custom-item-body', content);
    const cta = createNode('a', 'landing-section-cta', content);
    return { node, title, image, body, cta };
  }

  function readSystemItemRecord(node, id) {
    const content = id === 'services' ? node.querySelector('.box') : node.querySelector('div');
    return { node, content, title: node.querySelector(id === 'services' ? '.text' : 'strong'), body: content.querySelector('p'),
      index: node.querySelector(id === 'services' ? '.card-index' : '.step-number'),
      image: node.querySelector('.landing-item-image'), cta: node.querySelector('.landing-item-cta') };
  }

  function createSystemItemRecord(id, template) {
    if (template) return readSystemItemRecord(template.cloneNode(true), id);
    const card = id === 'services';
    const node = createNode(card ? 'article' : 'li', card ? 'card' : '');
    node.setAttribute('data-reveal', '');
    const content = card ? createNode('div', 'box', node) : createNode('div', '', node);
    const index = createNode('span', card ? 'card-index' : 'step-number');
    if (card) content.append(index); else node.prepend(index);
    if (card) createNode('span', 'card-icon', content).textContent = '▤';
    const title = createNode(card ? 'div' : 'strong', card ? 'text' : '', content);
    const body = createNode('p', '', content);
    return { node, content, index, title, body, image: null, cta: null };
  }

  function renderSystemItems(section, config, enabledSectionIds) {
    const api = window.ChemLandingSections;
    if (!api?.supportsSystemItems(config.id)) return;
    let record = systemItemRecords.get(section);
    // Older publications keep the checked-in cards exactly as they are until
    // the editor explicitly changes the list. An empty list is intentional.
    if (!record && !Object.hasOwn(config, 'items')) return;
    if (!record) {
      const container = section.querySelector(config.id === 'services' ? '.serv-content' : '.steps-list');
      if (!container) return;
      const defaults = api.defaultSystemItems(config.id);
      const nodes = Array.from(container.children);
      const templates = new Map(), items = new Map();
      defaults.forEach((item, index) => {
        if (!nodes[index]) return;
        templates.set(item.id, nodes[index].cloneNode(true));
        items.set(item.id, readSystemItemRecord(nodes[index], config.id));
      });
      record = { container, templates, items }; systemItemRecords.set(section, record);
    }
    const items = api.normalizeSystemItems(config.id, config.items);
    const ids = new Set(items.map(item => item.id));
    for (const [id, item] of record.items) if (!ids.has(id)) {
      item.node.remove();
      if (!record.templates.has(id)) record.items.delete(id);
    }
    items.forEach((item, index) => {
      let itemRecord = record.items.get(item.id);
      if (!itemRecord) { itemRecord = createSystemItemRecord(config.id, record.templates.get(item.id)); record.items.set(item.id, itemRecord); }
      itemRecord.node.dataset.landingItem = item.id;
      updateText(itemRecord.title, item.title); updateText(itemRecord.body, item.body);
      itemRecord.index.textContent = config.id === 'services' ? String(index + 1).padStart(2, '0') : String(index + 1);
      if (!itemRecord.image && item.imageUrl) {
        itemRecord.image = createImage('landing-item-image'); itemRecord.body.before(itemRecord.image);
      }
      if (itemRecord.image) updateImage(itemRecord.image, item);
      if (!itemRecord.cta && item.ctaLabel && item.ctaHref) itemRecord.cta = createNode('a', 'landing-item-cta', itemRecord.content);
      if (itemRecord.cta) updateLink(itemRecord.cta, item, enabledSectionIds);
      placeNode(record.container, itemRecord.node, index);
    });
    record.container.hidden = !items.length;
    section.classList.toggle('landing-no-items', !items.length);
  }

  function renderCustomSection(raw, enabledSectionIds) {
    const config = window.ChemLandingSections.normalizeCustomSection(raw);
    let section = customSections.get(config.id);
    let record = section && customRecords.get(section);
    if (!section) {
      section = createNode('section', 'landing-custom');
      section.id = config.id;
      customSections.set(config.id, section);
    }
    if (!record || record.type !== config.type) {
      section.replaceChildren();
      section.className = `landing-custom landing-custom-${config.type}`;
      const container = createNode('div', 'max-width', section);
      const layout = createNode('div', 'landing-custom-layout', container);
      const intro = createNode('div', 'landing-custom-intro', layout);
      const subtitle = createNode('p', 'landing-custom-subtitle', intro);
      const title = createNode('h2', 'title', intro);
      const body = createNode('p', 'landing-custom-body', intro);
      const cta = createNode('a', 'landing-section-cta', intro);
      const image = createImage('landing-custom-image', layout);
      const items = createNode('div', 'landing-custom-items', container);
      record = { type: config.type, subtitle, title, body, cta, image, items, itemRecords: new Map() };
      customRecords.set(section, record);
    }
    section.dataset.layout = config.layout;
    section.dataset.hasImage = Boolean(config.imageUrl).toString();
    updateText(record.subtitle, config.subtitle);
    updateText(record.title, config.title);
    updateText(record.body, config.body);
    updateLink(record.cta, config, enabledSectionIds);
    updateImage(record.image, config);
    const ids = new Set(config.items.map(item => item.id));
    for (const [id, item] of record.itemRecords) if (!ids.has(id)) {
      item.node.remove(); record.itemRecords.delete(id);
    }
    config.items.forEach((item, index) => {
      let itemRecord = record.itemRecords.get(item.id);
      if (!itemRecord) { itemRecord = createItemRecord(config.type); record.itemRecords.set(item.id, itemRecord); }
      itemRecord.node.dataset.landingItem = item.id;
      updateText(itemRecord.title, item.title || (config.type === 'faq' ? 'Pytanie' : ''));
      updateText(itemRecord.body, item.body);
      updateImage(itemRecord.image, item);
      updateLink(itemRecord.cta, item, enabledSectionIds);
      placeNode(record.items, itemRecord.node, index);
    });
    record.items.hidden = !config.items.length;
    return section;
  }

  function applyBranding(branding) {
    const brandName = cleanText(branding.brandName) || 'NextMed';
    if (typeof branding.siteTitle === 'string' && branding.siteTitle.trim()) document.title = branding.siteTitle.trim();
    const description = document.querySelector('meta[name="description"]');
    if (description && typeof branding.siteDescription === 'string' && branding.siteDescription.trim()) description.content = branding.siteDescription.trim();
    applyTheme(branding);
    applyFavicon(branding.faviconUrl);
    setAllText('[data-brand-name]', brandName);
    setAllText('[data-brand-tagline]', cleanText(branding.tagline));
    setAllText('[data-company-name]', cleanText(branding.companyName) || brandName);
    setAllText('[data-contact-address]', cleanText(branding.contactAddress));
    setAllText('[data-footer-text]', cleanText(branding.footerText) || `${brandName} · kursy maturalne`);
    applyContact(branding);

    const anchor = document.querySelector('.navbar .logo a');
    if (!anchor) return;
    anchor.dataset.logoFallbackName = brandName;
    const logoUrl = safeImageUrl(branding.logoUrl);
    if (!logoUrl) {
      renderTextBrand(anchor, brandName);
      return;
    }
    const previous = anchor.children[0];
    if (previous?.dataset.logoUrl === logoUrl) {
      previous.alt = cleanText(branding.logoAlt) || brandName;
      return;
    }
    const image = document.createElement('img');
    image.dataset.logoUrl = logoUrl;
    image.alt = cleanText(branding.logoAlt) || brandName;
    image.decoding = 'async';
    image.fetchPriority = 'high';
    image.addEventListener('load', () => {
      if (anchor.children[0] === image) anchor.dataset.logoState = 'ready';
    }, { once: true });
    image.addEventListener('error', () => {
      if (anchor.children[0] === image) renderTextBrand(anchor, anchor.dataset.logoFallbackName);
    }, { once: true });
    anchor.classList.add('has-brand-image');
    anchor.dataset.logoState = 'loading';
    anchor.replaceChildren(image);
    image.src = logoUrl;
  }

  function renderTextBrand(anchor, brandName) {
    anchor.classList.remove('has-brand-image');
    anchor.dataset.logoState = 'fallback';
    const name = document.createElement('span');
    const dot = document.createElement('i');
    name.textContent = brandName;
    name.dataset.brandName = '';
    dot.textContent = '.';
    dot.setAttribute('aria-hidden', 'true');
    anchor.replaceChildren(name, dot);
  }

  function applyTheme(branding) {
    const root = document.documentElement;
    if (!root?.style) return;
    root.dataset.motion = branding.motionEnabled === false ? 'off' : 'on';
    const fields = {
      primaryColor: '--brand-primary', secondaryColor: '--brand-secondary', accentColor: '--brand-accent',
      backgroundColor: '--brand-background', surfaceColor: '--brand-surface', textColor: '--brand-text', mutedColor: '--brand-muted'
    };
    Object.entries(fields).forEach(([field, variable]) => setStyle(root, variable, safeColor(branding[field])));
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor && safeColor(branding.primaryColor)) themeColor.content = safeColor(branding.primaryColor);
  }

  function applyFavicon(value) {
    const url = safeImageUrl(value);
    if (!url) return;
    let link = document.querySelector('link[rel~="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head?.append?.(link);
    }
    link.href = url;
  }

  function applyContact(branding) {
    const email = cleanText(branding.contactEmail);
    const emailNode = document.querySelector('[data-contact-email]');
    if (emailNode) {
      emailNode.textContent = email;
      emailNode.hidden = !email;
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) emailNode.setAttribute('href', `mailto:${email}`);
      else emailNode.removeAttribute('href');
    }
    const phone = cleanText(branding.contactPhone);
    const phoneNode = document.querySelector('[data-contact-phone]');
    const phoneRow = document.querySelector('[data-phone-row]');
    if (phoneNode) {
      phoneNode.textContent = phone;
      if (phone) phoneNode.setAttribute('href', `tel:${phone.replace(/[^+\d]/g, '')}`);
      else phoneNode.removeAttribute('href');
    }
    if (phoneRow) phoneRow.hidden = !phone;
    const addressRow = document.querySelector('[data-address-row]');
    if (addressRow) addressRow.hidden = !cleanText(branding.contactAddress);
    const contactAction = document.querySelector('[data-contact-action]');
    if (contactAction) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        contactAction.setAttribute('href', `mailto:${email}`);
        contactAction.hidden = false;
      } else {
        contactAction.hidden = !exportMode;
        if (exportMode && exportOrigin) contactAction.setAttribute('href', `${exportOrigin}/#contact`);
      }
    }
  }

  function applyImage(section, target, config) {
    const model = target === 'background' && config.heroVisual !== 'image';
    const url = model ? '' : safeImageUrl(config.imageUrl);
    if (target === 'background') {
      const banner = config.heroVisual === 'biomolecule-banner';
      section.dataset.heroVisual = model ? (banner ? 'biomolecule-banner' : 'biomolecule') : 'image';
      section.classList.toggle('has-biomolecule', model);
      section.classList.toggle('has-biomolecule-banner', banner);
      if (url) section.style.backgroundImage = `linear-gradient(100deg, rgba(5,15,30,.72), rgba(5,15,30,.3)), url("${url.replace(/["\\]/g, '')}")`;
      else section.style.removeProperty('background-image');
      section.classList.toggle('has-hero-image', Boolean(url));
      return;
    }
    const image = target === 'managed' ? ensureManagedImage(section) : target ? section.querySelector(target) : null;
    if (!image) return;
    if (target === '.column.left img') section.classList.toggle('landing-no-image', !url);
    image.hidden = !url;
    image.alt = cleanText(config.imageAlt);
    if (url) {
      if ((image.getAttribute?.('src') || image.src) !== url) image.src = url;
      image.loading = section.id === 'home' ? 'eager' : 'lazy';
      image.decoding = 'async';
      image.fetchPriority = section.id === 'home' ? 'high' : 'low';
    } else image.removeAttribute('src');
  }

  function ensureManagedImage(section) {
    let image = section.querySelector('.landing-section-image');
    if (image) return image;
    const container = section.querySelector('.max-width') || section;
    image = document.createElement('img');
    image.className = 'landing-section-image';
    image.hidden = true;
    image.width = 1200;
    image.height = 675;
    const lead = container.querySelector('.landing-section-body, .pricing-intro, .title');
    if (lead) lead.after(image);
    else container.prepend(image);
    return image;
  }

  function applyCta(section, selector, config, enabledSectionIds) {
    const cta = selector ? section.querySelector(selector) : null;
    if (!cta) return;
    const label = cleanText(config.ctaLabel);
    const href = safeHref(config.ctaHref, enabledSectionIds);
    cta.textContent = label;
    cta.hidden = !label || !href;
    cta.dataset.landingManaged = 'true';
    if (label && href) cta.setAttribute('href', href);
    else cta.removeAttribute('href');
  }

  function setText(root, selector, value) {
    const element = selector ? root.querySelector(selector) : null;
    if (!element) return;
    const text = typeof value === 'string' ? value : '';
    element.textContent = text;
    element.hidden = !text;
  }

  function setAllText(selector, value) {
    if (!document.querySelectorAll) return;
    document.querySelectorAll(selector).forEach((node) => { node.textContent = value; node.hidden = !value; });
  }

  function setStyle(element, property, value) {
    if (!element?.style) return;
    if (value) element.style.setProperty(property, value);
    else element.style.removeProperty(property);
  }

  function syncNavigation(config) {
    const selector = `.navbar .menu a[href="#${config.id}"]`;
    const duplicates = Array.from(document.querySelectorAll?.(selector) || []);
    let link = duplicates[0] || document.querySelector(selector);
    duplicates.slice(1).forEach(node => node.closest('li')?.remove());
    const custom = !Object.hasOwn(COPY_TARGETS, config.id);
    if (link && !custom && !navigationLabels.has(config.id)) navigationLabels.set(config.id, link.textContent);
    const visible = config.enabled !== false && (custom ? config.showInNav === true : config.showInNav !== false);
    if (!link && visible) {
      const menu = document.querySelector('.navbar .menu');
      if (!menu) return;
      const item = document.createElement('li'); item.id = `nav-${config.id}`;
      if (custom) item.dataset.landingNavigation = config.id;
      link = document.createElement('a'); link.setAttribute('href', `#${config.id}`);
      item.append(link); menu.append(item);
    }
    const item = link?.closest('li');
    if (item) item.hidden = !visible;
    if (link) link.textContent = cleanText(config.navLabel) || (custom ? cleanText(config.title) || 'Sekcja' : navigationLabels.get(config.id) || cleanText(config.title) || 'Sekcja');
  }

  function reorderNavigation(ordered) {
    const menu = document.querySelector('.navbar .menu');
    if (!menu) return;
    const items = ordered.map((config) => document.querySelector(`.navbar .menu a[href="#${config.id}"]`)?.closest('li')).filter(Boolean);
    const fixedItem = Array.from(menu.children).find((item) => !items.includes(item)) || null;
    items.forEach((item) => menu.insertBefore(item, fixedItem));
  }

  function needsSolidNavbar(firstVisible) {
    if (!firstVisible || firstVisible.id !== 'home') return true;
    if (firstVisible.heroVisual === 'biomolecule-banner') return false;
    if (firstVisible.heroVisual === 'image' && safeImageUrl(firstVisible.imageUrl)) return false;
    const background = safeColor(firstVisible.backgroundColor);
    if (!background) return true;
    const value = Number.parseInt(background.slice(1), 16);
    const red = (value >> 16) & 255;
    const green = (value >> 8) & 255;
    const blue = value & 255;
    return (red * 299 + green * 587 + blue * 114) / 255000 > .56;
  }

  function safeHref(value, enabledSectionIds) {
    const raw = cleanText(value);
    if (/[\\\u0000-\u0020\u007f]/.test(raw)) return '';
    const hash = /^#([A-Za-z][A-Za-z0-9_-]{0,79})$/.exec(raw);
    if (hash) return !enabledSectionIds || enabledSectionIds.has(hash[1]) ? raw : '';
    if (/^\/(?!\/)[^\s\\]*$/.test(raw)) return exportOrigin ? new URL(raw, exportOrigin).toString() : raw;
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.toString() : '';
    } catch { return ''; }
  }

  function safeImageUrl(value) {
    const raw = cleanText(value);
    if (/[\\\u0000-\u0020\u007f]/.test(raw)) return '';
    if (/^\/(?!\/)[^\s\\]*$/.test(raw)) return exportOrigin ? new URL(raw, exportOrigin).toString() : raw;
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.toString() : '';
    } catch { return ''; }
  }

  function safeColor(value) { return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : ''; }
  function safeOrder(value) { return Number.isSafeInteger(value) && value >= 0 ? value : Number.MAX_SAFE_INTEGER; }
  function modelRevision(model) { return Number.isSafeInteger(model?.revision) && model.revision >= 0 ? model.revision : 0; }
  function cleanText(value) { return typeof value === 'string' ? value.trim() : ''; }

  function readCache() {
    for (const key of [CACHE_KEY, LEGACY_CACHE_KEY]) {
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        const defaultUrl = document.querySelector('meta[name="nextmed-landing-config"]')?.content || '';
        if (resolvedConfigUrl && (parsed?.configUrl || defaultUrl) !== resolvedConfigUrl) continue;
        const model = parsed?.model || parsed;
        if (!validModel(model)) continue;
        const checkedAt = Number(parsed?.checkedAt) || 0;
        return { model, checkedAt: checkedAt > 0 && checkedAt <= Date.now() ? checkedAt : 0, source: parsed?.source || 'legacy', publicationVersion: parsed?.publicationVersion || '' };
      } catch {}
    }
    return null;
  }

  function writeCache(model, source) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ model, checkedAt: Date.now(), source, configUrl: staticConfigUrl(), publicationVersion }));
      localStorage.removeItem(LEGACY_CACHE_KEY);
    } catch {}
  }

  function clearPublishedCache() {
    try {
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(LEGACY_CACHE_KEY);
      if (currentModel && !readCache() && typeof window.location?.reload === 'function') window.location.reload();
    } catch {}
  }
})();
