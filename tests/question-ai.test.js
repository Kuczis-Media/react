'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../public/members/module/studio/quiz-model');
const common = require('../netlify/quiz-common');
const repository = require('../netlify/content-repository');
const router = require('../netlify/ai-router');
const storage = require('../netlify/quiz-storage');
const access = require('../netlify/study-access');
const endpoint = require('../netlify/functions/quiz');
const assistance = require('../netlify/flashcard-ai');

const TYPES = ['single', 'multiple', 'true_false', 'text', 'open', 'flashcard', 'image_occlusion'];
const NOTES = `${'Kontekst autora. '.repeat(998)} OSTATNIA_NOTATKA_AUTORA`.slice(-16000);

function definitionFor(type, includeContent = true) {
  const definition = model.createQuiz({ quizId: 'chemia', metadata: { title: 'Chemia', description: 'OPIS_MATERIALU', tags: ['TAG_MATERIALU'], status: 'published' }, questions: [{
    questionId: 'water', type, prompt: 'TRESC_PYTANIA ![ALT_MARKDOWN](photos/markdown.png)',
    tags: ['TAG_PYTANIA'], aiHelpEnabled: true, aiContext: NOTES, aiIncludeContent: includeContent,
    image: { ref: 'photos/question.png', alt: 'ALT_PYTANIA' },
    options: [{ optionId: 'option-a', text: 'WARIANT_A', correct: true }, { optionId: 'option-b', text: 'WARIANT_B', correct: false }],
    acceptedAnswers: ['NIEJAWNA_AKCEPTOWANA_ODPOWIEDZ'], gradingMode: 'ai', answerKey: 'NIEJAWNY_KLUCZ_OTWARTY', aiInstruction: 'NIEJAWNE_KRYTERIA',
    front: { text: 'PRZOD_FISZKI', images: [{ ref: 'photos/front.png', alt: 'ALT_PRZODU' }] },
    back: { text: 'TYL_FISZKI', images: [{ ref: 'assets/shared/back.png', repositoryId: 'second', alt: 'ALT_TYLU' }] },
    explanation: 'NIEJAWNE_OMOWIENIE',
    occlusion: { mode: 'one_per_mask', color: 'teal', masks: [{ maskId: 'mask-one', x: 0.1, y: 0.1, width: 0.2, height: 0.2,
      name: 'NIEJAWNA_NAZWA_MASKI', answer: 'NIEJAWNA_ODPOWIEDZ_MASKI', explanation: 'NIEJAWNE_OMOWIENIE_MASKI' }] }
  }] });
  if (definition.questions[0].options.length) definition.questions[0].options[0].image = { ref: 'assets/shared/option.png', repositoryId: 'second', alt: 'ALT_WARIANTU' };
  assert.equal(common.validateDefinition(definition).valid, true, type);
  return definition;
}

