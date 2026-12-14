'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const model = require('../public/members/module/studio/quiz-model');
const scheduler = require('../public/assets/js/study-scheduler');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', 'public', p), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
const copy = (v) => JSON.parse(JSON.stringify(v));
function fixture(t, options = {}) {
  const dom = new JSDOM(read('members/module/flashcards/index.html'), { url: `https://course.example/members/module/flashcards/?repo=${options.requestRepo || 'glowne'}&quiz=chemia`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; t.after(() => w.close());
  const quiz = model.createQuiz({ mode: 'deck', quizId: 'chemia', metadata: { title: 'Chemia', status: 'published', courseId: 'course' }, questions: [
    ...(options.extraQuestions || []),
    { questionId: 'io', type: 'image_occlusion', prompt: 'Rozpoznaj narząd', image: { ref: 'photos/source.png' }, occlusion: { mode: 'one_per_mask', masks: [{ maskId: 'a', name: 'Pierwsza', answer: 'Serce', x: .1, y: .1, width: .2, height: .2 }, { maskId: 'b', name: 'Druga', answer: 'Płuco', x: .4, y: .4, width: .2, height: .2 }] } },
    ...Array.from({ length: 35 }, (_, i) => ({ questionId: `f${i}`, type: 'flashcard', aiHelpEnabled: options.aiEnabled && i === 0, front: { text: `Pytanie ${i} **Żółć** $H_2O$` }, back: { text: `Odpowiedź ${i}`, images: [{ ref: 'assets/shared/answer.png' }] } }))
  ] });
  const records = Object.fromEntries(scheduler.cards(quiz.questions).map((c) => [c.studyKey, scheduler.review(null, 3)]));
  const versions = {}, requests = [], images = [];
  let owner = 'student-one', failed = options.failPost === true;
  w.ChemModuleReturn = { url: '/members/module/lesson/?repo=glowne&file=biochemia.md&slide=2' };
  w.confirm = () => true; w.MathJax = { typesetPromise: async () => {}, typesetClear() {} };
  w.URL.createObjectURL = () => 'blob:fixture'; w.URL.revokeObjectURL = () => {};
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ id: owner }), getAccessToken: async () => 'fixture' };
  w.ChemContentLibrary = { readMediaBlob: async (args) => { images.push(args); return new w.Blob(['fixture']); } };
  w.fetch = async () => ({ ok: true, json: async () => ({ quiz: copy(quiz), repositoryId: 'glowne' }) });
  w.ChemProgress = {
    load: async () => ({ userId: owner, catalog: { nodes: [] }, access: {} }),
    studyRequest: async (method, body, query) => {
      requests.push({ method, body: body && copy(body), query: copy(query) });
      if (query.view === 'study-catalog') return { decks: options.pools || [{ repositoryId: 'glowne', deckId: 'chemia', title: 'Chemia' }], repositories: [{ id: 'glowne', label: 'Główna' }, { id: 'druga', label: 'Druga' }], cursor: query.cursor ? null : 'catalog:1:0' };
      assert.equal(query.view, 'study', 'Every read/reset uses the study route');
      if (method === 'GET') return { records: copy(records), resetVersions: copy(versions), generation: 'fixture-generation', enabled: true, serverNow: new Date().toISOString() };
      if (failed) throw new Error('offline');
      const changes = {}, changedVersions = {};
      for (const event of body.reviews) { assert.equal(event.action, 'reset'); delete records[event.cardId]; versions[event.cardId] = (versions[event.cardId] || 0) + 1; changes[event.cardId] = null; changedVersions[event.cardId] = versions[event.cardId]; }
      return { saved: true, records: changes, resetVersions: changedVersions };
    }
  };
  if (options.progressive) w.eval(read('assets/js/progressive-image.js'));
  for (const p of ['members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-occlusion-model.js', 'assets/js/quiz-flashcards.js', 'assets/js/quiz-occlusion.js', 'assets/js/study-scheduler.js', 'assets/js/study-client.js', 'members/module/flashcards/script.js']) w.eval(read(p));
  return { w, d: w.document, requests, images, records, allowPost() { failed = false; }, switchOwner() { owner = 'student-two'; w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: true } })); } };
}

