'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const markdown = [
  '# Pytanie', 'Kontekst całego slajdu: reakcja tlenu z wodorem.',
  ':::studentanswer', 'question_id: q1', 'question: Wyjaśnij reakcję.',
  'required: true', 'save_progress: true', 'allow_edit: true', ':::',
  ':::answerreview', 'question_id: q1', 'question: Wyjaśnij reakcję.',
  'key: Powstaje woda.', 'ai_enabled: true', ':::',
  '---', '# Następny krok', 'Dalsza część lekcji.'
].join('\n\n');

async function player(t, prepare) {
  const errors = [], output = new VirtualConsole();
  output.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read('members/module/lesson/index.html'), {
    url: 'https://course.test/members/module/lesson/?file=demo.md&repo=bio',
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: output
  });
  const w = dom.window, d = w.document, saves = [];
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ app_metadata: { roles: ['admin'] } }), getAccessToken: async () => 'fixture-token' };
  w.ChemContentLibrary = { readLesson: async () => ({ content: markdown }), repositories: async () => [], list: async () => [] };
  w.ChemProgress = { load: async () => {}, record: () => null, materialId: (kind, source) => source, update: async (event, options) => { saves.push({ event, options }); return { saved: true }; }, reset: async () => {} };
  for (const file of ['assets/js/lesson-navigation.js', 'assets/js/study-search.js', 'assets/js/progressive-image.js', 'members/module/lesson/lesson-parser.js', 'assets/js/lesson-answer-ai.js']) w.eval(read(file));
  t.after(() => { w.dispatchEvent(new w.PageTransitionEvent('pagehide')); w.close(); assert.deepEqual(errors, []); });
  if (prepare) prepare(w, saves);
  await w.eval(read('members/module/lesson/script.js'));
  assert.equal(d.getElementById('error-state').hidden, true, d.getElementById('error-message').textContent);
  const query = selector => d.querySelector(selector);
  return { w, d, saves, query, field: () => query('[data-student-answer-input]'), save: () => query('[data-student-answer-save]'), ai: () => query('[data-answer-review-ai]') };
}
function type(h, text) { const field = h.field(); field.value = text; field.dispatchEvent(new h.w.Event('input', { bubbles: true })); }
function cache(h) { return JSON.parse(h.w.sessionStorage.getItem('chemdisk.lesson.v1:bio:demo.md')); }
function aiResponse(text) { return { ok: true, json: async () => ({ text }) }; }

test('a failed answer synchronization can be retried without editing or losing its version', async t => {
  let attempts = 0;
  const h = await player(t, w => { w.ChemProgress.update = async (event, options) => {
    if (options.immediate && ++attempts === 1) throw Error('offline');
    return { saved: true };
  }; });
  type(h, 'Powstaje woda.'); h.save().click(); await tick();
  assert.equal(h.save().disabled, false); assert.equal(h.save().textContent, 'Ponów zapis');
  assert.equal(cache(h).lessonAnswers.q1.version, 1);
  h.save().click(); await tick();
  assert.equal(attempts, 2); assert.equal(cache(h).lessonAnswers.q1.version, 1);
  assert.equal(h.save().textContent, 'Zapisz odpowiedź');
  assert.match(h.query('[data-student-answer-status]').textContent, /zapisana w postępie/);
});

test('typing during a slow save keeps the new draft dirty and stores it separately from the submitted answer', async t => {
  const gate = deferred();
  const h = await player(t, w => { w.ChemProgress.update = (event, options) => options.immediate ? gate.promise : Promise.resolve({ saved: true }); });
  type(h, 'Pierwsza wersja'); h.save().click(); type(h, 'Nowy niezapisany tekst');
  gate.resolve({ saved: true }); await tick();
  assert.match(h.query('[data-student-answer-status]').textContent, /Zapisz wprowadzone zmiany/);
  h.w.dispatchEvent(new h.w.PageTransitionEvent('pagehide'));
  assert.equal(cache(h).lessonAnswers.q1.answer, 'Pierwsza wersja');
  assert.equal(cache(h).answerDrafts.q1.answer, 'Nowy niezapisany tekst');
});

