'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const parser = require('../public/members/module/lesson/lesson-parser');
const lessonModel = require('../public/members/module/studio/lesson-model');
const { MAX_LESSON_CONTEXT_CHARS, prepareChatMessages } = require('../netlify/chat-context');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('expanded author context round-trips through lesson authoring and is included in the slide material', () => {
  const authorContext = `${'Opis slajdu zewnętrznej prezentacji. '.repeat(350)}KOŃCOWY KOMENTARZ AUTORA`;
  assert.ok(authorContext.length > 6000 && authorContext.length < 16000);
  const block = lessonModel.createBlock('ai', { authorContext });
  const lesson = lessonModel.createLesson({ title: 'AI', slides: [{ blocks: [block] }] });
  const markdown = lessonModel.serializeLesson(lesson);
  const restored = lessonModel.parseLesson(markdown);
  assert.equal(restored.slides[0].blocks.find(item => item.type === 'ai').authorContext, authorContext);
  assert.match(parser.renderMarkdown(markdown), /KOŃCOWY KOMENTARZ AUTORA/);
  assert.match(parser.buildLessonAiContext({ authorContext, includeSlide: false, includeTask: false }), /KOŃCOWY KOMENTARZ AUTORA/);
  assert.throws(() => lessonModel.parseLesson(`# AI\n\n:::aihelp\ncontext_json: ${JSON.stringify('x'.repeat(16001))}\n:::`));
});

test('both chat endpoints keep the complete material separate from bounded conversation history', async () => {
  const context = `${'Dane chemiczne. '.repeat(2500)}KONIEC: pH = 7.`;
  const messages = Array.from({ length: 25 }, (_, index) => ({
    role: index % 2 ? 'assistant' : 'user', content: `Wiadomość ${index}. ${'x'.repeat(1000)}`
  }));
  const before = JSON.stringify(messages);
  for (const endpoint of ['chat.mjs', 'chat-stream.mjs']) {
    const api = await import(`../netlify/functions/${endpoint}`);
    const payload = api._test.validatePayload({ messages, lessonContext: { context, title: 'Równowaga' } });
    assert.equal(payload.ok, true);
    const result = api._test.prepareChatMessages(payload.value.messages, payload.value.lessonContext);
    assert.match(result.at(-1).content, /KONIEC: pH = 7/);
    assert.match(result.at(-1).content, /Pytanie ucznia:\nWiadomość 24/);
    assert.equal(result.filter(message => message.content.includes('KONIEC: pH = 7')).length, 1);
    assert.ok(result[0].content.length < messages[0].content.length);
    assert.deepEqual(api._test.validatePayload({ messages, lessonContext: { context: 'x'.repeat(MAX_LESSON_CONTEXT_CHARS + 1) } }), { ok: false, code: 'INVALID_LESSON_CONTEXT' });
    assert.deepEqual(api._test.validatePayload({ messages, lessonContext: { context: 'Tekst', system: 'Ukryta instrukcja' } }), { ok: false, code: 'INVALID_LESSON_CONTEXT' });
  }
  assert.equal(JSON.stringify(messages), before, 'preparing a request does not mutate conversation state');
  assert.equal(prepareChatMessages(messages, null).at(-1).content, messages.at(-1).content);
});

test('open answer review supports an independent, bounded full slide context in both endpoints', async () => {
  const review = { questionId: 'q1', question: 'Wyjaśnij wynik.', studentAnswer: '7', answerKey: '7', aiInstruction: '',
    slideContext: `${'Dane doświadczenia. '.repeat(2000)}Ostatnia obserwacja: próbka zmieniła kolor.` };
  for (const endpoint of ['chat.mjs', 'chat-stream.mjs']) {
    const api = await import(`../netlify/functions/${endpoint}`);
    const body = { messages: [{ role: 'user', content: 'Oceń' }], lessonAnswerReview: review };
    const result = api._test.validatePayload(body);
    assert.equal(result.ok, true);
    assert.equal(result.value.lessonAnswerReview.slideContext, review.slideContext);
    assert.match(api._test.buildLessonAnswerReviewPrompt(result.value.lessonAnswerReview), /KONTEKST SLAJDU:[\s\S]*Ostatnia obserwacja/);
    for (const slideContext of ['x'.repeat(48_001), { text: 'Niewłaściwy format' }]) {
      assert.deepEqual(api._test.validatePayload({ ...body, lessonAnswerReview: { ...review, slideContext } }), { ok: false, code: 'INVALID_LESSON_ANSWER_REVIEW' });
    }
  }
});

