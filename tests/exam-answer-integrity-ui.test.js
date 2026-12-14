'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const tick = () => new Promise(resolve => setImmediate(resolve));

function player(t, count = 1) {
  const root = path.join(__dirname, '../public/members/module/exam');
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { url: 'https://course.test/members/module/exam/?exam=chemia', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; t.after(() => { w.NextMedUI?.releaseWithin(w.document.body); w.close(); });
  w.scrollTo = () => {}; w.ChemAssessmentText = { render(node, text) { node.textContent = text; } };
  const requests = [], server = { attemptId: 'integrity-attempt', revision: 1, status: 'active', answers: {}, flags: [], confirmedQuestionIds: [], timedOutQuestionIds: [],
    currentIndex: 0, highestReachedIndex: count - 1, totalQuestions: count,
    questions: Array.from({ length: count }, (_, i) => ({ questionId: `q${i}`, type: 'open_answer', prompt: `Pytanie ${i}` })),
    exam: { metadata: { name: 'Egzamin' }, display: { mode: 'one' }, timing: { mode: 'none' }, security: { leavePolicy: 'allow_resume' },
      resultVisibility: { feedbackMode: 'after_submit' }, navigation: { allowFreeNavigation: true, allowBack: true, allowSkip: true, allowFlagging: true } } };
  w.ChemExamClient = { mutate: async (action, input) => {
    requests.push({ action, body: structuredClone(input.body) });
    assert.equal(input.body.revision, server.revision);
    assert.ok(Buffer.byteLength(JSON.stringify(input.body)) < 512 * 1024);
    Object.assign(server.answers, input.body.answers); server.revision++;
    if (action === 'navigate') server.currentIndex = input.body.targetIndex;
    return { attempt: structuredClone(server) };
  } };
  const source = fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace("document.addEventListener('DOMContentLoaded', start);", '')
    .replace(/\}\)\(\);\s*$/, 'window.testPlayer = { state, elements, initializeAttempt, recordAnswer, capturePendingAnswers, mutate, acceptServerAttempt, persistPendingAnswers, restorePendingAnswers, renderResult, updateTimer }; })();');
  w.eval(source); const api = w.testPlayer;
  api.state.reference = { repositoryId: 'default', examId: 'chemia' }; api.state.definition = { metadata: {}, attempts: { mode: 'one' } };
  api.initializeAttempt(structuredClone(server), false);
  return { w, ...api, server, requests };
}

test('large Unicode offline answer sets are saved in bounded sequential batches before navigation', async t => {
  const h = player(t, 70), answers = {};
  for (let i = 0; i < 70; i++) {
    answers[`q${i}`] = 'Ż'.repeat(7950) + `\n\nKOŃCOWY ARGUMENT ${i}: 🧪`;
    h.state.attempt.answers[`q${i}`] = answers[`q${i}`]; h.state.dirtyQuestions.add(`q${i}`); h.state.answerVersions.set(`q${i}`, 1);
  }
  const pending = h.capturePendingAnswers();
  const payload = await h.mutate('navigate', { targetIndex: 1, answers });
  h.acceptServerAttempt(payload.attempt, pending);
  assert.ok(h.requests.length > 3); assert.ok(h.requests.slice(0, -1).every(request => request.action === 'autosave-batch'));
  assert.equal(h.requests.at(-1).action, 'navigate'); assert.deepEqual(h.server.answers, answers);
  assert.equal(h.state.dirtyQuestions.size, 0); assert.equal(h.state.attempt.currentIndex, 1);
});

