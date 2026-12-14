'use strict';

const { json } = require('../admin-common.js');
const landing = require('../landing-content.js');
const delivery = require('../../public/assets/js/landing-delivery-model.js');

const PUBLIC_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'public, max-age=60, must-revalidate',
  'Netlify-CDN-Cache-Control': 'public, durable, max-age=300, must-revalidate',
  'Netlify-Cache-Tag': 'chemdisk-landing',
  Vary: 'Accept-Encoding'
});

exports.handler = async (event = {}) => {
  if (String(event.httpMethod || '').toUpperCase() !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET' });
  try {
    if (event.queryStringParameters?.source === 'bootstrap') {
      const [route, publication] = await Promise.allSettled([
        require('../site-assets.js').readPublicLandingRoute(process.env, { timeoutMs: 1800 }),
        publicPublication()
      ]);
      return json({
        settings: route.status === 'fulfilled' ? route.value : { ...delivery.normalize(), unavailable: true },
        publication: publication.status === 'fulfilled' && publication.value.mode ? publication.value : null,
        publicationUnavailable: publication.status === 'rejected',
        ...(publication.status === 'fulfilled' && publication.value.published === false ? { active: false, published: false } : {})
      }, 200, route.status === 'fulfilled' && publication.status === 'fulfilled' ? PUBLIC_CACHE_HEADERS : { 'Cache-Control': 'no-store' });
    }
    if (event.queryStringParameters?.source === 'route') {
      const settings = await require('../site-assets.js').readPublicLandingRoute();
      return json(settings, 200, PUBLIC_CACHE_HEADERS);
    }
    return json(await publicPublication(), 200, PUBLIC_CACHE_HEADERS);
  } catch {
    return json({ error: 'LANDING_STORAGE_UNAVAILABLE', publicationUnavailable: true }, 503);
  }
};

async function publicPublication() {
  const store = landing.getLandingStore();
  const publication = await landing.readPublication(store);
  if (publication.version || publication.legacy) return {
    mode: publication.mode, version: publication.version,
    ...(publication.legacy ? { legacy: true } : {}),
    active: publication.mode === 'netlify-blobs',
    ...(publication.model ? { model: landing.publicModel(publication.model) } : {})
  };
  return { active: false, published: false };
}
