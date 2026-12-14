'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const clientSource = fs.readFileSync(path.join(__dirname, '../public/members/module/exam/exam-client.js'), 'utf8');
const playerSource = fs.readFileSync(path.join(__dirname, '../public/members/module/exam/script.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const input = { repositoryId: 'default', examId: 'security-test', attemptId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
function browser(t, options = {}) {
  const errors = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(options.player ? fs.readFileSync(path.join(__dirname, '../public/members/module/exam/index.html'), 'utf8') : '<main></main>', {
    url: 'https://course.example/members/module/exam/?exam=security-test', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console
  });
  const w = dom.window, storage = options.storage || new Map(), requests = [], received = new Map(); let owner = options.owner || 'student-one', tokens = 0;
  Object.defineProperty(w, 'localStorage', { value: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } });
  w.ChemAuth = { getUser: () => owner ? { id: owner } : null, getAccessToken: async () => { tokens++; return options.token ? options.token() : 'fixture-token'; } };
  w.fetch = async (url, request) => {
    const body = JSON.parse(request.body || '{}'); requests.push({ ...request, body });
    if (options.fetch) return options.fetch(body, request, received);
    for (const event of body.events || []) received.set(event.eventId, event);
    return { ok: true, status: 200, json: async () => ({ eventIds: (body.events || []).map(event => event.eventId), logged: true }) };
  };
  if (options.prepare) options.prepare(w);
  w.eval(clientSource);
  t.after(() => { owner = ''; w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed')); w.close(); assert.deepEqual(errors, []); });
  return { w, storage, requests, received, api: w.ChemExamClient, tokens: () => tokens, changeOwner(id) { owner = id; w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed')); } };
}

test('pagehide delivery starts synchronously with a cached token and never refreshes authentication while leaving', async t => {
  const h = browser(t), queue = h.api.createSecurityQueue(input);
  queue.append('leave'); const first = queue.flush({ keepalive: true });
  assert.equal(h.tokens(), 0); assert.equal(h.requests.length, 0); assert.equal(await first, false); assert.equal(queue.pending, 1);
  assert.equal(h.storage.size, 1, 'The event is persisted before any asynchronous authentication');
  await h.api.bootstrap(input); const requests = h.requests.length;
  const delivered = queue.flush({ keepalive: true });
  assert.equal(h.requests.length, requests + 1, 'fetch must already have started before pagehide returns');
  assert.equal(h.tokens(), 1); assert.equal(h.requests.at(-1).keepalive, true);
  await delivered; assert.equal(queue.pending, 0); assert.equal(h.storage.size, 0);
});

test('a lost response retries stable event IDs and an expanded batch cannot accidentally acknowledge a newer event', async t => {
  let lose = true;
  const h = browser(t, { fetch: async (body, request, received) => {
    for (const event of body.events || []) received.set(event.eventId, event);
    if (lose) { lose = false; throw Error('response lost'); }
    return { ok: true, status: 200, json: async () => ({ eventIds: body.events.map(event => event.eventId), logged: true }) };
  } });
  const queue = h.api.createSecurityQueue(input), firstId = queue.append('visibility_hidden');
  assert.equal(await queue.flush(), false); assert.equal(queue.pending, 1);
  const secondId = queue.append('visibility_visible'); await queue.flush();
  assert.equal(queue.pending, 0); assert.equal(h.received.size, 2);
  assert.deepEqual([...h.received.keys()], [firstId, secondId]);
  assert.notEqual(h.requests[0].body.operationId, h.requests[1].body.operationId);
  assert.equal(h.requests[1].body.events[0].eventId, firstId);
});

test('queued security events survive reload and stay isolated by account and attempt', async t => {
  const storage = new Map(), first = browser(t, { storage, fetch: async () => { throw Error('offline'); } });
  const queue = first.api.createSecurityQueue(input), id = queue.append('window_blur', { informational: true });
  await queue.flush(); queue.stop();
  const second = browser(t, { storage }), restored = second.api.createSecurityQueue(input);
  assert.equal(restored.pending, 1);
  assert.equal(second.api.createSecurityQueue({ ...input, attemptId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }).pending, 0);
  const foreign = browser(t, { storage, owner: 'student-two' });
  assert.equal(foreign.api.createSecurityQueue(input).pending, 0);
  await restored.flush(); assert.equal(second.received.get(id).eventType, 'window_blur'); assert.equal(restored.pending, 0);
  const privateQueue = second.api.createSecurityQueue(input); privateQueue.append('copy'); second.changeOwner('student-two');
  const count = second.requests.length; await privateQueue.flush(); assert.equal(second.requests.length, count);
});

test('normal delivery drains bounded ordered batches and overlapping keepalive delivery remains idempotent', async t => {
  const gate = deferred(); let hold = true;
  const h = browser(t, { fetch: async (body, request, received) => {
    if (body.action !== 'event') return { ok: true, status: 200, json: async () => ({}) };
    for (const event of body.events) received.set(event.eventId, event);
    if (!request.keepalive && hold) { hold = false; await gate.promise; }
    return { ok: true, status: 200, json: async () => ({ eventIds: body.events.map(event => event.eventId) }) };
  } });
  await h.api.bootstrap(input);
  const queue = h.api.createSecurityQueue(input), ids = [];
  for (let i = 0; i < 45; i++) ids.push(queue.append(i % 2 ? 'visibility_visible' : 'visibility_hidden', { sequence: i }));
  const pending = queue.flush(); await tick(); await queue.flush({ keepalive: true }); gate.resolve(); await pending;
  assert.equal(queue.pending, 0); assert.equal(h.received.size, 45);
  const normal = h.requests.filter(request => request.body.action === 'event' && !request.keepalive);
  assert.deepEqual(normal.flatMap(request => request.body.events.map(event => event.eventId)), ids);
  assert.ok(normal.every(request => request.body.events.length <= 20));
});

test('large pending answers cannot prevent the small keepalive leave log from being sent', async t => {
  let delivery;
  const h = browser(t); await h.api.bootstrap(input);
  const captured = { answers: { q1: 'Ł'.repeat(100_000) }, versions: { q1: 1 }, count: 1, revision: 4 };
  const queue = h.api.createSecurityQueue(input, { captureAnswers: () => captured, onResponse: (payload, metadata) => { delivery = metadata; } });
  queue.append('leave', { pendingAnswers: 1 }); await queue.flush({ keepalive: true });
  const request = h.requests.at(-1);
  assert.equal(request.body.events[0].eventType, 'leave'); assert.equal(request.body.answers, undefined); assert.equal(request.body.revision, undefined);
  assert.equal(delivery.answersSent, false); assert.equal(delivery.captured.answers.q1.length, 100_000);
  assert.equal(queue.pending, 0); assert.ok(JSON.stringify(request.body).length < 4000);
});

test('ordinary replay sends the leave log without a large Unicode answer buffer and preserves the recovery capture', async t => {
  let delivery;
  const h = browser(t, { fetch: async body => {
    assert.ok(Buffer.byteLength(JSON.stringify(body), 'utf8') <= 200 * 1024, 'Normal audit replay stays below the answer-batch budget');
    return { ok: true, status: 200, json: async () => ({ eventIds: body.events.map(event => event.eventId), logged: true }) };
  } });
  const answers = Object.fromEntries(Array.from({ length: 70 }, (_, index) => [`q${index}`, 'Ż'.repeat(7950) + `\nKOŃCOWY ARGUMENT ${index}: 🧪`]));
  const captured = { answers, versions: Object.fromEntries(Object.keys(answers).map(id => [id, 1])), count: 70, revision: 4 };
  const queue = h.api.createSecurityQueue(input, { captureAnswers: () => captured, onResponse: (payload, metadata) => { delivery = metadata; } });
  const eventId = queue.append('leave', { pendingAnswers: captured.count });
  assert.equal(await queue.flush(), true);
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].keepalive, false);
  assert.equal(h.requests[0].body.events[0].eventId, eventId); assert.equal(h.requests[0].body.answers, undefined);
  assert.equal(h.requests[0].body.revision, undefined);
  assert.equal(queue.pending, 0); assert.equal(delivery.answersSent, false);
  assert.equal(delivery.captured, captured); assert.equal(delivery.captured.answers.q69, answers.q69);
  assert.equal(Object.keys(captured.answers).length, 70, 'Removing the request field never clears the local capture');
});

test('security answer delivery carries the revision of the captured answers and retains the capture on a conflict', async t => {
  let delivery;
  const h = browser(t, { fetch: async body => ({ ok: true, status: 200, json: async () => ({
    eventIds: body.events.map(event => event.eventId), logged: true, answerError: 'ATTEMPT_VERSION_CONFLICT'
  }) }) });
  const captured = { answers: { q1: 'Cała odpowiedź\nKońcowy argument 🧪' }, versions: { q1: 2 }, count: 1, revision: 7 };
  const queue = h.api.createSecurityQueue(input, { captureAnswers: () => captured, onResponse: (payload, metadata) => { delivery = { payload, ...metadata }; } });
  queue.append('leave'); assert.equal(await queue.flush(), true);
  assert.equal(h.requests[0].body.revision, 7); assert.equal(h.requests[0].body.answers.q1, captured.answers.q1);
  assert.equal(queue.pending, 0, 'Answer conflicts never block acknowledgment of the audit event');
  assert.equal(delivery.payload.answerError, 'ATTEMPT_VERSION_CONFLICT'); assert.equal(delivery.answersSent, true);
  assert.equal(delivery.captured, captured); assert.equal(captured.versions.q1, 2);
});

test('the player keeps a recoverable local answer after a stale leave closes the trial', async t => {
  const savedAnswer = 'Nowsza odpowiedź zapisana na serwerze v2';
  const attempt = { ...input, status: 'active', revision: 1, answers: {}, confirmedQuestionIds: [],
    questions: [{ questionId: 'q1', type: 'short_text', prompt: 'Pytanie' }], currentIndex: 0, highestReachedIndex: 0, totalQuestions: 1,
    exam: { security: { leavePolicy: 'end_attempt' }, timing: { mode: 'none' }, navigation: { allowFreeNavigation: true }, display: { mode: 'one' } } };
  const h = browser(t, { player: true, fetch: async body => ({ ok: true, status: 200, json: async () => ({
    eventIds: (body.events || []).map(event => event.eventId), answerError: 'ATTEMPT_VERSION_CONFLICT',
    attempt: { ...attempt, revision: 3, status: 'submitted', answers: { q1: savedAnswer }, result: { passed: false, gradingStatus: 'graded', questions: [] } }
  }) }) });
  h.w.eval(playerSource.replace("document.addEventListener('DOMContentLoaded', start);", 'window.securityTest = { state, initializeAttempt, recordAnswer };'));
  const api = h.w.securityTest; api.state.usesReactQuestions = true;
  api.state.reference = { repositoryId: input.repositoryId, examId: input.examId }; api.state.definition = { metadata: {} };
  api.initializeAttempt(attempt, false);
  const localAnswer = 'Lokalna odpowiedź v1\nKońcowy argument 🧪'; api.recordAnswer('q1', localAnswer);
  api.state.securityQueue.append('leave'); await api.state.securityQueue.flush();
  const request = h.requests.find(request => request.body.action === 'event');
  assert.equal(request.body.revision, 1); assert.equal(request.body.answers.q1, localAnswer);
  assert.equal(api.state.attempt.status, 'submitted'); assert.equal(api.state.attempt.answers.q1, savedAnswer);
  assert.equal(api.state.unsyncedFinishedAnswers.answers.q1, localAnswer);
  assert.equal(JSON.parse(h.w.sessionStorage.getItem(`chemdisk.exam.pending.${input.attemptId}`)).answers.q1, localAnswer);
  assert.match(h.w.document.getElementById('exam-result-message').textContent, /Pobierz kopię/);
});

test('exam client deadline covers a stalled token and prevents its eventual late write', async t => {
  const token = deferred(); let deadline;
  const h = browser(t, { token: () => token.promise, prepare(w) { const set = w.setTimeout.bind(w); w.setTimeout = (fn, delay) => delay === 12_000 ? (deadline = fn, 12345) : set(fn, delay); } });
  const pending = h.api.mutate('event', { ...input, body: { attemptId: input.attemptId, eventType: 'copy' } });
  const rejected = assert.rejects(pending, { code: 'EXAM_TIMEOUT' }); await tick(); deadline(); await rejected;
  token.resolve('late-token'); await tick(); assert.equal(h.requests.length, 0);
});

test('player observes visibility, window focus, fullscreen and reconnect transitions without treating cancelled navigation as a leave', async t => {
  const h = browser(t, { player: true }); await h.api.bootstrap(input);
  h.w.eval(playerSource.replace("document.addEventListener('DOMContentLoaded', start);", 'window.securityTest = { state, bind, initializeAttempt };'));
  const api = h.w.securityTest;
  api.state.usesReactQuestions = true;
  api.state.reference = { repositoryId: 'default', examId: input.examId };
  api.initializeAttempt({ attemptId: input.attemptId, status: 'active', revision: 1, answers: {}, confirmedQuestionIds: [], questions: [{ questionId: 'q1', type: 'short_text', prompt: 'Pytanie' }], currentIndex: 0, highestReachedIndex: 0, totalQuestions: 1,
    exam: { security: { leavePolicy: 'warn' }, timing: { mode: 'none' } } }, false);
  api.bind();
  let visibility = 'visible', fullscreen = null, online = true;
  Object.defineProperty(h.w.document, 'visibilityState', { get: () => visibility });
  Object.defineProperty(h.w.document, 'fullscreenElement', { get: () => fullscreen });
  Object.defineProperty(h.w.navigator, 'onLine', { get: () => online });
  visibility = 'hidden'; h.w.document.dispatchEvent(new h.w.Event('visibilitychange')); h.w.document.dispatchEvent(new h.w.Event('visibilitychange'));
  visibility = 'visible'; h.w.document.dispatchEvent(new h.w.Event('visibilitychange'));
  h.w.dispatchEvent(new h.w.Event('blur')); h.w.dispatchEvent(new h.w.Event('blur')); h.w.dispatchEvent(new h.w.Event('focus'));
  fullscreen = h.w.document.body; h.w.document.dispatchEvent(new h.w.Event('fullscreenchange'));
  fullscreen = null; h.w.document.dispatchEvent(new h.w.Event('fullscreenchange'));
  online = false; h.w.dispatchEvent(new h.w.Event('offline')); online = true; h.w.dispatchEvent(new h.w.Event('online'));
  h.w.dispatchEvent(new h.w.Event('beforeunload', { cancelable: true })); await tick(); await api.state.securityQueue.flush();
  const types = [...h.received.values()].map(event => event.eventType);
  for (const type of ['visibility_hidden', 'visibility_visible', 'window_blur', 'window_focus', 'fullscreen_enter', 'fullscreen_exit', 'connection_offline', 'connection_online']) assert.equal(types.filter(value => value === type).length, 1, type);
  assert.equal(types.includes('leave'), false, 'Cancelling the browser exit prompt is not a departure');
  const tokensBeforeLeaving = h.tokens();
  h.w.dispatchEvent(new h.w.PageTransitionEvent('pagehide')); await tick();
  assert.equal([...h.received.values()].filter(event => event.eventType === 'leave').length, 1);
  assert.equal(h.tokens(), tokensBeforeLeaving, 'pagehide sends reuse authorization instead of refreshing it');
});

test('finished-attempt audit queues replay from history without resuming a trial or sending local answers', async t => {
  const h = browser(t, { player: true });
  const finished = h.api.createSecurityQueue(input); const leave = finished.append('leave'); finished.stop();
  const activeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const active = h.api.createSecurityQueue({ ...input, attemptId: activeId }); active.append('leave'); active.stop();
  h.w.eval(playerSource.replace("document.addEventListener('DOMContentLoaded', start);", 'window.securityTest = { state, replayFinishedSecurityEvents };'));
  const api = h.w.securityTest; api.state.reference = { repositoryId: 'default', examId: input.examId };
  api.state.attempts = [{ attemptId: input.attemptId, status: 'submitted' }, { attemptId: activeId, status: 'active' }];
  api.replayFinishedSecurityEvents(); await tick();
  assert.equal(h.received.get(leave).eventType, 'leave'); assert.equal(api.state.attempt, null);
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].body.attemptId, input.attemptId);
  assert.equal(h.requests[0].body.answers, undefined);
  assert.equal(h.api.createSecurityQueue({ ...input, attemptId: activeId }).pending, 1, 'An active end_attempt queue waits until its local answers are restored');
});

const endpoint = require('../netlify/functions/exam'), examStorage = require('../netlify/exam-storage');
const repository = require('../netlify/content-repository'), model = require('../public/members/module/studio/exam-model');
class MemoryStore {
  entries = new Map(); revision = 0;
  async getWithMetadata(key) { const value = this.entries.get(key); return value ? { data: value.data, etag: value.etag, metadata: {} } : null; }
  async set(key, data, options = {}) { const old = this.entries.get(key); if ((options.onlyIfNew && old) || (options.onlyIfMatch && old?.etag !== options.onlyIfMatch)) return { modified: false }; this.entries.set(key, { data, etag: String(++this.revision) }); return { modified: true }; }
  async list({ prefix }) { return { blobs: [...this.entries.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }; }
}
async function server(t, policy = 'log') {
  const store = new MemoryStore(), progress = new MemoryStore();
  const definition = model.createExam({ examId: input.examId, status: 'published', metadata: { name: 'Egzamin' }, security: { leavePolicy: policy }, questions: [{ questionId: 'q1', prompt: 'Podaj odpowiedź', type: 'short_text', acceptedAnswers: ['woda'] }] });
  let user = { id: 'student-one', email: 'student@example.com', app_metadata: { roles: ['active'] } };
  t.mock.method(repository, 'readAsset', async () => ({ content: JSON.stringify(definition), sha: 'a'.repeat(40) }));
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify(user)));
  endpoint._test.setStoreFactory(() => store); endpoint._test.setProgressStoreFactory(() => progress);
  t.after(() => { endpoint._test.setStoreFactory(null); endpoint._test.setProgressStoreFactory(null); });
  const call = async (body, query) => {
    const response = await endpoint.handler({ httpMethod: body ? 'POST' : 'GET', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.example', host: 'course.example' },
      ...(body ? { body: JSON.stringify({ repositoryId: 'default', examId: input.examId, ...body }) } : { queryStringParameters: { repo: 'default', exam: input.examId, ...query } }) },
      { clientContext: { user, identity: { url: 'https://course.example/.netlify/identity' } } });
    return { status: response.statusCode, ...JSON.parse(response.body) };
  };
  const started = await call({ action: 'start' }); assert.equal(started.status, 201, JSON.stringify(started));
  return { call, definition, attempt: started.attempt, stored: () => examStorage.readAttempt(store, 'default', input.examId, 'student-one', started.attempt.attemptId), changeUser: id => { user = { ...user, id }; } };
}
const observed = (eventId, eventType, extra = {}) => ({ eventId, eventType, occurredAt: '2026-12-07T10:00:00.000Z', details: { index: 0, questionId: 'q1', ...extra } });

