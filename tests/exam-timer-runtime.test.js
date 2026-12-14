'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { buildSync } = require('esbuild');
const { options } = require('../scripts/build-dashboard.cjs');
const bundle = buildSync({ ...options, write: false, logLevel: 'silent' }).outputFiles[0].text;
const tick = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));

function player(t, react) {
  const root = path.join(__dirname, '../public/members/module/exam');
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { url: 'https://course.test/members/module/exam/?exam=chemia', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  t.after(() => { w.NextMedUI?.releaseWithin(w.document.body); w.close(); });
  w.scrollTo = () => {}; w.confirm = () => true;
  w.ChemAssessmentText = { render(node, text) { node.textContent = text; } };
  const intervals = new Set(); let intervalId = 0;
  w.setInterval = () => { const id = ++intervalId; intervals.add(id); return id; };
  w.clearInterval = id => intervals.delete(id);
  if (react) w.eval(bundle);
  const requests = [];
  w.ChemExamClient = { mutate(action, input) { return new Promise((resolve, reject) => requests.push({ action, body: plain(input.body), resolve, reject })); } };
  const source = fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace("document.addEventListener('DOMContentLoaded', start);", '')
    .replace(/\}\)\(\);\s*$/, 'window.testPlayer = { state, elements, bind, initializeAttempt, renderAttempt, updateTimer, startTimer, timerExpired, confirmQuestion, recordAnswer, acceptServerAttempt, flushPendingAnswers, submitAttempt }; })();');
  w.eval(source); const api = w.testPlayer;
  const server = { attemptId: 'timed-attempt', revision: 1, status: 'active', answers: { q0: 'Tekst wcześniej przyjęty przez serwer' }, flags: [], confirmedQuestionIds: [], timedOutQuestionIds: [], currentIndex: 0, highestReachedIndex: 0, totalQuestions: 1,
    questions: [{ questionId: 'q0', type: 'open_answer', prompt: 'Wyjaśnij reakcję.' }],
    currentQuestionExpiresAt: new Date(Date.now() + 60000).toISOString(), currentQuestionStartedAt: new Date().toISOString(),
    exam: { metadata: { name: 'Egzamin' }, display: { mode: 'one' }, timing: { mode: 'question', display: 'countdown' }, security: {}, resultVisibility: { feedbackMode: 'immediate' }, navigation: { allowFreeNavigation: true, allowBack: true, allowSkip: true, allowFlagging: true } } };
  api.state.reference = { repositoryId: 'default', examId: 'chemia' }; api.state.definition = { metadata: {}, attempts: { mode: 'one' } };
  api.bind(); api.initializeAttempt(plain(server), false); api.renderAttempt();
  return { w, ...api, server, requests, intervals };
}