test('manager uses thumbnail loading and author-controlled AI without starting a review', async t => {
  const h = fixture(t, { progressive: true, aiEnabled: true }); await tick(); await tick();
  const requests = [];
  h.w.fetch = async (_, options) => { requests.push(JSON.parse(options.body)); return new Response(JSON.stringify({ text: 'Wyjaśnienie tej fiszki.' })); };
  const row = h.d.querySelector('[data-card-id="f0"]'); row.querySelector('details').open = true; await tick(); await tick();
  assert.equal(h.images.length, 2); assert.ok(h.images.some(input => input.variant === 'thumbnail'));
  const help = row.querySelector('.quiz-flashcard-ai'); assert.ok(help); help.open = true; await tick();
  help.querySelector('textarea').value = 'Co to znaczy?'; help.querySelector('button').click(); await tick(); await tick();
  assert.equal(requests.length, 1); assert.equal(requests[0].action, 'question-help'); assert.equal(requests[0].questionId, 'f0');
  assert.equal(requests[0].repositoryId, 'glowne'); assert.match(help.textContent, /Wyjaśnienie tej fiszki/);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 0, 'Asking AI does not rate or reset the flashcard');
  const next = h.d.querySelector('[data-card-id="f1"]'); next.querySelector('details').open = true; await tick();
  assert.equal(next.querySelector('.quiz-flashcard-ai'), null);
});

test('manager offers AI for practice questions and mask cards and closing the detail cancels the request without rating', async t => {
  const h = fixture(t, { extraQuestions: [
    { questionId: 'practice-ai', type: 'text', prompt: 'Podaj wzór wody.', acceptedAnswers: ['H2O'], aiHelpEnabled: true, aiIncludeContent: false },
    { questionId: 'mask-ai', type: 'image_occlusion', prompt: 'Rozpoznaj element.', aiHelpEnabled: true, image: { ref: 'photos/source.png' },
      occlusion: { mode: 'all', masks: [{ maskId: 'one', x: .1, y: .1, width: .2, height: .2 }] } }
  ] }); await tick(); await tick();
  let signal, finish;
  h.w.fetch = async (_, options) => { signal = options.signal; return new Promise(resolve => { finish = () => resolve(new Response(JSON.stringify({ text: 'Spóźniona odpowiedź' }))); }); };
  const row = h.d.querySelector('[data-card-id="practice-ai"]'), detail = row.querySelector('details'); detail.open = true; await tick();
  const help = row.querySelector('.quiz-flashcard-ai'); assert.ok(help); assert.match(help.textContent, /Treść karty nie jest dołączana/);
  help.open = true; help.querySelector('textarea').value = 'Wyjaśnij'; help.querySelector('button').click(); await tick();
  detail.open = false; await tick(); assert.equal(signal.aborted, true);
  finish(); await tick(); assert.doesNotMatch(row.textContent, /Spóźniona odpowiedź/);
  const mask = h.d.querySelector('[data-card-id="mask-ai/all"]'); mask.querySelector('details').open = true; await tick();
  assert.ok(mask.querySelector('.quiz-flashcard-ai'));
  assert.match(mask.textContent, /Zasłonięty obraz i odpowiedzi masek nie są udostępniane/);
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 0);
});

test('separate manager paginates cards, renders rich media lazily and resets each mask independently', async (t) => {
  const h = fixture(t); await tick(); await tick();
  assert.equal(h.d.getElementById('flashcards-workspace').hidden, false);
  assert.equal(h.requests.find((r) => r.query.view === 'study').query.inspect, '1');
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 25); assert.equal(h.images.length, 0);
  assert.equal(new URL(h.d.getElementById('btn-study-pool').href).searchParams.get('lesson_return'), h.w.ChemModuleReturn.url);
  const row = h.d.querySelector('[data-card-id="io/a"]'); row.querySelector('details').open = true; await tick();
  assert.equal(h.images.length, 1); assert.equal(h.images[0].reference, 'photos/source.png');
  assert.equal(row.querySelector('[data-mask-id="b"]').disabled, true);
  row.querySelector('[data-flashcard-reveal]').click(); assert.match(row.textContent, /Serce/); assert.doesNotMatch(row.textContent, /Płuco/);
  row.querySelector('.flashcards-card-reset-btn').click(); await tick(); await tick();
  assert.equal(h.records['io/a'], undefined); assert.equal(h.records['io/b'].attempts, 1);
  const post = h.requests.find((r) => r.method === 'POST'); assert.equal(post.body.reviews[0].cardId, 'io/a');
  const flashcard = h.d.querySelector('[data-card-id="f0"]'); flashcard.querySelector('details').open = true; await tick();
  assert.ok(flashcard.querySelector('strong')); assert.match(flashcard.textContent, /Odpowiedź 0/); assert.ok(flashcard.querySelector('[data-assessment-math]'));
  h.d.getElementById('pools-more').click(); await tick(); assert.equal(h.requests.filter((r) => r.query.view === 'study-catalog').length, 2);
});

