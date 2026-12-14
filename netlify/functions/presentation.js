'use strict';

const contentRepository = require('../content-repository.js');
const { normalizeDefinition, safeStudentDefinition, SAFE_ID } = require('../presentation-common.js');
const {
  json, mutationGuard, parseJsonBody,
  requireCourseAccess,
  responseForFailure
} = require('../admin-common.js');

const SAFE_REPOSITORY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

exports.handler = async function presentationHandler(event = {}, context = {}) {
  const method = String(event.httpMethod || '').toUpperCase();
  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        Vary: 'Origin'
      },
      body: ''
    };
  }
  if (!['GET', 'POST'].includes(method)) return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET, POST, OPTIONS' });
  if (method === 'POST') {
    const guard = mutationGuard(event, { maxBodyBytes: 2400000 });
    if (!guard.ok) return responseForFailure(guard);
  }
  const auth = await requireCourseAccess(event, context);
  if (!auth.ok) return responseForFailure(auth);
  if (method === 'POST') return handleHelp(event, auth);
  const query = event.queryStringParameters || {};
  const allowed = new Set(['repo', 'presentation', 'preview']);
  if (Object.keys(query).some((key) => !allowed.has(key))) return json({ error: 'UNEXPECTED_QUERY' }, 400);
  const presentationId = String(query.presentation || '').trim().toLowerCase();
  const repositoryId = String(query.repo || 'default').trim().toLowerCase() || 'default';
  const preview = query.preview === '1';
  if (!SAFE_ID.test(presentationId) || !SAFE_REPOSITORY_ID.test(repositoryId)) {
    return json({ error: 'INVALID_PRESENTATION_REFERENCE' }, 400);
  }
  if (preview && !auth.roles.includes('admin')) return json({ error: 'ADMIN_REQUIRED' }, 403);
  try {
    const asset = await contentRepository.readAsset('presentation', presentationId, { repositoryId });
    const normalize = auth.roles.includes('admin') ? normalizeDefinition : safeStudentDefinition;
    const definition = normalize(JSON.parse(asset.content), presentationId);
    if (definition.presentationId !== presentationId) return json({ error: 'PRESENTATION_FILE_INVALID' }, 422);
    if (definition.metadata.status !== 'published' && !preview) return json({ error: 'PRESENTATION_NOT_PUBLISHED' }, 404);
    return json({ presentation: definition, repositoryId: asset.repositoryId, sha: preview ? asset.sha : undefined });
  } catch (error) {
    const status = error instanceof contentRepository.ContentRepositoryError ? error.status : 503;
    const code = error instanceof contentRepository.ContentRepositoryError
      ? error.code
      : error instanceof SyntaxError ? 'PRESENTATION_FILE_INVALID' : 'CONTENT_REPOSITORY_UNAVAILABLE';
    return json({ error: code }, code === 'PRESENTATION_FILE_INVALID' ? 422 : status);
  }
};

async function handleHelp(event, auth) {
  const parsed = parseJsonBody(event);
  if (!parsed.ok) return responseForFailure(parsed);
  const body = parsed.value;
  const { repositoryId = 'default', presentationId, slideId, message, history = [], preview = false, draft } = body;
  const allowed = new Set(['action', 'repositoryId', 'presentationId', 'slideId', 'message', 'history', 'preview', 'draft']);
  if (Object.keys(body).some(k => !allowed.has(k))) return json({ error: 'UNEXPECTED_FIELDS' }, 400);
  const help = require('../presentation-ai.js');
  if (body.action !== 'slide-help' || typeof presentationId !== 'string' || !SAFE_ID.test(presentationId)
    || typeof repositoryId !== 'string' || !SAFE_REPOSITORY_ID.test(repositoryId)
    || typeof slideId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(slideId)
    || typeof preview !== 'boolean' || !help.validConversation(message, history)) return json({ error: 'INVALID_SLIDE_HELP' }, 400);
  if ((preview || draft !== undefined) && !auth.roles.includes('admin')) return json({ error: 'ADMIN_REQUIRED' }, 403);
  if (draft !== undefined && (!preview || draft?.presentationId !== presentationId)) return json({ error: 'INVALID_PREVIEW' }, 400);
  try {
    const asset = draft ? null : await contentRepository.readAsset('presentation', presentationId, { repositoryId });
    const source = draft ?? JSON.parse(asset.content);
    const definition = normalizeDefinition(source, presentationId);
    if (definition.presentationId !== presentationId) return json({ error: 'PRESENTATION_FILE_INVALID' }, 422);
    if (!preview && definition.metadata.status !== 'published') return json({ error: 'PRESENTATION_NOT_PUBLISHED' }, 404);
    if (!preview) await require('../study-access').assertAccess(auth, definition, asset.repositoryId || repositoryId);
    return json(await help.answer({ definition, slideId, message, history, userId: auth.userId }));
  } catch (error) {
    const known = error instanceof contentRepository.ContentRepositoryError || /^(AI_[A-Z0-9_]+|EMPTY_MODEL_RESPONSE|PRESENTATION_AI_DISABLED|SEQUENCE_LOCKED|SLIDE_NOT_FOUND)$/.test(error?.code || '');
    return json({ error: known ? error.code : 'PRESENTATION_AI_UNAVAILABLE' }, known && Number.isInteger(error.status) ? error.status : 503);
  }
}
