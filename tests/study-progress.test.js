'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const scheduler = require('../public/assets/js/study-scheduler');
const model = require('../public/members/module/studio/quiz-model');
const storage = require('../netlify/progress-storage');
const study = require('../netlify/study-progress');
const endpoint = require('../netlify/functions/progress');
const repository = require('../netlify/content-repository');
const now = Date.parse('2026-09-14T10:00:00Z');
const tick = () => new Promise((resolve) => setTimeout(resolve, 25));
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
function deck() { return model.createQuiz({ mode: 'deck', quizId: 'chemia', metadata: { title: 'Chemia', status: 'published', courseId: 'course' }, questions: [
  { questionId: 'f1', type: 'flashcard', front: { text: 'Woda' }, back: { text: '\\(\\ce{H2O}\\)' } },
  { questionId: 'q2', type: 'text', prompt: 'Tkanka?', acceptedAnswers: ['tkanka nabłonkowa'] }
] }); }
class MemoryStore {
  entries = new Map(); revision = 0; reads = []; writes = [];
  async getWithMetadata(key) { this.reads.push(key); const e = this.entries.get(key); return e ? { data: e.data, etag: e.etag, metadata: {} } : null; }
  async set(key, data, options = {}) { const previous = this.entries.get(key);
    if ((options.onlyIfNew && previous) || (options.onlyIfMatch && previous?.etag !== options.onlyIfMatch)) return { modified: false };
    this.writes.push(key); this.entries.set(key, { data, etag: String(++this.revision) }); return { modified: true };
  }
  async delete(key) { this.entries.delete(key); }
  async list({ prefix }) { return { blobs: [...this.entries.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) }; }
}
function environment(t) {
  const store = new MemoryStore(), value = deck(), user = { id: 'student-one', app_metadata: { roles: ['active'] } };
  t.mock.method(repository, 'readAsset', async () => ({ content: JSON.stringify(value), repositoryId: 'glowne' }));
  t.mock.method(global, 'fetch', async () => new Response(JSON.stringify(user)));
  endpoint._test.setStoreFactory(() => store); t.after(() => endpoint._test.setStoreFactory(null));
  const ctx = { clientContext: { user, identity: { url: 'https://course.example/.netlify/identity' } } };
  const call = async (method, body, query = { view: 'study', repo: 'glowne', deck: 'chemia' }) => {
    const result = await endpoint.handler({ httpMethod: method, headers: { authorization: 'Bearer fixture', 'content-type': 'application/json', origin: 'https://course.example', host: 'course.example' }, queryStringParameters: query, ...(body ? { body: JSON.stringify(body) } : {}) }, ctx);
    return { status: result.statusCode, ...JSON.parse(result.body) };
  };
  return { store, value, user, call };
}