test('server security batches ignore answer revisions, preserve observed time and deduplicate overlapping retries', async t => {
  const s = await server(t), attemptId = s.attempt.attemptId;
  const a = observed('observed-event-0001', 'visibility_hidden'), b = observed('observed-event-0002', 'visibility_visible');
  const first = await s.call({ action: 'event', attemptId, revision: -50, operationId: 'security-batch-0001', events: [a] });
  assert.equal(first.status, 200); assert.equal(first.attempt.revision, s.attempt.revision);
  const retry = await s.call({ action: 'event', attemptId, operationId: 'security-batch-0002', events: [a, b] });
  assert.deepEqual(retry.eventIds, [a.eventId, b.eventId]);
  const stored = (await s.stored()).value, events = stored.events.filter(event => event.eventId);
  assert.equal(events.length, 2); assert.equal(events[0].occurredAt, a.occurredAt); assert.notEqual(events[0].timestamp, a.occurredAt);
  const saved = await s.call({ action: 'autosave-batch', attemptId, revision: s.attempt.revision, operationId: 'save-after-log-0001', answers: { q1: 'woda' } });
  assert.equal(saved.status, 200); assert.equal(saved.attempt.answers.q1, 'woda');
  s.changeUser('student-two'); assert.equal((await s.call({ action: 'event', attemptId, events: [a] })).status, 404);
});