for (const react of [false, true]) test(`last question timeout locks ${react ? 'React' : 'native'} controls immediately and preserves the unsent draft`, async t => {
  const h = player(t, react), draft = 'Pełny lokalny argument 🧪\nJeszcze niewysłany.';
  const field = h.elements.questionList.querySelector('textarea');
  Object.getOwnPropertyDescriptor(h.w.HTMLTextAreaElement.prototype, 'value').set.call(field, draft);
  field.dispatchEvent(new h.w.Event('input', { bubbles: true })); await tick();
  assert.equal(h.state.attempt.answers.q0, draft);
  h.state.attempt.currentQuestionExpiresAt = new Date(Date.now() - 1000).toISOString();
  h.updateTimer();
  assert.equal(h.elements.questionList.querySelector('textarea').disabled, true);
  assert.equal(h.elements.questionList.querySelector('[data-confirm-question]').disabled, true);
  assert.equal(h.elements.questionList.querySelector('textarea').value, draft);
  assert.equal(h.state.timerId, 0); assert.equal(h.intervals.size, 0);
  const finished = h.timerExpired('question');
  h.recordAnswer('q0', 'Za późno'); await h.confirmQuestion('q0'); await tick();
  assert.equal(h.requests.length, 1, 'Only one timeout synchronization runs');
  assert.equal(h.requests[0].action, 'navigate'); assert.equal(h.requests[0].body.targetIndex, 0);
  assert.equal(h.requests[0].body.answers, undefined, 'The late draft must not block timeout synchronization');
  assert.equal(h.state.attempt.answers.q0, draft);
  assert.equal(JSON.parse(h.w.sessionStorage.getItem('chemdisk.exam.pending.timed-attempt')).answers.q0, draft);
  h.server.revision++; h.server.timedOutQuestionIds = ['q0'];
  h.requests[0].resolve({ attempt: plain(h.server) }); await finished; await tick();
  assert.equal(h.state.attempt.status, 'active', 'Timeout of the final question does not submit the exam');
  assert.equal(h.server.answers.q0, 'Tekst wcześniej przyjęty przez serwer');
  assert.equal(h.state.attempt.answers.q0, draft);
  assert.equal(h.elements.questionList.querySelector('textarea').disabled, true);
  h.startTimer(); assert.equal(h.intervals.size, 0, 'An already expired question cannot restart its interval');
  await h.flushPendingAnswers(true); assert.equal(h.requests.length, 1);
  assert.match(h.elements.saveState.textContent, /kopia odpowiedzi/);
  const submitting = h.submitAttempt(); await tick();
  assert.equal(h.requests[1].action, 'submit'); assert.equal(h.requests[1].body.answers, undefined);
  const result = { passed: false, gradingStatus: 'graded', questions: [] };
  h.requests[1].resolve({ attempt: { ...plain(h.server), status: 'submitted', result }, result }); await submitting;
  assert.equal(h.state.unsyncedFinishedAnswers.answers.q0, draft);
  assert.equal(JSON.parse(h.w.sessionStorage.getItem('chemdisk.exam.pending.timed-attempt')).answers.q0, draft);
  assert.match(h.elements.resultMessage.textContent, /nie dotarła na serwer/);
});

test('a failed timeout synchronization and an older save acknowledgment cannot reopen the final answer', async t => {
  const h = player(t, true);
  h.recordAnswer('q0', 'Kopia offline');
  h.state.attempt.currentQuestionExpiresAt = new Date(Date.now() - 1000).toISOString();
  const timedOut = h.timerExpired('question'); await tick();
  h.requests[0].reject(new Error('Offline')); await timedOut;
  h.acceptServerAttempt(plain(h.server)); h.renderAttempt();
  assert.equal(h.elements.questionList.querySelector('textarea').disabled, true);
  assert.equal(h.elements.questionList.querySelector('[data-confirm-question]').disabled, true);
  assert.equal(h.state.attempt.answers.q0, 'Kopia offline');
  assert.equal(h.state.attempt.status, 'active'); assert.equal(h.requests.length, 1);
  assert.equal(h.intervals.size, 0);
});

test('a late local draft requires explicit confirmation before submitting a required unanswered question', async t => {
  const h = player(t, false); h.server.answers = {}; h.state.attempt.answers = {};
  h.state.attempt.exam.navigation.requireAnswerBeforeNext = true;
  h.recordAnswer('q0', 'Niewysłana odpowiedź');
  h.state.attempt.currentQuestionExpiresAt = new Date(Date.now() - 1000).toISOString();
  const timeout = h.timerExpired('question'); await tick();
  h.server.timedOutQuestionIds = ['q0']; h.server.revision++;
  h.requests[0].resolve({ attempt: plain(h.server) }); await timeout;
  let confirms = 0;
  h.w.confirm = () => { confirms++; return false; };
  await h.submitAttempt();
  assert.equal(confirms, 1); assert.equal(h.requests.length, 1, 'Cancelling does not submit the trial');
  h.w.confirm = () => true;
  const submitted = h.submitAttempt(); await tick();
  assert.equal(h.requests[1].action, 'submit'); assert.equal(h.requests[1].body.force, true);
  assert.equal(h.requests[1].body.answers, undefined);
  const result = { passed: false, gradingStatus: 'graded', questions: [] };
  h.requests[1].resolve({ attempt: { ...plain(h.server), status: 'submitted', result }, result }); await submitted;
  assert.equal(h.state.unsyncedFinishedAnswers.answers.q0, 'Niewysłana odpowiedź');
});