test('NextMed scheduler has ordered intervals, deterministic dueAt, retained answers and bounded growth', () => {
  const initial = [1,2,3,4].map((grade) => scheduler.review(null, grade, now));
  assert.equal(Date.parse(initial[0].dueAt) - now, 60000);
  assert.deepEqual(initial.map((s) => s.interval), [1/1440, 1/6, 1, 3]);
  assert.equal(initial[0].lastGrade, 1); assert.equal(initial[0].incorrect, 1);
  let value = initial[2];
  for (let i = 0; i < 50; i++) value = scheduler.review(value, 4, now + i * scheduler.DAY, 'Odpowiedź');
  assert.equal(value.interval, 365); assert.equal(value.ease, 1.6); assert.equal(value.attempts, 51); assert.equal(value.lastAnswer, 'Odpowiedź');
  const reset = scheduler.review(value, 1, now); assert.equal(reset.interval, 1/1440); assert.ok(reset.ease < value.ease);
  assert.throws(() => scheduler.review(null, 0, now), /INVALID_REVIEW/);
});
test('custom intervals keep rating order and change only future reviews, with matching predictions and bounded growth', () => {
  const schedule = { againMinutes: 5, hardMinutes: 120, goodDays: 2, easyDays: 5, intervalMultiplier: 1.5, maxIntervalDays: 730 };
  const first = [1, 2, 3, 4].map(grade => scheduler.review(null, grade, now, null, null, { schedule }));
  assert.deepEqual(first.map(record => record.interval), [5 / 1440, 1 / 12, 2, 5]);
  const previous = scheduler.review(null, 3, now), unchanged = JSON.stringify(previous);
  const predictions = scheduler.predictIntervals(previous, now, { schedule });
  for (const grade of [1, 2, 3, 4]) assert.equal(predictions[grade].dueAt, scheduler.review(previous, grade, now, null, null, { schedule }).dueAt);
  assert.equal(JSON.stringify(previous), unchanged, 'Changing settings never rewrites an existing due date');
  let latest = first[3];
  for (let i = 0; i < 50; i++) latest = scheduler.review(latest, 4, now, null, null, { schedule });
  assert.equal(latest.interval, 730);
  const normalized = scheduler.normalizeSettings({ againMinutes: 500, hardMinutes: -3, goodDays: 50, easyDays: 1, intervalMultiplier: Infinity, maxIntervalDays: 1 });
  assert.equal(scheduler.validSettings(normalized), true);
  assert.deepEqual(scheduler.review(previous, 3, now), scheduler.review(previous, 3, now, null, null, { schedule: scheduler.DEFAULT_SETTINGS }));
});
test('study server uses the saved author schedule, retains prior due dates and rejects learner configuration overrides', async t => {
  const { call, value } = environment(t), first = await call('GET');
  assert.deepEqual(first.studySchedule, scheduler.DEFAULT_SETTINGS);
  const body = { generation: first.generation, reviews: [{ eventId: 'scheduled-review-0001', cardId: 'f1', grade: 3 }] };
  const saved = await call('POST', body); assert.equal(saved.records.f1.interval, 1);
  value.settings.studySchedule = { againMinutes: 5, hardMinutes: 120, goodDays: 2, easyDays: 5, intervalMultiplier: 1.5, maxIntervalDays: 730 };
  const refreshed = await call('GET');
  assert.equal(refreshed.generation, first.generation); assert.equal(refreshed.records.f1.dueAt, saved.records.f1.dueAt);
  assert.deepEqual(refreshed.studySchedule, value.settings.studySchedule);
  assert.equal((await call('POST', { ...body, studySchedule: scheduler.DEFAULT_SETTINGS })).status, 400);
  const next = await call('POST', { ...body, reviews: [{ eventId: 'scheduled-review-0002', cardId: 'f1', grade: 1 }] });
  assert.equal(next.records.f1.interval, 5 / 1440); assert.equal(next.records.f1.attempts, 2);
  assert.deepEqual(next.studySchedule, value.settings.studySchedule);
});
test('review modes select due, new, wrong and hard without mixing per-mask card IDs', () => {
  const all = scheduler.cards(deck().questions), records = { f1: scheduler.review(null, 2, now) };
  assert.deepEqual(scheduler.select(all, records, 'new', now).map((q) => q.studyKey), ['q2']);
  assert.equal(scheduler.select(all, records, 'hard', now).length, 1);
  assert.equal(scheduler.select(all, records, 'due', now).length, 0);
  assert.equal(scheduler.select(all, records, 'due', now + 4 * 3600000).length, 1);
  records.q2 = scheduler.review(null, 1, now, 'tkanki', false);
  assert.equal(scheduler.stats(all, records, now + 60000).due, 1);
  assert.equal(scheduler.select(all, records, 'failed', now).length, 1);
  const q = model.createQuestion({ type: 'image_occlusion', occlusion: { mode: 'random', masks: [{ maskId: 'a', x: .1, y: .1, width: .1, height: .1 }, { maskId: 'b', x: .3, y: .3, width: .1, height: .1 }] } });
  assert.equal(scheduler.cards([q]).length, 2); assert.equal(scheduler.select(scheduler.cards([q]), {}, 'all').length, 1);
});
test('progress endpoint saves per-account reviews, grades objective answers on server and deduplicates retries', async (t) => {
  const { call, store } = environment(t);
  const first = await call('GET'); assert.equal(first.status, 200); assert.equal(first.summary.new, 2);
  const body = { generation: first.generation, reviews: [{ eventId: 'test-review-event-0001', cardId: 'f1', grade: 3 }, { eventId: 'test-review-event-0002', cardId: 'q2', grade: 4, answer: 'błędna' }] };
  store.reads = [];
  const saved = await call('POST', body); assert.equal(saved.status, 200, JSON.stringify(saved));
  assert.equal(saved.records.f1.interval, 1); assert.equal(saved.records.q2.lastGrade, 1); assert.equal(saved.records.q2.lastAnswer, 'błędna');
  assert.ok(store.reads.filter((k) => k.startsWith('study/')).length <= 2, 'A batch reads only touched shards, not all cards/history');
  const again = await call('POST', body); assert.equal(again.records.f1.attempts, 1); assert.equal(again.records.q2.incorrect, 1);
  const current = await call('GET'); assert.equal(current.summary.attempts, 2); assert.equal(current.summary.new, 0);
  const summary = await call('GET', null, { view: 'study-summary' }); assert.equal(summary.decks.length, 1); assert.equal(summary.decks[0].incorrect, 1);
  const user = await storage.readUser(store, 'student-one'); assert.equal(user.document.records['quiz:glowne:chemia'].details.studyAttempts, 2);
  assert.equal(user.document.records['quiz:glowne:chemia'].progressPercent, 100);
  assert.ok([...store.entries.values()].every((e) => Buffer.byteLength(e.data) < 1024 * 1024));
});
test('study follows authentication, ownership, activation, tracking and course reset', async (t) => {
  const { call, store, user, value } = environment(t);
  let state = await call('GET');
  const body = { generation: state.generation, reviews: [{ eventId: 'permissions-event-001', cardId: 'f1', grade: 3 }] };
  assert.equal((await call('POST', { ...body, userId: 'somebody-else' })).status, 400);
  user.id = 'student-two';
  assert.equal((await call('GET')).summary.attempts, 0);
  assert.equal((await call('POST', body)).status, 409);
  user.id = 'student-one'; value.metadata.active = false;
  assert.equal((await call('GET')).status, 404); value.metadata.active = true;
  await call('DELETE', { scope: 'course' }, {});
  assert.equal((await call('POST', body)).error, 'STUDY_RESET');
  assert.equal((await call('GET', null, { view: 'study-summary' })).decks.length, 0);
  state = await call('GET'); assert.notEqual(state.generation, body.generation);
  await store.set(storage.CATALOG_KEY, JSON.stringify({ global: { tracking: 'OFF' } }));
  const off = await call('GET'); assert.equal(off.enabled, false);
  assert.equal((await call('POST', { ...body, generation: state.generation })).saved, false);
  user.app_metadata.roles = [];
  assert.equal((await call('GET')).status, 403);
});
test('study preserves concurrent reviews and dashboard reads summaries only', async (t) => {
  const { call, store } = environment(t), first = await call('GET');
  await Promise.all([3,4].map((grade, i) => call('POST', { generation: first.generation, reviews: [{ eventId: `concurrent-event-00${i}`, cardId: 'f1', grade }] })));
  assert.equal((await call('GET')).records.f1.attempts, 2);
  store.reads = []; const summary = await call('GET', null, { view: 'study-summary' });
  assert.equal(summary.decks[0].attempts, 2);
  assert.equal(store.reads.some((key) => key.startsWith('study/')), false);
});
test('invalid review cards, batches and scores never become arbitrary user data', async (t) => {
  const { call } = environment(t), first = await call('GET');
  for (const reviews of [[{ eventId: 'arbitrary-event-001', cardId: 'missing', grade: 3 }], [{ eventId: 'arbitrary-event-001', cardId: 'f1', grade: 9 }], Array(21).fill({ eventId: 'arbitrary-event-001', cardId: 'f1', grade: 3 })]) {
    assert.equal((await call('POST', { generation: first.generation, reviews })).status, 400);
  }
  assert.equal((await call('GET')).summary.attempts, 0);
});
test('reset from a dashboard tile resets the same pool used by lessons and invalidates pending grades', async (t) => {
  const { call, store } = environment(t);
  await store.set(storage.CATALOG_KEY, JSON.stringify({ nodes: [{ id: 'tile-a', type: 'quiz', title: 'Pula', settings: { repositoryId: 'glowne', quizId: 'chemia' } }] }));
  const first = await call('GET');
  const body = { generation: first.generation, reviews: [{ eventId: 'reset-linked-event-001', cardId: 'f1', grade: 3 }] };
  assert.equal((await call('POST', body)).status, 200);
  assert.equal((await storage.readUser(store, 'student-one')).document.records['tile-a'].progressPercent, 50);
  assert.equal((await call('DELETE', { materialId: 'tile-a' }, {})).reset, true);
  assert.equal((await call('POST', body)).error, 'STUDY_RESET');
  assert.equal((await call('GET')).summary.new, 2);
});
function browser(t) {
  const dom = new JSDOM('<main></main>', { url: 'https://course.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.Date.now = () => now;
  t.after(() => dom.window.close()); return dom.window;
}
test('study client and learner buttons predict the same configured intervals without sending configuration in reviews', async t => {
  const w = browser(t), posts = [], schedule = { againMinutes: 5, hardMinutes: 120, goodDays: 2, easyDays: 5, intervalMultiplier: 1.5, maxIntervalDays: 730 };
  w.ChemAuth = { getUser: () => ({ id: 'student-one' }) };
  w.ChemProgress = { studyRequest: async (method, body) => {
    if (method === 'GET') return { records: {}, generation: 'generation', enabled: true, studySchedule: schedule, serverNow: new Date(now).toISOString() };
    posts.push(JSON.parse(JSON.stringify(body)));
    return { saved: true, records: { f1: scheduler.review(null, 3, now, null, null, { schedule }) }, studySchedule: { ...schedule, againMinutes: 10 } };
  } };
  for (const file of ['members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-flashcards.js', 'assets/js/study-scheduler.js', 'assets/js/study-client.js', 'assets/js/study-view.js']) w.eval(read(file));
  const client = await w.ChemStudyClient.connect('repo', 'deck').load();
  const view = w.ChemQuizFlashcards.study({ questions: [deck().questions[0]], getUrl: async () => '', review: client }); w.document.body.append(view);
  assert.match(view.querySelector('[data-study-grade="1"]').textContent, /5 min/);
  assert.match(view.querySelector('[data-study-grade="3"]').textContent, /2 dni/);
  view.querySelector('[data-flashcard-reveal]').click(); view.querySelector('[data-study-grade="3"]').click();
  assert.equal(client.records.f1.interval, 2); await client.flush();
  assert.deepEqual(Object.keys(posts[0]).sort(), ['generation', 'reviews']);
  assert.equal(posts[0].reviews[0].grade, 3); assert.equal(client.schedule.againMinutes, 10);
});
test('client batches grades, retries with the same IDs, merges server state and does not call AI', async (t) => {
  const w = browser(t), posts = []; let fail = true;
  w.ChemAuth = { getUser: () => ({ id: 'student-one' }) };
  w.ChemProgress = { studyRequest: async (method, body) => {
    if (method === 'GET') return { records: {}, generation: 'generation', enabled: true };
    posts.push(JSON.parse(JSON.stringify(body)));
    if (fail) throw new Error('offline');
    return { saved: true, records: { f1: scheduler.review(null, 3, now) } };
  } };
  w.eval(read('assets/js/study-scheduler.js')); w.eval(read('assets/js/study-client.js'));
  const c = await w.ChemStudyClient.connect('repo', 'deck').load();
  const card = scheduler.cards(deck().questions)[0];
  c.rate(card, 3); assert.equal(posts.length, 0); assert.equal(c.pending, 1);
  w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: true } }));
  assert.equal(c.pending, 1, 'A profile refresh must not discard queued grades');
  await assert.rejects(c.flush()); assert.equal(c.pending, 1);
  fail = false; await c.flush(); assert.equal(c.pending, 0); assert.deepEqual(posts[0], posts[1]);
  assert.equal(c.records.f1.dueAt, new Date(now + scheduler.DAY).toISOString());
  c.rate(card, 2); w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: false } }));
  assert.equal(c.pending, 0); assert.throws(() => c.rate(card, 3), /Sesja konta/);
  assert.equal(Object.keys(c.records).length, 0);
});
test('study learner exposes modes, reveals cards, saves ratings and keeps wrong objective answers separate', async (t) => {
  const w = browser(t); w.MathJax = { typesetPromise: async () => {}, typesetClear() {} };
  for (const file of ['members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-flashcards.js', 'assets/js/study-scheduler.js', 'assets/js/study-view.js']) w.eval(read(file));
  const reviews = [], records = {};
  const client = { records, onStatus(fn) { fn({ enabled: true, pending: 0 }); }, async flush() {}, rate(q, grade, answer, correct) { reviews.push({ id: q.studyKey, grade, answer, correct }); records[q.studyKey] = scheduler.review(records[q.studyKey], correct === false ? 1 : grade, now, answer, correct); } };
  const view = w.ChemQuizFlashcards.study({ questions: deck().questions, getUrl: async () => '', review: client }); w.document.body.append(view);
  assert.equal(view.querySelectorAll('select option').length, 5); assert.equal(view.querySelector('.quiz-flashcard-ratings').hidden, true);
  view.querySelector('[data-flashcard-reveal]').click(); view.querySelector('[data-study-grade="3"]').click();
  const answer = view.querySelector('textarea'); answer.value = 'błąd'; answer.dispatchEvent(new w.Event('input'));
  view.querySelector('[data-practice-check]').click(); view.querySelector('[data-study-grade="4"]').click(); await tick();
  assert.equal(reviews.length, 2); assert.equal(reviews[1].correct, false); assert.equal(records.q2.lastGrade, 1);
  assert.match(view.textContent, /Sesja zakończona/);
});
test('dashboard loads a paginated summary once and generates links to the selected review mode', async (t) => {
  const w = browser(t); w.document.body.innerHTML = '<section id="study-dashboard"></section>';
  let calls = 0;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }) };
  w.ChemProgress = { studyRequest: async (_, body, query) => { calls++; return { decks: [{ repositoryId: 'repo', deckId: `deck-${calls}`, title: 'Moja pula', due: 12, new: 4, hard: 3, attempts: 20, correct: 15, incorrect: 5 }], cursor: query.cursor ? null : 'offset:12' }; } };
  w.eval(read('assets/js/study-dashboard.js')); await tick();
  assert.equal(calls, 1); assert.match(w.document.body.textContent, /12 do powtórzenia/);
  assert.ok(w.document.querySelector('a[href*="study=due"]'));
  [...w.document.querySelectorAll('button')].find((b) => b.dataset.studyNext === '1').click(); await tick();
  assert.equal(calls, 2); assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 2);
});
test('Lesson Builder round-trips the study pool link and opens it without navigating away from the lesson', () => {
  const lesson = require('../public/members/module/studio/lesson-model'), parser = require('../public/members/module/lesson/lesson-parser');
  const block = lesson.createBlock('study', { repositoryId: 'glowne', quizId: 'chemia', title: 'Powtórka', button: 'Ucz się' });
  const value = lesson.createLesson({ slides: [{ blocks: [block] }] });
  const markdown = lesson.serializeLesson(value), restored = lesson.parseLesson(markdown);
  assert.equal(restored.slides[0].blocks.find((b) => b.type === 'study').quizId, 'chemia');
  const html = parser.renderMarkdown(markdown);
  assert.match(html, /lesson-study-card/); assert.match(html, /target="_blank"/); assert.match(html, /rel="noopener noreferrer"/); assert.match(html, /study=due/);
});