test('an unsaved local draft is restored and is never sent as a submitted profile answer', async t => {
  const h = await player(t, w => {
    const lesson = w.ChemLesson.parseLesson(markdown, 'demo.md');
    w.sessionStorage.setItem('chemdisk.lesson.v1:bio:demo.md', JSON.stringify({ signature: lesson.signature, answerDrafts: { q1: { answer: 'Szkic z poprzedniego otwarcia', baseVersion: 0 } } }));
  });
  assert.equal(h.field().value, 'Szkic z poprzedniego otwarcia');
  assert.match(h.query('[data-student-answer-status]').textContent, /niezapisany szkic/);
  assert.equal(h.saves[0].event.details.lessonAnswers.q1, undefined);
  h.field().dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); await tick();
  assert.equal(cache(h).lessonAnswers.q1.answer, 'Szkic z poprzedniego otwarcia');
  assert.deepEqual(cache(h).answerDrafts, {});
});

test('changing an answer cancels its pending AI review and ignores a late result', async t => {
  const gate = deferred(); let signal, calls = 0;
  const h = await player(t, w => { w.fetch = async (url, options) => { calls++; signal = options.signal; return gate.promise; }; });
  type(h, 'Pierwsza odpowiedź'); h.save().click(); await tick(); h.ai().click(); await tick();
  assert.equal(calls, 1); assert.ok(h.query('[data-answer-review-cancel]'));
  type(h, 'Poprawiona odpowiedź');
  assert.equal(signal.aborted, true); assert.equal(h.ai().disabled, false);
  gate.resolve(aiResponse('Wynik poprzedniej odpowiedzi')); await tick();
  assert.equal(h.query('[data-answer-review-result]').hidden, true);
  assert.equal(cache(h).lessonAnswers.q1.aiUsed, false);
  assert.doesNotMatch(h.d.body.textContent, /Wynik poprzedniej odpowiedzi/);
});

test('leaving a slide aborts its AI request and returning allows a fresh review with the full slide context', async t => {
  const gate = deferred(); let oldSignal, requests = 0, latestPayload;
  const h = await player(t, w => { w.fetch = async (url, options) => {
    requests++; latestPayload = JSON.parse(options.body);
    if (requests === 1) { oldSignal = options.signal; return gate.promise; }
    return aiResponse('Aktualna analiza');
  }; });
  type(h, 'Moja odpowiedź'); h.save().click(); await tick(); h.ai().click(); await tick();
  h.d.getElementById('next-button').click(); await tick();
  assert.equal(oldSignal.aborted, true);
  h.d.getElementById('previous-button').click(); await tick();
  h.ai().click(); await tick();
  gate.resolve(aiResponse('Spóźniona analiza')); await tick();
  assert.equal(requests, 2);
  assert.match(latestPayload.lessonAnswerReview.slideContext, /reakcja tlenu z wodorem/);
  assert.match(h.query('[data-answer-review-result]').textContent, /Aktualna analiza/);
  assert.doesNotMatch(h.d.body.textContent, /Spóźniona analiza/);
  assert.equal(cache(h).lessonAnswers.q1.aiResponse, 'Aktualna analiza');
});

test('AI review timeout includes a stalled authentication refresh and unlocks a retry', async t => {
  const token = deferred(); let deadline, calls = 0;
  const h = await player(t, w => {
    w.ChemAuth.getAccessToken = () => token.promise;
    const schedule = w.setTimeout.bind(w);
    w.setTimeout = (callback, delay, ...args) => delay === 45_000 ? (deadline = callback, 99999) : schedule(callback, delay, ...args);
    w.fetch = async () => { calls++; return aiResponse('Nie powinno się uruchomić'); };
  });
  type(h, 'Odpowiedź'); h.save().click(); await tick(); h.ai().click(); await tick();
  assert.equal(typeof deadline, 'function'); deadline(); await tick();
  assert.equal(h.ai().disabled, false); assert.equal(h.query('[data-answer-review-cancel]'), null);
  assert.match(h.query('[data-answer-review-status]').textContent, /trwała zbyt długo/);
  token.resolve('fixture-token'); await tick();
  assert.equal(calls, 0); assert.equal(cache(h).lessonAnswers.q1.aiUsed, false);
});