test('blur and fullscreen never end an attempt; real leave is logged before end_attempt finishes and is safe to retry', async t => {
  const s = await server(t, 'end_attempt'), attemptId = s.attempt.attemptId;
  const info = await s.call({ action: 'event', attemptId, events: [observed('observed-blur-0001', 'window_blur'), observed('observed-full-0001', 'fullscreen_exit')] });
  assert.equal(info.attempt.status, 'active');
  const leave = observed('observed-leave-0001', 'leave');
  const ended = await s.call({ action: 'event', attemptId, revision: info.attempt.revision, operationId: 'leave-operation-0001', events: [leave], answers: { q1: 'woda' } });
  assert.equal(ended.status, 200); assert.equal(ended.attempt.status, 'submitted'); assert.equal(ended.answerError, undefined);
  const before = (await s.stored()).value;
  assert.ok(before.events.some(event => event.type === 'leave')); assert.equal(before.answers.q1, 'woda');
  const retry = await s.call({ action: 'event', attemptId, operationId: 'leave-operation-0001', events: [leave] });
  assert.equal(retry.status, 200); assert.deepEqual(retry.eventIds, [leave.eventId]);
  const after = (await s.stored()).value;
  assert.equal(after.events.filter(event => event.type === 'leave').length, 1); assert.deepEqual(after.result, before.result);
  const late = await s.call({ action: 'event', attemptId, events: [observed('observed-late-0001', 'window_focus')] });
  assert.equal(late.status, 200); assert.equal(late.attempt.status, 'submitted');
});