test('individual card reset removes card from reviewed state back to new', async (t) => {
  const { call } = environment(t);
  const first = await call('GET');
  assert.equal(first.summary.new, 2);
  // Review f1
  const reviewBody = { generation: first.generation, reviews: [{ eventId: 'rev-test-event-01', cardId: 'f1', grade: 3 }] };
  const res1 = await call('POST', reviewBody);
  assert.equal(res1.status, 200);
  assert.ok(res1.records.f1);
  const stateAfterReview = await call('GET');
  assert.equal(stateAfterReview.summary.new, 1);
  assert.ok(stateAfterReview.records.f1);

  // Now reset f1
  const resetBody = { generation: first.generation, reviews: [{ eventId: 'rev-reset-event-01', cardId: 'f1', action: 'reset' }] };
  const res2 = await call('POST', resetBody);
  assert.equal(res2.status, 200);
  assert.equal(res2.records.f1, null);
  const stateAfterReset = await call('GET');
  assert.equal(stateAfterReset.summary.new, 2);
  assert.equal(stateAfterReset.records.f1, undefined);
});


test('reset versions protect individual masks from stale reviews and full resets reuse fixed blob keys', async (t) => {
  const { call, store, value } = environment(t);
  value.questions.push(model.createQuestion({ questionId: 'io', type: 'image_occlusion', image: { ref: 'photos/source.png' }, occlusion: { mode: 'one_per_mask', masks: [
    { maskId: 'a', x: 0, y: 0, width: .2, height: .2 }, { maskId: 'b', x: .4, y: .4, width: .2, height: .2 }
  ] } }));
  const first = await call('GET'), ids = ['f1', 'q2', 'io/a', 'io/b'];
  const reviewed = await call('POST', { generation: first.generation, reviews: ids.map((id, i) => ({ eventId: `all-card-review-event-${i}`, cardId: id, grade: 3, ...(id === 'q2' ? { answer: 'tkanka nabłonkowa' } : {}) })) });
  assert.equal(reviewed.status, 200);
  const reset = { generation: first.generation, reviews: [{ eventId: 'one-mask-reset-event', cardId: 'io/a', action: 'reset', resetVersion: 0 }] };
  assert.equal((await call('POST', reset)).resetVersions['io/a'], 1);
  assert.equal((await call('POST', reset)).resetVersions['io/a'], 1, 'A retry does not reset twice');
  const stale = await call('POST', { generation: first.generation, reviews: [{ eventId: 'stale-card-review-event', cardId: 'io/a', grade: 4 }] });
  assert.equal(stale.error, 'STUDY_CARD_RESET');
  const state = await call('GET'); assert.equal(state.records['io/a'], undefined); assert.equal(state.records['io/b'].attempts, 1);
  const user = (await storage.readUser(store, 'student-one')).document.records['quiz:glowne:chemia'];
  assert.equal(user.progressPercent, 75); assert.equal(user.completedAt, null);
  assert.equal((await call('POST', { generation: first.generation, reviews: [{ eventId: 'new-card-review-event', cardId: 'io/a', grade: 3, resetVersion: 1 }] })).status, 200);
  const keys = [...store.entries.keys()].filter((k) => k.startsWith('study/')).sort();
  for (let i = 0; i < 5; i++) {
    await call('DELETE', { scope: 'course' }, {});
    const loaded = await call('GET');
    await call('POST', { generation: loaded.generation, reviews: [{ eventId: `after-course-reset-${i}`, cardId: 'f1', grade: 3 }] });
  }
  assert.deepEqual([...store.entries.keys()].filter((k) => k.startsWith('study/')).sort(), keys);
  assert.equal((await call('POST', reset)).error, 'STUDY_RESET');
});

