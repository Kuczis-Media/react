(function () {
  'use strict';
  const api = window.NextMedLandingDelivery;
  if (!api) return;
  const CACHE_KEY = 'nextmed.landing.route.v2';
  // v1 could cache a false absence while a legacy Blob publication existed.
  const PUBLICATION_CACHE_KEY = 'nextmed.landing.publication.v2';
  const TTL = 5 * 60_000;
  const preview = new URLSearchParams(location.search).get('landing-preview') === '1' && window.parent !== window;
  const exported = Boolean(document.querySelector('meta[name="nextmed-landing-export"]'));
  const now = Date.now();
  let cachedRoute = null, cachedPublication = null;
  try {
    const entry = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (validTime(entry)) cachedRoute = { settings: { ...api.normalize(entry.settings), ...(entry.settings?.unavailable ? { unavailable: true } : {}) }, checkedAt: entry.checkedAt };
  } catch {}
  try {
    const entry = JSON.parse(localStorage.getItem(PUBLICATION_CACHE_KEY) || 'null');
    if (validTime(entry) && (entry.publication === null || validPublication(entry.publication))) cachedPublication = entry;
  } catch {}

  function validTime(entry) { return entry && Number.isFinite(entry.checkedAt) && entry.checkedAt <= now; }
  function fresh(entry) { return entry && now - entry.checkedAt < TTL; }
  function validPublication(value) {
    if (!value || !['netlify-blobs', 'static-github'].includes(value.mode)
      || !(typeof value.version === 'string' && /^[a-f0-9-]{36}$/i.test(value.version)
        || value.mode === 'netlify-blobs' && value.legacy === true && value.version === null)) return false;
    if (value.mode === 'static-github') return true;
    const model = value.model;
    if (value.active !== true || model?.version !== 3 || !model.branding
      || typeof model.branding.brandName !== 'string' || !model.branding.brandName.trim()
      || !Number.isSafeInteger(model.revision) || model.revision < 0 || !Array.isArray(model.sections)) return false;
    if (window.ChemLandingSections) {
      try { window.ChemLandingSections.validateSections(model.sections); return true; } catch { return false; }
    }
    return model.sections.length === 6 && ['home', 'about', 'services', 'pricing', 'skills', 'contact']
      .every(id => model.sections.some(section => section?.id === id));
  }
  function combine(settings, publication, unavailable = false) {
    return { ...settings, ...(publication ? { publication } : {}), ...(unavailable ? { publicationUnavailable: true } : {}) };
  }
  function remember(settings, publication, unavailable = false) {
    const checkedAt = Date.now();
    cachedRoute = { settings, checkedAt };
    cachedPublication = { publication, checkedAt, ...(unavailable ? { unavailable: true } : {}) };
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cachedRoute)); } catch {}
    try { localStorage.setItem(PUBLICATION_CACHE_KEY, JSON.stringify(cachedPublication)); } catch {}
    return combine(settings, publication, unavailable);
  }
  async function fetchJson(url) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(url, { cache: 'default', credentials: 'omit', signal: controller.signal });
      if (response.status === 404) return { missing: true };
      if (!response.ok) throw new Error('Landing unavailable');
      return { payload: await response.json() };
    } finally { window.clearTimeout(timer); }
  }
  async function legacySource() {
    const [route, publication] = await Promise.allSettled([
      fetchJson(api.ROUTE_URL), fetchJson('/.netlify/functions/landing')
    ]);
    const settings = route.status === 'fulfilled'
      ? route.value.missing ? api.normalize() : api.normalize(route.value.payload)
      : cachedRoute?.settings || { ...api.normalize(), unavailable: true };
    let payload = publication.status === 'fulfilled' && !publication.value.missing ? publication.value.payload : null;
    // Older Functions returned a published model without publication.json.
    if (payload?.active === true && !payload.mode) payload = { ...payload, mode: 'netlify-blobs', legacy: true, version: null };
    const unavailable = publication.status === 'rejected' || !payload || Boolean(payload?.publicationUnavailable)
      || Boolean(payload && payload.active !== false && !validPublication(payload));
    return remember(settings, validPublication(payload) ? payload : unavailable ? cachedPublication?.publication || null : null, unavailable);
  }
  async function resolve(force = false) {
    if (preview || exported) return api.normalize();
    if (!force && fresh(cachedRoute) && fresh(cachedPublication)) return combine(cachedRoute.settings, cachedPublication.publication, cachedPublication.unavailable);
    try {
      // Resolve routing and the active publication with a single cached public
      // request. Reveal content only after its published source is known.
      const result = await fetchJson(api.BOOTSTRAP_URL || '/.netlify/functions/landing?source=bootstrap');
      if (result.missing || !result.payload?.settings) return await legacySource();
      const payload = result.payload;
      const settings = { ...api.normalize(payload.settings), ...(payload.settings.unavailable ? { unavailable: true } : {}) };
      const publication = payload.publication;
      // An older bootstrap could incorrectly report null for legacy Blobs.
      if (publication === null && payload.published !== false && !payload.publicationUnavailable) return await legacySource();
      if (publication !== null && !validPublication(publication)) throw new Error('Invalid publication');
      return remember(settings.unavailable && cachedRoute ? cachedRoute.settings : settings,
        payload.publicationUnavailable ? cachedPublication?.publication || null : publication, payload.publicationUnavailable === true);
    } catch {
      // Throttle retries across page navigation during an outage without
      // replacing an established source with a different publication.
      return remember(cachedRoute?.settings || { ...api.normalize(), unavailable: true }, cachedPublication?.publication || null, true);
    }
  }
  window.NextMedLandingSource = Object.freeze({ ready: resolve(), refresh: () => resolve(true), cacheKey: CACHE_KEY, publicationCacheKey: PUBLICATION_CACHE_KEY });
})();