test('a late save result cannot change the status or answer of another lesson', async t => {
  const gate = deferred();
  const h = await player(t, w => { w.ChemProgress.update = (event, options) => options.immediate ? gate.promise : Promise.resolve({ saved: true }); });
  type(h, 'Tekst poprzedniej lekcji'); h.save().click();
  h.w.history.pushState({}, '', '?file=new.md&repo=bio');
  h.w.dispatchEvent(new h.w.PopStateEvent('popstate')); await tick();
  const field = h.field(), status = h.query('[data-student-answer-status]');
  gate.reject(Error('Spóźniony błąd')); await tick();
  assert.equal(h.field(), field); assert.equal(field.value, '');
  assert.equal(status.textContent, ''); assert.equal(h.save().disabled, false);
});

test('a saved:false response only confirms a profile answer when the returned record actually contains it', async t => {
  let attempts = 0;
  const h = await player(t, w => { w.ChemProgress.update = async (event, options) => {
    if (!options.immediate) return { saved: true };
    attempts++;
    return { saved: false, record: attempts === 1 ? null : { details: { lessonAnswers: event.details.lessonAnswers } } };
  }; });
  type(h, 'Odpowiedź'); h.save().click(); await tick();
  assert.equal(h.save().textContent, 'Ponów zapis');
  assert.doesNotMatch(h.query('[data-student-answer-status]').textContent, /zapisana w postępie/);
  h.save().click(); await tick();
  assert.match(h.query('[data-student-answer-status]').textContent, /zapisana w postępie/);
});

test('disabled profile tracking and unavailable local storage never report a durable save', async t => {
  let offline = false;
  const h = await player(t, w => {
    const original = w.Storage.prototype.setItem;
    w.Storage.prototype.setItem = function (key, value) { if (key.startsWith('chemdisk.lesson.')) throw Error('quota'); return original.call(this, key, value); };
    w.ChemProgress.update = async () => { if (offline) throw Error('offline'); return { saved: false, effective: { tracking: false }, record: null }; };
  });
  type(h, 'Tekst nadal w karcie'); h.save().click(); await tick();
  assert.match(h.query('[data-student-answer-status]').textContent, /Trwały zapis nie jest teraz dostępny/);
  offline = true; h.save().click(); await tick();
  assert.match(h.query('[data-student-answer-status]').textContent, /Zostaw tę kartę otwartą/);
  assert.equal(h.field().value, 'Tekst nadal w karcie'); assert.equal(h.save().disabled, false);
});

test('a newer profile answer does not silently discard the unsaved local draft', async t => {
  const h = await player(t, w => {
    const lesson = w.ChemLesson.parseLesson(markdown, 'demo.md');
    w.sessionStorage.setItem('chemdisk.lesson.v1:bio:demo.md', JSON.stringify({ signature: lesson.signature, answerDrafts: { q1: { answer: 'Niezapisany szkic', baseVersion: 1 } } }));
    w.ChemProgress.record = () => ({ details: { lessonAnswers: { q1: { answer: 'Nowsza zapisana odpowiedź', version: 2 } } } });
  });
  assert.equal(h.field().value, 'Niezapisany szkic');
  assert.match(h.query('[data-student-answer-status]').textContent, /Na koncie jest nowsza odpowiedź/);
  assert.equal(cache(h).lessonAnswers.q1.answer, 'Nowsza zapisana odpowiedź');
  h.save().click(); await tick();
  assert.equal(cache(h).lessonAnswers.q1.answer, 'Niezapisany szkic');
  assert.equal(cache(h).lessonAnswers.q1.version, 3);
});

test('retrying failed analysis persistence saves the existing result without another AI request', async t => {
  let saves = 0, calls = 0;
  const h = await player(t, w => {
    w.ChemProgress.update = async (event, options) => { if (options.immediate && ++saves === 2) throw Error('offline'); return { saved: true }; };
    w.fetch = async () => { calls++; return aiResponse('Ocena istniejąca'); };
  });
  type(h, 'Odpowiedź'); h.save().click(); await tick(); h.ai().click(); await tick();
  assert.equal(calls, 1); assert.ok(h.query('[data-answer-review-sync]'));
  assert.match(h.query('[data-answer-review-result]').textContent, /Ocena istniejąca/);
  h.query('[data-answer-review-sync]').click(); await tick();
  assert.equal(calls, 1); assert.equal(saves, 3); assert.equal(h.query('[data-answer-review-sync]'), null);
  assert.match(h.query('[data-answer-review-status]').textContent, /zapisana w postępie/);
});