test('manager inspection is read-only; legacy shards migrate before bounded cleanup', async (t) => {
  const { call, store } = environment(t);
  const inspection = await call('GET', null, { view: 'study', repo: 'glowne', deck: 'chemia', inspect: '1' });
  assert.equal(inspection.generation, ''); assert.equal(store.writes.length, 0);
  const first = await call('GET');
  await call('POST', { generation: first.generation, reviews: [{ eventId: 'legacy-card-review-01', cardId: 'f1', grade: 2 }] });
  const n = study.shardId('f1'), current = study.shardKey('student-one', 'glowne', 'chemia', first.generation, n);
  const legacy = current.replace('/current/', `/${first.generation}/`), value = JSON.parse(store.entries.get(current).data);
  delete value.generation; value.version = 1; await store.set(legacy, JSON.stringify(value)); await store.delete(current);
  await storage.updateUser(store, 'student-one', {}, (document) => { delete document.records['quiz:glowne:chemia'].details.studyStorageVersion; return { document }; });
  store.writes.length = 0;
  assert.equal((await call('GET', null, { view: 'study', repo: 'glowne', deck: 'chemia', inspect: '1' })).records.f1.hardMarks, 1);
  assert.equal(store.writes.length, 0); assert.ok(store.entries.has(legacy));
  assert.equal((await call('GET')).records.f1.hardMarks, 1);
  assert.ok(store.entries.has(current)); assert.equal(store.entries.has(legacy), false);
});