test('a delayed leave with older answers logs and ends the trial without replacing a newer saved response', async t => {
  const s = await server(t, 'end_attempt'), attemptId = s.attempt.attemptId;
  const saved = await s.call({ action: 'autosave-batch', attemptId, revision: s.attempt.revision, operationId: 'save-new-answer-v2', answers: { q1: 'Nowa pełna odpowiedź v2\nKońcowy argument 🧪' } });
  assert.equal(saved.status, 200);
  const leave = observed('observed-stale-leave', 'leave');
  const delayed = await s.call({ action: 'event', attemptId, revision: s.attempt.revision, operationId: 'delayed-leave-v1', events: [leave], answers: { q1: 'Stara odpowiedź v1' } });
  assert.equal(delayed.status, 200); assert.equal(delayed.logged, true); assert.deepEqual(delayed.eventIds, [leave.eventId]);
  assert.equal(delayed.answerError, 'ATTEMPT_VERSION_CONFLICT'); assert.equal(delayed.attempt.status, 'submitted');
  const stored = (await s.stored()).value;
  assert.equal(stored.answers.q1, saved.attempt.answers.q1); assert.equal(delayed.attempt.answers.q1, saved.attempt.answers.q1);
  assert.equal(stored.events.filter(event => event.eventId === leave.eventId).length, 1);
});