test('typing during a split save preserves the new full answer while acknowledging older batches', async t => {
  const h = player(t, 30), answers = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`q${i}`, 'Ż'.repeat(7900) + ` KONIEC ${i}`]));
  h.state.attempt.answers = structuredClone(answers);
  for (const id of Object.keys(answers)) { h.state.dirtyQuestions.add(id); h.state.answerVersions.set(id, 1); }
  const original = h.w.ChemExamClient.mutate; let first = true;
  const newer = 'Pełna nowsza odpowiedź\n' + 'ą'.repeat(7800) + ' NOWY OSTATNI ARGUMENT';
  h.w.ChemExamClient.mutate = async (...args) => { if (first) { first = false; h.recordAnswer('q0', newer); } return original(...args); };
  const pending = h.capturePendingAnswers(), result = await h.mutate('autosave-batch', { answers });
  h.acceptServerAttempt(result.attempt, pending);
  assert.equal(h.state.attempt.answers.q0, newer); assert.equal(h.state.dirtyQuestions.has('q0'), true);
  const rest = h.capturePendingAnswers(), saved = await h.mutate('autosave-batch', { answers: rest.answers }); h.acceptServerAttempt(saved.attempt, rest);
  assert.equal(h.server.answers.q0, newer); assert.equal(h.state.dirtyQuestions.size, 0);
});

test('a late offline restore does not overwrite new typing or move the student back', async t => {
  const h = player(t, 3); let complete;
  h.w.ChemExamOfflineStore.load = () => new Promise(resolve => { complete = resolve; });
  h.restorePendingAnswers();
  h.recordAnswer('q0', 'Nowa odpowiedź\nOstatni argument 🧪'); h.state.attempt.currentIndex = 1;
  complete({ examId: 'chemia', repositoryId: 'default', answers: { q0: 'Stara odpowiedź', q1: 'Poprzednia lokalna odpowiedź' }, dirtyQuestions: ['q0', 'q1'], currentIndex: 0, highestReachedIndex: 0 });
  await tick();
  assert.equal(h.state.attempt.answers.q0, 'Nowa odpowiedź\nOstatni argument 🧪');
  assert.equal(h.state.attempt.answers.q1, 'Poprzednia lokalna odpowiedź'); assert.equal(h.state.attempt.currentIndex, 1);
});

test('forced close retains unsynchronized answers and exposes a recovery copy without changing the result', async t => {
  const h = player(t); const answer = 'Pełna lokalna odpowiedź\n' + 'ź'.repeat(7800) + ' KOŃCOWY ARGUMENT';
  h.recordAnswer('q0', answer);
  const closed = { ...structuredClone(h.server), status: 'submitted', result: { passed: false, gradingStatus: 'graded', questions: [] } };
  h.acceptServerAttempt(closed); h.renderResult(closed.result);
  assert.equal(h.state.unsyncedFinishedAnswers.answers.q0, answer);
  assert.equal(JSON.parse(h.w.sessionStorage.getItem('chemdisk.exam.pending.integrity-attempt')).answers.q0, answer);
  assert.match(h.elements.resultMessage.textContent, /nie dotarła na serwer/);
  assert.match(h.elements.resultMessage.textContent, /Pobierz kopię/);
  assert.equal(h.state.attempt.answers.q0, undefined); assert.equal(h.state.attempt.result.passed, false);
});

test('a finished attempt recovers an IndexedDB-only unsent copy after reload', async t => {
  const h = player(t); const offline = { attemptId: h.server.attemptId, answers: { q0: 'Cała odpowiedź tylko w IndexedDB 🧪' }, dirtyQuestions: ['q0'] };
  h.w.ChemExamOfflineStore.load = async () => { h.w.ChemExamOfflineStore._memory.set(h.server.attemptId, offline); return offline; };
  const closed = { ...structuredClone(h.server), status: 'submitted', result: { passed: false, gradingStatus: 'graded', questions: [] } };
  h.initializeAttempt(closed, false); await tick();
  assert.equal(h.state.unsyncedFinishedAnswers.answers.q0, offline.answers.q0);
  assert.match(h.elements.resultMessage.textContent, /nie dotarła na serwer/);
});

test('an explicit no-limit question never displays NaN or triggers expiration', t => {
  const h = player(t); h.state.attempt.exam.timing = { mode: 'question', display: 'countdown' }; h.state.attempt.currentQuestionExpiresAt = null;
  h.updateTimer(); assert.equal(h.elements.timer.hidden, true); assert.doesNotMatch(h.elements.timer.textContent, /NaN/);
});