test('review schema and inherited property names cannot bypass reset validation', async (t) => {
  const { call, value } = environment(t);
  value.questions[0].questionId = 'constructor';
  const first = await call('GET');
  for (const fields of [{ action: 'unknown', grade: 3 }, { grade: 0 }, { action: 'reset', grade: 3 }, { action: 'reset', resetVersion: -1 }]) {
    assert.equal((await call('POST', { generation: first.generation, reviews: [{ eventId: 'invalid-event-for-schema', cardId: 'constructor', ...fields }] })).status, 400);
  }
  const body = { generation: first.generation, reviews: [{ eventId: 'prototype-reset-event', cardId: 'constructor', action: 'reset' }] };
  assert.equal((await call('POST', body)).resetVersions.constructor, 1);
  assert.equal((await call('POST', body)).records.constructor, null);
});

test('dashboard respects published visibility and opens a separate manager without reading card shards', async (t) => {
  const w = browser(t); w.document.body.innerHTML = '<section id="study-dashboard"></section>';
  let requests = 0;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ id: 'student' }) };
  w.ChemBentoConfig = { flashcards: false };
  w.ChemProgress = { studyRequest: async (_method, _body, query) => { requests++; assert.equal(query.view, 'study-summary'); return { decks: [{ repositoryId: 'glowne', deckId: 'chemia', title: 'Chemia', due: 2, new: 3, hard: 1, total: 5, correct: 4, attempts: 6 }] }; } };
  w.eval(read('assets/js/study-dashboard.js')); await tick(); assert.equal(requests, 0); assert.ok(w.document.getElementById('study-dashboard').hidden);
  w.ChemBentoConfig.flashcards = true; w.dispatchEvent(new w.Event('chem-bento-config-updated')); await tick();
  assert.equal(requests, 1); assert.ok(w.document.querySelector('a[href^="/members/module/flashcards/"]'));
  assert.equal(w.document.querySelector('.study-dashboard-heatmap'), null); assert.equal(w.document.querySelector('.study-flashcards-manager'), null);
  w.dispatchEvent(new w.CustomEvent('chem-study-planner-updated', { detail: { enabled: false } }));
  assert.equal(w.document.querySelector('a[href*="study=due"]'), null);
  w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: false } })); assert.ok(w.document.getElementById('study-dashboard').hidden);
});

