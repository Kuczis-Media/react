'use strict';

const contentRepository = require('../content-repository.js');
const {
  json,
  requireCourseAccess,
  responseForFailure
} = require('../admin-common.js');

exports.handler = async function contentMediaHandler(event = {}, context = {}) {
  const method = String(event.httpMethod || '').toUpperCase();
  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Headers': 'Authorization, If-None-Match',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        Vary: 'Origin'
      },
      body: ''
    };
  }
  if (method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET, OPTIONS' });
  const auth = await requireCourseAccess(event, context);
  if (!auth.ok) return responseForFailure(auth);

  const query = event.queryStringParameters || {};
  const allowed = new Set(['scope', 'materialKind', 'materialId', 'ref', 'repo', 'variant', 'revision']);
  if (Object.keys(query).some((key) => !allowed.has(key))) return json({ error: 'UNEXPECTED_QUERY' }, 400);
  if (query.variant != null && query.variant !== 'thumbnail') return json({ error: 'INVALID_MEDIA_REFERENCE' }, 400);
  if (query.revision != null && (query.variant || typeof query.revision !== 'string' || !/^[a-f0-9]{40,64}$/i.test(query.revision))) {
    return json({ error: 'INVALID_CONTENT_SHA' }, 400);
  }
  try {
    const pdf=query.materialKind==='lesson_pdf';
    if (pdf && (query.scope!=='local' || query.variant || query.revision)) return json({error:'INVALID_PDF_REFERENCE'},400);
    const media = pdf
      ? await contentRepository.readLessonPdf(query.materialId,query.ref,{repositoryId:query.repo || ''})
      : await contentRepository.readMedia(
      typeof query.scope === 'string' ? query.scope : 'local',
      typeof query.materialKind === 'string' ? query.materialKind : '',
      typeof query.materialId === 'string' ? query.materialId : '',
      typeof query.ref === 'string' ? query.ref : '',
      { repositoryId: typeof query.repo === 'string' ? query.repo : '', variant: query.variant || '', revision: query.revision || '' }
    );

    // --- SHA-based ETag for conditional requests (304 Not Modified) ---
    const etag = media.sha && !media.thumbnailFallback ? `"${media.sha}"` : '';
    if (etag) {
      const clientEtag = String(
        (event.headers && (event.headers['if-none-match'] || event.headers['If-None-Match'])) || ''
      ).trim();
      if (clientEtag === etag || clientEtag === `W/${etag}`) {
        return {
          statusCode: 304,
          headers: {
            ETag: etag,
            'Cache-Control': 'private, max-age=3600, must-revalidate',
            Vary: 'Authorization',
            'X-Content-Type-Options': 'nosniff'
          },
          body: ''
        };
      }
    }

    // The URL is authenticated and does not contain a revision.
    const cacheControl = media.thumbnailFallback ? 'private, no-store' : 'private, max-age=3600, must-revalidate';

    return {
      statusCode: 200,
      headers: {
        'Content-Type': media.mimeType,
        'Content-Length': String(media.buffer.byteLength),
        'Cache-Control': cacheControl,
        ...(media.thumbnailFallback ? { 'X-Media-Thumbnail': 'fallback' } : {}),
        Vary: 'Authorization',
        'Content-Disposition': pdf ? 'attachment; filename="lekcja.pdf"' : 'inline',
        'X-Content-Type-Options': 'nosniff',
        ...(etag ? { ETag: etag } : {}),
        ...(media.mimeType === 'image/svg+xml'
          ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
          : {})
      },
      body: media.buffer.toString('base64'),
      isBase64Encoded: true
    };
  } catch (error) {
    const status = error instanceof contentRepository.ContentRepositoryError ? error.status : 503;
    const code = error instanceof contentRepository.ContentRepositoryError
      ? error.code
      : 'CONTENT_REPOSITORY_UNAVAILABLE';
    return json({ error: code }, status);
  }
};