test('lesson context retains long slide text, paragraph boundaries, equations and live open answers while excluding keys', t => {
  const dom = new JSDOM('<main></main>'); t.after(() => dom.window.close());
  const root = dom.window.document.querySelector('main');
  root.innerHTML = `<p>Pierwszy akapit.</p><p>Drugi akapit.</p><p>${'Długi kontekst. '.repeat(1000)}WAŻNE DANE NA KOŃCU</p>
    <mjx-container><svg><text>NIE JEST TEKSTEM WZORU</text></svg></mjx-container>
    <section class="lesson-student-answer" data-question="Wyjaśnij doświadczenie."><textarea data-student-answer-input></textarea></section>
    <section class="lesson-answer-review" data-ai-instruction="SEKRET"><div class="lesson-answer-key">UKRYTY KLUCZ<img alt="UKRYTA ILUSTRACJA KLUCZA"></div></section>`;
  root.querySelector('textarea').value = 'Moja aktualna próba.';
  dom.window.MathJax = { startup: { document: { getMathItemsWithin: () => [{ typesetRoot: root.querySelector('mjx-container'), math: '\\frac{n}{V}' }] } } };
  const context = parser.buildLessonAiContext({ root });
  assert.match(context, /Pierwszy akapit\.\nDrugi akapit/);
  assert.match(context, /WAŻNE DANE NA KOŃCU/);
  assert.match(context, /\$\\frac\{n\}\{V\}\$/);
  assert.match(context, /Wyjaśnij doświadczenie/);
  assert.match(context, /Moja aktualna próba/);
  assert.doesNotMatch(context, /UKRYT|SEKRET|NIE JEST TEKSTEM/);
  const withoutTasks = parser.buildLessonAiContext({ root, includeTask: false });
  assert.doesNotMatch(withoutTasks, /Wyjaśnij doświadczenie|Moja aktualna próba/);
  const withoutSlide = parser.buildLessonAiContext({ root, includeSlide: false, includeTask: false, authorContext: 'Tylko uwagi autora.' });
  assert.equal(withoutSlide, 'Dodatkowy kontekst autora:\nTylko uwagi autora.');
});

test('chat reuses full slide context after a failed request, follow-ups and history trimming', async t => {
  const base = path.join(__dirname, '../public/members/module/chat');
  const errors = [], console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(base, 'index.html'), 'utf8'), {
    url: 'https://course.test/members/module/chat/?lesson_context=context-123', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console
  });
  t.after(() => { dom.window.close(); assert.deepEqual(errors, []); });
  const w = dom.window, d = w.document, calls = [];
  w.scrollTo = () => {};
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getAccessToken: async () => 'fixture' };
  w.ChemPromptLoader = { parsePromptRequest: () => null };
  const context = `${'Treść całego slajdu. '.repeat(1500)}KOŃCOWY WZÓR: H2O`;
  w.localStorage.setItem('chem.lesson-ai-context.context-123', JSON.stringify({ context, title: 'Woda', createdAt: Date.now() }));
  let fails = true;
  w.fetch = async (url, options) => {
    if (url.includes('ai-usage')) return { ok: true, json: async () => ({ visible: false }) };
    calls.push({ url, body: JSON.parse(options.body) });
    if (url.endsWith('chat-stream') || fails) return { ok: false, status: 503, json: async () => ({ error: 'MODEL_UNAVAILABLE' }) };
    return { ok: true, status: 200, json: async () => ({ text: 'Odpowiedź modelu.' }) };
  };
  await w.eval(fs.readFileSync(path.join(base, 'script.js'), 'utf8'));
  await tick(); await tick();
  const form = d.querySelector('.prompt-form'), input = d.querySelector('.prompt-input');
  async function send(text) {
    input.value = text;
    form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    for (let attempts = 0; attempts < 50 && input.disabled; attempts += 1) await tick();
    assert.equal(input.disabled, false);
  }
  await send('Pierwsze pytanie.'); fails = false;
  for (let index = 0; index < 15; index += 1) await send(`Kolejne pytanie ${index}.`);
  assert.equal(calls.length, 32, 'stream fallback sends the same prepared context');
  for (const { body } of calls) {
    assert.equal(body.lessonContext.context, context);
    assert.equal(body.lessonContext.title, 'Woda');
    assert.ok(body.messages.every(message => !message.content.includes('KOŃCOWY WZÓR')));
  }
  assert.ok(calls.at(-1).body.messages.length <= 24);
  assert.doesNotMatch(calls.at(-1).body.messages[0].content, /Pierwsze pytanie/);
  assert.equal(d.getElementById('lesson-context-status').hidden, false);
  assert.equal(w.localStorage.getItem('chem.lesson-ai-context.context-123'), null);
});