test('server enforces course locks for inspection and reset, while admin statistics use summaries only', async (t) => {
  const { call, store, user } = environment(t);
  const first = await call('GET');
  await call('POST', { generation: first.generation, reviews: [{ eventId: 'stats-hard-review-event', cardId: 'f1', grade: 2 }, { eventId: 'stats-wrong-review-event', cardId: 'q2', grade: 4, answer: 'błędna' }] });
  const admin = require('../netlify/functions/admin-quizzes');
  admin._test.setProgressStoreFactory(() => store); t.after(() => admin._test.setProgressStoreFactory(null));
  const report = () => admin.handler({ httpMethod: 'GET', headers: { authorization: 'Bearer fixture', host: 'course.example' }, queryStringParameters: { view: 'study', repo: 'glowne', quiz: 'chemia' } }, { clientContext: { user, identity: { url: 'https://course.example/.netlify/identity' } } });
  assert.equal((await report()).statusCode, 403);
  await storage.updateUser(store, user.id, {}, (document) => { document.preferences.lockedStepIds = ['course']; return { document }; });
  assert.equal((await call('GET', null, { view: 'study', repo: 'glowne', deck: 'chemia', inspect: '1' })).error, 'SEQUENCE_LOCKED');
  assert.equal((await call('POST', { generation: first.generation, reviews: [{ eventId: 'locked-reset-event-01', cardId: 'f1', action: 'reset' }] })).error, 'SEQUENCE_LOCKED');
  user.app_metadata.roles = ['admin']; store.reads.length = 0;
  const response = await report(); assert.equal(response.statusCode, 200);
  const data = JSON.parse(response.body);
  assert.equal(data.metrics.participants, 1); assert.equal(data.metrics.average, 50); assert.equal(data.metrics.correctPercent, 50); assert.equal(data.metrics.hardMarks, 1);
  assert.equal(data.questions.find((q) => q.questionId === 'q2').correctPercent, 0);
  assert.equal(store.reads.filter((k) => k.startsWith('study/')).length, 0);
});