test('legacy leave events without an answer revision still log and end the trial while retaining saved answers', async t => {
  const s = await server(t, 'end_attempt'), attemptId = s.attempt.attemptId;
  const leave = observed('observed-legacy-leave', 'leave');
  const ended = await s.call({ action: 'event', attemptId, events: [leave], answers: { q1: 'Niezweryfikowana odpowiedź' } });
  assert.equal(ended.status, 200); assert.equal(ended.answerError, 'ATTEMPT_VERSION_CONFLICT');
  assert.equal(ended.attempt.status, 'submitted'); assert.deepEqual(ended.eventIds, [leave.eventId]);
  assert.equal((await s.stored()).value.answers.q1, undefined);
});

test('late event delivery still works after the exam availability window closes, with audience restrictions retained', async t => {
  const s = await server(t), attemptId = s.attempt.attemptId;
  s.definition.availability = { mode: 'until', until: '2020-01-01T10:00:00.000Z', audienceMode: 'all', timeZone: 'Europe/Warsaw', userIds: [] };
  assert.equal((await s.call({ action: 'start' })).error, 'EXAM_CLOSED');
  const logged = await s.call({ action: 'event', attemptId, events: [observed('observed-offline-01', 'connection_offline')] });
  assert.equal(logged.status, 200, JSON.stringify(logged));
  s.definition.availability = { ...s.definition.availability, audienceMode: 'selected', userIds: ['somebody-else'] };
  assert.equal((await s.call({ action: 'event', attemptId, events: [observed('observed-private-01', 'window_focus')] })).error, 'USER_NOT_ALLOWED');
});

