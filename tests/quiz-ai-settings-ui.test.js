'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const { buildSync } = require('esbuild');
const { options } = require('../scripts/build-dashboard.cjs');
const model = require('../public/members/module/studio/quiz-model.js');
const common = require('../netlify/quiz-common.js');
const read = file => fs.readFileSync(require.resolve(`../public/${file}`), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
let bundle;
const question = type => model.createQuestion({ questionId: `q-${type}`, type, ...(type==='hotspot'?{interaction:{image:'/assets/water-molecule.svg',alt:'Woda',x:50,y:36,radius:8}}:{}), prompt: `Pytanie ${type}`, front: { text: 'Przód' }, back: { text: 'Tył' }, aiHelpEnabled: true, aiContext: 'Własne objaśnienia autora', aiIncludeContent: false });
function browser(t, { studio = false, react = false } = {}) {
  const errors = [], virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(studio ? read('members/module/studio/index.html') : '<main id="view"></main>', { url: 'https://course.example/members/module/studio/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {}; w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.ChemAuth = { getAccessToken: async () => 'fixture', getUser: () => ({ id: 'admin', app_metadata: { roles: ['admin'] } }) };
  for (const file of ['assets/js/scored-questions.js', 'members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-occlusion-model.js', 'assets/js/quiz-flashcards.js', 'assets/js/quiz-occlusion.js', 'assets/js/study-scheduler.js', 'assets/js/study-view.js', 'members/module/studio/quiz-csv.js', 'members/module/studio/quiz-model.js', 'members/module/studio/paged-list.js', 'members/module/studio/answer-fields.js', 'members/module/studio/assessment-editor.js']) w.eval(read(file));
  if (react) { bundle ||= buildSync({ ...options, write: false, logLevel: 'silent' }).outputFiles[0].text; w.eval(bundle); }
  t.after(() => { w.NextMedUI?.releaseWithin(d.body); w.close(); assert.deepEqual(errors, []); });
  return { w, d };
}

test('all question types retain AI settings through JSON import, conversion and duplication with legacy-safe defaults', () => {
  const quiz = model.createQuiz({ quizId: 'ai-settings', questions: model.QUESTION_TYPES.map(question) });
  for (const q of model.parse(model.serialize(quiz)).questions) {
    assert.equal(q.aiHelpEnabled, true); assert.equal(q.aiIncludeContent, false); assert.equal(q.aiContext, 'Własne objaśnienia autora');
    const copy = model.duplicateQuestion(q); assert.notEqual(copy.questionId, q.questionId); assert.equal(copy.aiContext, q.aiContext); assert.equal(copy.aiIncludeContent, false);
    const converted = model.createQuestion({ ...q, type: q.type === 'flashcard' ? 'single' : 'flashcard' });
    assert.equal(converted.aiHelpEnabled, true); assert.equal(converted.aiContext, q.aiContext); assert.equal(converted.aiIncludeContent, false);
  }
  for (const type of model.QUESTION_TYPES) {
    const q = model.createQuestion({ type }); assert.equal(q.aiHelpEnabled, false); assert.equal(q.aiIncludeContent, true); assert.equal(q.aiContext, '');
  }
  const publicQuiz = common.publicDefinition(quiz);
  assert.ok(publicQuiz.questions.every(q => !Object.hasOwn(q, 'aiContext')));
  assert.ok(quiz.questions.every(q => q.aiContext === 'Własne objaśnienia autora'));
});

test('overlong or malformed author AI context is rejected before import or serialization can truncate it', () => {
  const quiz = model.createQuiz({ quizId: 'ai-settings', questions: [question('single')] });
  quiz.questions[0].aiContext = 'ą'.repeat(16000);
  assert.equal(model.parse(model.serialize(quiz)).questions[0].aiContext.length, 16000);
  for (const [field, value] of [['aiContext', 'ą'.repeat(16001)], ['aiContext', 5], ['aiIncludeContent', 'false'], ['aiHelpEnabled', 'true']]) {
    const bad = structuredClone(quiz); bad.questions[0][field] = value; const snapshot = JSON.stringify(bad);
    assert.equal(model.validate(bad).valid, false);
    assert.throws(() => model.parse(snapshot), /ustawienia pomocy AI|16 000/);
    assert.throws(() => model.serialize(bad), /pomoc AI|16 000/);
    assert.equal(JSON.stringify(bad), snapshot);
  }
});

for (const react of [false, true]) test(`author AI controls apply to all question types and preserve focused notes through save/reopen (${react ? 'React' : 'native'})`, async t => {
  const h = browser(t, { studio: true, react }), writes = [];
  let saved = model.createQuiz({ quizId: 'ai-settings', questions: model.QUESTION_TYPES.map(type => ({ ...question(type), aiHelpEnabled: false, aiIncludeContent: true, aiContext: '' })) });
  h.w.localStorage.setItem('chemdisk.studio.quiz.v1', JSON.stringify(saved));
  h.w.ChemContentLibrary = { repositories: async () => [{ id: 'main', label: 'Główna', default: true }], list: async () => [], search: items => items,
    readQuiz: async () => ({ content: JSON.stringify(saved), sha: 'a'.repeat(40) }), save: async (_, input) => { saved = JSON.parse(input.content); writes.push(saved); return { sha: 'a'.repeat(40) }; } };
  h.w.eval(read('members/module/studio/contact-limits.js'));
  h.w.eval(read('members/module/studio/quiz-builder.js')); await h.w.ChemQuizBuilder.activate(); await tick();
  for (const type of model.QUESTION_TYPES) {
    const card = h.d.querySelector(`[data-question-id="q-${type}"]`);
    if (!card.querySelector('.quiz-question-ai-settings')) { card.querySelector('.quiz-question-actions > button').click(); await tick(); }
    const pane = card.querySelector('.quiz-question-ai-settings'); assert.ok(pane, type);
    pane.open = true;
    const enabled = pane.querySelector('[data-quiz-field="aiHelpEnabled"]'); enabled.click();
    const include = pane.querySelector('[data-quiz-field="aiIncludeContent"]'); include.click();
    const notes = pane.querySelector('[data-quiz-field="aiContext"]'); notes.focus(); notes.value = `Kontekst ${type}: pełne objaśnienie`;
    notes.dispatchEvent(new h.w.Event('input', { bubbles: true })); await tick();
    assert.equal(h.d.activeElement, notes); assert.equal(pane.querySelector('[data-quiz-field="aiContext"]'), notes);
    assert.equal(notes.maxLength, 16000); assert.equal(pane.querySelector('.quiz-ai-options').hidden, false);
  }
  await h.w.ChemQuizBuilder.save(false); assert.equal(writes.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  for (const q of saved.questions) { assert.equal(q.aiHelpEnabled, true); assert.equal(q.aiIncludeContent, false); assert.match(q.aiContext, /^Kontekst /); }
  await h.w.ChemQuizBuilder.openAsset({ filename: saved.quizId, repositoryId: 'main' });
  const reopened = h.d.querySelector('[data-question-id="q-single"] .quiz-question-ai-settings');
  assert.equal(reopened.querySelector('[data-quiz-field="aiHelpEnabled"]').checked, true);
  assert.equal(reopened.querySelector('[data-quiz-field="aiIncludeContent"]').checked, false);
  assert.match(reopened.querySelector('[data-quiz-field="aiContext"]').value, /Kontekst single/);
});

test('question AI sends only stored identifiers and conversation, preserves a long follow-up and never submits a practice answer', async t => {
  const h = browser(t), requests = [];
  h.w.fetch = async (_, options) => { requests.push(JSON.parse(options.body)); return new Response(JSON.stringify({ text: requests.length === 1 ? 'Długie wyjaśnienie '.repeat(350) : 'Krótkie podsumowanie' })); };
  const q = question('single');
  const client = h.w.ChemQuizFlashcards.aiClient({ repositoryId: 'library', quizId: 'ai-settings' });
  let checked = 0, answered = 0;
  const card = h.w.ChemQuizFlashcards.practiceCard(q, async () => '', { askAi: client, onAnswer() { answered++; }, onCheck() { checked++; } }); h.d.body.append(card);
  const help = card.querySelector('.quiz-flashcard-ai'); help.open = true;
  assert.match(help.textContent, /Treść karty nie jest dołączana/);
  for (const message of ['Wyjaśnij to', 'Rozwiń drugi krok']) { help.querySelector('textarea').value = message; help.querySelector('button').click(); await tick(); await tick(); }
  assert.equal(requests.length, 2);
  assert.deepEqual(Object.keys(requests[0]).sort(), ['action', 'repositoryId', 'quizId', 'questionId', 'message', 'history', 'preview'].sort());
  assert.equal(requests[0].action, 'question-help'); assert.equal(requests[0].questionId, q.questionId);
  assert.ok(requests[1].history[1].content.length > 4000);
  assert.equal(requests[1].history[1].content, 'Długie wyjaśnienie '.repeat(350));
  assert.equal(checked, 0); assert.equal(answered, 0);
  assert.equal(card.querySelector('[data-practice-check]').disabled, false);
});

test('React quiz exposes opt-in help on every question type and disposes it on unmount without changing an answer', async t => {
  const h = browser(t, { react: true }), host = h.d.getElementById('view');
  const questions = common.publicDefinition(model.createQuiz({ quizId: 'ai-settings', questions: model.QUESTION_TYPES.map(question) })).questions;
  let answered = 0, signal, finish;
  const askAi = (_, __, ___, requestSignal) => { signal = requestSignal; return new Promise(resolve => { finish = resolve; }); };
  const props = { questions, getUrl: async () => '', answers: {}, results: {}, locked: false, onAnswer() { answered++; }, askAi };
  assert.equal(h.w.NextMedUI.render('quiz-questions', host, props), true);
  assert.equal(host.querySelectorAll('.quiz-flashcard-ai').length, model.QUESTION_TYPES.length);
  const help = host.querySelector('[data-question-id="q-open"] .quiz-flashcard-ai'); help.open = true;
  help.querySelector('textarea').value = 'Podpowiedz pierwszy krok'; help.querySelector('button').click(); await tick();
  assert.equal(answered, 0);
  h.w.NextMedUI.render('quiz-result', host, { score: '', title: 'Koniec', message: '' });
  assert.equal(signal.aborted, true);
  finish({ text: 'Odpowiedź do zamkniętego pytania' }); await tick();
  assert.doesNotMatch(host.textContent, /Odpowiedź do zamkniętego pytania/);
});

test('changing a study card aborts its AI request, ignores late output and retains progress status subscriptions', async t => {
  const h = browser(t), cards = ['single', 'flashcard'].map(question); let signal, finish, unsubscribed = 0, rated = 0;
  const client = { now: () => Date.now(), records: {}, enabled: true, schedule: {}, canReset: true, onStatus: () => () => { unsubscribed++; }, rate() { rated++; }, flush: async () => {}, resetCard: async () => {} };
  const session = h.w.ChemStudyView.study({ questions: cards, getUrl: async () => '', review: client, askAi: (_, __, ___, requestSignal) => { signal = requestSignal; return new Promise(resolve => { finish = resolve; }); } });
  h.d.body.append(session);
  assert.equal(unsubscribed, 0, 'Rendering a card does not dispose the session subscription');
  const help = session.querySelector('.quiz-flashcard-ai'); help.open = true; help.querySelector('textarea').value = 'Wyjaśnij'; help.querySelector('button').click(); await tick();
  [...session.querySelectorAll('button')].find(button => button.textContent === 'Pomiń na teraz').click();
  assert.equal(signal.aborted, true); assert.equal(rated, 0); assert.equal(unsubscribed, 0);
  finish({ text: 'Spóźniona odpowiedź z poprzedniej karty' }); await tick();
  assert.doesNotMatch(session.textContent, /Spóźniona odpowiedź/);
  session.dispose(); assert.equal(unsubscribed, 1);
});

test('image occlusion help explains its limited context and is aborted when the mask page changes', async t => {
  const h = browser(t), q = question('image_occlusion');
  q.occlusion = h.w.ChemQuizOcclusionModel.normalize({ mode: 'one_per_mask', masks: [{ maskId: 'a', x: .1, y: .1, width: .2, height: .2 }, { maskId: 'b', x: .5, y: .5, width: .2, height: .2 }] }, value => value);
  q.aiIncludeContent = true;
  let signal;
  const player = h.w.ChemQuizOcclusion.player(q, async () => '', { askAi: (_, __, ___, s) => { signal = s; return new Promise(() => {}); } }); h.d.body.append(player);
  const help = player.querySelector('.quiz-flashcard-ai'); assert.match(help.textContent, /Zasłonięty obraz i odpowiedzi masek nie są udostępniane/);
  help.open = true; help.querySelector('textarea').value = 'Wyjaśnij polecenie'; help.querySelector('button').click(); await tick();
  [...player.querySelectorAll('button')].find(button => button.textContent === 'Następna maska →').click();
  assert.equal(signal.aborted, true);
  player.dispose();
});

test('cancelling for browser back-forward cache aborts pending help but keeps the same draft and conversation usable', async t => {
  const h = browser(t); let calls = 0, signal;
  const card = h.w.ChemQuizFlashcards.card(question('flashcard'), async () => '', { askAi: (_, __, ___, s) => {
    calls++; signal = s; return calls === 1 ? new Promise(() => {}) : Promise.resolve({ text: 'Odpowiedź po powrocie' });
  } }); h.d.body.append(card);
  const help = card.querySelector('.quiz-flashcard-ai'); help.open = true; help.querySelector('textarea').value = 'Zachowaj pytanie'; help.querySelector('button').click(); await tick();
  h.w.ChemQuizFlashcards.cancelAi(card); await tick();
  assert.equal(signal.aborted, true); assert.equal(help.querySelector('textarea').value, 'Zachowaj pytanie');
  assert.match(help.textContent, /Pytanie anulowano/);
  help.querySelector('button').click(); await tick();
  assert.equal(calls, 2); assert.match(help.textContent, /Odpowiedź po powrocie/);
});