test('dashboard disclosures stay local and show six pools per page with bounded summary reads', async (t) => {
  const w = browser(t); w.document.body.innerHTML = '<section id="study-dashboard"></section>'; let reads = 0;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }) };
  w.ChemProgress = { studyRequest: async () => { reads++; return { decks: Array.from({ length: 200 }, (_, i) => ({ repositoryId: 'repo', deckId: `deck-${i}`, title: `Pula ${i}`, due: 1, new: 0, hard: 0 })), cursor: null }; } };
  w.eval(read('assets/js/study-dashboard.js')); await tick();
  assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 6);
  const toggle = w.document.querySelector('.study-dashboard-toggle');
  const content = w.document.getElementById(toggle.getAttribute('aria-controls'));
  assert.equal(toggle.getAttribute('aria-expanded'), 'false'); assert.ok(content.hasAttribute('inert'));
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true'); assert.equal(content.hasAttribute('inert'), false);
  const rows = [...w.document.querySelectorAll('.study-dashboard-row-toggle')];
  const details = rows.map((row) => w.document.getElementById(row.getAttribute('aria-controls')));
  assert.ok(details.every((panel) => panel.hasAttribute('inert')));
  rows[0].click(); assert.equal(rows[0].getAttribute('aria-expanded'), 'true'); assert.equal(details[0].hasAttribute('inert'), false);
  rows[1].click(); assert.equal(rows[0].getAttribute('aria-expanded'), 'false'); assert.ok(details[0].hasAttribute('inert'));
  assert.equal(details[1].getAttribute('aria-hidden'), 'false');
  rows[1].click(); assert.ok(details[1].hasAttribute('inert'));
  toggle.click(); assert.equal(content.getAttribute('aria-hidden'), 'true');
  assert.equal(reads, 1, 'opening and closing disclosures must not fetch or write progress');
  toggle.click();
  w.document.querySelector('[data-study-next]').click();
  assert.equal(reads, 1); assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 6);
  assert.match(w.document.querySelector('.study-dashboard-card h3').textContent, /Pula 6/);
 });

test('removing a pool hides it until study restarts and preserves another account', async (t) => {
  const { call, store, user } = environment(t);
  await store.set(storage.CATALOG_KEY, JSON.stringify({ nodes: [{ id: 'pool-tile', type: 'quiz', settings: { repositoryId: 'glowne', quizId: 'chemia' } }] }));
  const first = await call('GET');
  const review = { generation: first.generation, reviews: [{ eventId: 'remove-pool-review-001', cardId: 'f1', grade: 2 }] };
  assert.equal((await call('POST', review)).status, 200);
  user.id = 'student-two';
  const other = await call('GET');
  assert.equal((await call('POST', { ...review, generation: other.generation })).status, 200);
  user.id = 'student-one';
  assert.equal((await call('DELETE', { materialId: 'quiz:glowne:chemia' }, {})).reset, true);
  const removed = await storage.readUser(store, user.id);
  assert.equal(removed.document.records['quiz:glowne:chemia'], undefined);
  assert.equal(removed.document.records['pool-tile'], undefined);
  assert.equal((await call('GET', null, { view: 'study-summary' })).decks.length, 0);
  assert.equal((await call('POST', review)).error, 'STUDY_RESET');
  const inspect = await call('GET', null, { view: 'study', repo: 'glowne', deck: 'chemia', inspect: '1' });
  assert.equal(inspect.summary.new, 2); assert.equal(inspect.summary.attempts, 0);
  assert.equal((await call('GET', null, { view: 'study-summary' })).decks.length, 0, 'browsing must not restart the pool');
  user.id = 'student-two';
  assert.equal((await call('GET', null, { view: 'study-summary' })).decks[0].attempts, 1);
  user.id = 'student-one';
  const restarted = await call('GET');
  assert.notEqual(restarted.generation, first.generation); assert.equal(restarted.summary.new, 2);
  assert.equal(restarted.summary.attempts, 0); assert.deepEqual(restarted.records, {});
  assert.equal((await call('GET', null, { view: 'study-summary' })).decks.length, 1);
});

