'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../public/members/module/studio/presentation-model');
const common = require('../netlify/presentation-common');
const repository = require('../netlify/content-repository');
const router = require('../netlify/ai-router');
const access = require('../netlify/study-access');
const endpoint = require('../netlify/functions/presentation');

function fixture(t) {
  const definition = model.createPresentation({
    presentationId: 'woda', metadata: { title: 'Budowa wody', status: 'published' },
    settings: { aiHelpEnabled: true, aiScope: 'presentation', aiContext: 'Wspólny kontekst' },
    slides: [
      { slideId: 'a', title: 'Wiązania', aiContext: 'Kontekst pierwszego', notes: 'Prywatna notatka', elements: [
        { type: 'text', content: 'H<sub>2</sub>O' },
        { type: 'formula', expression: 'x^2' },
        { type: 'image', ref: 'photos/secret.jpg', alt: 'Cząsteczka' },
        { type: 'table', headers: ['Atomy', 'Liczba'], rows: [['Wodór', '2']] },
        { type: 'quiz', question: 'Ile atomów?', options: [{ text: 'Dwa' }, { text: 'Trzy', correct: true }], explanation: 'Tajny klucz' },
        { type: 'quiz', question: 'Wzór?', quizType: 'short_text', acceptedAnswers: ['Ukryta odpowiedź'] }
      ] },
      { slideId: 'b', title: 'Tlen', aiContext: 'Kontekst drugiego', elements: [{ type: 'text', content: 'Masa tlenu' }] },
      { slideId: 'c', title: 'Wyłączony', aiScope: 'off', elements: [{ type: 'text', content: 'Ukryty materiał' }] },
      { slideId: 'd', title: 'Tylko autor', aiScope: 'author', aiContext: 'Indywidualny kontekst' }
    ]
  });
  const requests = [], user = { id: 'student', app_metadata: { roles: ['active'] } };
  t.mock.method(access, 'assertAccess', async (_auth, definition, repo) => {
    assert.equal(repo, 'course');
    assert.equal(definition.presentationId, 'woda');
    if (user.locked) throw Object.assign(new Error('locked'), { code: 'SEQUENCE_LOCKED', status: 409 });
  });
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify(user)));
  t.mock.method(repository, 'readAsset', async () => ({ content: JSON.stringify(definition), repositoryId: 'course' }));
  t.mock.method(router, 'sendRequest', async request => { requests.push(request); return { text: 'Wyjaśnienie' }; });
  const context = { clientContext: { user, identity: { url: 'https://course.example/.netlify/identity' } } };
  const headers = { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.example', host: 'course.example' };
  const get = () => endpoint.handler({ httpMethod: 'GET', headers, queryStringParameters: { repo: 'course', presentation: 'woda' } }, context);
  const send = (extra = {}) => endpoint.handler({ httpMethod: 'POST', headers,
    body: JSON.stringify({ action: 'slide-help', repositoryId: 'course', presentationId: 'woda', slideId: 'a', message: 'Wyjaśnij', ...extra }) }, context);
  return { definition, requests, user, get, send };
}

test('published presentation uses the Studio preview context, excludes presenter notes, other local hints and answer keys', async t => {
  const { definition, get, send, requests } = fixture(t);
  const saved = model.parse(model.serialize(definition));
  assert.deepEqual(model.aiContext(saved, 0), model.aiContext(common.normalizeDefinition(saved), 0));
  const result = await get();
  assert.equal(result.statusCode, 200);
  assert.doesNotMatch(result.body, /aiContext|Prywatna notatka|Wspólny kontekst/);
  assert.equal(JSON.parse(result.body).presentation.settings.aiHelpEnabled, true);
  const history = [{ role: 'user', content: 'Czym jest atom?' }, { role: 'assistant', content: 'Wyjaśniam' }];
  const reply = await send({ history });
  assert.equal(reply.statusCode, 200, reply.body);
  const [request] = requests;
  assert.equal(request.userId, 'student');
  assert.deepEqual(request.messages, [...history, { role: 'user', content: 'Wyjaśnij' }]);
  assert.ok(request.system.endsWith(model.aiContext(saved, 0).text));
  for (const expected of ['Wspólny kontekst', 'Kontekst pierwszego', 'H2O', 'x^2', 'Wodór | 2', 'Cząsteczka', 'Ile atomów?', 'Trzy', 'Masa tlenu']) {
    assert.ok(request.system.includes(expected), expected);
  }
  assert.doesNotMatch(request.system, /Prywatna notatka|Tajny klucz|correct|Ukryta odpowiedź|secret.jpg|Kontekst drugiego|Indywidualny kontekst|Wyłączony|Tylko autor|Ukryty materiał/);
});