test('bulk reset respects filters, retries identical events and clears private state after account change', async (t) => {
  const h = fixture(t, { failPost: true }); await tick(); await tick();
  const search = h.d.getElementById('card-search-input'); search.value = 'Pytanie 1'; search.dispatchEvent(new h.w.Event('input')); await new Promise((resolve) => setTimeout(resolve, 190));
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 11);
  h.d.getElementById('btn-select-all').click(); h.d.getElementById('btn-reset-selected').click(); await tick();
  const first = h.requests.find((r) => r.method === 'POST'); assert.equal(first.body.reviews.length, 11); assert.ok(h.records['io/a']);
  assert.equal(h.d.getElementById('retry-save').hidden, false);
  h.allowPost(); h.d.getElementById('retry-save').click(); await tick(); await tick();
  const posts = h.requests.filter((r) => r.method === 'POST'); assert.deepEqual(posts[0].body, posts[1].body);
  assert.equal(h.records.f1, undefined); assert.ok(h.records.f2); assert.equal(h.d.getElementById('retry-save').hidden, true);
  h.switchOwner(); assert.equal(h.d.getElementById('flashcards-workspace').hidden, true); assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 0);
});

test('range, page and filtered selection retain card identity across pagination and reset in bounded batches', async (t) => {
  const h = fixture(t); await tick(); await tick();
  let checks = h.d.querySelectorAll('.flashcards-card-row > input'); checks[0].click();
  checks[4].dispatchEvent(new h.w.MouseEvent('click', { bubbles: true, shiftKey: true }));
  assert.equal(h.d.querySelectorAll('.flashcards-card-row > input:checked').length, 5);
  h.d.getElementById('btn-clear-selection').click();
  h.d.getElementById('btn-select-page').click(); assert.match(h.d.getElementById('bulk-selected-label').textContent, /25/);
  h.d.querySelector('.flashcards-paging button:last-child').click();
  assert.equal(h.d.querySelectorAll('.flashcards-card-row > input:checked').length, 0);
  h.d.getElementById('btn-select-all').click(); assert.match(h.d.getElementById('bulk-selected-label').textContent, /37/);
  h.d.getElementById('btn-reset-selected').click(); await tick(); await tick();
  const posts = h.requests.filter((r) => r.method === 'POST'); assert.deepEqual(posts.map((r) => r.body.reviews.length), [20, 17]);
  assert.equal(new Set(posts.flatMap((r) => r.body.reviews.map((e) => e.cardId))).size, 37);
  assert.equal(Object.keys(h.records).length, 0);
});

test('selection and session options preserve an expanded card and an unfinished AI question', async t => {
  const h = fixture(t, { aiEnabled: true }); await tick(); await tick();
  const row = h.d.querySelector('[data-card-id="f0"]');
  row.querySelector('details').open = true; await tick();
  const help = row.querySelector('.quiz-flashcard-ai'); help.open = true; await tick();
  const question = help.querySelector('textarea'); question.value = 'Dlaczego tak się dzieje?';
  for (const id of ['btn-select-all', 'btn-clear-selection', 'btn-select-page']) h.d.getElementById(id).click();
  const limit = h.d.getElementById('session-card-limit'); limit.value = '12'; limit.dispatchEvent(new h.w.Event('change'));
  h.d.getElementById('btn-study-order-toggle').click();
  assert.equal(h.d.querySelector('[data-card-id="f0"]'), row);
  assert.equal(row.querySelector('.quiz-flashcard-ai textarea'), question);
  assert.equal(question.value, 'Dlaczego tak się dzieje?');
  assert.equal(row.querySelector('details').open, true);
  assert.equal(row.querySelector('.quiz-flashcard-ai').open, true);
  const link = new URL(row.querySelector('.flashcards-row-actions a').href);
  assert.equal(link.searchParams.get('limit'), '12');
  assert.equal(link.searchParams.get('order'), 'shuffle');
  assert.match(h.d.getElementById('session-options-summary').textContent, /Losowo · do 12 kart/);
  assert.equal(h.requests.some(request => request.method === 'POST'), false);
});