test('dashboard removal confirms, handles failure, prevents duplicate resets and keeps pagination valid', async (t) => {
  const w = browser(t); w.document.body.innerHTML = '<section id="study-dashboard"></section>';
  const decks = Array.from({ length: 7 }, (_, i) => ({ repositoryId: i === 6 ? 'second' : 'first', deckId: i === 6 ? 'deck-0' : `deck-${i}`, title: `Pula ${i}`, due: 1, new: 0, hard: 0 }));
  let reads = 0, confirmed = false, pendingReset, resetCalls = [];
  w.confirm = (message) => { assert.match(message, /Cały Twój postęp/); return confirmed; };
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }) };
  w.ChemProgress = {
    studyRequest: async () => { reads++; return { decks, cursor: null }; },
    reset: (id) => { resetCalls.push(id); return new Promise((resolve, reject) => { pendingReset = { resolve, reject }; }); }
  };
  w.eval(read('assets/js/study-dashboard.js')); await tick();
  w.document.querySelector('.study-dashboard-toggle').click();
  w.document.querySelector('[data-study-next]').click();
  w.document.querySelector('.study-dashboard-row-toggle').click();
  let button = w.document.querySelector('.study-deck-remove'); button.click();
  assert.equal(resetCalls.length, 0, 'cancel leaves progress untouched');
  confirmed = true; button.click(); button.click();
  assert.equal(resetCalls.length, 1); assert.ok(button.disabled);
  pendingReset.reject(new Error('Network failure')); await tick();
  assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 1);
  assert.match(w.document.querySelector('[role="status"]').textContent, /Nie udało się usunąć/);
  assert.equal(button.disabled, false);
  button.click(); assert.equal(resetCalls.length, 2);
  pendingReset.resolve({ reset: true }); await tick();
  assert.deepEqual(resetCalls, ['quiz:second:deck-0', 'quiz:second:deck-0']);
  assert.equal(reads, 1, 'removal must not reload study data and recreate the removed pool');
  assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 6);
  assert.match(w.document.querySelector('.study-dashboard-card h3').textContent, /Pula 0/);
  assert.equal(w.document.querySelector('.study-dashboard-paging').hidden, true);
  assert.match(w.document.querySelector('[role="status"]').textContent, /Usunięto pulę „Pula 6”/);
  assert.equal(w.document.activeElement, w.document.querySelector('.study-dashboard-row-toggle'));
});

test('dashboard ignores an old removal response after switching accounts', async (t) => {
  const w = browser(t); w.document.body.innerHTML = '<section id="study-dashboard"></section>';
  let userId = 'first', completeReset;
  w.confirm = () => true;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ id: userId }) };
  w.ChemProgress = {
    studyRequest: async () => ({ decks: [{ repositoryId: 'repo', deckId: 'deck', title: userId, due: 1, new: 0, hard: 0 }] }),
    reset: () => new Promise((resolve) => { completeReset = resolve; })
  };
  w.eval(read('assets/js/study-dashboard.js')); await tick();
  w.document.querySelector('.study-dashboard-toggle').click();
  w.document.querySelector('.study-dashboard-row-toggle').click();
  w.document.querySelector('.study-deck-remove').click();
  userId = 'second'; w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: true } })); await tick();
  completeReset({ reset: true }); await tick();
  assert.equal(w.document.querySelectorAll('.study-dashboard-card').length, 1);
  assert.match(w.document.querySelector('.study-dashboard-card h3').textContent, /second/);
  assert.doesNotMatch(w.document.querySelector('[role="status"]').textContent, /Usunięto/);
});

test('scored ordering in a deck records the actual answer, points and review grade',async t=>{
  const {call,value}=environment(t);
  value.questions.push(model.createQuestion({type:'ordering',questionId:'order',prompt:'Kolejność',points:3,interaction:{items:['A','B','C']}}));
  const first=await call('GET');assert.equal(first.status,200);
  const review=async (id,answer)=>{
    const saved=await call('POST',{generation:first.generation,reviews:[{eventId:'review-scored-card-'+id,cardId:'order',grade:4,answer}]});
    assert.equal(saved.status,200,JSON.stringify(saved));
    assert.deepEqual(saved.records.order.lastAnswer,answer);return saved.records.order;
  };
  const wrong=await review(1,['1','0','2']);
  assert.equal(wrong.lastPoints,0);assert.equal(wrong.lastGrade,1);assert.equal(wrong.maxPoints,3);
  const correct=await review(2,['0','1','2']);
  assert.equal(correct.lastPoints,3);assert.equal(correct.lastGrade,4);
  const read=await call('GET');assert.equal(read.records.order.lastPoints,3);
});