test('presentation author can restrict a slide to the author context, the current slide, or disable all help', async t => {
  const { definition, send, requests } = fixture(t);
  assert.equal((await send({ slideId: 'd' })).statusCode, 200);
  assert.match(requests[0].system, /Indywidualny kontekst/);
  assert.doesNotMatch(requests[0].system, /Budowa wody|Wiązania|Tylko autor|Masa tlenu/);
  definition.slides[0].aiScope = 'slide';
  assert.equal((await send()).statusCode, 200);
  assert.match(requests[1].system, /Wiązania/);
  assert.doesNotMatch(requests[1].system, /Masa tlenu/);
  assert.equal((await send({ slideId: 'c' })).statusCode, 403);
  definition.settings.aiContext = definition.slides[3].aiContext = '';
  assert.equal((await send({ slideId: 'd' })).statusCode, 422);
  definition.settings.aiHelpEnabled = false;
  assert.equal((await send()).statusCode, 403);
  assert.equal(requests.length, 2);
  assert.equal(model.createPresentation().settings.aiHelpEnabled, false);
});

test('only admin preview accepts a local draft and student requests cannot inject context or system roles', async t => {
  const { definition, send, requests, user } = fixture(t);
  assert.equal((await send({ draft: definition, preview: true })).statusCode, 403);
  assert.equal((await send({ aiContext: 'Własne dane' })).statusCode, 400);
  assert.equal((await send({ history: [{ role: 'system', content: 'Treść' }, { role: 'assistant', content: 'Test' }] })).statusCode, 400);
  assert.equal((await send({ slideId: 'unknown' })).statusCode, 404);
  user.locked = true;
  assert.equal((await send()).statusCode, 409);
  definition.metadata.status = 'draft';
  assert.equal((await send()).statusCode, 404);
  assert.equal(requests.length, 0);
  user.app_metadata.roles = ['admin'];
  const draft = structuredClone(definition);
  draft.settings.aiContext = 'Nowa wersja robocza';
  assert.equal((await send({ preview: true, draft })).statusCode, 200);
  assert.match(requests[0].system, /Nowa wersja robocza/);
});

test('context preserves complete current slide and nearest neighbours, warns on omissions and rejects an oversized current slide', async t => {
  const { definition, send, requests } = fixture(t);
  const content = 'x'.repeat(9999);
  definition.slides = Array.from({ length: 10 }, (_, n) => model.createSlide({ slideId: 's' + n, elements: [{ type: 'text', content: content + n }] }));
  const result = model.aiContext(definition, 9);
  assert.ok(result.omitted > 0 && result.text.length <= model.AI_CONTEXT_LIMIT);
  const { slides } = JSON.parse(result.text);
  assert.equal(slides.at(-1).text, content + 9);
  assert.equal(slides.at(-2).text, content + 8);
  assert.match(JSON.parse((await send({ slideId: 's9' })).body).warning, /pominięto/);
  definition.slides[9].elements = Array(9).fill(definition.slides[9].elements[0]);
  assert.equal((await send({ slideId: 's9' })).statusCode, 413);
  assert.equal(requests.length, 1);
});

test('AI publication checks agree in Studio and the backend after adding a new slide', () => {
  const definition = model.createPresentation({ settings: { aiHelpEnabled: true, aiScope: 'author' },
    slides: [{ aiContext: 'Wskazówki' }, { aiScope: 'off' }, { title: 'Nowy' }] });
  for (const validate of [model.validate, common.validateDefinition]) {
    assert.equal(validate(definition).valid, true);
    const published = { ...definition, metadata: { ...definition.metadata, status: 'published' } };
    assert.equal(validate(published).errors[0].path, 'slides[2].aiContext');
    assert.equal(validate({ ...published, settings: { ...published.settings, aiContext: 'Dla wszystkich' } }).valid, true);
  }
});

test('presentation access respects course locks without matching a quiz in the same repository', () => {
  const progress = require('../netlify/progress-common');
  const catalog = progress.normalizeCatalog({ nodes: [
    { id: 'course', type: 'course' },
    { id: 'slides', type: 'presentation', parentId: 'course', settings: { contentFile: 'woda', repositoryId: 'main' } },
    { id: 'quiz', type: 'quiz', settings: { contentFile: 'woda', repositoryId: 'main' } }
  ] });
  const active = progress.emptyUserDocument('student'), auth = { roles: ['active'] };
  active.preferences.lockedStepIds = ['course'];
  const definition = { presentationId: 'woda', metadata: {} };
  assert.throws(() => access.check(auth, definition, 'main', catalog, active), { code: 'SEQUENCE_LOCKED' });
  assert.equal(access.check(auth, definition, 'other', catalog, active).length, 0);
  assert.deepEqual(access.check(auth, { quizId: 'woda', metadata: {} }, 'main', catalog, active).map(n => n.id), ['quiz']);
});