test('library disclosure and accent-insensitive search retain bounded card rendering', async t => {
  const h = fixture(t); await tick(); await tick();
  const toggle = h.d.getElementById('toggle-pools');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false'); toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(h.d.getElementById('flashcards-workspace').classList.contains('is-library-open'), true);
  toggle.click(); assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  const input = h.d.getElementById('card-search-input'); input.value = 'zolc'; input.dispatchEvent(new h.w.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 190));
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 25);
  assert.equal(h.d.getElementById('cards-result-count').textContent, '1–25 z 35');
  assert.equal(h.images.length, 0);
});

test('pool loading bounds authentication and ignores a late token after its deadline', async t => {
  const h = fixture(t), timers = new Map(), originalTimeout = h.w.setTimeout.bind(h.w);
  let resolveToken, reads = 0;
  h.w.ChemAuth.getAccessToken = () => new Promise(resolve => { resolveToken = resolve; });
  h.w.setTimeout = (callback, delay, ...args) => {
    if (delay === 30_000) { const id = originalTimeout(() => {}, 60_000); timers.set(id, callback); return id; }
    return originalTimeout(callback, delay, ...args);
  };
  h.w.fetch = async () => { reads++; return { ok: true, json: async () => ({}) }; };
  await tick(); assert.equal(timers.size, 1);
  [...timers.values()][0](); await tick();
  assert.match(h.d.getElementById('active-pool-desc').textContent, /trwa zbyt długo/);
  assert.equal(h.d.getElementById('cards-container').getAttribute('aria-busy'), 'false');
  assert.ok([...h.d.querySelectorAll('#cards-container button')].some(button => button.textContent === 'Spróbuj ponownie'));
  resolveToken('late'); await tick();
  assert.equal(reads, 0);
});

test('a queued disclosure from a closed pool does not load images or access the next pool', async t => {
  const h = fixture(t, { pools: [
    { repositoryId: 'glowne', deckId: 'chemia', title: 'Chemia' },
    { repositoryId: 'glowne', deckId: 'inna', title: 'Inna pula' }
  ] }); await tick(); await tick();
  const errors = []; h.w.addEventListener('error', event => { errors.push(event.message); event.preventDefault(); });
  h.w.ChemAuth.getAccessToken = () => new Promise(() => {});
  h.d.querySelector('[data-card-id="f0"] details').open = true;
  h.d.querySelectorAll('.flashcards-pool-item')[1].click();
  await tick();
  assert.deepEqual(errors, []);
  assert.equal(h.images.length, 0);
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 0);
});

test('study selection survives first render, mode/order changes and per-mask random selection', async (t) => {
  const dom = new JSDOM('<main></main>', { url: 'https://course.example/members/module/quiz/?repo=glowne&quiz=chemia&cards=io%2Fb&order=shuffle', runScripts: 'outside-only' });
  t.after(() => dom.window.close()); const w = dom.window;
  w.MathJax = { typesetPromise: async () => {}, typesetClear() {} };
  for (const p of ['members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-occlusion-model.js', 'assets/js/quiz-flashcards.js', 'assets/js/quiz-occlusion.js', 'assets/js/study-scheduler.js', 'assets/js/study-view.js']) w.eval(read(p));
  const question = model.createQuestion({ questionId: 'io', type: 'image_occlusion', image: { ref: 'photos/source.png' }, occlusion: { mode: 'random', masks: [{ maskId: 'a', x: 0, y: 0, width: .1, height: .1 }, { maskId: 'b', x: .4, y: .4, width: .1, height: .1 }] } });
  const client = { records: {}, onStatus() {}, async flush() {}, rate() {} };
  const view = w.ChemStudyView.study({ questions: [question], review: client, mode: 'all', getUrl: async () => 'blob:test' }); w.document.body.append(view);
  assert.equal(view.querySelector('[data-mask-id="a"]').disabled, true); assert.equal(view.querySelector('[data-mask-id="b"]').disabled, false);
  view.querySelector('.study-order-toggle-btn').click(); assert.equal(view.querySelector('[data-mask-id="b"]').disabled, false);
  assert.match(view.querySelector('.quiz-deck-position').textContent, /Pozostało: 1/);
  assert.ok([...view.querySelectorAll('button')].some((b) => b.textContent.includes('menadżer')));
  assert.equal(view.querySelector('.study-session-list-view'), null);
});