test('invalid answers cannot suppress a security event and malformed batches never enter the audit log', async t => {
  const s = await server(t), attemptId = s.attempt.attemptId;
  const logged = await s.call({ action: 'event', attemptId, revision: s.attempt.revision, events: [observed('observed-copy-0001', 'copy')], answers: { unknown: 'not a question' } });
  assert.equal(logged.status, 200); assert.equal(logged.answerError, 'QUESTION_NOT_FOUND'); assert.equal(logged.eventIds.length, 1);
  assert.ok((await s.stored()).value.events.some(event => event.eventId === 'observed-copy-0001'));
  assert.equal((await s.call({ action: 'event', attemptId, events: [observed('observed-invalid-01', 'invented_event')] })).status, 400);
  assert.equal((await s.call({ action: 'event', attemptId, events: Array.from({ length: 21 }, (_, i) => observed(`observed-too-many-${i}`, 'copy')) })).status, 400);
});

test('an already open owned attempt can save and submit after its entry window closes without allowing a start or resume', async t => {
  const s = await server(t), attemptId = s.attempt.attemptId;
  s.definition.availability = { mode: 'until', until: '2020-01-01T10:00:00.000Z', audienceMode: 'all', timeZone: 'Europe/Warsaw', userIds: [] };
  assert.equal((await s.call({ action: 'start' })).error, 'EXAM_CLOSED');
  assert.equal((await s.call(null, { action: 'attempt', attemptId })).error, 'EXAM_CLOSED');
  const saved = await s.call({ action: 'autosave-batch', attemptId, revision: s.attempt.revision, operationId: 'save-after-close-01', answers: { q1: 'woda' } });
  assert.equal(saved.status, 200); assert.equal(saved.attempt.answers.q1, 'woda');
  const submitted = await s.call({ action: 'submit', attemptId, revision: saved.attempt.revision, operationId: 'submit-after-close-1' });
  assert.equal(submitted.status, 200); assert.equal(submitted.attempt.status, 'submitted');
  assert.equal((await s.call({ action: 'autosave-batch', attemptId, answers: { q1: 'zmieniona' } })).error, 'ATTEMPT_FINISHED');
  const result = await s.call(null, { action: 'result', attemptId }); assert.equal(result.status, 200);
  s.changeUser('student-two'); assert.equal((await s.call(null, { action: 'result', attemptId })).status, 404);
});