function fixture(t, type = 'single', includeContent = true) {
  const definition = definitionFor(type, includeContent), requests = [], reads = [], accessChecks = [], writes = [];
  const user = { id: 'student-context', app_metadata: { roles: ['active'] } };
  const context = { clientContext: { user, identity: { url: 'https://course.example/.netlify/identity' } } };
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify(user)));
  t.mock.method(repository, 'readAsset', async () => ({ content: JSON.stringify(definition), repositoryId: 'lessons', sha: 'stored-sha' }));
  t.mock.method(repository, 'readMedia', async (...args) => { reads.push(args); return { buffer: Buffer.from('mock-image'), mimeType: 'image/png' }; });
  t.mock.method(router, 'sendRequest', async (...args) => { requests.push(args); return { text: 'Zacznij od rozpoznania związków.' }; });
  let locked = false;
  t.mock.method(access, 'assertAccess', async (...args) => { accessChecks.push(args); if (locked) throw Object.assign(new Error('locked'), { code: 'SEQUENCE_LOCKED', status: 409 }); });
  t.mock.method(storage, 'getQuizStore', () => ({}));
  t.mock.method(storage, 'readUserQuizIndex', async () => ({ attempts: [] }));
  t.mock.method(storage, 'createAttempt', async (...args) => { writes.push(args); throw new Error('Assistance must not save an attempt'); });
  const event = { headers: { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.example', host: 'course.example' } };
  const send = (change = {}) => endpoint.handler({ ...event, httpMethod: 'POST', body: JSON.stringify({
    action: 'question-help', repositoryId: 'lessons', quizId: 'chemia', questionId: 'water', message: 'Podpowiedz pierwszy krok.', ...change
  }) }, context);
  const get = () => endpoint.handler({ ...event, httpMethod: 'GET', queryStringParameters: { repo: 'lessons', quiz: 'chemia' } }, context);
  return { definition, requests, reads, writes, accessChecks, user, send, get, lock() { locked = true; } };
}

function providerContext(request) {
  const start = request.system.indexOf('Kontekst materiału (JSON):\n') + 'Kontekst materiału (JSON):\n'.length;
  return JSON.parse(request.system.slice(start).split('\n\nZałączniki przedstawiają')[0]);
}

for (const type of TYPES) for (const includeContent of [true, false]) {
  test(`question help: ${type} preserves stored notes with automatic content ${includeContent ? 'included' : 'excluded'}`, async t => {
    const h = fixture(t, type, includeContent), original = structuredClone(h.definition);
    const response = await h.send();
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(h.requests.length, 1); assert.equal(h.accessChecks.length, 1); assert.equal(h.writes.length, 0);
    const request = h.requests[0][0], data = providerContext(request), q = h.definition.questions[0];
    assert.equal(data.authorContext, NOTES); assert.match(data.authorContext, /OSTATNIA_NOTATKA_AUTORA$/);
    assert.deepEqual({ title: data.title, quizId: data.quizId, questionId: data.questionId, repositoryId: data.repositoryId, type: data.type },
      { title: 'Chemia', quizId: 'chemia', questionId: 'water', repositoryId: 'lessons', type });
    assert.deepEqual(request.messages, [{ role: 'user', content: 'Podpowiedz pierwszy krok.' }]);
    assert.equal(request.module, 'chat'); assert.equal(request.userId, 'student-context');
    for (const hidden of ['NIEJAWNY_KLUCZ_OTWARTY', 'NIEJAWNE_KRYTERIA', 'NIEJAWNA_AKCEPTOWANA_ODPOWIEDZ', 'NIEJAWNA_NAZWA_MASKI', 'NIEJAWNA_ODPOWIEDZ_MASKI', 'NIEJAWNE_OMOWIENIE_MASKI']) assert.ok(!request.system.includes(hidden), hidden);
    assert.ok(!Object.hasOwn(data, 'answerKey')); assert.ok(!Object.hasOwn(data, 'acceptedAnswers'));
    assert.ok(!Object.hasOwn(data, 'aiInstruction')); assert.ok(!Object.hasOwn(data, 'occlusion'));
    if (!includeContent) {
      assert.deepEqual(Object.keys(data).sort(), ['authorContext', 'images', 'questionId', 'quizId', 'repositoryId', 'title', 'type'].sort());
      assert.deepEqual(data.images, []); assert.deepEqual(request.attachments, []); assert.equal(h.reads.length, 0);
      for (const text of ['OPIS_MATERIALU', 'TAG_MATERIALU', 'TAG_PYTANIA', 'ALT_PYTANIA', 'ALT_PRZODU', 'ALT_TYLU', 'PRZOD_FISZKI', 'TYL_FISZKI', 'WARIANT_A', 'NIEJAWNE_OMOWIENIE']) assert.ok(!request.system.includes(text), text);
      assert.ok(!JSON.parse(response.body).warning);
    } else {
      assert.equal(data.description, 'OPIS_MATERIALU'); assert.deepEqual(data.quizTags, ['TAG_MATERIALU']); assert.deepEqual(data.tags, ['TAG_PYTANIA']);
      assert.equal(data.question, q.prompt);
      if (type === 'flashcard') {
        assert.equal(data.front, 'PRZOD_FISZKI'); assert.equal(data.back, 'TYL_FISZKI'); assert.equal(data.explanation, 'NIEJAWNE_OMOWIENIE');
        assert.equal(h.reads.length, 2); assert.equal(request.attachments.length, 2);
      } else {
        assert.ok(!request.system.includes('NIEJAWNE_OMOWIENIE')); assert.equal(data.imageDescription, 'ALT_PYTANIA');
        if (type === 'image_occlusion') {
          assert.equal(h.reads.length, 0); assert.deepEqual(request.attachments, []); assert.deepEqual(data.images, []);
          assert.match(JSON.parse(response.body).warning, /Oryginał ilustracji z maskami/);
        } else {
          assert.ok(h.reads.some(args => args[3] === 'photos/question.png')); assert.ok(h.reads.some(args => args[3] === 'photos/markdown.png'));
          if (q.options.length) {
            assert.deepEqual(data.options, q.options.map(option => ({ optionId: option.optionId, text: option.text, ...(option.image?.alt ? { imageDescription: option.image.alt } : {}) })));
            assert.ok(data.options.every(option => !Object.hasOwn(option, 'correct')));
            assert.ok(h.reads.some(args => args[0] === 'shared' && args[3] === 'assets/shared/option.png' && args[4].repositoryId === 'second'));
          }
          assert.equal(request.attachments.length, h.reads.length);
          assert.ok(h.reads.every(args => args[4].variant === 'thumbnail'));
        }
      }
    }
    assert.deepEqual(h.definition, original, 'Context generation must not mutate the definition or its private keys');
  });
}

test('all question types keep author notes private in public GET and allow only well-typed AI settings', async t => {
  const h = fixture(t);
  h.definition.questions = TYPES.map((type, i) => {
    const q = definitionFor(type).questions[0]; q.questionId = `question-${i}`;
    q.options.forEach((option, j) => { option.optionId = `option-${i}-${j}`; }); return q;
  });
  const original = structuredClone(h.definition), response = await h.get();
  assert.equal(response.statusCode, 200, response.body);
  const publicQuiz = JSON.parse(response.body).quiz;
  for (const q of publicQuiz.questions) { assert.ok(!Object.hasOwn(q, 'aiContext')); assert.equal(q.aiHelpEnabled, true); assert.equal(q.aiIncludeContent, true); }
  assert.deepEqual(h.definition, original);
  for (const type of TYPES) {
    const definition = definitionFor(type), q = definition.questions[0];
    for (const [field, invalid] of [['aiHelpEnabled', 'true'], ['aiHelpEnabled', null], ['aiIncludeContent', 1], ['aiIncludeContent', null], ['aiContext', null], ['aiContext', {}], ['aiContext', 'x'.repeat(16001)], ['aiContext', 'bad\0text']]) {
      const previous = q[field]; q[field] = invalid;
      assert.equal(common.validateDefinition(definition).valid, false, `${type}:${field}:${typeof invalid}`); q[field] = previous;
    }
    delete q.aiHelpEnabled; delete q.aiContext; delete q.aiIncludeContent;
    assert.equal(common.validateDefinition(definition).valid, true, `Legacy ${type} files remain readable`);
  }
  assert.equal(h.requests.length, 0); assert.equal(h.reads.length, 0);
});

test('invalid saved AI configuration is rejected before provider/media reads, instead of being clipped', async t => {
  const h = fixture(t, 'open'); h.definition.questions[0].aiContext = 'x'.repeat(16001);
  const response = await h.send();
  assert.equal(response.statusCode, 422); assert.equal(JSON.parse(response.body).error, 'QUIZ_FILE_INVALID');
  assert.equal(h.requests.length, 0); assert.equal(h.reads.length, 0);
});

test('student cannot supply notes, content mode, keys, a definition or permission through assistance payloads', async t => {
  const h = fixture(t);
  for (const change of [{ aiContext: 'forged' }, { aiIncludeContent: true }, { aiHelpEnabled: true }, { context: 'forged' },
    { question: h.definition.questions[0] }, { definition: h.definition }, { answerKey: 'forged' }, { repositoryId: 123 }, { quizId: 123 }]) {
    const response = await h.send(change); assert.equal(response.statusCode, 400, JSON.stringify(change));
  }
  assert.equal(h.requests.length, 0); assert.equal(h.reads.length, 0);
});

test('fresh stored content mode and opt-in are rechecked on every follow-up', async t => {
  const h = fixture(t, 'single');
  assert.equal((await h.send()).statusCode, 200);
  const q = h.definition.questions[0]; q.aiIncludeContent = false; q.aiContext = 'ZMIENIONY_KONTEKST'; h.reads.length = 0;
  const history = [{ role: 'user', content: 'Pierwsze pytanie' }, { role: 'assistant', content: 'Pierwsza odpowiedź' }];
  assert.equal((await h.send({ history })).statusCode, 200);
  assert.equal(providerContext(h.requests[1][0]).authorContext, 'ZMIENIONY_KONTEKST'); assert.ok(!Object.hasOwn(providerContext(h.requests[1][0]), 'question'));
  assert.equal(h.reads.length, 0);
  q.aiHelpEnabled = false;
  const disabled = await h.send({ history }); assert.equal(disabled.statusCode, 403); assert.equal(JSON.parse(disabled.body).error, 'QUESTION_AI_DISABLED');
  delete q.aiHelpEnabled; assert.equal((await h.send({ history })).statusCode, 403);
  assert.equal(h.requests.length, 2); assert.equal(h.accessChecks.length, 4);
});

test('ordinary quiz questions obey publication, preview, current identity and study sequence checks', async t => {
  const h = fixture(t);
  assert.equal((await h.send({ questionId: 'missing' })).statusCode, 404);
  assert.equal((await h.send({ preview: true })).statusCode, 403);
  h.definition.metadata.status = 'draft'; assert.equal((await h.send()).statusCode, 404);
  h.user.app_metadata.roles = ['admin']; assert.equal((await h.send({ preview: true })).statusCode, 200);
  h.user.app_metadata.roles = ['active']; h.definition.metadata.status = 'published'; h.lock();
  const response = await h.send(); assert.equal(response.statusCode, 409); assert.equal(JSON.parse(response.body).error, 'SEQUENCE_LOCKED');
  assert.equal(h.requests.length, 1);
  assert.equal(h.accessChecks.at(-1)[1].metadata.status, 'published'); assert.equal(h.accessChecks.at(-1)[2], 'lessons');
});

test('legacy action remains flashcard-only while question-help supports the same stored card', async t => {
  const h = fixture(t);
  let response = await h.send({ action: 'flashcard-help' });
  assert.equal(response.statusCode, 404); assert.equal(JSON.parse(response.body).error, 'FLASHCARD_NOT_FOUND');
  h.definition.questions = definitionFor('flashcard').questions;
  response = await h.send({ action: 'flashcard-help' }); assert.equal(response.statusCode, 200, response.body);
  response = await h.send(); assert.equal(response.statusCode, 200, response.body);
  h.definition.questions[0].aiHelpEnabled = false;
  response = await h.send({ action: 'flashcard-help' }); assert.equal(JSON.parse(response.body).error, 'FLASHCARD_AI_DISABLED');
});

test('complete supported long assistant replies can be used in follow-ups; excessive output is explicit', async t => {
  const h = fixture(t, 'text', false), reply = `${'ą'.repeat(11980)}OSTATNIA_ODPOWIEDZ`;
  t.mock.method(router, 'sendRequest', async (...args) => { h.requests.push(args); return { text: reply }; });
  let response = await h.send(); assert.equal(response.statusCode, 200); assert.equal(JSON.parse(response.body).text, reply);
  const history = [{ role: 'user', content: 'Podpowiedz pierwszy krok.' }, { role: 'assistant', content: reply }];
  response = await h.send({ history }); assert.equal(response.statusCode, 200, response.body); assert.deepEqual(h.requests[1][0].messages.slice(0, 2), history);
  assert.equal((await h.send({ history: [{ role: 'user', content: 'Pytanie' }, { role: 'assistant', content: 'x'.repeat(12001) }] })).statusCode, 400);
  t.mock.method(router, 'sendRequest', async () => ({ text: 'x'.repeat(12001) }));
  response = await h.send(); assert.equal(response.statusCode, 502); assert.equal(JSON.parse(response.body).error, 'AI_RESPONSE_TOO_LONG');
});

test('oversized expanded context is rejected before image reads and provider calls without silent trimming', async t => {
  const h = fixture(t, 'flashcard'), q = h.definition.questions[0];
  // Every Markdown image preserves ref/ALT in text and in the attachment map.
  // All individual author fields remain within the supported schema limits.
  q.front.text = '![Opis](photos/a.png) '.repeat(450); q.back.text = '![Opis](photos/b.png) '.repeat(450);
  q.explanation = '![Opis](photos/c.png) '.repeat(130);
  // Distinct per-use captions also contribute to the explicit context budget.
  q.front.text = Array.from({ length: 350 }, (_, i) => `![${i}](photos/a${i}.png)`).join(' ');
  q.back.text = Array.from({ length: 350 }, (_, i) => `![${i}](photos/b${i}.png)`).join(' ');
  assert.equal(common.validateDefinition(h.definition).valid, true);
  assert.throws(() => assistance.questionContext(h.definition, q, 'lessons'), { code: 'AI_CONTEXT_TOO_LONG' });
  const response = await h.send(); assert.equal(response.statusCode, 413); assert.equal(JSON.parse(response.body).error, 'AI_CONTEXT_TOO_LONG');
  assert.equal(h.reads.length, 0); assert.equal(h.requests.length, 0);
});