test('session limits apply after selection and ordering, can be cleared and never write progress', async (t) => {
  const h = fixture(t); await tick(); await tick();
  const limit = h.d.getElementById('session-card-limit'); limit.value = '10'; limit.dispatchEvent(new h.w.Event('change'));
  assert.equal(new URL(h.d.getElementById('btn-study-pool').href).searchParams.get('limit'), '10');
  h.d.getElementById('session-limit-reset').click(); assert.equal(new URL(h.d.getElementById('btn-study-pool').href).searchParams.has('limit'), false);
  assert.equal(h.requests.some((r) => r.method === 'POST'), false);
  h.w.history.replaceState(null, '', '/members/module/quiz/?repo=glowne&quiz=chemia&cards=a,b,c&limit=2');
  h.w.eval(read('assets/js/study-view.js'));
  const questions = ['a','b','c','d'].map((questionId) => model.createQuestion({ questionId, type: 'flashcard', front: { text: questionId }, back: { text: 'Odpowiedź' } }));
  const client = { records: {}, onStatus() {}, async flush() {}, rate() {} };
  const view = h.w.ChemStudyView.study({ questions, review: client, mode: 'all', getUrl: async () => '' }); h.d.body.append(view);
  assert.match(view.querySelector('.quiz-deck-position').textContent, /Pozostało: 2/);
  view.querySelector('.study-order-toggle-btn').click(); assert.match(view.querySelector('.quiz-deck-position').textContent, /Pozostało: 2/);
});

 test('Identity initialization cannot leave an account-change error above the manager', async (t) => {
  const h = fixture(t);
  h.w.dispatchEvent(new h.w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: true } }));
  await tick(); await tick();
  assert.equal(h.d.getElementById('flashcards-error').hidden, true);
  assert.equal(h.d.getElementById('flashcards-workspace').hidden, false);
  h.switchOwner();
  assert.equal(h.d.getElementById('flashcards-error').hidden, false);
  assert.equal(h.d.getElementById('flashcards-workspace').hidden, true);
 });
 test('manager keeps 200 pool summaries paginated and can request a different repository directly', async (t) => {
  const h = fixture(t, { pools: Array.from({ length: 200 }, (_, i) => ({ repositoryId: i % 2 ? 'druga' : 'glowne', deckId: `pool-${i}`, title: `Pula ${i}` })) });
  await tick(); await tick();
  assert.equal(h.d.querySelectorAll('.flashcards-pool-item').length, 12);
  const reads = h.requests.length;
  h.d.getElementById('pools-more').click();
  assert.equal(h.d.querySelectorAll('.flashcards-pool-item').length, 12);
  assert.equal(h.requests.length, reads, 'Already loaded metadata pages do not refetch definitions');
  const repo = h.d.getElementById('pool-repository'); repo.value = 'druga'; repo.dispatchEvent(new h.w.Event('change'));
  await tick();
  assert.equal(h.requests.at(-1).query.repo, 'druga');
  assert.equal(h.requests.at(-1).query.cursor, undefined);
 });
 test('ABCD opens a visible explanation for small pools and renders a usable test for four answers', async (t) => {
  const h = fixture(t); await tick(); await tick(); h.w.eval(read('assets/js/study-view.js'));
  const questions = ['a','b','c','d'].map((id) => model.createQuestion({ questionId: id, type: 'flashcard', front: { text: `Pytanie ${id}` }, back: { text: `Odpowiedź ${id}` } }));
  const client = { records: {}, onStatus() {}, async flush() {}, rate() { throw new Error('ABCD must not grade scheduler cards'); } };
  const mount = (qs) => { const view = h.w.ChemStudyView.study({ questions: qs, review: client, mode: 'all', getUrl: async () => '' }); h.d.body.append(view); [...view.querySelectorAll('button')].find((b) => b.textContent.includes('Test ABCD')).click(); return view; };
  const small = mount(questions.slice(0, 2));
  assert.match(small.querySelector('.study-abcd-test').textContent, /co najmniej 4/);
  small.querySelector('.study-abcd-test button').click(); assert.ok(small.querySelector('[data-flashcard-reveal]'));
  const full = mount(questions); assert.equal(full.querySelectorAll('.study-abcd-card').length, 4);
  assert.equal(full.querySelectorAll('input[type=radio]').length, 16);
  for (const card of full.querySelectorAll('.study-abcd-card')) card.querySelector('input').click();
  full.querySelector('.study-abcd-submit-btn').click(); assert.ok(full.querySelector('.study-abcd-result'));
 });