test('a late IndexedDB read cannot replace a newer saved record or resurrect a removed attempt', async t => {
  const h = player(t), store = h.w.ChemExamOfflineStore; let request;
  store.open = async () => ({ transaction: (name, mode) => ({ objectStore: () => mode === 'readonly'
    ? { get: () => (request = {}) }
    : { put() {}, delete() {} } }) });
  const reading = store.load('deferred'); await tick();
  store.save('deferred', { answers: { q0: 'Nowa pełna odpowiedź 🧪' }, dirtyQuestions: ['q0'] });
  request.result = { answers: { q0: 'Stara odpowiedź' } }; request.onsuccess();
  assert.equal((await reading).answers.q0, 'Nowa pełna odpowiedź 🧪');
  assert.equal(store._memory.get('deferred').answers.q0, 'Nowa pełna odpowiedź 🧪');
  const removed = store.load('to-remove'); await tick();
  store.remove('to-remove'); request.result = { answers: { q0: 'Usunięte dane' } }; request.onsuccess();
  assert.equal(await removed, null); assert.equal(store._memory.has('to-remove'), false);
});

test('React exam answer inputs expose consistent limits and preserve an entire 8000-character response', async t => {
  const h = player(t), { buildSync } = require('esbuild'), { options } = require('../scripts/build-dashboard.cjs');
  h.w.eval(buildSync({ ...options, write: false, logLevel: 'silent' }).outputFiles[0].text);
  const host = h.elements.questionList;
  h.w.NextMedUI.render('exam-questions', host, { indices: [0], attempt: h.state.attempt, getUrl: async () => '', typeLabel: () => 'Pytanie otwarte', onAnswer: h.recordAnswer, onConfirm() {} });
  const field = host.querySelector('textarea'); assert.equal(field.maxLength, 8000);
  const tail = '\n\nKOŃCOWY ARGUMENT: 🧪'; const full = 'Ż'.repeat(8000 - tail.length) + tail;
  Object.getOwnPropertyDescriptor(h.w.HTMLTextAreaElement.prototype, 'value').set.call(field, full);
  field.dispatchEvent(new h.w.Event('input', { bubbles: true })); await tick();
  assert.equal(h.state.attempt.answers.q0, full); assert.equal(field.value, full);
  assert.equal(host.querySelector('.exam-answer-count').textContent, '8000 / 8000 znaków');
  assert.equal(field.getAttribute('aria-describedby'), 'answer-count-q0');
});

test('continuing an answer does not repeatedly rebuild or repaint the whole question navigator', async t => {
  const h = player(t, 70);
  h.recordAnswer('q0', 'Pierwsza treść');
  assert.equal(h.elements.navigatorGrid.querySelectorAll('button').length, 70);
  let changes = 0;
  const observer = new h.w.MutationObserver(records => { changes += records.length; });
  observer.observe(h.elements.navigatorGrid, { attributes: true, childList: true, subtree: true }); t.after(() => observer.disconnect());
  h.recordAnswer('q0', 'Pierwsza treść i następny argument.'); await tick();
  assert.equal(changes, 0);
  h.recordAnswer('q0', ''); await tick(); assert.ok(changes > 0);
});

test('a late acknowledgment for another attempt cannot replace the current answer or clear its dirty version', t => {
  const h = player(t); h.recordAnswer('q0', 'Odpowiedź w poprzedniej próbie'); const pending = h.capturePendingAnswers();
  h.initializeAttempt({ ...structuredClone(h.server), attemptId: 'another-attempt' }, false);
  h.recordAnswer('q0', 'Pełna odpowiedź w nowej próbie 🧪');
  h.acceptServerAttempt({ ...structuredClone(h.server), answers: pending.answers }, pending);
  assert.equal(h.state.attempt.attemptId, 'another-attempt');
  assert.equal(h.state.attempt.answers.q0, 'Pełna odpowiedź w nowej próbie 🧪');
  assert.equal(h.state.dirtyQuestions.has('q0'), true);
});