test('default repository alias resolves to one canonical pool and resets the same progress', async (t) => {
  const h = fixture(t, { requestRepo: 'default' }); await tick(); await tick();
  assert.equal(new URL(h.w.location.href).searchParams.get('repo'), 'glowne');
  assert.equal(h.d.querySelectorAll('.flashcards-pool-item').length, 1);
  let resetId; h.w.ChemProgress.reset = async (id) => { resetId = id; };
  h.d.getElementById('btn-reset-whole-pool').click(); await tick(); await tick();
  assert.equal(resetId, 'quiz:glowne:chemia');
});

test('sorting and AI filters preserve visible previews and select exactly the displayed page', async t => {
  const { w, d } = fixture(t, { aiEnabled: true, extraQuestions: [
    { questionId: 'z', type: 'flashcard', front: { text: 'Zebra' }, back: { text: 'Zwierzę' } }
  ] });
  await tick(); await tick();
  const id = key => d.getElementById(key);
  const rows = () => [...d.querySelectorAll('.flashcards-card-row')];
  assert.equal(rows()[0].dataset.cardId, 'z');
  d.querySelector('[data-card-id="f0"] details').open = true;
  await tick();
  const chat = d.querySelector('.quiz-flashcard-ai textarea');
  chat.value = 'Pytanie w trakcie pisania';
  id('card-sort').value = 'title';
  id('card-sort').dispatchEvent(new w.Event('change'));
  assert.equal(rows()[0].dataset.cardId, 'f0');
  assert.equal(rows()[2].dataset.cardId, 'f2');
  const displayed = rows().map(row => row.dataset.cardId);
  assert.equal(displayed.includes('z'), false);
  id('btn-select-page').click();
  assert.ok(rows().every(row => row.querySelector('input').checked));
  d.querySelector('[data-filter=ai]').click();
  assert.deepEqual(rows().map(row => row.dataset.cardId), ['f0']);
  assert.equal(d.querySelector('.quiz-flashcard-ai textarea'), chat);
  assert.equal(chat.value, 'Pytanie w trakcie pisania');
  id('card-clear-filters').click();
  assert.equal(id('card-sort').value, 'original');
  assert.equal(rows().length, 25);
  for (const row of rows()) assert.equal(row.querySelector('input').checked, displayed.includes(row.dataset.cardId));
});

test('manager can narrow search to the back and open an accent-insensitive result with Enter', async t => {
  const h = fixture(t); await tick(); await tick();
  const scope = h.d.getElementById('card-search-scope'), input = h.d.getElementById('card-search-input');
  scope.value = 'front';
  input.value = 'pluco';
  input.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'Enter'}));
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 0);
  scope.value = 'back';
  scope.dispatchEvent(new h.w.Event('change'));
  assert.equal(h.d.querySelectorAll('.flashcards-card-row').length, 1);
  input.value = 'odpowiedz 34';
  input.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'Enter'}));
  assert.match(h.d.querySelector('#cards-container details[open]').textContent, /Pytanie 34/);
  h.d.getElementById('card-clear-filters').click();
  assert.equal(scope.value, 'all');
});

test('finder previews the selected set only without grading a card or advancing the session', async t => {
  const h = fixture(t); await tick(); await tick();
  h.w.history.replaceState(null, '', '/members/module/quiz/?repo=glowne&quiz=chemia&cards=a,b,c&limit=2');
  const questions = ['a','b','c','d'].map(questionId => model.createQuestion({
    questionId, type:'flashcard', front:{text:'Pytanie ' + questionId}, back:{text:'Żółć ' + questionId}
  }));
  h.w.eval(read('assets/js/study-view.js'));
  const review = {records:{}, onStatus(){}, rate(){ assert.fail('Unexpected rating'); }};
  const view = h.w.ChemStudyView.study({ questions, review, mode:'all', getUrl:async () => '' });
  h.d.body.append(view);
  const position = view.querySelector('.quiz-deck-position').textContent;
  const finder = view.querySelector('.study-card-finder'), input = finder.querySelector('input');
  finder.open = true;
  input.value = 'zolc';
  input.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
  await tick();
  assert.equal(finder.querySelectorAll('.study-card-results > details').length, 3);
  assert.match(finder.querySelector('.flashcards-detail-body').textContent, /Żółć a/);
  input.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
  assert.equal(finder.open, false);
  assert.equal(view.querySelector('.quiz-deck-position').textContent, position);
  assert.equal(view.querySelector('[data-flashcard-reveal]').getAttribute('aria-expanded'), 'false');
  view.dispose();
});
