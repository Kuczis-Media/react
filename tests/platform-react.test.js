'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { buildSync } = require('esbuild');
const { options } = require('../scripts/build-dashboard.cjs');
const bundle = buildSync({ ...options, write: false, logLevel: 'silent' }).outputFiles[0].text;
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
const plain = (value) => JSON.parse(JSON.stringify(value));

function setup(t, file, query = '') {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.message));
  const dom = new JSDOM(file ? read(file) : '<div id="view"></div>', { url: `https://course.example/${file || 'members/'}${query}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window;
  w.eval(read('assets/js/scored-questions.js'));
  w.structuredClone = structuredClone;
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.scrollTo = () => {};
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.confirm = () => true;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ id: 'admin', app_metadata: { roles: ['admin'] } }), getAccessToken: async () => 'test-token' };
  w.ChemAssessmentText = { render(node, text) { node.textContent = text || ''; } };
  w.eval(read('assets/js/progressive-image.js'));
  if (file === 'members/module/quiz/index.html') {
    ['members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-occlusion-model.js', 'assets/js/quiz-flashcards.js', 'assets/js/quiz-occlusion.js'].forEach((name) => w.eval(read(name)));
  }
  w.eval(bundle);
  t.after(() => { w.NextMedUI.releaseWithin(w.document.body); w.close(); assert.deepEqual(errors, []); });
  return { w, d: w.document, evalFile: (name) => w.eval(read(name)), render: (name, props, host = w.document.getElementById('view')) => w.NextMedUI.render(name, host, props) };
}
async function input(w, node, value) {
  assert.ok(node, 'Control exists');
  const proto = node.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype : node.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value);
  node.dispatchEvent(new w.Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  await tick();
}

function attempt(questions) {
  return { attemptId: 'a1', status: 'active', revision: 1, answers: {}, flags: [], confirmedQuestionIds: [], timedOutQuestionIds: [], currentIndex: 0, highestReachedIndex: 0, totalQuestions: questions.length, questions,
    exam: { metadata: { name: 'Test' }, display: { mode: 'one' }, navigation: { allowFreeNavigation: true, allowBack: true, allowSkip: true, allowFlagging: true }, timing: { mode: 'none' }, security: {}, resultVisibility: {} } };
}

test('React exam controls preserve every answer shape and lock confirmed questions', async (t) => {
  const h = setup(t);
  const questions = [
    { questionId: 'single', type: 'single_choice', options: [{ answerId: 'a', text: 'A' }, { answerId: 'b', text: 'B' }] },
    { questionId: 'multiple', type: 'multiple_choice', options: [{ answerId: 'a', text: 'A' }, { answerId: 'b', text: 'B' }] },
    { questionId: 'text', type: 'short_text' }, { questionId: 'number', type: 'number' }, { questionId: 'open', type: 'open_answer' },
    { questionId: 'matching', type: 'matching', left: [{ pairId: 'l', text: 'L' }], right: [{ answerId: 'r', text: 'R' }] },
    { questionId: 'ordering', type: 'ordering', items: [{ itemId: 'a', text: 'A' }, { itemId: 'b', text: 'B' }] },
    { questionId: 'blanks', type: 'fill_blanks', template: 'H{{liczba}}O', blanks: [{ blankId: 'b1' }] }
  ].map((q) => ({ prompt: 'Treść', images: [], ...q }));
  const a = attempt(questions);
  let writes = 0;
  const props = { indices: questions.map((_, i) => i), attempt: a, typeLabel: (v) => v, getUrl: async () => '', onConfirm() {}, onAnswer(id, value) { writes++; a.answers[id] = value; } };
  assert.equal(h.render('exam-questions', props), true);
  const q = (id, selector) => h.d.querySelector(`[data-question-id="${id}"] ${selector}`);
  q('single', 'input[value="b"]').click(); await tick();
  q('multiple', 'input[value="a"]').click(); await tick();
  q('multiple', 'input[value="b"]').click(); await tick();
  await input(h.w, q('text', 'input'), 'komórka');
  await input(h.w, q('number', 'input'), '1,25');
  await input(h.w, q('open', 'textarea'), 'Opis reakcji H₂O');
  await input(h.w, q('matching', 'select'), 'r');
  q('ordering', '[aria-label="Przesuń niżej"]').click(); await tick();
  await input(h.w, q('blanks', 'input'), '2');
  assert.deepEqual(plain(a.answers), { single: 'b', multiple: ['a', 'b'], text: 'komórka', number: '1,25', open: 'Opis reakcji H₂O', matching: { l: 'r' }, ordering: ['b', 'a'], blanks: { b1: '2' } });
  assert.equal(writes, 9);
  h.render('exam-questions', { ...props, indices: [0] });
  h.render('exam-questions', { ...props, indices: [4] });
  assert.equal(q('open', 'textarea').value, 'Opis reakcji H₂O');
  a.confirmedQuestionIds = ['open'];
  h.render('exam-questions', { ...props, indices: [4] });
  assert.equal(q('open', 'textarea').disabled, true);
});

test('real exam controller keeps optimistic navigation and batches answers with React DOM', async (t) => {
  const h = setup(t, 'members/module/exam/index.html', '?exam=test&repo=glowne');
  const requests = [];
  h.w.ChemExamClient = { mutate(action, params) { return new Promise((resolve) => requests.push({ action, ...params.body, resolve })); } };
  const source = read('members/module/exam/script.js').replace("document.addEventListener('DOMContentLoaded', start);", 'window.testExam = { state, bind, initializeAttempt, renderAttempt, navigateTo };');
  h.w.eval(source);
  const api = h.w.testExam;
  const server = attempt(Array.from({ length: 6 }, (_, i) => ({ questionId: `q${i}`, type: 'short_text', prompt: `Pytanie ${i}` })));
  api.state.reference = { repositoryId: 'glowne', examId: 'test' };
  api.bind(); api.initializeAttempt(plain(server), false); api.renderAttempt();
  assert.equal(h.d.getElementById('exam-question-list').dataset.reactView, 'exam-questions');
  await input(h.w, h.d.querySelector('.exam-text-answer'), 'pierwsza');
  const first = api.navigateTo(1); await tick();
  await input(h.w, h.d.querySelector('.exam-text-answer'), 'druga');
  const latest = api.navigateTo(4); await tick();
  assert.equal(h.d.querySelector('.exam-question').dataset.questionIndex, '4');
  assert.equal(requests.length, 1);
  function respond(index) { const req = requests[index]; Object.assign(server.answers, req.answers); server.currentIndex = req.targetIndex; server.highestReachedIndex = Math.max(server.highestReachedIndex, req.targetIndex); server.revision++; req.resolve({ attempt: plain(server) }); }
  respond(0); await tick();
  assert.equal(h.d.querySelector('.exam-question').dataset.questionIndex, '4');
  assert.equal(requests.length, 2);
  respond(1); await Promise.all([first, latest]);
  assert.deepEqual(plain(api.state.attempt.answers), { q0: 'pierwsza', q1: 'druga' });
  assert.equal(api.state.dirtyQuestions.size, 0);
  assert.equal(h.d.querySelectorAll('#exam-navigator-grid button').length, 6);
});

test('quiz batches long lists, reveals unmounted required questions and retains answers', async (t) => {
  const h = setup(t);
  const questions = Array.from({ length: 80 }, (_, i) => ({ questionId: `q${i}`, type: 'text', prompt: `Pytanie ${i}`, points: 1, image: {} }));
  const props = { questions, answers: {}, results: {}, locked: false, getUrl: async () => '', onAnswer(id, value) { props.answers[id] = value; } };
  h.render('quiz-questions', props);
  assert.equal(h.d.querySelectorAll('fieldset').length, 24);
  await input(h.w, h.d.querySelector('[data-answer-text]'), 'zapamiętaj');
  h.d.querySelector('.react-list-more button').click(); await tick();
  assert.equal(h.d.querySelectorAll('fieldset').length, 48);
  h.render('quiz-questions', { ...props, revealId: 'q70' });
  assert.equal(h.d.querySelectorAll('fieldset').length, 72);
  assert.equal(h.d.querySelector('[data-answer-text]').value, 'zapamiętaj');
  h.render('quiz-questions', { ...props, locked: true, results: { q0: { reviewStatus: 'pending' } } });
  assert.equal(h.d.querySelector('[data-answer-text]').disabled, true);
  assert.match(h.d.querySelector('.quiz-player-feedback').textContent, /oczekuje na ocenę/);
  assert.equal(h.d.querySelector('fieldset').classList.contains('is-wrong'), false);
});

test('real quiz player submits open answers only on request, locks during grading and resets on retry', async (t) => {
  const h = setup(t, 'members/module/quiz/index.html', '?quiz=test&repo=glowne');
  let submit, posts = 0;
  const quiz = { metadata: { title: 'Quiz', description: '', cover: {} }, settings: { passingScore: 50, allowRetry: true, shuffleQuestions: false, showFeedback: true },
    questions: [{ questionId: 'open', type: 'open', prompt: 'Wyjaśnij', points: 5, required: true, gradingMode: 'manual', image: {} }] };
  h.w.fetch = async (_, options = {}) => {
    if (options.method === 'POST') { posts++; return new Promise((resolve) => { submit = () => resolve({ ok: true, json: async () => ({ attemptId: 'one', attemptNumber: 1, progressSaved: true, result: { gradingStatus: 'pending_review', pendingQuestionCount: 1, earned: 0, maximum: 5, percent: null, passed: null, results: [{ questionId: 'open', reviewStatus: 'pending' }] } }) }); }); }
    return { ok: true, json: async () => ({ quiz }) };
  };
  h.evalFile('members/module/quiz/script.js'); await tick();
  assert.equal(h.d.getElementById('quiz-player-form').dataset.reactView, 'quiz-questions');
  assert.equal(posts, 0);
  await input(h.w, h.d.querySelector('.quiz-player-open-answer'), 'Ręczna odpowiedź');
  h.d.getElementById('quiz-player-check').click(); await tick();
  assert.equal(posts, 1);
  assert.equal(h.d.querySelector('textarea').disabled, true);
  h.d.getElementById('quiz-player-check').click(); assert.equal(posts, 1);
  submit(); await tick();
  assert.match(h.d.getElementById('quiz-player-result').textContent, /ocen/);
  h.d.getElementById('quiz-player-retry').click(); await tick();
  assert.equal(h.d.querySelector('textarea').value, '');
  assert.equal(h.d.querySelector('textarea').disabled, false);
  assert.equal(posts, 1);
});

for (const react of [true, false]) test(`closed quiz is checked locally with its downloaded key (${react ? 'React' : 'native fallback'})`, async (t) => {
  const h = setup(t, 'members/module/quiz/index.html', '?quiz=local-test&repo=glowne');
  if (!react) h.w.NextMedUI = { ...h.w.NextMedUI, render: () => false };
  const model = require('../public/members/module/studio/quiz-model');
  const common = require('../netlify/quiz-common');
  const quiz = model.createQuiz({ quizId: 'local-test', metadata: { status: 'published' }, settings: { showFeedback: true, shuffleQuestions: false, passingScore: 60, allowRetry: true }, questions: [
    { questionId: 'single', type: 'single', points: 2, options: [{ optionId: 's-a', text: 'Poprawna', correct: true }, { optionId: 's-b', text: 'Błędna', correct: false }] },
    { questionId: 'multiple', type: 'multiple', points: 2, options: [{ optionId: 'm-a', text: 'Tlen', correct: true }, { optionId: 'm-b', text: 'Wodór', correct: true }, { optionId: 'm-c', text: 'Woda', correct: false }] },
    { questionId: 'boolean', type: 'true_false', points: 1 },
    { questionId: 'text', type: 'text', acceptedAnswers: ['tlen', 'O'], points: 1, explanation: 'To symbol pierwiastka.' }
  ] });
  const requests = [], progress = [];
  h.w.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), method: options.method || 'GET' });
    assert.equal(options.method || 'GET', 'GET', 'No grading or AI request for an objective quiz');
    return new Response(JSON.stringify({ quiz: common.publicDefinition(quiz), repositoryId: 'glowne' }));
  };
  h.w.ChemProgress = { load: async () => {}, materialId: () => 'quiz:glowne:local-test', record: () => null, update: async (value) => { progress.push(plain(value)); return {}; } };
  h.evalFile('members/module/quiz/script.js'); await tick();
  assert.equal(requests.length, 1);
  assert.match(h.d.getElementById('quiz-player-checking-mode').textContent, /na Twoim urządzeniu/);
  h.d.getElementById('quiz-player-check').click(); await tick();
  assert.equal(progress.length, 1, 'Missing required answers do not save a result');
  const field = (id) => h.d.querySelector(`[data-question-id="${id}"]`);
  field('single').querySelector('input[value="s-b"]').click();
  field('multiple').querySelector('input[value="m-a"]').click();
  field('multiple').querySelector('input[value="m-b"]').click();
  field('boolean').querySelector('input').click();
  await input(h.w, field('text').querySelector('[data-answer-text]'), 'azot');
  h.d.getElementById('quiz-player-check').click(); await tick();
  assert.equal(h.d.querySelector('#quiz-player-result > strong').textContent, '50%');
  assert.match(field('single').querySelector('[data-option-status="missed"]').textContent, /Poprawna/);
  assert.match(field('text').querySelector('[data-local-answer-key]').textContent, /tlen/);
  assert.match(field('text').querySelector('[data-local-answer-key]').textContent, /O/);
  assert.match(field('text').querySelector('.quiz-practice-feedback').textContent, /To symbol pierwiastka/);
  assert.equal(requests.length, 1);
  assert.equal(progress.length, 2);
  assert.equal(progress[1].details.attempts, 1);
  assert.equal(progress[1].details.scorePercent, 50);
  assert.equal(progress[1].details.completed, true);
  h.d.getElementById('quiz-player-retry').click(); await tick();
  assert.equal(h.d.querySelector('[data-local-answer-key]'), null);
  assert.equal(field('text').querySelector('[data-answer-text]').value, '');
  field('single').querySelector('input[value="s-b"]').click();
  field('multiple').querySelector('input[value="m-a"]').click();
  field('boolean').querySelector('input').click();
  await input(h.w, field('text').querySelector('[data-answer-text]'), 'azot');
  h.d.getElementById('quiz-player-check').click(); await tick();
  const expected = common.gradeQuiz(quiz, { single: ['s-b'], multiple: ['m-a'], boolean: [quiz.questions[2].options[0].optionId], text: 'azot' });
  assert.equal(h.d.querySelector('#quiz-player-result > strong').textContent, `${expected.percent}%`);
  assert.equal(progress[2].details.attempts, 2);
  assert.equal(requests.length, 1, 'Retry uses the same in-memory definition and answer key');
});

test('lazy media does not fetch offscreen or reload after a normal React update', async (t) => {
  const h = setup(t);
  const observers = [];
  h.w.IntersectionObserver = class { constructor(callback) { this.callback = callback; observers.push(this); } observe(node) { this.node = node; } disconnect() {} };
  let reads = 0;
  const props = { questions: [{ questionId: 'q', type: 'text', prompt: 'Obraz', image: { ref: 'photos/a.png' }, points: 1 }], answers: {}, results: {}, onAnswer() {}, getUrl: async () => { reads++; return 'blob:local'; } };
  h.render('quiz-questions', props); await tick(); assert.equal(reads, 0);
  observers[0].callback([{ isIntersecting: true }]); observers[0].callback([{ isIntersecting: true }]); await tick();
  assert.equal(reads, 1);
  h.render('quiz-questions', { ...props, answers: { q: 'x' } }); await tick();
  assert.equal(reads, 1);
  assert.equal(h.d.querySelector('img').getAttribute('src'), 'blob:local');
});

test('Studio tools use React search, keep links and dispatch editor navigation', async (t) => {
  const h = setup(t, 'members/module/studio/index.html');
  await tick();
  let mode;
  h.d.addEventListener('studio-select-mode', (event) => { mode = event.detail; });
  h.evalFile('members/module/studio/tool-picker.js');
  h.d.dispatchEvent(new h.w.Event('DOMContentLoaded')); await tick();
  assert.equal(h.d.getElementById('studio-tools').dataset.reactView, 'studio-tools');
  await input(h.w, h.d.getElementById('studio-tool-search'), 'edytor lekcji');
  assert.equal(h.d.querySelectorAll('.project-card').length, 1);
  h.d.querySelector('.project-card').click(); await tick(); assert.equal(mode, 'lesson');
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam'); assert.equal(mode, 'exam');
  await input(h.w, h.d.getElementById('studio-tool-search'), '');
  h.d.querySelector('[data-tool-filter="management"]').click(); await tick();
  assert.ok(h.d.querySelector('a[href="/members/module/studio/manage/?tab=payments"]'));
  const destinations=['/members/module/studio/notebook/','/members/module/studio/messages/','/members/module/contact/?staff=1'];
  const shortcuts=[...h.d.querySelectorAll('.studio-shortcuts a')];
  assert.deepEqual(shortcuts.map(a=>a.getAttribute('href')),destinations);
  assert.deepEqual([...h.d.querySelectorAll('.project-card')].slice(0,3).map(a=>a.getAttribute('href')),destinations);
  for (const [index,term] of ['ustawienia zeszytu','ustawienia wiadomosci','wiadomosci od kursantow'].entries()) {
    await input(h.w,h.d.getElementById('studio-tool-search'),term);
    assert.deepEqual([...h.d.querySelectorAll('.project-card')].map(a=>a.getAttribute('href')),[destinations[index]]);
  }
  assert.equal(h.d.getElementById('content-explorer').hidden, true);
  assert.ok(h.d.querySelector('.project-icon svg path'));
});

test('Studio exposes one website module and its main media tile opens the lesson library independently of the active repository', async t => {
  for (const fallback of [false, true]) {
    const opens = [];
    const h = await studio(t, {repositories: async () => [
      {id:'quizzes',label:'Quizy',default:true}, {id:'lessons',label:'Lekcje',lessonMedia:true}
    ]}, h => {
      if (fallback) h.w.NextMedUI = {...h.w.NextMedUI, render:()=>false};
      h.w.ChemMediaManager = {open:async options => opens.push(plain(options))};
    });
    const website = h.d.querySelectorAll('.project-card[href="/members/module/studio/landing/"]');
    assert.equal(website.length, 1);
    assert.match(website[0].textContent, /Strona i wygląd/);
    assert.equal(h.d.querySelectorAll('.project-card[href*="assets=1"], .project-card[href*="tab=landing"]').length, 0);
    assert.equal(h.d.querySelectorAll('#studio-tool-select option[value="assets"], #studio-tool-select option[value="landing-settings"]').length, 0);
    [...h.d.querySelectorAll('button.project-card')].find(card=>card.querySelector('strong')?.textContent === 'Obrazy lekcji').click(); await tick();
    assert.deepEqual(opens, [{lessonLibrary:true}], 'The media entry cannot inherit a quiz repository or unlock other material folders');
    h.d.dispatchEvent(new h.w.CustomEvent('studio-open-media')); await tick();
    assert.deepEqual(opens[1], {lessonLibrary:true});
    await input(h.w, h.d.getElementById('studio-tool-search'), 'logo obrazy');
    const visible = [...h.d.querySelectorAll('.project-card')].filter(card=>!card.hidden);
    assert.equal(visible.length, 1); assert.match(visible[0].textContent, /Strona i wygląd/);
  }
});

test('React lesson canvas folds long content and retains drag/action IDs and selected blocks', async (t) => {
  const h = setup(t);
  const slides = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, blocks: [{ id: `b${i}`, type: 'text', text: `Tekst ${i}` }] }));
  const props = { model: { slides }, selected: 's0', adapters: { title: (b) => b.text, subtitle: () => '', symbol: () => 'T', nested: (b) => b.blocks, slideTitle: (s) => s.id, slideSummary: () => '' } };
  h.render('studio-lesson', props); await tick();
  assert.equal(h.d.querySelectorAll('.lesson-slide').length, 60);
  assert.equal(h.d.querySelectorAll('.lesson-block').length, 1);
  h.d.querySelector('[aria-label="Zwiń treść slajdu"]').click(); await tick();
  assert.equal(h.d.querySelectorAll('.lesson-block').length, 0);
  h.render('studio-lesson', { ...props, selected: 'b59' }); await tick();
  assert.ok(h.d.querySelector('[data-lesson-block-id="b59"]'));
  assert.equal(h.d.querySelector('[data-lesson-block-id="b59"]').dataset.lessonSlideId, 's59');
  assert.ok(h.d.querySelector('[data-lesson-block-id="b59"] [data-lesson-action="duplicate"]'));
});

test('ENV React editor preserves secrets locally, supports provider, rename, clear and removal', async (t) => {
  const h = setup(t, 'members/module/studio/env/index.html');
  await tick();
  let requests = 0;
  h.w.fetch = async () => { requests++; throw new Error('No network allowed'); };
  h.evalFile('members/module/studio/env/env-model.js'); h.evalFile('members/module/studio/env/script.js');
  h.d.dispatchEvent(new h.w.Event('DOMContentLoaded')); await tick();
  assert.equal(h.d.getElementById('env-list').dataset.reactView, 'studio-env');
  const provider = [...h.d.querySelectorAll('.env-row')].find((row) => row.querySelector('.env-name').value === 'GIT_PROVIDER');
  await input(h.w, provider.querySelector('select'), 'gitea');
  h.d.getElementById('env-add').click(); await tick();
  const row = h.d.querySelector('.env-row:last-child');
  await input(h.w, row.querySelector('.env-name'), 'MY_PRIVATE_TOKEN');
  await input(h.w, row.querySelector('.env-value'), 'fixture-only-not-a-real-secret');
  assert.equal(row.querySelector('.env-value').type, 'password');
  assert.doesNotMatch(h.d.getElementById('env-output').value, /fixture-only/);
  row.querySelector('.reveal-button').click(); await tick();
  assert.equal(row.querySelector('.env-value').type, 'text');
  h.d.getElementById('env-clear').click(); await tick();
  assert.equal(row.querySelector('.env-value').value, '');
  row.querySelector('.remove-button').click(); await tick();
  assert.equal(row.isConnected, false);
  assert.equal(requests, 0);
});

test('shared runtime disposes detached roots and safely declines missing or legacy renderers', async (t) => {
  const h = setup(t);
  const host = h.d.getElementById('view');
  assert.equal(h.render('not-a-view', {}), false);
  h.render('quiz-result', { title: 'Wynik', score: '100%', message: 'Gotowe' });
  host.remove(); await tick(); assert.equal(host.dataset.reactView, undefined);
  h.d.body.append(host);
  h.w.history.replaceState(null, '', '?uiRenderer=legacy');
  assert.equal(h.render('quiz-result', {}), false);
});

async function studio(t, libraryOverrides = {}, prepare) {
  const h = setup(t, 'members/module/studio/index.html');
  if (prepare) prepare(h);
  await tick();
  h.w.ChemContentLibrary = {
    repositories: async () => [{ id: 'glowne', default: true, label: 'Główna' }],
    list: async () => [], search: (items, query) => items.filter((item) => `${item.title} ${item.filename}`.includes(query)),
    readQuestionBank: async () => ({ bank: { questions: [] }, sha: '' }), ...libraryOverrides
  };
  const files = ['assets/js/lesson-pdf.js','assets/js/lesson-board.js','assets/js/presentation-layout.js', 'assets/js/presentation-preview.js', 'assets/js/google-media.js', 'members/dashboard-parser.js', 'members/module/lesson/lesson-parser.js', 'assets/js/assessment-text.js', 'assets/js/quiz-practice.js', 'assets/js/quiz-occlusion-model.js', 'assets/js/quiz-flashcards.js', 'assets/js/quiz-occlusion.js', 'assets/js/study-scheduler.js',
    ...['paged-list', 'dashboard-model', 'contact-limits', 'lesson-model', 'answer-fields', 'prompt-model', 'exam-model', 'assessment-editor', 'presentation-model', 'quiz-csv', 'quiz-model', 'material-source', 'lesson-source', 'source-guides', 'guide-lesson', 'guide-presentation', 'guide-quiz', 'guide-exam', 'source-editor', 'exam-revisions', 'exam-builder', 'presentation-builder', 'quiz-builder', 'script', 'tool-picker'].map((file) => `members/module/studio/${file}.js`)];
  files.forEach(h.evalFile);
  h.d.dispatchEvent(new h.w.Event('DOMContentLoaded')); await tick();
  assert.equal(h.d.getElementById('studio-app').hidden, false, h.d.getElementById('access-state').textContent);
  return h;
}

test('Studio imports the four AI examples into editable drafts and rejects invalid replacements', async t => {
  const h = await studio(t);
  const { w, d } = h;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const get = id => d.getElementById(id);
  const area = get('source-textarea');
  const dialog = get('source-dialog');
  const apply = get('source-apply-button');
  const downloads = [];
  w.URL.createObjectURL = () => 'blob:example';
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
  let copied;
  d.execCommand = () => { copied = d.querySelector('#source-dialog textarea[readonly]:last-child')?.value; return true; };
  for (const mode of ['lesson', 'quiz', 'exam', 'presentation']) {
    await input(w, get('studio-tool-select'), mode);
    const open = () => d.querySelector('[data-source-shortcut="' + mode + '-source-button"]').click();
    d.querySelector('[data-source-shortcut="' + mode + '-instructions-button"]').click();
    assert.ok(dialog.open && area.readOnly && apply.hidden, mode);
    const guide = area.value;
    get('source-copy-button').click();
    await tick();
    assert.equal(copied, guide);
    get('source-download').click();
    assert.equal(downloads.pop(), 'Instrukcja_AI_' + w.ChemMaterialSource.names[mode] + '.txt');
    const sample = guide.split(/~~~~(?:md|json)\n/)[1].split('\n~~~~')[0];
    assert.ok(sample);
    dialog.close();
    open();
    assert.ok(dialog.open && !area.readOnly && !apply.hidden, mode);
    const before = area.value;
    area.value = mode === 'lesson' ? '' : '{';
    apply.click();
    assert.ok(dialog.open && get('source-dialog-status').textContent);
    dialog.close();
    open();
    assert.equal(area.value, before);
    const picker = get('source-file');
    Object.defineProperty(picker, 'files', { configurable: true, value: [{ name: 'sample', text: async () => sample }] });
    picker.dispatchEvent(new w.Event('change'));
    await tick();
    assert.equal(area.value, sample);
    apply.click();
    await tick();
    assert.equal(dialog.open, false, mode + ' ' + get('source-dialog-status').textContent);
    open();
    if (mode === 'lesson') assert.match(area.value, /# Dodawanie/);
    else {
      const updated = JSON.parse(area.value);
      assert.equal(updated[mode + 'Id'], JSON.parse(before)[mode + 'Id']);
      assert.deepEqual(updated.questions || updated.slides, JSON.parse(sample).questions || JSON.parse(sample).slides);
      if (mode === 'quiz') {
        updated.questions[0].options.forEach(option => { option.correct = false; });
        area.value = JSON.stringify(updated);
        apply.click();
        assert.ok(dialog.open);
      }
    }
    dialog.close();
  }
});

test('actual Studio boots all React workspaces, with local drafts and no changes to publication format', async (t) => {
  const h = await studio(t);
  for (const [mode, host, view] of [['dashboard', 'dashboard-canvas', 'studio-dashboard'], ['lesson', 'lesson-canvas', 'studio-lesson'], ['prompt', 'prompt-points-list', 'studio-prompt'], ['quiz', 'quiz-question-list', 'studio-quiz'], ['presentation', 'presentation-slide-list', 'studio-presentation-slides']]) {
    await input(h.w, h.d.getElementById('studio-tool-select'), mode);
    if (mode === 'prompt') await input(h.w, h.d.getElementById('prompt-format-select'), 'txt');
    assert.equal(h.d.getElementById(`${mode}-workspace`).hidden, false);
    assert.equal(h.d.getElementById(host)?.dataset.reactView, view, `${mode} is rendered by React`);
  }
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  assert.ok(h.d.querySelector('[data-react-view="studio-exam-list"]'));
  h.d.querySelector('[data-exam-action="add-question"]').click(); await tick();
  assert.ok(h.d.querySelector('.exam-question-editor'), 'Established rich question editor remains available');
  h.w.ChemExamBuilder.flush();
  const exam = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.ok(exam.questions.length > 0);
});

test('presentation slide thumbnails reflect their content and load image thumbnails only when visible', async t => {
  const h=setup(t),model=require('../public/members/module/studio/presentation-model.js'),observers=[],reads=[],revoked=[];
  h.w.IntersectionObserver=class { constructor(callback){this.callback=callback;observers.push(this);} observe(node){this.node=node;} disconnect(){} };
  h.w.URL.createObjectURL=()=> 'blob:small';h.w.URL.revokeObjectURL=url=>revoked.push(url);
  h.w.ChemContentLibrary={readMediaBlob:async input=>{reads.push(plain(input));return new h.w.Blob(['thumbnail']);}};
  const slide=model.createSlide({slideId:'slide-1',title:'Slajd z ilustracją',elements:[
    {elementId:'heading',type:'heading',content:'Tytuł slajdu',x:10,y:10,width:60,height:15},
    {elementId:'image',type:'image',ref:'photos/diagram.png',x:20,y:30,width:40,height:30},
    {elementId:'quiz',type:'quiz',question:'Pytanie',x:65,y:30,width:30,height:30}
  ]});
  const props={slides:[slide],selected:'slide-1',presentationId:'pres',repositoryId:'bio',aspectRatio:'4:3',onAction(){},onMove(){}};
  h.render('studio-presentation-slides',props);await tick();
  assert.match(h.d.querySelector('.presentation-slide-thumb').getAttribute('aria-label'),/Slajd z ilustracją/);
  assert.match(h.d.querySelector('.presentation-thumb-el-heading').textContent,/Tytuł slajdu/);
  assert.match(h.d.querySelector('.presentation-thumb-el-quiz').textContent,/Quiz/);
  assert.equal(h.d.querySelector('.presentation-slide-thumb').style.aspectRatio,'4 / 3');assert.equal(reads.length,0);
  observers[0].callback([{isIntersecting:true}]);await tick();await tick();
  assert.equal(reads[0].reference,'photos/diagram.png');assert.equal(reads[0].variant,'thumbnail');assert.equal(reads[0].materialId,'pres');
  assert.equal(h.d.querySelector('.presentation-thumb-image img').getAttribute('src'),'blob:small');
  h.render('studio-presentation-slides',{...props,slides:[]});await tick();assert.deepEqual(revoked,['blob:small']);
});

test('presentation tool menus retain insertion, contextual formatting, keyboard dismissal and saved advanced edits', async t => {
  const saved = [], h = await studio(t, { save: async (kind, input) => { saved.push(plain(input)); return { sha: 'b'.repeat(40) }; } });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'presentation');
  assert.equal(h.d.querySelector('[data-presentation-format="text"]').hidden, true);
  assert.equal(h.d.querySelector('[data-presentation-format="shape"]').hidden, true);
  h.d.querySelector('[data-presentation-add="heading"]').click(); await tick();
  assert.equal(h.d.querySelector('[data-presentation-format="text"]').hidden, false);
  assert.equal(h.d.querySelector('[data-presentation-format="shape"]').hidden, true);
  h.d.getElementById('presentation-btn-bold').click(); await tick();
  assert.equal(h.d.getElementById('presentation-btn-bold').getAttribute('aria-pressed'), 'true');
  const shapes = h.d.querySelector('[data-presentation-add="circle"]').closest('details'); shapes.open = true; await tick();
  h.d.querySelector('[data-presentation-add="circle"]').click(); await tick();
  assert.equal(shapes.open, false); assert.equal(h.d.querySelector('[data-presentation-format="shape"]').hidden, false);
  assert.equal(h.d.querySelector('[data-presentation-format="text"]').hidden, true);
  const arrangement = h.d.querySelector('.presentation-arrange-menu'); arrangement.open = true; await tick();
  arrangement.querySelector('summary').dispatchEvent(new h.w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }));
  assert.equal(arrangement.open, false); assert.equal(h.d.activeElement, arrangement.querySelector('summary'));
  assert.ok(h.d.querySelector('#presentation-canvas .is-selected'));
  h.d.querySelector('[data-property-section="geometry"]').open = true; await tick();
  await input(h.w, h.d.querySelector('#presentation-properties [data-presentation-field="x"]'), '18');
  h.d.querySelector('#presentation-properties [data-presentation-field="x"]').dispatchEvent(new h.w.Event('change', { bubbles: true })); await tick();
  assert.equal(h.d.querySelector('[data-property-section="geometry"]').open, true);
  h.d.querySelector('[data-presentation-add="contact"]').click(); await tick();
  assert.ok(!h.d.querySelector('#presentation-properties [data-presentation-field="href"]'));
  await input(h.w, h.d.querySelector('#presentation-properties [data-presentation-field="label"]'), 'Napisz do nas');
  await input(h.w, h.d.querySelector('#presentation-properties [data-presentation-field="contactDaily"]'), '2');
  h.d.querySelector('[data-presentation-action="save"]').click(); await tick();
  assert.equal(saved.length, 1);
  const result = JSON.parse(saved[0].content);
  assert.ok(result.slides.flatMap(slide => slide.elements).some(element => element.shape === 'circle' && element.x === 18));
  assert.ok(result.slides.flatMap(slide => slide.elements).some(element => element.type === 'contact' && element.label === 'Napisz do nas' && element.contactDaily === 2));
  assert.equal(h.d.querySelectorAll('#presentation-slide-list [aria-current="step"]').length, 1);
  assert.match(h.d.getElementById('presentation-slide-position').textContent, /Slajd 1 z/);
});

test('presentation quiz answers can be added and removed while retaining a valid correct answer', async t => {
  const h=await studio(t);await input(h.w,h.d.getElementById('studio-tool-select'),'presentation');
  h.d.querySelector('[data-presentation-add="quiz"]').click();await tick();
  const count=()=>h.d.querySelectorAll('[data-presentation-field^="quizOpt"]').length;
  assert.equal(count(),4);h.d.querySelector('[data-presentation-property-action="quiz-add"]').click();await tick();assert.equal(count(),5);
  h.d.querySelector('[data-presentation-property-action="quiz-remove-0"]').click();await tick();
  assert.equal(count(),4);assert.equal(h.d.querySelector('[data-presentation-field="quizCorrectIndex"]').value,'0');
  while(count()>2){h.d.querySelector('[data-presentation-property-action="quiz-remove-0"]').click();await tick();}
  assert.ok(h.d.querySelector('[data-presentation-property-action="quiz-remove-0"]').disabled);
  const draft=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  const quiz=draft.slides.flatMap(slide=>slide.elements).find(el=>el.type==='quiz');assert.equal(quiz.options.length,2);assert.equal(quiz.options.filter(option=>option.correct).length,1);
});

test('presentation quiz text is edited directly without replacing the focused box and publishes new answer types', async t => {
  let saved;
  const h=await studio(t,{save:async(kind,value)=>{saved=JSON.parse(value.content);return{sha:'a'.repeat(40)};},readPresentation:async()=>({content:JSON.stringify(saved),sha:'a'.repeat(40)})});
  await input(h.w,h.d.getElementById('studio-tool-select'),'presentation');h.d.querySelector('[data-presentation-add="quiz"]').click();await tick();
  const edit=(node,value)=>{node.focus();node.textContent=value;node.dispatchEvent(new h.w.Event('input',{bubbles:true}));node.blur();};
  const question=h.d.querySelector('.presentation-quiz-q-preview');edit(question,'Wpisane pytanie na slajdzie');
  assert.equal(h.d.querySelector('.presentation-quiz-q-preview'),question);assert.equal(h.d.querySelector('[data-presentation-field="question"]').value,'Wpisane pytanie na slajdzie');
  const option=h.d.querySelector('.presentation-quiz-opt-preview [contenteditable=true]');edit(option,'Pierwsza odpowiedź wpisana na slajdzie');
  assert.equal(h.d.querySelector('[data-presentation-field="quizOpt0"]').value,'Pierwsza odpowiedź wpisana na slajdzie');
  await input(h.w,h.d.querySelector('.presentation-quiz-inline-toolbar select'),'multiple_choice');
  const checks=h.d.querySelectorAll('.presentation-quiz-opt-preview input');checks[1].click();await tick();
  assert.equal(h.d.querySelectorAll('.presentation-quiz-opt-preview input:checked').length,2);
  await input(h.w,h.d.querySelector('.presentation-quiz-inline-toolbar select'),'short_text');
  edit(h.d.querySelector('.presentation-quiz-key-preview'),'Woda');
  const variants=h.d.querySelector('.presentation-answer-variants');
  assert.equal(variants.querySelector('input').value,'Woda');
  [...variants.querySelectorAll('button')].find(el=>el.textContent.includes('Dodaj wariant')).click();
  await input(h.w,variants.querySelectorAll('input')[1],'H2O');
  h.d.querySelector('[data-presentation-action="publish"]').click();await tick();await tick();
  assert.ok(saved);assert.equal(saved.slides.flatMap(slide=>slide.elements).find(el=>el.type==='quiz').quizType,'short_text');
  assert.deepEqual(saved.slides.flatMap(slide=>slide.elements).find(el=>el.type==='quiz').acceptedAnswers,['Woda','H2O']);
  await h.w.ChemPresentationBuilder.openAsset({filename:saved.presentationId,repositoryId:'glowne'});await tick();
  h.d.querySelector('.presentation-element.is-quiz').dispatchEvent(new h.w.MouseEvent('pointerdown',{button:0,bubbles:true}));h.w.dispatchEvent(new h.w.MouseEvent('pointerup',{bubbles:true}));
  assert.equal(h.d.querySelector('.presentation-quiz-key-preview').textContent,'Woda');
  await input(h.w,h.d.querySelector('.presentation-quiz-inline-toolbar select'),'open_answer');
  assert.ok(h.d.querySelector('.presentation-quiz-open-preview'));assert.equal(h.d.querySelector('[data-presentation-field="quizOpt0"]'),null);
});

test('presentation image dragging keeps DOM and decoded images stable, supports cancel and avoids native image ghosts', async t => {
  const model=require('../public/members/module/studio/presentation-model.js');
  const seed=model.createPresentation({presentationId:'drag-image',slides:[{slideId:'one',elements:[{elementId:'image',type:'image',ref:'photos/a.png',x:10,y:15,width:30,height:30},{elementId:'quiz',type:'quiz',question:'Kliknij i edytuj',x:55,y:10,width:40,height:60}]}]});
  const reads=[];
  const h=await studio(t,{readPresentation:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readMediaBlob:async owner=>{reads.push(owner);return new h.w.Blob(['image']);}});
  h.w.URL.createObjectURL=()=> 'blob:decoded';h.w.URL.revokeObjectURL=()=>{};h.w.CSS={escape:value=>value};
  await input(h.w,h.d.getElementById('studio-tool-select'),'presentation');await h.w.ChemPresentationBuilder.openAsset({filename:'drag-image',repositoryId:'glowne'});await tick();await tick();
  const canvas=h.d.getElementById('presentation-canvas');canvas.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
  let node=canvas.querySelector('[data-element-id=image]'),image=node.querySelector('img');assert.ok(image);
  const textBox=canvas.querySelector('.presentation-quiz-q-preview');textBox.focus();assert.equal(h.d.activeElement,textBox);
  const dispatch=(target,type,x,y,extra={})=>target.dispatchEvent(new h.w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y,...extra}));
  dispatch(image,'pointerdown',100,100);dispatch(h.w,'pointermove',250,150,{altKey:true});dispatch(h.w,'pointerup',250,150);
  assert.notEqual(h.d.activeElement,textBox);
  assert.equal(canvas.querySelector('[data-element-id=image]'),node);assert.equal(node.querySelector('img'),image);
  assert.equal(node.style.left,'25%');assert.equal(node.style.top,'25%');assert.equal(image.getAttribute('src'),'blob:decoded');
  const ghost=new h.w.Event('dragstart',{bubbles:true,cancelable:true});image.dispatchEvent(ghost);assert.equal(ghost.defaultPrevented,true);
  const readCount=reads.length;dispatch(image,'pointerdown',250,150);dispatch(h.w,'pointerup',250,150);await tick();assert.equal(reads.length,readCount);assert.equal(node.querySelector('img'),image);
  dispatch(image,'pointerdown',250,150);dispatch(h.w,'pointermove',400,250);h.w.dispatchEvent(new h.w.Event('pointercancel'));await tick();
  node=canvas.querySelector('[data-element-id=image]');assert.equal(node.style.left,'25%');assert.equal(node.style.top,'25%');
  h.d.querySelector('[data-presentation-action="undo"]').click();await tick();node=canvas.querySelector('[data-element-id=image]');assert.equal(node.style.left,'10%');assert.equal(node.style.top,'15%');
  dispatch(node,'pointerdown',100,100,{shiftKey:true});dispatch(h.w,'pointermove',300,120,{shiftKey:true,altKey:true});dispatch(h.w,'pointerup',300,120);assert.equal(node.style.top,'15%');assert.equal(node.style.left,'30%');
});

test('a picture dropped on a presentation lands near the drop point with its own image proportions', async t => {
  const h=await studio(t,{save:async()=>({sha:'a'.repeat(40)}),readMediaBlob:async()=>new h.w.Blob(['image'])});
  h.w.URL.createObjectURL=()=> 'blob:dropped';h.w.URL.revokeObjectURL=()=>{};
  h.w.ChemMediaManager={uploadImage:async()=>({reference:'photos/drop.svg',filename:'drop.svg',width:600,height:600}),chooseThumbnails:async()=>false};
  await input(h.w,h.d.getElementById('studio-tool-select'),'presentation');
  const canvas=h.d.getElementById('presentation-canvas');canvas.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
  const event=new h.w.MouseEvent('drop',{bubbles:true,cancelable:true,clientX:300,clientY:200});
  Object.defineProperty(event,'dataTransfer',{value:{files:[new h.w.File(['svg'],'drop.svg',{type:'image/svg+xml'})]}});canvas.dispatchEvent(event);await tick();await tick();
  assert.ok(event.defaultPrevented);const draft=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  const image=draft.slides.flatMap(slide=>slide.elements).find(el=>el.type==='image');assert.ok(image);assert.equal(image.x,10.3125);assert.equal(image.y,5);assert.equal(image.width,39.375);assert.equal(image.height,70);
});

test('a slow full presentation image replaces the source after decoding while preserving the thumbnail node', async t => {
  const model=require('../public/members/module/studio/presentation-model.js'),pending=[];let deliver;
  const seed=model.createPresentation({presentationId:'progressive',slides:[{slideId:'one',elements:[{elementId:'image',type:'image',ref:'photos/a.png'}]}]});
  const h=await studio(t,{readPresentation:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readMediaProgressively:async(input,show)=>{deliver=show;show(new h.w.Blob(['small']),{thumbnail:true});}});
  let url=0;h.w.URL.createObjectURL=()=>`blob:image-${++url}`;h.w.URL.revokeObjectURL=()=>{};
  h.w.HTMLImageElement.prototype.decode=function(){const image=this;return new Promise(resolve=>pending.push({src:image.getAttribute('src'),resolve}));};
  await input(h.w,h.d.getElementById('studio-tool-select'),'presentation');await h.w.ChemPresentationBuilder.openAsset({filename:'progressive',repositoryId:'glowne'});await tick();
  assert.equal(pending.length,1);pending[0].resolve();await tick();
  const image=h.d.querySelector('#presentation-canvas img');assert.ok(image);const small=image.getAttribute('src');
  deliver(new h.w.Blob(['full']),{thumbnail:false});await tick();assert.equal(pending.length,2);assert.equal(image.getAttribute('src'),small);
  pending[1].resolve();await tick();assert.equal(h.d.querySelector('#presentation-canvas img'),image);assert.notEqual(image.getAttribute('src'),small);
});

test('actual quiz builder React controls save edits, duplicate once and preserve answer editor events', async (t) => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  await input(h.w, h.d.querySelector('[data-quiz-field="prompt"]'), 'Zmieniona treść');
  await input(h.w, h.d.querySelector('[data-quiz-field="points"]'), '3.5');
  await input(h.w, h.d.querySelector('[data-quiz-field="optionText"]'), 'Poprawiona odpowiedź');
  h.d.querySelector('[data-quiz-field="contactEnabled"]').click(); await tick();
  const weekly = h.d.querySelector('[data-quiz-field="contactWeekly"]');
  assert.equal(weekly.closest('details').hidden, false);
  await input(h.w, weekly, '4');
  const allContact = h.d.getElementById('quiz-contact-all');
  assert.equal(allContact.checked || allContact.indeterminate, true);
  const original = h.d.querySelectorAll('.quiz-question-card').length;
  h.d.querySelector('[data-quiz-action="duplicate"]').click(); await tick();
  assert.equal(h.d.querySelectorAll('.quiz-question-card').length, original + 1);
  h.w.ChemQuizBuilder.flush();
  const quiz = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.equal(quiz.questions[0].prompt, 'Zmieniona treść');
  assert.equal(quiz.questions[0].contactEnabled, true);
  assert.equal(quiz.questions[1].contactEnabled, true);
  assert.equal(quiz.questions[0].contactWeekly, 4);
  assert.equal(quiz.questions[1].contactWeekly, 4);
  assert.equal(quiz.questions[0].points, 3.5);
  assert.equal(quiz.questions[0].options[0].text, 'Poprawiona odpowiedź');
  assert.notEqual(quiz.questions[0].questionId, quiz.questions[1].questionId);
  allContact.click(); await tick();
  assert.ok([...h.d.querySelectorAll('[data-quiz-field="contactEnabled"]')].every(input => input.checked === allContact.checked));
});

test('Studio creates a deck, edits both faces, replaces/removes images and publishes with the current course', async (t) => {
  const saved = [], images = [];
  const h = await studio(t, {
    save: async (kind, value) => { saved.push({ kind, ...plain(value) }); return { sha: 'a'.repeat(40) }; },
    readMediaBlob: async (value) => { images.push(value); return new Blob(['fixture']); }
  });
  h.w.URL.createObjectURL = () => 'blob:https://course.example/image'; h.w.URL.revokeObjectURL = () => {};
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Kurs chemii' }] } }));
  let selection;
  h.w.ChemMediaManager = { open: async (options) => { selection = options; } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  assert.equal(h.d.getElementById('quiz-mode').value, 'deck');
  await input(h.w, h.d.getElementById('quiz-course'), 'course');
  await input(h.w, h.d.getElementById('quiz-id'), 'fiszki-biologia');
  await input(h.w, h.d.getElementById('quiz-title'), 'Białka — fiszki');
  h.d.querySelector('[data-quiz-field="contactEnabled"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-quiz-field="contactMonthly"]'), '8');
  await input(h.w, h.d.querySelector('[data-quiz-field="frontText"]'), '**Co buduje białko?**\nPodaj nazwę.');
  await input(h.w, h.d.querySelector('[data-quiz-field="backText"]'), 'Aminokwasy.');
  for (const side of ['front', 'back']) {
    h.d.querySelector(`[data-quiz-action="add-flashcard-media"][data-side="${side}"]`).click(); await tick();
    assert.equal(selection.scope, 'shared', 'Unsaved decks use the existing shared library');
    selection.onSelect({ reference: `assets/shared/${side}.png`, filename: `${side}.png` }); await tick();
  }
  h.d.querySelector('[data-quiz-action="replace-flashcard-media"][data-side="front"]').click(); await tick();
  selection.onSelect({ reference: 'assets/shared/replaced.webp', filename: 'replaced.webp' }); await tick();
  h.d.querySelector('[data-quiz-action="remove-flashcard-media"][data-side="back"]').click(); await tick();
  h.d.querySelector('[data-quiz-action="duplicate"]').click(); await tick();
  const before = h.d.querySelector('.quiz-question-card').dataset.questionId;
  h.d.querySelector('[data-quiz-action="down"]').click(); await tick();
  assert.notEqual(h.d.querySelector('.quiz-question-card').dataset.questionId, before);
  h.d.getElementById('quiz-active').click(); await tick();
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(saved.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  assert.equal(saved[0].kind, 'quiz');
  const deck = JSON.parse(saved[0].content);
  assert.equal(deck.questions[0].contactEnabled, true);
  assert.equal(deck.questions[0].contactMonthly, 8);
  assert.equal(deck.mode, 'deck'); assert.equal(deck.metadata.courseId, 'course');
  assert.equal(deck.metadata.active, false); assert.equal(deck.metadata.status, 'published');
  assert.equal(deck.questions[0].front.images[0].ref, 'assets/shared/replaced.webp');
  assert.deepEqual(deck.questions[0].back.images, []);
  assert.equal(deck.questions[0].back.text, 'Aminokwasy.');
  assert.ok(images.some((image) => image.reference === 'assets/shared/replaced.webp'));
  assert.ok(h.d.querySelector('#quiz-deck-link a[href*="preview=1"]'));
});

test('Studio configures and previews deck intervals, rejects invalid relations and publishes the selected algorithm settings', async t => {
  const saved = [], h = await studio(t, { save: async (kind, value) => { saved.push({ kind, ...plain(value) }); return { sha: 'a'.repeat(40) }; } });
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Kurs' }] } }));
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  await input(h.w, h.d.getElementById('quiz-course'), 'course');
  await input(h.w, h.d.querySelector('[data-quiz-field="frontText"]'), 'Pytanie');
  await input(h.w, h.d.querySelector('[data-quiz-field="backText"]'), 'Odpowiedź');
  const panel = h.d.querySelector('.quiz-scheduler-settings'); assert.equal(panel.hidden, false); panel.open = true;
  const originalId = h.d.querySelector('.quiz-question-card').dataset.questionId;
  async function change(key, value) {
    const field = panel.querySelector(`[data-study-setting="${key}"]`);
    await input(h.w, field, String(value)); field.dispatchEvent(new h.w.Event('change', { bubbles: true })); await tick();
  }
  for (const [key, value] of Object.entries({ againMinutes: 5, hardMinutes: 120, goodDays: 4, easyDays: 6, intervalMultiplier: 1.5, maxIntervalDays: 730 })) await change(key, value);
  assert.match(panel.querySelector('tbody').textContent, /5 min/); assert.match(panel.querySelector('tbody').textContent, /4 dni/);
  await change('easyDays', 2); assert.ok(panel.querySelector('.quiz-scheduler-status.is-error'));
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(saved.length, 0); assert.match(h.d.getElementById('quiz-builder-status').textContent, /odstępy powtórek/);
  await change('easyDays', 6); h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(saved.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  const quiz = JSON.parse(saved[0].content);
  assert.deepEqual(quiz.settings.studySchedule, { againMinutes: 5, hardMinutes: 120, goodDays: 4, easyDays: 6, intervalMultiplier: 1.5, maxIntervalDays: 730 });
  assert.equal(quiz.questions[0].questionId, originalId);
  panel.querySelector('button').click(); await tick(); h.w.ChemQuizBuilder.flush();
  const local = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.deepEqual(local.settings.studySchedule, plain(h.w.ChemStudyScheduler.DEFAULT_SETTINGS));
  assert.equal(saved.length, 1, 'Resetting the form never changes the published deck without an explicit save');
});

test('scheduler numeric edits save on Cmd/Ctrl+S without blur and invalid unfinished drafts survive reopening', async t => {
  const saved = [], save = async (kind, value) => { saved.push({ kind, ...plain(value) }); return { sha: 'b'.repeat(40) }; };
  const h = await studio(t, { save });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  const field = h.d.querySelector('[data-study-setting="againMinutes"]'); field.focus();
  const nativeInput = value => {
    Object.getOwnPropertyDescriptor(h.w.HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new h.w.Event('input', { bubbles: true }));
  };
  const shortcut = async modifier => {
    field.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 's', [modifier]: true, bubbles: true, cancelable: true })); await tick();
  };
  nativeInput('5'); await shortcut('metaKey');
  assert.equal(saved.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  assert.equal(JSON.parse(saved[0].content).settings.studySchedule.againMinutes, 5);
  assert.equal(h.d.activeElement, field, 'Saving does not replace or blur the number field');
  nativeInput('99'); await shortcut('ctrlKey');
  assert.equal(saved.length, 1, 'An invalid unblurred value must not publish the previous valid configuration');
  assert.equal(field.getAttribute('aria-invalid'), 'true');
  h.w.dispatchEvent(new h.w.PageTransitionEvent('pagehide'));
  const local = h.w.localStorage.getItem('chemdisk.studio.quiz.v1');
  assert.equal(JSON.parse(local).settings.studySchedule.againMinutes, 99);
  const restored = await studio(t, { save }, h2 => { h2.w.localStorage.setItem('chemdisk.studio.quiz.v1', local); });
  await input(restored.w, restored.d.getElementById('studio-tool-select'), 'quiz');
  const reopened = restored.d.querySelector('[data-study-setting="againMinutes"]');
  assert.equal(reopened.value, '99'); assert.equal(reopened.getAttribute('aria-invalid'), 'true');
  assert.equal(restored.d.getElementById('quiz-id').value, JSON.parse(local).quizId);
  assert.equal(restored.d.querySelector('.quiz-question-card').dataset.questionId, JSON.parse(local).questions[0].questionId);
  Object.getOwnPropertyDescriptor(restored.w.HTMLInputElement.prototype, 'value').set.call(reopened, '3');
  reopened.dispatchEvent(new restored.w.Event('input', { bubbles: true }));
  reopened.dispatchEvent(new restored.w.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })); await tick();
  assert.equal(saved.length, 2); assert.equal(JSON.parse(saved[1].content).settings.studySchedule.againMinutes, 3);
  Object.getOwnPropertyDescriptor(restored.w.HTMLInputElement.prototype, 'value').set.call(reopened, '');
  reopened.dispatchEvent(new restored.w.Event('input', { bubbles: true }));
  reopened.dispatchEvent(new restored.w.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })); await tick();
  assert.equal(saved.length, 2, 'An unfinished empty numeric field cannot save the previous value either');
  restored.w.dispatchEvent(new restored.w.PageTransitionEvent('pagehide'));
  const unfinished = restored.w.localStorage.getItem('chemdisk.studio.quiz.v1');
  assert.equal(JSON.parse(unfinished).settings.studySchedule.againMinutes, null);
  const emptyDraft = await studio(t, { save }, h3 => { h3.w.localStorage.setItem('chemdisk.studio.quiz.v1', unfinished); });
  await input(emptyDraft.w, emptyDraft.d.getElementById('studio-tool-select'), 'quiz');
  const empty = emptyDraft.d.querySelector('[data-study-setting="againMinutes"]');
  assert.equal(empty.value, ''); assert.equal(empty.getAttribute('aria-invalid'), 'true');
  assert.equal(emptyDraft.d.querySelector('.quiz-question-card').dataset.questionId, JSON.parse(unfinished).questions[0].questionId);
});

test('Studio fx targets every quiz educational field and publishes a mixed deck with choice images and text tolerances', async (t) => {
  const saved = [];
  const h = await studio(t, { save: async (kind, value) => { saved.push({ kind, ...plain(value) }); return { sha: 'c'.repeat(40) }; }, readMediaBlob: async () => new Blob(['fixture']) });
  h.w.MathJax = { typesetClear() {}, typesetPromise: async () => {} };
  h.w.URL.createObjectURL = () => 'blob:https://course.example/practice'; h.w.URL.revokeObjectURL = () => {};
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Biologia' }] } }));
  let media;
  h.w.ChemMediaManager = { open: async (options) => { media = options; } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  await input(h.w, h.d.getElementById('quiz-course'), 'course');
  const formula = '\\ce{H2O} + \\alpha';
  async function insertEquation(control) {
    assert.ok(control); control.focus(); control.setSelectionRange(0, 0);
    const field = control.closest('label');
    const button = field.querySelector('.assessment-equation-trigger') || field.parentElement.querySelector('.assessment-equation-trigger');
    assert.ok(button, 'Every educational field has fx'); button.click(); await tick();
    const dialog = h.d.querySelector('.assessment-equation-dialog'); assert.ok(dialog);
    await input(h.w, dialog.querySelector('textarea[aria-label="Wzór matematyczny"]'), formula);
    assert.ok(dialog.querySelector('[aria-label="Podgląd równania"] [data-assessment-math]'));
    dialog.querySelector('[aria-label="Wstaw do wybranego pola"]').click(); await tick();
    assert.equal(h.d.querySelector('.assessment-equation-dialog'), null); assert.ok(control.value.startsWith(`\\(${formula}\\)`));
  }
  for (const name of ['frontText', 'backText', 'explanation']) await insertEquation(h.d.querySelector(`[data-quiz-field="${name}"]`));
  for (const type of ['single', 'multiple', 'text']) {
    const add = h.d.querySelector(`[data-quiz-add="${type}"]`); assert.equal(add.hidden, false); add.click(); await tick();
    const card = () => h.d.querySelector('.quiz-question-card:last-child');
    if (!card().querySelector('[data-quiz-field="prompt"]')) { card().querySelector('.quiz-question-actions > button').click(); await tick(); }
    await insertEquation(card().querySelector('[data-quiz-field="prompt"]'));
    await insertEquation(card().querySelector('[data-quiz-field="explanation"]'));
    if (type === 'text') {
      await insertEquation(card().querySelector('.answer-configurator textarea'));
      await input(h.w, card().querySelector('.quiz-text-tolerances select'), '2');
    } else {
      await insertEquation(card().querySelector('[data-quiz-field="optionText"]'));
      card().querySelector('[data-quiz-action="option-media"]').click(); await tick();
      assert.equal(media.scope, 'shared'); media.onSelect({ reference: 'assets/shared/option.png', filename: 'Opcja.png' }); await tick();
      assert.ok(card().querySelector('.quiz-option-media img'));
      card().querySelector('[data-quiz-action="option-media"]').click(); await tick();
      media.onSelect({ reference: 'assets/shared/replaced-option.webp', filename: 'Zmieniona.webp' }); await tick();
      if (type === 'single') {
        for (let i = 0; i < 2; i++) { card().querySelector('[data-quiz-action="add-option"]').click(); await tick(); }
        assert.equal(card().querySelector('[data-quiz-action="add-option"]'), null);
        assert.equal(card().querySelectorAll('.quiz-option-row').length, 6);
      } else { card().querySelectorAll('[data-quiz-correct]')[1].click(); await tick(); }
    }
  }
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(saved.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  const value = JSON.parse(saved[0].content);
  assert.deepEqual(value.questions.map((q) => q.type), ['flashcard', 'single', 'multiple', 'text']);
  for (const question of value.questions) {
    assert.ok(question.prompt.startsWith(`\\(${formula}\\)`));
    assert.ok(question.explanation.startsWith(`\\(${formula}\\)`));
  }
  assert.equal(value.questions[2].options.filter((option) => option.correct).length, 2);
  assert.equal(value.questions[1].options[0].image.ref, 'assets/shared/replaced-option.webp');
  assert.ok(value.questions[1].options[0].text.startsWith(`\\(${formula}\\)`));
  assert.ok(value.questions[3].acceptedAnswers[0].startsWith(`\\(${formula}\\)`));
  assert.equal(value.questions[3].textCompare.maxTypos, 2);
  assert.equal(require('../netlify/quiz-common').validateDefinition(value).valid, true);
});

test('Studio publishes occlusion through the existing image picker, previews masks and confirms replacement', async (t) => {
  const writes = [], images = [];
  const h = await studio(t, { save: async (kind, value) => { writes.push({ kind, ...plain(value) }); return { sha: 'c'.repeat(40) }; }, readMediaBlob: async (value) => { images.push(value); return new Blob(['fixture']); } });
  h.w.MathJax = { typesetClear() {}, typesetPromise: async () => {} };
  h.w.URL.createObjectURL = () => 'blob:https://course.example/masks'; h.w.URL.revokeObjectURL = () => {};
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Histologia' }] } }));
  let media;
  h.w.ChemMediaManager = { open: async (options) => { media = options; } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  await input(h.w, h.d.getElementById('quiz-course'), 'course');
  h.d.querySelector('[data-quiz-add="image_occlusion"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-quiz-field="frontText"]'), 'Wstęp');
  await input(h.w, h.d.querySelector('[data-quiz-field="backText"]'), 'Powtórka');
  h.d.querySelector('.io-editor .io-toolbar button').click(); await tick();
  assert.equal(media.scope, 'shared');
  media.onSelect({ reference: 'assets/shared/histologia.webp', filename: 'Tkanka' }); await tick();
  h.d.querySelector('[data-io-add]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-io-coordinate="x"]'), '22');
  h.d.querySelector('[data-io-coordinate="x"]').dispatchEvent(new h.w.Event('change', { bubbles: true })); await tick();
  const answer = h.d.querySelector('[aria-label="Odpowiedź maski (opcjonalnie)"]');
  await input(h.w, answer, 'Jądro komórkowe: '); answer.focus(); answer.setSelectionRange(answer.value.length, answer.value.length);
  answer.closest('.quiz-math-field').querySelector('.assessment-equation-trigger').click(); await tick();
  const dialog = h.d.querySelector('.assessment-equation-dialog');
  await input(h.w, dialog.querySelector('textarea[aria-label="Wzór matematyczny"]'), '\\alpha + \\beta');
  dialog.querySelector('[aria-label="Wstaw do wybranego pola"]').click(); await tick();
  await input(h.w, h.d.querySelector('[aria-label="Wyjaśnienie maski (opcjonalnie)"]'), '**Opis**\nDrugi wiersz.');
  await input(h.w, h.d.querySelector('[data-occlusion-mode]'), 'all');
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(writes.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  const value = JSON.parse(writes[0].content), q = value.questions[1];
  assert.equal(q.type, 'image_occlusion'); assert.equal(q.image.ref, 'assets/shared/histologia.webp');
  assert.equal(q.occlusion.masks[0].x, .22); assert.equal(q.occlusion.mode, 'all');
  assert.equal(q.occlusion.masks[0].answer, 'Jądro komórkowe: \\(\\alpha + \\beta\\)');
  assert.equal(require('../netlify/quiz-common').validateDefinition(value).valid, true);
  assert.ok(images.some((image) => image.reference === 'assets/shared/histologia.webp'));
  h.w.confirm = () => false;
  h.d.querySelector('.io-editor .io-toolbar button').click(); await tick();
  media.onSelect({ reference: 'assets/shared/new.webp', filename: 'Nowy' }); await tick();
  h.w.ChemQuizBuilder.flush();
  let draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.equal(draft.questions[1].image.ref, q.image.ref); assert.equal(draft.questions[1].occlusion.masks.length, 1);
  h.w.confirm = () => true;
  media.onSelect({ reference: 'assets/shared/new.webp', filename: 'Nowy' }); await tick();
  h.w.ChemQuizBuilder.flush(); draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.equal(draft.questions[1].image.ref, 'assets/shared/new.webp'); assert.deepEqual(draft.questions[1].occlusion.masks, []);
});

function pasteImage(h, target, file, itemsOnly = false) {
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: itemsOnly ? [] : [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }] } });
  target.dispatchEvent(event);
  return event;
}

async function occlusionUploadStudio(t, overrides = {}) {
  const uploads = [];
  const h = await studio(t, {
    uploadMedia: async (value) => { uploads.push(plain(value)); return { reference: `${value.scope === 'local' ? 'photos' : 'assets/shared'}/${value.filename}` }; },
    readMediaBlob: async () => new Blob(['fixture']), ...overrides
  });
  h.w.URL.createObjectURL = () => 'blob:https://course.example/fixture'; h.w.URL.revokeObjectURL = () => {};
  h.w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  h.w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new h.w.Event('close')); };
  h.evalFile('assets/js/media-manager.js');
  const rememberThumbnails = async (repositoryId = 'glowne') => {
    const choice = h.w.ChemMediaManager.chooseThumbnails({ scope: 'shared', repositoryId });
    [...h.d.querySelectorAll('.chem-thumbnail-dialog button')].find(node => node.textContent === 'Nie, tylko oryginały')?.click();
    await choice;
  };
  await rememberThumbnails();
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.querySelector('[data-quiz-add="image_occlusion"]').click(); await tick();
  const draft = () => { h.w.ChemQuizBuilder.flush(); return JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1')); };
  return { ...h, uploads, draft, rememberThumbnails, source: () => h.d.querySelector('.io-image-drop'), card: () => draft().questions.find((q) => q.type === 'image_occlusion') };
}

test('mask editor pastes files and clipboard items via existing storage without affecting normal text paste', async (t) => {
  const h = await occlusionUploadStudio(t);
  const file = new h.w.File(['pasted-image'], 'clipboard.png', { type: 'image/png' });
  assert.equal(pasteImage(h, h.source(), file).defaultPrevented, true);
  await tick(); await tick();
  assert.equal(h.uploads.length, 1);
  assert.equal(h.uploads[0].scope, 'shared');
  assert.equal(h.uploads[0].repositoryId, 'glowne');
  assert.equal(h.uploads[0].contentBase64, Buffer.from('pasted-image').toString('base64'));
  assert.match(h.card().image.ref, /^assets\/shared\/clipboard-.*\.png$/);
  assert.equal(h.d.activeElement, h.source(), 'Paste target keeps keyboard focus after rerender');
  const text = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(text, 'clipboardData', { value: { files: [], items: [{ kind: 'string', type: 'text/plain' }] } });
  h.d.querySelector('.io-editor textarea').dispatchEvent(text);
  assert.equal(text.defaultPrevented, false);
  assert.equal(pasteImage(h, h.d.querySelector('.io-editor textarea'), file, true).defaultPrevented, true);
  await tick(); await tick();
  assert.equal(h.uploads.length, 2, 'Item-only clipboard is supported too');
});

test('mask image replacement preserves masks on cancellation or upload failure, clears them only on success', async (t) => {
  let fail = false, calls = 0;
  const h = await occlusionUploadStudio(t, { uploadMedia: async () => { calls++; if (fail) throw Error('Brak połączenia'); return { reference: `assets/shared/image-${calls}.png` }; } });
  const file = new h.w.File(['image'], 'image.png', { type: 'image/png' });
  pasteImage(h, h.source(), file); await tick(); await tick();
  h.d.querySelector('[data-io-add]').click(); await tick();
  const original = h.card(); assert.equal(original.occlusion.masks.length, 1);
  h.w.confirm = () => false;
  pasteImage(h, h.source(), file); await tick();
  assert.equal(calls, 1); assert.deepEqual(h.card(), original);
  h.w.confirm = () => true; fail = true;
  pasteImage(h, h.source(), file); await tick(); await tick();
  assert.match(h.d.querySelector('.io-upload-status').textContent, /Brak połączenia/);
  assert.equal(h.d.querySelector('.io-editor').inert, false);
  assert.deepEqual(h.card(), original);
  fail = false;
  pasteImage(h, h.source(), file); await tick(); await tick();
  assert.equal(h.card().image.ref, 'assets/shared/image-3.png');
  assert.deepEqual(h.card().occlusion.masks, []);
});

test('mask editor supports drop and file selection, rejecting oversized or unsupported images before requests', async (t) => {
  const h = await occlusionUploadStudio(t);
  for (const file of [new h.w.File(['pdf'], 'file.pdf', { type: 'application/pdf' }), new h.w.File([new Uint8Array(4 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' })]) {
    const event = new h.w.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } }); h.source().dispatchEvent(event);
    await tick();
    assert.equal(event.defaultPrevented, true); assert.equal(h.uploads.length, 0);
    assert.match(h.d.querySelector('.io-upload-status').textContent, /4 MB/);
  }
  const file = new h.w.File(['image'], 'image.webp', { type: 'image/webp' });
  const drop = new h.w.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } }); h.source().dispatchEvent(drop);
  await tick(); await tick(); assert.equal(h.uploads.length, 1);
  const control = h.source().querySelector('input[type="file"]');
  Object.defineProperty(control, 'files', { value: [file] }); control.dispatchEvent(new h.w.Event('change', { bubbles: true }));
  await tick(); await tick(); assert.equal(h.uploads.length, 2);
  assert.equal(h.uploads[1].mimeType, 'image/webp');
});

test('published quiz paste uses shared lesson and quiz media in its repository and resets scrolling when loaded', async (t) => {
  const model = require('../public/members/module/studio/quiz-model');
  const saved = model.createQuiz({ quizId: 'saved-masks', questions: [{ type: 'image_occlusion' }] });
  const h = await occlusionUploadStudio(t, { readQuiz: async () => ({ quiz: saved, sha: 'a'.repeat(40) }) });
  const panels = [...h.d.querySelectorAll('#quiz-workspace, .quiz-editor-panel, .quiz-preview-panel')];
  const report = h.d.getElementById('quiz-report-disclosure');
  assert.ok(h.d.querySelector('.quiz-editor-panel').contains(report));
  report.open = true; panels.forEach((node) => { node.scrollTop = 600; });
  await h.w.ChemQuizBuilder.openAsset({ quizId: saved.quizId, repositoryId: 'other-repo', sha: 'a'.repeat(40) }); await tick();
  await h.rememberThumbnails('other-repo');
  assert.ok(panels.every((node) => node.scrollTop === 0)); assert.equal(report.open, false);
  pasteImage(h, h.source(), new h.w.File(['image'], 'image.png', { type: 'image/png' })); await tick(); await tick();
  assert.equal(h.uploads.length, 1);
  assert.equal(h.uploads[0].scope, 'shared'); assert.equal(h.uploads[0].materialKind, '');
  assert.equal(h.uploads[0].materialId, ''); assert.equal(h.uploads[0].repositoryId, 'other-repo');
  assert.match(h.card().image.ref, /^assets\/shared\//); assert.equal(h.card().image.repositoryId, 'other-repo');
});

test('late image upload never attaches to another quiz opened during the upload', async (t) => {
  let complete;
  const h = await occlusionUploadStudio(t, { uploadMedia: () => new Promise((resolve) => { complete = resolve; }) });
  pasteImage(h, h.source(), new h.w.File(['image'], 'image.png', { type: 'image/png' })); await tick(); await tick();
  assert.equal(typeof complete, 'function');
  h.d.getElementById('quiz-new-button').click(); await tick();
  const next = h.draft(); complete({ reference: 'assets/shared/late.png' }); await tick();
  assert.deepEqual(h.draft(), next);
});

test('shared quiz upload can be cancelled at the thumbnail question without changing the image', async t => {
  const h = await occlusionUploadStudio(t);
  h.w.localStorage.clear();
  const before = h.card();
  pasteImage(h, h.source(), new h.w.File(['image'], 'image.png', { type: 'image/png' }));
  await tick();
  assert.equal(h.uploads.length, 0); assert.ok(h.d.querySelector('.chem-thumbnail-dialog').open);
  h.d.querySelector('.chem-thumbnail-dialog').dispatchEvent(new h.w.Event('cancel', { cancelable: true }));
  await tick();
  assert.equal(h.uploads.length, 0); assert.deepEqual(h.card(), before);
  assert.equal(h.d.querySelector('.io-editor').inert, false);
  assert.match(h.d.querySelector('.io-upload-status').textContent, /anulowano/);
});

test('lesson contact inspector saves limits and the source editor accepts them on reimport',async t=>{
  const h=await studio(t);
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  h.d.querySelector('[data-lesson-add="contact"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-lesson-field="contactDaily"]'),'1');
  await input(h.w,h.d.querySelector('[data-lesson-field="contactWeekly"]'),'4');
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const lesson=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const model=require('../public/members/module/studio/lesson-model');
  const markdown=model.serializeLesson(lesson,{draft:true});
  assert.match(markdown,/daily_limit: 1/);
  const reopened=h.w.ChemLessonSource.read(markdown,model,lesson);
  assert.equal(reopened.slides.flatMap(s=>s.blocks).find(b=>b.type==='contact').contactWeekly,4);
  assert.throws(()=>h.w.ChemLessonSource.read(markdown.replace('daily_limit: 1','daily_limit: -1'),model,lesson),/daily_limit/);
});

test('saved lesson and quiz pickers start in the common library and still expose their previous local images', async t => {
  const h = await studio(t, {
    list: async kind => kind === 'lesson' ? lessonAssets : [], readLesson: async (name, options) => lessonFixture(name, options.repositoryId),
    readQuiz: async () => ({ quiz: require('../public/members/module/studio/quiz-model').createQuiz({ quizId: 'saved' }), sha: 'a'.repeat(40) })
  });
  let picker; h.w.ChemMediaManager = { open: async options => { picker = options; } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  openLesson(h, 'a.md'); await tick();
  h.d.querySelector('[data-lesson-add="image"]').click(); await tick();
  h.d.querySelector('[data-lesson-media-manager]').click();
  assert.equal(picker.scope, 'shared'); assert.equal(picker.materialKind, 'lesson'); assert.equal(picker.materialId, 'a.md');
  picker.onSelect({ reference: 'assets/shared/common.png', filename: 'common.png', repositoryId: 'glowne' });
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const lesson = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const image = lesson.slides.flatMap(slide => slide.blocks).find(block => block.type === 'image');
  assert.equal(image.ref, 'assets/shared/common.png'); assert.equal(image.owner, '');
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  await h.w.ChemQuizBuilder.openAsset({ filename: 'saved', repositoryId: 'glowne' });
  h.d.getElementById('quiz-cover-select').click();
  assert.equal(picker.scope, 'shared'); assert.equal(picker.materialKind, 'quiz'); assert.equal(picker.materialId, 'saved');
  picker.onSelect({ reference: 'assets/shared/common.png', filename: 'common.png', repositoryId: 'glowne' });
  h.w.ChemQuizBuilder.flush();
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1')).metadata.cover.ref, image.ref);
});

test('React keeps the random mask and revealed answer when the surrounding quiz updates or expands', async (t) => {
  const h = setup(t, 'members/module/quiz/index.html');
  h.w.MathJax = { typesetPromise: async () => {}, typesetClear() {} };
  let choices = 0;
  h.w.Math.random = () => { choices++; return .8; };
  const q = require('../public/members/module/studio/quiz-model').createQuestion({
    type: 'image_occlusion', image: { ref: 'photos/tkanka.png' }, occlusion: { mode: 'random', masks: [
      { maskId: 'a', x: .2, y: .2, width: .1, height: .1, answer: 'A' },
      { maskId: 'b', x: .6, y: .6, width: .1, height: .1, answer: 'B' }
    ] }
  });
  const props = { questions: [q, ...Array.from({ length: 25 }, (_, i) => ({ questionId: `t${i}`, type: 'text', prompt: 'Tekst', image: {}, points: 1 }))], answers: {}, results: {}, getUrl: async () => 'blob:fixture', onAnswer() {} };
  const host = h.d.getElementById('quiz-player-form');
  h.render('quiz-questions', props, host); await tick();
  const card = host.querySelector('.io-card');
  card.querySelector('[data-flashcard-reveal]').click();
  assert.equal(choices, 1); assert.equal(card.querySelector('.is-revealed').dataset.maskId, 'b');
  h.render('quiz-questions', { ...props, locked: true }, host); await tick();
  host.querySelector('.react-list-more button').click(); await tick();
  assert.equal(host.querySelector('.io-card'), card); assert.equal(choices, 1);
  assert.equal(card.querySelector('[data-mask-answer]').textContent.includes('B'), true);
});

test('React library paginates without fetching and only loads media after opening material', async (t) => {
  const h = setup(t);
  const assets = Array.from({ length: 50 }, (_, i) => ({ filename: `lesson${i}.md`, title: `Lekcja ${i}`, kind: 'lesson', repositoryId: 'glowne' }));
  const paging = require('../public/members/module/studio/paged-list');
  const pagingState = paging.createState();
  let loads = 0;
  const adapters = { repositoryId: 'glowne', open: new Set(), mediaKey: (kind, id) => `${kind}:${id}`, size: () => '25 KB', renderMedia: () => h.d.createElement('div'), renderShared: () => h.d.createElement('div'),
    toggle(key, open) { if (open) this.open.add(key); else this.open.delete(key); }, loadMedia() { loads++; }, more(page, direction) { paging.more(pagingState, page.key, page.total, direction); draw(); } };
  function draw() { h.render('studio-library', { groups: [{ kind: 'lesson', title: 'Lekcje', icon: 'L', assets, paged: paging.page(pagingState, 'lessons', assets) }], adapters }); }
  draw();
  assert.equal(h.d.querySelectorAll('.content-explorer-material').length, 0);
  h.d.querySelector('summary').click(); await tick();
  assert.equal(h.d.querySelectorAll('.content-explorer-material').length, 12);
  assert.equal(loads, 0);
  h.d.querySelector('.studio-list-more').click(); await tick();
  assert.equal(h.d.querySelectorAll('.content-explorer-material').length, 12);
  assert.match(h.d.querySelector('.content-explorer-material summary').textContent, /Lekcja 12/);
  h.d.querySelector('.content-explorer-material summary').click(); await tick();
  assert.equal(loads, 1);
  assert.equal(h.d.querySelector('[data-explorer-open]').dataset.explorerRepository, 'glowne');
  draw(); assert.equal(loads, 1, 'Rendering does not reload media');
});

test('AI limit controls distinguish zero from empty and payment fields preserve IDs and validation', async (t) => {
  const h = setup(t);
  const props = { metrics: ['requests'], periods: ['hour'], values: { requests: { hour: 0 } }, labels: { requests: 'Żądania' }, periodLabels: { hour: 'Godzina' }, selection: 'default' };
  h.render('studio-ai-limit-grid', props);
  assert.equal(h.d.querySelector('input').value, '0');
  await input(h.w, h.d.querySelector('input'), '20');
  assert.equal(h.d.querySelector('input').value, '20');
  h.render('studio-ai-limit-grid', { ...props, values: null, selection: 'user' });
  assert.equal(h.d.querySelector('input').value, '');
  h.render('studio-price-fields', {});
  assert.equal(h.d.querySelectorAll('.admin-price-plan').length, 6);
  assert.equal(h.d.getElementById('admin-price-month').getAttribute('step'), '0.01');
  assert.equal(h.d.getElementById('admin-price-year').required, true);
});

test('actual quiz publication accepts manual open questions and a failed save leaves the local draft intact', async (t) => {
  const writes = [];
  let fail = true;
  const h = await studio(t, { save: async (kind, value) => { writes.push({ kind, ...value }); if (fail) throw new Error('Zapis niedostępny'); return { sha: 'published-sha' }; } });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  await input(h.w, h.d.querySelector('[data-quiz-field="type"]'), 'open');
  await input(h.w, h.d.querySelector('[data-quiz-field="prompt"]'), 'Wyjaśnij rolę błony komórkowej.');
  await input(h.w, h.d.getElementById('quiz-title'), 'Pytania otwarte');
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(writes.length, 1);
  const sent = JSON.parse(writes[0].content);
  assert.equal(sent.questions[0].type, 'open');
  assert.equal(sent.questions[0].gradingMode, 'manual');
  assert.equal(sent.metadata.status, 'published');
  h.w.ChemQuizBuilder.flush();
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1')).metadata.status, 'draft');
  assert.match(h.d.getElementById('quiz-builder-status').textContent, /Zapis niedostępny/);
  fail = false;
  h.d.getElementById('quiz-publish-button').click(); await tick();
  h.w.ChemQuizBuilder.flush();
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1')).metadata.status, 'published');
  const reads = [];
  h.w.fetch = async (url, options) => {
    assert.notEqual(options.method, 'POST');
    const cursor = new URL(url).searchParams.get('cursor'); reads.push(cursor);
    return new Response(JSON.stringify({ cursor: cursor ? null : 'offset:25', metricsScope: 'page', metrics: { participants: 1, attempts: 1, pendingReview: 1, graded: 0, average: 0 },
      attempts: [{ attemptId: cursor ? 'older' : 'newer', userId: 'student', number: 1, gradingStatus: 'pending_review' }] }));
  };
  h.d.getElementById('quiz-report-refresh').click(); await tick();
  assert.match(h.d.getElementById('quiz-report-status').textContent, /tej części/);
  h.d.querySelector('[data-quiz-report-action="next"]').click(); await tick();
  assert.equal(h.d.querySelectorAll('[data-quiz-report-action="open"]').length, 1);
  assert.equal(h.d.querySelector('[data-quiz-report-action="open"]').dataset.attemptId, 'older');
  h.d.querySelector('[data-quiz-report-action="first"]').click(); await tick();
  assert.deepEqual(reads, [null, 'offset:25', null]);
});

test('public landing applies publications without mounting React and keeps native form/3D/pricing nodes', async (t) => {
  const h = setup(t, 'index.html');
  let requests = 0;
  h.w.fetch = async () => { requests++; throw new Error('Rendering must not fetch'); };
  h.w.NextMedLandingSource = { ready: Promise.resolve({ unavailable: true }) };
  const form = h.d.querySelector('form[name="contact"]');
  const molecule = h.d.getElementById('hero-biomolecule');
  const pricing = h.d.querySelector('[data-pricing]');
  const email = form.querySelector('[name="email"]'); email.value = 'student@example.com';
  let submits = 0; form.addEventListener('submit', (event) => { event.preventDefault(); submits++; });
  const observers = [];
  h.w.IntersectionObserver = class { constructor(callback) { this.callback = callback; this.nodes = []; observers.push(this); } observe(node) { this.nodes.push(node); } disconnect() { this.nodes = []; } unobserve() {} };
  h.evalFile('assets/start_site/script.js');
  h.evalFile('assets/js/landing-sections.js');
  h.evalFile('assets/js/landing-runtime.js'); await tick();
  assert.equal(h.d.querySelector('main').dataset.reactView, undefined);
  assert.ok(observers.some(observer => observer.nodes.some((node) => node.closest('main'))), 'Static HTML remains available to motion observers');
  assert.ok(observers.at(-1).nodes.every((node) => node.isConnected));
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.documentElement.dataset.landingReady, undefined);
  assert.equal(h.d.documentElement.dataset.landingView, 'error');
  const model = { branding: { brandName: 'NextMed', tagline: 'Nowy kurs' }, sections: [...h.d.querySelectorAll('main > section')].map((section, i) => ({
    id: section.id, order: i, enabled: true, title: `Nowy ${section.id}`, subtitle: 'Podtytuł', body: 'Treść', ctaLabel: 'Poznaj kurs', ctaHref: '#pricing', heroVisual: 'biomolecule-banner',
    backgroundColor: '#123456', textColor: '#ffffff', fieldBackgroundColor: '#abcdef', fieldTextColor: '#112233'
  })) };
  assert.equal(h.w.NextMedLanding.applyModel(model), true);
  assert.equal(h.d.documentElement.dataset.landingReady, 'true');
  assert.match(h.d.querySelector('#home .text-2').textContent, /Nowy home/);
  assert.equal(h.d.getElementById('home').dataset.heroVisual, 'biomolecule-banner');
  model.sections.forEach(section => { section.order++; });
  model.sections.find((s) => s.id === 'contact').order = 0;
  model.sections.find((s) => s.id === 'services').enabled = false;
  assert.equal(h.w.NextMedLanding.applyModel(model), true);
  assert.equal(h.d.querySelector('main > section').id, 'contact');
  assert.equal(h.d.getElementById('services').hidden, true);
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.getElementById('hero-biomolecule'), molecule);
  assert.equal(h.d.querySelector('[data-pricing]'), pricing);
  assert.equal(email.value, 'student@example.com');
  assert.equal(email.style.backgroundColor, 'rgb(171, 205, 239)');
  assert.equal(h.d.getElementById('contact').style.backgroundColor, 'rgb(18, 52, 86)');
  form.dispatchEvent(new h.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(submits, 1);
  h.evalFile('assets/js/landing-session.js');
  const hero = model.sections.find((s) => s.id === 'home');
  hero.ctaHref = '/login/'; hero.ctaLabel = 'Zaloguj się';
  h.w.NextMedLanding.applyModel(model);
  assert.equal(h.d.getElementById('login-cta').textContent, 'Przejdź do kursu');
  hero.ctaLabel = 'Dołącz do nas'; h.w.NextMedLanding.applyModel(model);
  h.w.dispatchEvent(new h.w.CustomEvent('chem-auth-user-changed', { detail: { authenticated: false } }));
  assert.equal(h.d.getElementById('login-cta').textContent, 'Dołącz do nas');
  assert.equal(h.d.getElementById('login-cta').getAttribute('href'), '/login/');
  assert.equal(requests, 0);
});

test('optional React landing renderer supports custom sections while retaining native widgets and FAQ state', async (t) => {
  const h = setup(t, 'index.html');
  h.evalFile('assets/js/landing-sections.js');
  const main = h.d.querySelector('main');
  const form = h.d.querySelector('form[name="contact"]');
  const molecule = h.d.getElementById('hero-biomolecule');
  const pricing = h.d.querySelector('[data-pricing]');
  const email = form.querySelector('[name="email"]'); email.value = 'draft@example.test';
  let submissions = 0; form.addEventListener('submit', event => { event.preventDefault(); submissions++; });
  const sections = [...main.querySelectorAll(':scope > section')].map((section, index) => ({ id: section.id, order: index + 1, title: section.id, enabled: true }));
  const faq = { ...h.w.ChemLandingSections.createCustomSection('faq', sections), id: 'section-faq', title: 'Pytania', order: 0, showInNav: true, navLabel: 'FAQ',
    items: [{ id: 'schedule', title: 'Kiedy zaczynam?', body: 'Od razu. <b>To zwykły tekst.</b>', imageUrl: '/faq.webp', imageAlt: 'Plan nauki', ctaLabel: 'Zobacz', ctaHref: '#pricing' }] };
  const cards = { ...h.w.ChemLandingSections.createCustomSection('cards', sections), id: 'section-cards', order: 8, title: 'Materiały',
    items: [{ id: 'lessons', title: 'Lekcje', body: 'Ucz się po kolei.', imageUrl: 'javascript:alert(1)', ctaLabel: 'Niebezpieczny', ctaHref: 'https://user:pass@example.test' }] };
  const model = { sections: [...sections, faq, cards] };
  assert.equal(h.w.NextMedUI.renderLanding(main, model), true);
  assert.equal(main.dataset.reactView, 'landing-page');
  assert.equal(main.firstElementChild.id, 'section-faq');
  const disclosure = h.d.querySelector('#section-faq details'); disclosure.open = true;
  const faqImage = disclosure.querySelector('img');
  assert.equal(faqImage.getAttribute('loading'), 'lazy');
  assert.equal(faqImage.getAttribute('src'), '/faq.webp');
  assert.equal(disclosure.querySelector('b'), null);
  assert.match(disclosure.textContent, /<b>To zwykły tekst/);
  assert.equal(h.d.querySelector('#section-cards img').getAttribute('src'), null);
  assert.equal(h.d.querySelector('#section-cards a').getAttribute('href'), null);
  faq.items[0].body = 'Zmienione omówienie'; faq.order = 9;
  h.w.NextMedUI.renderLanding(main, model);
  assert.equal(h.d.querySelector('#section-faq details'), disclosure);
  assert.equal(disclosure.open, true);
  assert.equal(disclosure.querySelector('img'), faqImage);
  assert.equal(h.d.querySelector('form[name="contact"]'), form);
  assert.equal(h.d.getElementById('hero-biomolecule'), molecule);
  assert.equal(h.d.querySelector('[data-pricing]'), pricing);
  assert.equal(email.value, 'draft@example.test');
  form.dispatchEvent(new h.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(submissions, 1);
  assert.equal(h.d.querySelectorAll('.navbar a[href="#section-faq"]').length, 1);
  assert.equal(h.d.querySelector('.navbar a[href="#section-faq"]').textContent, 'FAQ');
  model.sections = sections;
  h.w.NextMedUI.renderLanding(main, model);
  assert.equal(h.d.getElementById('section-faq'), null);
  assert.equal(h.d.querySelector('.navbar a[href="#section-faq"]'), null);
});

for (const admin of [true, false]) test(`Studio settings ${admin ? 'load only the selected admin tool' : 'deny a student without any admin request'}`, async (t) => {
  const h = setup(t, 'members/module/studio/admin/index.html', '?tab=users');
  await tick();
  const user = { id: admin ? 'admin' : 'student', email: 'person@example.com', user_metadata: {}, app_metadata: { roles: [admin ? 'admin' : 'active'] }, jwt: async () => 'fixture-jwt' };
  h.w.ChemAuth.getUser = () => user;
  const requests = [];
  h.w.fetch = async (url) => { requests.push(String(url)); return new Response(JSON.stringify({ users: Array.from({ length: 65 }, (_, i) => ({ id: `student-${i}`, email: `student${i}@example.com`, app_metadata: { roles: ['active'] }, user_metadata: {} })), total: 65, pagination: { hasMore: false } })); };
  h.evalFile('members/dashboard.js'); await tick();
  assert.equal(h.d.body.dataset.adminReady === 'true', admin);
  assert.equal(h.d.getElementById('admin-dialog').hasAttribute('open'), admin);
  if (admin) {
    assert.equal(requests.length, 1); assert.match(requests[0], /functions\/admin-users/);
    assert.equal(h.d.querySelectorAll('.admin-user-card').length, 24);
    h.d.querySelector('.react-list-more button').click(); await tick();
    assert.equal(h.d.querySelectorAll('.admin-user-card').length, 48);
    await input(h.w, h.d.getElementById('admin-user-search'), 'student64');
    assert.equal(h.d.querySelectorAll('.admin-user-card').length, 1);
    assert.match(h.d.querySelector('.admin-user-card').textContent, /student64@example/);
    assert.equal(requests.length, 1, 'Paging and search are local');
  }
  else { assert.deepEqual(requests, []); assert.match(h.d.getElementById('studio-admin-access').textContent, /Brak dostępu/); }
  assert.ok(requests.every((url) => !/admin-dashboard|progress|dashboard\.md/.test(url)));
});

test('actual Studio exam report pages on demand without accumulating rows or sending mutations', async (t) => {
  const model = require('../public/members/module/studio/exam-model');
  const exam = model.createExam({ examId: 'report-test' });
  const h = await studio(t, { readExam: async () => ({ content: JSON.stringify(exam), sha: 'saved-exam' }) });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  await h.w.ChemExamBuilder.openAsset({ filename: exam.examId, repositoryId: 'glowne' });
  const reads = [];
  h.w.fetch = async (url, options) => {
    assert.notEqual(options.method, 'POST');
    const cursor = new URL(url).searchParams.get('cursor'); reads.push(cursor);
    return new Response(JSON.stringify({ cursor: cursor ? null : 'offset:25', metricsScope: 'page', metrics: { participants: 1, attempts: 1 },
      attempts: [{ attemptId: cursor ? 'older-exam' : 'newer-exam', userId: 'student', number: 1, status: 'submitted', gradingStatus: 'pending_review' }] }));
  };
  h.d.querySelector('[data-exam-tab="reports"]').click(); await tick();
  assert.equal(reads.length, 1, 'Opening the report loads its first page once');
  assert.match(h.d.querySelector('.exam-report-view').textContent, /tej części/);
  h.d.querySelector('[data-exam-action="next-report"]').click(); await tick();
  assert.equal(h.d.querySelectorAll('[data-exam-action="open-attempt-report"]').length, 1);
  assert.equal(h.d.querySelector('[data-exam-action="open-attempt-report"]').dataset.attemptId, 'older-exam');
  h.d.querySelector('[data-exam-action="first-report"]').click(); await tick();
  assert.deepEqual(reads, [null, 'offset:25', null]);
});

test('Studio admin navigation lazily loads users, follows browser history and keeps invitation drafts', async (t) => {
  const h = setup(t, 'members/module/studio/admin/index.html', '?tab=forms');
  await tick();
  h.w.history.replaceState(null, '', '/members/module/studio/admin/?tab=forms');
  h.w.ChemAuth.getUser = () => ({ id: 'admin', app_metadata: { roles: ['admin'] }, jwt: async () => 'fixture-jwt' });
  const requests = [];
  h.w.fetch = async (url) => {
    requests.push(String(url));
    return new Response(JSON.stringify(String(url).includes('admin-users')
      ? { users: [{ id: 'student', email: 'student@example.test', user_metadata: {}, app_metadata: { roles: ['active'] } }], pagination: { hasMore: false } }
      : { forms: [] }));
  };
  h.evalFile('members/dashboard.js'); h.evalFile('members/module/studio/navigation.js'); await tick();
  assert.equal(h.d.querySelector('.app-shell'), null, 'No student dashboard is mounted behind administration');
  assert.equal(h.d.querySelector('dialog#admin-dialog'), null);
  assert.equal(requests.length, 1); assert.match(requests[0], /admin-forms/);
  const active = () => h.d.querySelector('.studio-shell-nav [aria-current="page"]').dataset.studioSection;
  assert.equal(active(), 'forms');
  h.d.querySelector('[data-studio-section="users"]').click(); await tick();
  assert.equal(active(), 'users'); assert.equal(requests.length, 2);
  assert.match(requests[1], /admin-users/); assert.equal(h.d.querySelectorAll('.admin-user-card').length, 1);
  const draft = h.d.getElementById('admin-invite-email'); draft.value = 'new@example.test';
  h.w.history.back(); await tick();
  assert.equal(active(), 'forms'); assert.equal(h.d.getElementById('admin-panel-forms').hidden, false);
  const mobile = h.d.querySelector('.studio-shell-mobile select');
  mobile.value = h.d.querySelector('[data-studio-section="users"]').href;
  mobile.dispatchEvent(new h.w.Event('change', { bubbles: true })); await tick();
  assert.equal(active(), 'users'); assert.equal(draft.value, 'new@example.test'); assert.equal(requests.length, 2);
  const leaving = new h.w.Event('beforeunload', { cancelable: true }); h.w.dispatchEvent(leaving);
  assert.equal(leaving.defaultPrevented, true, 'Leaving the page protects an unsent invitation');
});

test('Studio builder navigation preserves lesson drafts and keeps mobile exam sections in sync with the step controls', async (t) => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  const title = h.d.getElementById('lesson-title-input');
  assert.ok(title);
  await input(h.w, title, 'Lekcja do zachowania');
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.getElementById('exam-step-next').click(); await tick();
  assert.equal(h.d.getElementById('exam-section-select').value, 'questions');
  await input(h.w, h.d.getElementById('exam-section-select'), 'security');
  assert.equal(h.d.querySelector('[data-exam-tab="security"]').getAttribute('aria-current'), 'page');
  assert.equal(h.d.querySelector('.exam-nav-advanced').open, true);
  assert.equal(h.d.getElementById('exam-step-label').parentElement.hidden, true);
  h.w.history.back(); await tick();
  assert.equal(h.d.getElementById('lesson-workspace').hidden, false);
  assert.equal(title.value, 'Lekcja do zachowania');
});

test('Studio dashboard settings publish and restore without the student shell and never report a rejected save as success', async (t) => {
  const h = setup(t, 'members/module/studio/admin/index.html', '?tab=dashboard');
  await tick();
  h.w.ChemAuth.getUser = () => ({ id: 'admin', app_metadata: { roles: ['admin'] }, jwt: async () => 'fixture-jwt' });
  const markdown = '# Mój kurs\n\n## Biologia\n\n- [Lekcja](/members/module/lesson/?file=komorka.md)';
  const requests = []; let failWrite = false;
  h.w.fetch = async (url, options = {}) => {
    const route = String(url), body = options.body ? JSON.parse(options.body) : null;
    requests.push({ route, method: options.method || 'GET', body });
    if (route.includes('admin-dashboard')) {
      if (failWrite && options.method === 'PUT') return new Response(JSON.stringify({ error: 'DASHBOARD_CONFLICT' }), { status: 409 });
      return new Response(JSON.stringify({ source: 'blob', content: body?.content || markdown, etag: options.method === 'PUT' ? 'saved-etag' : 'initial-etag' }));
    }
    if (route.includes('admin-progress')) return new Response(JSON.stringify({ catalog: body.catalog, removedCount: 0 }));
    if (route.includes('dashboard.md')) return new Response(markdown);
    throw new Error(`Unexpected request ${route}`);
  };
  h.evalFile('members/dashboard-parser.js'); h.evalFile('members/dashboard.js'); await tick();
  assert.equal(h.d.getElementById('admin-dashboard-save').disabled, false);
  const status = h.d.getElementById('admin-dashboard-status');
  h.d.getElementById('admin-dashboard-source').value = markdown.replace('Mój kurs', 'Nowy kurs');
  h.d.getElementById('admin-dashboard-save').click(); await tick();
  assert.match(status.textContent, /został opublikowany/);
  assert.equal(requests.find((request) => request.method === 'PUT').body.expectedEtag, 'initial-etag');
  assert.equal(requests.filter((request) => request.route.includes('admin-progress')).length, 1);
  h.d.getElementById('admin-dashboard-restore').click(); await tick();
  assert.match(status.textContent, /Przywrócono pełny dashboard/);
  assert.equal(requests.find((request) => request.method === 'DELETE').body.expectedEtag, 'saved-etag');
  failWrite = true;
  h.d.getElementById('admin-bento-save-quick').click(); await tick();
  assert.doesNotMatch(h.d.getElementById('admin-bento-save-status').textContent, /Zapisano i opublikowano/);
  assert.match(h.d.getElementById('admin-bento-save-status').textContent, /Błąd/);
  assert.equal(h.d.querySelector('.app-shell'), null);
});

test('exam review selects students and attempts, keeps drafts, grades partially and never starts AI on opening', async (t) => {
  const model = require('../public/members/module/studio/exam-model');
  const exam = model.createExam({ examId: 'review-test', questions: ['one', 'two'].map((questionId) => ({ questionId, type: 'open_answer', gradingMode: 'ai', answerKey: 'Klucz\nDrugi wiersz', points: 4, prompt: 'Wyjaśnij.\nUzasadnij.' })) });
  const h = await studio(t, { readExam: async () => ({ content: JSON.stringify(exam), sha: 'saved' }) });
  h.w.CSS = { escape: (value) => value };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  await h.w.ChemExamBuilder.openAsset({ filename: exam.examId, repositoryId: 'glowne' });
  const row = (userId, attemptId) => ({ userId, attemptId, number: 1, profile: { name: userId === 'a' ? 'Łucja' : 'Bartosz', email: `${userId}@example.com` }, status: 'submitted', gradingStatus: 'pending_review', startedAt: '2026-01-01T12:00:00Z' });
  const rows = [row('a', 'a-latest'), row('b', 'b-latest')];
  const report = (userId, attemptId) => ({ ...row(userId, attemptId), repositoryId: 'glowne', examId: exam.examId, revision: 1, durationSeconds: 10,
    questions: exam.questions.map((q) => ({ ...q, answerDisplay: ['Uczeń: pierwszy wiersz\nDrugi wiersz'], correctAnswerDisplay: [q.answerKey] })),
    result: { gradingStatus: 'pending_review', pendingQuestionIds: ['one', 'two'], questionResults: exam.questions.map((q) => ({ questionId: q.questionId, points: null, maxPoints: 4, reviewStatus: 'pending' })) } });
  const requests = []; let completeGrade;
  h.w.fetch = async (url, options = {}) => {
    const params = new URL(url, h.w.location.origin).searchParams;
    if (options.method === 'POST') {
      const body = JSON.parse(options.body); requests.push(body);
      assert.equal(body.action, 'grade', 'Only an explicit manual save may mutate');
      return new Promise((resolve) => { completeGrade = () => { const attempt = report(body.targetUserId, body.attemptId); attempt.revision++;
        attempt.result.questionResults[0] = { questionId: 'one', points: 2.5, maxPoints: 4, reviewStatus: 'graded', feedback: 'Dobrze\nDodaj przykład' };
        attempt.result.pendingQuestionIds = ['two']; resolve(new Response(JSON.stringify({ attempt }))); }; });
    }
    const view = params.get('view'); requests.push({ view, cursor: params.get('cursor') });
    if (view === 'review') return new Response(JSON.stringify({ attempts: params.get('cursor') ? [rows[1]] : [rows[0]], cursor: params.get('cursor') ? null : 'offset:25' }));
    if (view === 'user') return new Response(JSON.stringify({ user: { attempts: [row(params.get('userId'), `${params.get('userId')}-latest`), row(params.get('userId'), `${params.get('userId')}-older`)] } }));
    assert.equal(view, 'attempt');
    return new Response(JSON.stringify({ attempt: report(params.get('userId'), params.get('attemptId')) }));
  };
  h.d.querySelector('[data-exam-tab="review"]').click(); await tick();
  assert.equal(requests.length, 1);
  assert.equal(h.d.querySelector('.exam-workspace').classList.contains('is-reviewing'), true);
  assert.equal(h.d.getElementById('exam-builder-status').parentElement.classList.contains('exam-editor-panel'), true, 'Review messages remain in the answer panel, not the hidden summary');
  assert.equal(h.d.getElementById('exam-editor-eyebrow').textContent, 'Odpowiedzi uczestników');
  h.d.querySelector('[data-review-more]').click(); await tick();
  assert.equal(h.d.querySelectorAll('[data-review-user]').length, 2);
  await input(h.w, h.d.querySelector('[data-review-search]'), 'lucja');
  assert.equal(h.d.querySelectorAll('[data-review-user]').length, 1);
  h.d.querySelector('[data-review-user="a"]').click(); await tick(); await tick();
  assert.equal(h.d.querySelectorAll('[data-review-attempt] option').length, 2);
  assert.equal(h.d.querySelector('.exam-attempt-question').open, true);
  assert.equal(h.d.querySelector('.assessment-answer-card p').style.fontSize, 'inherit');
  assert.match(h.d.querySelector('.assessment-answer-card p').innerHTML, /<br>/);
  await input(h.w, h.d.querySelector('[data-exam-grade-points="one"]'), '2.5');
  await input(h.w, h.d.querySelector('[data-exam-grade-feedback="one"]'), 'Dobrze\nDodaj przykład');
  await input(h.w, h.d.querySelector('[data-exam-grade-feedback="two"]'), 'Jeszcze nieskończony komentarz');
  await input(h.w, h.d.querySelector('[data-review-attempt]'), 'a-older'); await tick();
  await input(h.w, h.d.querySelector('[data-review-attempt]'), 'a-latest'); await tick();
  assert.equal(h.d.querySelector('[data-exam-grade-points="one"]').value, '2.5');
  h.d.querySelector('[data-exam-action="grade-attempt"]').click(); await tick();
  assert.equal(h.d.querySelector('[data-exam-action="reset-attempt"]').disabled, true, h.d.getElementById('exam-builder-status').textContent);
  assert.equal(h.d.querySelector('[data-exam-grade-points="one"]').disabled, true);
  const post = requests.find((r) => r.action);
  assert.deepEqual(post.grades, [{ questionId: 'one', points: 2.5, feedback: 'Dobrze\nDodaj przykład' }]);
  completeGrade(); await tick();
  assert.equal(h.d.querySelector('[data-exam-grade-feedback="two"]').value, 'Jeszcze nieskończony komentarz', 'Unsubmitted draft comments are retained');
  assert.equal(requests.filter((r) => r.action).length, 1);
  assert.equal(requests.filter((r) => r.view === 'review').length, 2, 'No automatic refresh or polling after saving a grade');
  assert.equal(requests.some((r) => r.view === 'overview' || r.action === 'ai-grade'), false);
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  assert.equal(h.d.querySelector('.exam-workspace').classList.contains('is-reviewing'), false);
  assert.equal(h.d.getElementById('exam-builder-status').parentElement.classList.contains('exam-editor-panel'), true, 'Status remains visible even when the summary sidebar is hidden on smaller screens');
  assert.equal(h.d.getElementById('exam-editor-eyebrow').textContent, 'Definicja egzaminu');
});

test('Studio adds and edits Google cards in both builders and preserves the student preview', async (t) => {
  const h = await studio(t);
  const url = 'https://drive.google.com/file/d/1ExampleFile12345/view';
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="google"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-lesson-field="url"]'), url);
  await input(h.w, h.d.querySelector('[data-lesson-field="title"]'), 'Nagranie do lekcji');
  await input(h.w, h.d.querySelector('[data-lesson-field="width"]'), '80');
  await input(h.w, h.d.querySelector('[data-lesson-field="heightPercent"]'), '25');
  h.d.querySelector('[data-lesson-panel="preview"]').click(); await tick();
  const preview = h.d.querySelector('.lesson-preview-body [data-google-media]');
  assert.ok(preview);
  assert.equal(preview.style.getPropertyValue('--google-media-height'), '25vh');
  assert.equal(preview.querySelector('iframe'), null);
  preview.querySelector('[data-google-load]').click();
  assert.equal(preview.querySelector('iframe').src, url.replace('/view', '/preview'));
  const notebook = 'https://notebooklm.google.com/notebook/34d7c6f5-8448-4a4b-88a2-54ca40c451dc';
  await input(h.w, h.d.querySelector('[data-lesson-field="url"]'), notebook);
  const notebookPreview = h.d.querySelector('.lesson-preview-body [data-google-media]');
  assert.equal(notebookPreview.querySelector('iframe'), null);
  assert.equal(notebookPreview.querySelector('[data-google-outside]').href, notebook);
  assert.equal(h.d.querySelector('.google-editor-dimensions').hidden, true);
  assert.equal(h.d.querySelector('.google-editor-options > a').href, notebook);
  await input(h.w, h.d.querySelector('[data-lesson-field="url"]'), url);
  assert.equal(h.d.querySelector('.google-editor-dimensions').hidden, false);

  await input(h.w, h.d.getElementById('studio-tool-select'), 'dashboard');
  h.d.querySelector('[data-dashboard-add="google"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-dashboard-field="id"]'), url);
  await input(h.w, h.d.querySelector('[data-dashboard-field="embedWidth"]'), '75');
  await input(h.w, h.d.querySelector('[data-dashboard-field="embedHeightPercent"]'), '30');
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const stored = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.dashboard.v1'));
  const source = h.w.ChemDashboardStudioModel.serialize(stored);
  assert.match(source, /\/members\/module\/google\/\?id=/);
  assert.match(source, /width=75&heightPercent=30/);
  assert.equal(h.w.ChemDashboardStudioModel.validate(stored).valid, true);
});

test('Lesson Builder selects only an active published learning pool and preserves the link in preview', async (t) => {
  const model = require('../public/members/module/studio/quiz-model');
  const h = await studio(t, {
    list: async (kind) => kind === 'quiz' ? [{ filename: 'pula', repositoryId: 'glowne', title: 'Pula biologii' }, { filename: 'zwykly', repositoryId: 'glowne', title: 'Zwykły quiz' }] : [],
    readQuiz: async (id) => ({ content: JSON.stringify(model.createQuiz({ mode: id === 'pula' ? 'deck' : 'quiz', quizId: id, metadata: { status: 'published', courseId: 'course' } })) })
  });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="study"]').click(); await tick();
  const choose = async (id) => {
    h.d.querySelector('#lesson-inspector .studio-material-picker-toggle').click(); await tick();
    h.d.querySelector(`#lesson-inspector [data-picker-value="${id}"]`).click(); await tick();
  };
  await choose('zwykly');
  assert.match(h.d.getElementById('lesson-inspector').textContent, /Wybrana pula: brak/);
  await choose('pula');
  assert.match(h.d.getElementById('lesson-inspector').textContent, /Wybrana pula: pula/);
  h.d.querySelector('[data-lesson-panel="preview"]').click(); await tick();
  const link = h.d.querySelector('.lesson-preview-body .lesson-study-card a');
  assert.ok(link); assert.equal(link.target, '_blank'); assert.match(link.href, /quiz=pula/);
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const lesson = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  assert.ok(lesson.slides.some((slide) => slide.blocks.some((block) => block.type === 'study' && block.quizId === 'pula')));
});

test('new flashcards open for editing even after the first three and have a live individual preview', async (t) => {
  const h = await studio(t);
  h.w.MathJax = { typesetClear() {}, typesetPromise: async () => {} };
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Biologia' }] } }));
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  for (let i = 0; i < 3; i++) { h.d.querySelector('[data-quiz-add="flashcard"]').click(); await tick(); }
  const card = h.d.querySelector('.quiz-question-card:last-child');
  const front = card.querySelector('[data-quiz-field="frontText"]'); assert.ok(front);
  assert.equal(h.d.activeElement, front);
  await input(h.w, front, 'Co tworzy białka?');
  await input(h.w, card.querySelector('[data-quiz-field="backText"]'), 'Aminokwasy');
  const preview = card.querySelector('.quiz-editor-details'); preview.open = true; await tick();
  assert.match(preview.textContent, /Co tworzy białka/);
  await input(h.w, front, 'Zaktualizowane pytanie'); await new Promise((resolve) => setTimeout(resolve, 250));
  assert.match(preview.textContent, /Zaktualizowane pytanie/);
  card.querySelector('[data-quiz-action="preview-question"]').click(); await tick();
  assert.match(h.d.getElementById('quiz-preview').textContent, /Karta 4/);
  assert.match(h.d.getElementById('quiz-preview').textContent, /Zaktualizowane pytanie/);
});

test('flashcard teacher pastes and drops images on either face, cancels thumbnails and preserves AI permission on save', async t => {
  const saved = [], h = await occlusionUploadStudio(t, { save: async (kind, value) => { saved.push(plain(value)); return { sha: 'b'.repeat(40) }; } });
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  let face = () => h.d.querySelector('.quiz-face-editor.is-front');
  const text = new h.w.Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(text, 'clipboardData', { value: { items: [], files: [] } });
  face().querySelector('textarea').dispatchEvent(text); assert.equal(text.defaultPrevented, false);
  h.w.localStorage.clear();
  const file = new h.w.File(['picture'], 'obraz.webp', { type: 'image/webp' });
  pasteImage(h, face().querySelector('textarea'), file); await tick();
  assert.ok(h.d.querySelector('.chem-thumbnail-dialog').open); assert.equal(h.uploads.length, 0);
  h.d.querySelector('.chem-thumbnail-dialog').dispatchEvent(new h.w.Event('cancel', { cancelable: true })); await tick();
  assert.equal(h.draft().questions.find(q => q.type === 'flashcard').front.images.length, 0);
  assert.match(face().querySelector('[role="status"]').textContent, /anulowano/);
  await h.rememberThumbnails();
  pasteImage(h, face().querySelector('textarea'), file, true); await tick(); await tick();
  assert.equal(h.uploads.length, 1); assert.equal(h.uploads[0].scope, 'shared');
  const drop = new h.w.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [file] } }); h.d.querySelector('.quiz-face-editor.is-back').dispatchEvent(drop); await tick(); await tick();
  assert.equal(drop.defaultPrevented, true); assert.equal(h.uploads.length, 2);
  h.d.querySelector('[data-quiz-field="aiHelpEnabled"]').click(); await tick();
  const draft = h.draft().questions.find(q => q.type === 'flashcard');
  assert.equal(draft.aiHelpEnabled, true); assert.equal(draft.front.images.length, 1); assert.equal(draft.back.images.length, 1);
  h.d.getElementById('quiz-save-draft-button').click(); await tick();
  assert.equal(saved.length, 1, h.d.getElementById('quiz-builder-status').textContent);
  const value = JSON.parse(saved[0].content).questions.find(q => q.type === 'flashcard'); assert.equal(value.aiHelpEnabled, true);
  assert.deepEqual(value.front.images, draft.front.images); assert.deepEqual(value.back.images, draft.back.images);
});

test('long teacher preview is bounded, preserves typed answers across refresh/pages and jumps to a selected question', async t => {
  const value = require('../public/members/module/studio/quiz-model').createQuiz({ quizId: 'long', questions: Array.from({ length: 200 }, (_, i) => ({ questionId: `q${i}`, type: 'text', prompt: `Pytanie ${i}`, acceptedAnswers: ['tlen'] })) });
  const h = await studio(t, { readQuiz: async () => ({ quiz: value, sha: 'a'.repeat(40) }) });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz'); await h.w.ChemQuizBuilder.openAsset({ filename: 'long', repositoryId: 'glowne' });
  assert.equal(h.d.querySelectorAll('#quiz-preview [data-preview-question]').length, 6);
  await input(h.w, h.d.querySelector('#quiz-preview [data-preview-text]'), 'tlen');
  h.d.querySelector('.quiz-preview-pagination button:last-of-type').click(); await tick();
  assert.equal(h.d.querySelector('#quiz-preview [data-preview-question]').dataset.previewQuestion, 'q6');
  h.d.querySelector('.quiz-preview-pagination button:first-of-type').click(); await tick();
  assert.equal(h.d.querySelector('#quiz-preview [data-preview-text]').value, 'tlen');
  await input(h.w, h.d.querySelector('[data-quiz-field="prompt"]'), 'Zmienione pytanie'); await new Promise(resolve => setTimeout(resolve, 220));
  assert.equal(h.d.querySelector('#quiz-preview [data-preview-text]').value, 'tlen');
  h.d.querySelector('[data-question-id="q199"] [data-quiz-action="preview-question"]').click(); await tick();
  assert.ok(h.d.querySelector('#quiz-preview [data-preview-question="q199"]'));
  assert.ok(h.d.querySelectorAll('#quiz-preview [data-preview-question]').length <= 6);
});

test('saving quiz during later edits or another document never marks those edits as published', async t => {
  const model = require('../public/members/module/studio/quiz-model');
  let finish;
  const saved = model.createQuiz({ mode: 'deck', quizId: 'saved', questions: [{ type: 'flashcard', front: { text: 'Przód' }, back: { text: 'Tył' } }] });
  const h = await studio(t, { readQuiz: async name => ({ quiz: model.createQuiz({ ...saved, quizId: name }), sha: 'a'.repeat(40) }), save: async () => new Promise(resolve => { finish = resolve; }) });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz'); await h.w.ChemQuizBuilder.openAsset({ filename: 'saved', repositoryId: 'glowne' });
  assert.ok(h.d.querySelector('#quiz-deck-link a'));
  h.d.querySelector('[data-quiz-field="aiHelpEnabled"]').click(); await tick();
  assert.equal(h.d.querySelector('#quiz-deck-link a'), null); assert.match(h.d.getElementById('quiz-status-badge').textContent, /Niezapisane/);
  h.d.getElementById('quiz-save-draft-button').click(); await tick();
  await input(h.w, h.d.querySelector('[data-quiz-field="backText"]'), 'Nowa odpowiedź podczas zapisu');
  finish({ sha: 'b'.repeat(40) }); await tick();
  assert.match(h.d.getElementById('quiz-status-badge').textContent, /Niezapisane/);
  assert.equal(h.d.querySelector('[data-quiz-field="backText"]').value, 'Nowa odpowiedź podczas zapisu');
  h.d.getElementById('quiz-save-draft-button').click(); await tick();
  await h.w.ChemQuizBuilder.openAsset({ filename: 'second', repositoryId: 'druga' });
  finish({ sha: 'c'.repeat(40) }); await tick();
  h.w.ChemQuizBuilder.flush(); assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1')).quizId, 'second');
  assert.equal(h.d.getElementById('quiz-id').value, 'second');
  assert.equal(new URL(h.d.querySelector('#quiz-deck-link a').href).searchParams.get('quiz'), 'second');
});

test('quiz text keeps native undo and Ctrl/Cmd+S saves the current draft once', async t => {
  const saved = [], h = await studio(t, { save: async (kind, input) => { saved.push(plain(input)); return { sha: 'b'.repeat(40) }; } });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  const field = h.d.querySelector('[data-quiz-field="prompt"]'); await input(h.w, field, 'Ile atomów wodoru zawiera woda?');
  const undo = new h.w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'z', ctrlKey: true }); field.dispatchEvent(undo);
  assert.equal(undo.defaultPrevented, false, 'Native text undo remains available');
  const save = new h.w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 's', metaKey: true }); field.dispatchEvent(save); await tick();
  assert.equal(save.defaultPrevented, true); assert.equal(saved.length, 1);
  assert.equal(JSON.parse(saved[0].content).questions[0].prompt, 'Ile atomów wodoru zawiera woda?');
  field.dispatchEvent(new h.w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 's', metaKey: true, repeat: true })); await tick(); assert.equal(saved.length, 1);
});

test('actual lesson builder uses multiline options and the same line breaks in saved Markdown and preview', async (t) => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="task-abcd"]').click(); await tick();
  const option = h.d.querySelector('[data-lesson-field="optionItem"]');
  assert.equal(option.tagName, 'TEXTAREA');
  await input(h.w, option, 'Pierwsza odpowiedź\nJej uzasadnienie');
  await input(h.w, h.d.querySelector('[data-lesson-field="question"]'), 'Wiersz pierwszy\nWiersz drugi\n\nOsobny akapit.');
  h.d.querySelector('[data-lesson-panel="preview"]').click(); await tick();
  assert.equal(h.d.querySelector('.preview-choice-copy').textContent, 'Pierwsza odpowiedź\nJej uzasadnienie');
  assert.match(h.d.querySelector('.lesson-preview-body').innerHTML, /Wiersz pierwszy<br>Wiersz drugi/);
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const markdown = h.w.ChemLessonStudioModel.serializeLesson(saved);
  assert.match(markdown, /options_json:/);
  const student = h.w.ChemLesson.parseLesson(markdown, 'entery.md').slides.find((slide) => slide.task);
  assert.equal(student.task.options[0], 'Pierwsza odpowiedź\nJej uzasadnienie');
  assert.match(student.html, /Wiersz pierwszy<br>Wiersz drugi/);
});

test('review ignores late responses from a previously selected student', async (t) => {
  const model = require('../public/members/module/studio/exam-model');
  const exam = model.createExam({ examId: 'race-test' });
  const h = await studio(t, { readExam: async () => ({ content: JSON.stringify(exam), sha: 'saved' }) });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  await h.w.ChemExamBuilder.openAsset({ filename: exam.examId, repositoryId: 'glowne' });
  let firstResponse;
  const row = (id) => ({ userId: id, attemptId: `attempt-${id}`, number: 1, gradingStatus: 'pending_review', status: 'submitted', startedAt: '2026-01-01T12:00:00Z' });
  h.w.fetch = async (url) => {
    const params = new URL(url).searchParams; const userId = params.get('userId');
    if (params.get('view') === 'review') return new Response(JSON.stringify({ attempts: [row('a'), row('b')], cursor: null }));
    if (params.get('view') === 'user') return new Response(JSON.stringify({ user: { attempts: [row(userId)] } }));
    const value = { attempt: { ...row(userId), questions: [], answers: {}, result: { gradingStatus: 'pending_review' } } };
    if (userId === 'a') return new Promise((resolve) => { firstResponse = () => resolve(new Response(JSON.stringify(value))); });
    return new Response(JSON.stringify(value));
  };
  h.d.querySelector('[data-exam-tab="review"]').click(); await tick();
  h.d.querySelector('[data-review-user="a"]').click(); await tick();
  h.d.querySelector('[data-review-user="b"]').click(); await tick();
  assert.match(h.d.querySelector('.exam-attempt-report h3').textContent, /^b /);
  firstResponse(); await tick();
  assert.match(h.d.querySelector('.exam-attempt-report h3').textContent, /^b /);
  assert.equal(h.d.querySelector('[data-review-attempt]').value, 'attempt-b');
});

test('CSV preview preserves formulas, explicitly maps headers, confirms once and never publishes before save', async (t) => {
  const writes = [];
  const h = await studio(t, { save: async (kind, value) => { writes.push({ kind, ...plain(value) }); return { sha: 'd'.repeat(40) }; } });
  h.w.fetch = async () => new Response(JSON.stringify({ catalog: { nodes: [{ id: 'course', type: 'course', title: 'Chemia' }] } }));
  await input(h.w, h.d.getElementById('studio-tool-select'), 'quiz');
  h.d.getElementById('quiz-new-deck-button').click(); await tick();
  await input(h.w, h.d.getElementById('quiz-course'), 'course');
  h.d.getElementById('quiz-import-csv-button').click(); await tick();
  assert.equal(h.d.getElementById('quiz-csv-header').checked, false);
  const csv = 'question,answer,explanation,type,tags\n"Woda, wzór?","$H_2O$","\\frac{a}{b}",flashcard,chemia\n"Woda, wzór?","$H_2O$","\\alpha",flashcard,chemia';
  await input(h.w, h.d.getElementById('quiz-csv-paste-input'), csv);
  h.d.getElementById('quiz-csv-header').click();
  h.d.getElementById('quiz-csv-mode-replace').click(); await new Promise((r) => setTimeout(r, 210));
  assert.equal(h.d.getElementById('quiz-csv-confirm-button').disabled, false, h.d.getElementById('quiz-csv-dialog-status').textContent + h.d.getElementById('quiz-csv-preview-count').textContent);
  assert.match(h.d.getElementById('quiz-csv-preview-count').textContent, /Duplikaty: 1/);
  assert.ok(h.d.querySelector('[data-csv-field="question"]'));
  assert.equal(writes.length, 0);
  h.d.getElementById('quiz-csv-confirm-button').click(); await tick();
  assert.equal(writes.length, 0);
  h.w.ChemQuizBuilder.flush();
  const draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.equal(draft.questions.length, 1); assert.equal(draft.questions[0].front.text, 'Woda, wzór?');
  assert.equal(draft.questions[0].back.text, '$H_2O$'); assert.equal(draft.questions[0].explanation, '\\frac{a}{b}');
  h.d.getElementById('quiz-publish-button').click(); await tick();
  assert.equal(writes.length, 1); assert.equal(JSON.parse(writes[0].content).questions.length, 1);
});

function deferredLesson() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function lessonFixture(filename, repositoryId = 'glowne') {
  const model = require('../public/members/module/studio/lesson-model.js');
  const lesson = model.createStarterLesson(filename); lesson.title = `Lekcja ${filename}`;
  return { content: model.serializeLesson(lesson), repositoryId, sha: `fresh-${filename}` };
}
const lessonAssets = ['a.md', 'b.md'].map(filename => ({kind:'lesson', filename, title:filename, repositoryId:'glowne', sha:`old-${filename}`}));
const openLesson = (h, name) => h.d.querySelector(`#lesson-asset-list [data-asset-filename="${name}"]`).click();

test('lesson opening keeps the latest selection and ignores late successes and errors', async t => {
  const pending = [];
  const h = await studio(t, { list: async kind => kind === 'lesson' ? lessonAssets : [], readLesson: (name, options) => {
    const request = deferredLesson(); pending.push({name, options, ...request}); return request.promise;
  }});
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  openLesson(h,'a.md'); openLesson(h,'b.md');
  assert.equal(h.d.getElementById('lesson-repository-save-button').disabled,true);
  pending[1].resolve(lessonFixture('b.md')); await tick();
  pending[0].resolve(lessonFixture('a.md')); await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'b.md');
  assert.equal(h.d.getElementById('lesson-repository-save-button').disabled,false);
  openLesson(h,'a.md'); openLesson(h,'b.md');
  pending[3].resolve(lessonFixture('b.md')); await tick();
  pending[2].reject(Error('Stary błąd A')); await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'b.md');
  assert.doesNotMatch(h.d.getElementById('lesson-asset-status').textContent,/Stary błąd/);
  assert.equal(pending[0].options.repositoryId,'glowne');
});

test('new lesson, edits and leaving the editor invalidate an outstanding lesson load', async t => {
  let pending;
  const h=await studio(t,{list:async kind=>kind==='lesson'?lessonAssets:[],readLesson:()=>{pending=deferredLesson();return pending.promise;}});
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  openLesson(h,'a.md');h.d.getElementById('lesson-new-button').click();
  pending.resolve(lessonFixture('a.md'));await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'nowa-lekcja.md');
  openLesson(h,'a.md');await input(h.w,h.d.getElementById('lesson-title-input'),'Bieżąca praca');
  pending.resolve(lessonFixture('a.md'));await tick();
  assert.equal(h.d.getElementById('lesson-title-input').value,'Bieżąca praca');
  openLesson(h,'a.md');await input(h.w,h.d.getElementById('studio-tool-select'),'home');
  pending.resolve(lessonFixture('a.md'));await tick();
  assert.equal(h.d.getElementById('lesson-workspace').hidden,true);
  assert.equal(h.d.getElementById('studio-tool-select').value,'home');
});

test('a late lesson publication cannot replace another document or its current SHA', async t => {
  const saves=[],firstSave=deferredLesson();
  const h=await studio(t,{list:async kind=>kind==='lesson'?lessonAssets:[],readLesson:async name=>lessonFixture(name),save:async(kind,body)=>{
    saves.push({kind,...plain(body)});return saves.length===1?firstSave.promise:{sha:'saved-b',repositoryId:'glowne'};
  }});
  h.w.fetch=async()=>new Response(JSON.stringify({ok:true}));
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  openLesson(h,'a.md');await tick();h.d.getElementById('lesson-repository-save-button').click();await tick();
  assert.equal(saves[0].expectedSha,'fresh-a.md','Read SHA wins over stale list SHA');
  openLesson(h,'b.md');await tick();firstSave.resolve({sha:'saved-a',repositoryId:'glowne'});await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'b.md');
  h.d.getElementById('lesson-repository-save-button').click();await tick();
  assert.equal(saves[1].filename,'b.md');assert.equal(saves[1].expectedSha,'fresh-b.md');
});

test('typing during publication preserves unpublished changes and guards duplicate submissions', async t => {
  const saves=[],pending=deferredLesson();
  const h=await studio(t,{list:async kind=>kind==='lesson'?lessonAssets:[],readLesson:async name=>lessonFixture(name),save:async(kind,body)=>{
    saves.push(plain(body));return saves.length===1?pending.promise:{sha:'saved-new',repositoryId:'glowne'};
  }});
  h.w.fetch=async()=>new Response(JSON.stringify({ok:true}));
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');openLesson(h,'a.md');await tick();
  const publish=h.d.getElementById('lesson-repository-save-button');publish.click();publish.dispatchEvent(new h.w.Event('click'));await tick();
  assert.equal(saves.length,1);
  await input(h.w,h.d.getElementById('lesson-title-input'),'Nowszy tytuł');
  pending.resolve({sha:'saved-old',repositoryId:'glowne'});await tick();
  assert.equal(h.d.getElementById('lesson-title-input').value,'Nowszy tytuł');
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1')).title,'Nowszy tytuł');
  publish.click();await tick();
  assert.equal(saves[1].expectedSha,'saved-old');assert.match(saves[1].content,/Nowszy tytuł/);
});

test('reloading a Studio tab restores its own lesson and repository metadata instead of another tab draft', async t => {
  const library={repositories:async()=>[{id:'glowne',default:true,label:'Główne'},{id:'biology',label:'Biologia'}],list:async(kind,opts)=>kind==='lesson'?lessonAssets.map(a=>({...a,repositoryId:opts.repositoryId})):[],readLesson:async(name,opts)=>lessonFixture(name,opts.repositoryId)};
  const first=await studio(t,library);
  await input(first.w,first.d.getElementById('studio-tool-select'),'lesson');await input(first.w,first.d.getElementById('lesson-repository-select'),'biology');openLesson(first,'a.md');await tick();
  first.w.dispatchEvent(new first.w.Event('pagehide'));
  const tabDraft=first.w.sessionStorage.getItem('chemdisk.studio.lesson.v1');
  const model=require('../public/members/module/studio/lesson-model.js');
  const secondDraft=JSON.stringify(model.parseEditableLesson(lessonFixture('b.md').content,'b.md'));
  const saves=[];
  const restored=await studio(t,{...library,save:async(kind,body)=>{saves.push(plain(body));return{sha:'saved-a',repositoryId:body.repositoryId}}},h=>{
    h.w.localStorage.setItem('chemdisk.studio.lesson.v1',secondDraft);
    h.w.sessionStorage.setItem('chemdisk.studio.lesson.v1',tabDraft);
  });
  restored.w.fetch=async()=>new Response(JSON.stringify({ok:true}));
  await input(restored.w,restored.d.getElementById('studio-tool-select'),'lesson');
  assert.equal(restored.d.getElementById('lesson-filename-input').value,'a.md');
  restored.d.getElementById('lesson-repository-save-button').click();await tick();
  assert.equal(saves[0].filename,'a.md');assert.equal(saves[0].expectedSha,'fresh-a.md');
  assert.equal(saves[0].repositoryId,'biology');
  assert.equal(restored.d.getElementById('lesson-repository-select').value,'biology');
});

test('local lesson file reads and repository loads share one current selection', async t => {
  let remote;
  const h=await studio(t,{list:async kind=>kind==='lesson'?lessonAssets:[],readLesson:()=>{remote=deferredLesson();return remote.promise;}});
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  const field=h.d.getElementById('lesson-file-input'),file=deferredLesson();
  openLesson(h,'a.md');
  Object.defineProperty(field,'files',{configurable:true,value:[{name:'local.md',size:100,text:()=>file.promise}]});
  field.dispatchEvent(new h.w.Event('change'));
  file.resolve(lessonFixture('local.md').content);await tick();remote.resolve(lessonFixture('a.md'));await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'local.md');
  assert.equal(h.d.getElementById('undo-button').disabled,true,'Import cannot undo into a different document');
  const second=deferredLesson();Object.defineProperty(field,'files',{configurable:true,value:[{name:'late.md',size:100,text:()=>second.promise}]});
  field.dispatchEvent(new h.w.Event('change'));openLesson(h,'b.md');
  remote.resolve(lessonFixture('b.md'));await tick();second.resolve(lessonFixture('late.md').content);await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'b.md');
});

test('switching repository discards pending lesson reads and old background library refreshes', async t => {
  let refreshing=false;const refresh=deferredLesson(),read=deferredLesson();
  const h=await studio(t,{
    repositories:async()=>[{id:'glowne',default:true,label:'Główne'},{id:'other',label:'Drugie'}],
    list:async(kind,opts)=>kind!=='lesson'?[]:opts.repositoryId==='other'?[{kind:'lesson',filename:'other.md',title:'Other',repositoryId:'other'}]:refreshing?refresh.promise:lessonAssets,
    readLesson:()=>read.promise
  });
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');openLesson(h,'a.md');
  refreshing=true;h.d.dispatchEvent(new h.w.CustomEvent('chemdisk-content-changed',{detail:{kind:'lesson',repositoryId:'glowne'}}));
  await input(h.w,h.d.getElementById('lesson-repository-select'),'other');
  refresh.resolve(lessonAssets);read.resolve(lessonFixture('a.md'));await tick();
  assert.ok(h.d.querySelector('#lesson-asset-list [data-asset-filename="other.md"]'));
  assert.equal(h.d.querySelector('#lesson-asset-list [data-asset-filename="a.md"]'),null);
  assert.equal(h.d.getElementById('lesson-filename-input').value,'nowa-lekcja.md');
});

test('finishing publication while another lesson is loading does not cancel that selection', async t => {
  const saved=deferredLesson(),loading=deferredLesson();
  const h=await studio(t,{list:async kind=>kind==='lesson'?lessonAssets:[],readLesson:name=>name==='a.md'?Promise.resolve(lessonFixture(name)):loading.promise,save:()=>saved.promise});
  h.w.fetch=async()=>new Response(JSON.stringify({ok:true}));
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');openLesson(h,'a.md');await tick();
  h.d.getElementById('lesson-repository-save-button').click();await tick();openLesson(h,'b.md');
  saved.resolve({sha:'saved-a',repositoryId:'glowne'});await tick();loading.resolve(lessonFixture('b.md'));await tick();
  assert.equal(h.d.getElementById('lesson-filename-input').value,'b.md');
});

test('restored lesson selects the actual slide after adding open answers and linked AI reviews', async t => {
  const seed={id:'lesson-old',filename:'odtworzona.md',title:'Odtworzona',slides:[
    {id:'slide-1',blocks:[{id:'block-1',type:'heading',level:2,text:'Pierwszy slajd'}]},
    {id:'slide-2',blocks:[{id:'block-2',type:'heading',level:2,text:'Drugi slajd'}]},
    {id:'slide-3',blocks:[{id:'block-3',type:'heading',level:2,text:'Trzeci slajd'}]}
  ]};
  const h=await studio(t,{},h=>h.w.localStorage.setItem('chemdisk.studio.lesson.v1',JSON.stringify(seed)));
  await input(h.w,h.d.getElementById('studio-tool-select'),'lesson');
  h.d.querySelector('.lesson-slide[data-lesson-slide-id="slide-3"] > .slide-header').click();await tick();
  h.d.querySelector('[data-lesson-quick-task="student-answer"][data-lesson-slide-id="slide-3"]').click();await tick();
  assert.equal(h.d.querySelector('#lesson-preview [data-lesson-preview-slide-id]').dataset.lessonPreviewSlideId,'slide-3');
  assert.ok(h.d.querySelector('[data-lesson-field="question"]'),'Inspector shows the new open question, not a previous block');
  await input(h.w,h.d.querySelector('[data-lesson-field="question"]'),'Wyjaśnij powstawanie H2O.');
  h.d.querySelector('[data-lesson-inspector-action="create-review"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-lesson-field="answerKeyText"]'),'Powstaje woda.');
  await input(h.w,h.d.querySelector('[data-lesson-field="aiInstruction"]'),'Uznaj równoważny wzór chemiczny.');
  const reviewSlide=h.d.querySelector('#lesson-preview [data-lesson-preview-slide-id]').dataset.lessonPreviewSlideId;
  assert.notEqual(reviewSlide,'slide-3');
  for(const id of ['slide-1',reviewSlide,'slide-3','slide-2',reviewSlide]) {
    h.d.querySelector(`.lesson-slide[data-lesson-slide-id="${id}"] > .slide-header`).click();await tick();
    assert.equal(h.d.querySelector('#lesson-preview [data-lesson-preview-slide-id]').dataset.lessonPreviewSlideId,id);
    assert.equal(h.d.querySelector('.lesson-slide.is-selected').dataset.lessonSlideId,id);
  }
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const saved=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const nodes=saved.slides.flatMap(s=>[s,...s.blocks,...s.blocks.flatMap(b=>b.answerKeyBlocks||[])]);
  assert.equal(new Set(nodes.map(n=>n.id)).size,nodes.length);
  const question=saved.slides.find(s=>s.id==='slide-3').blocks.find(b=>b.type==='student-answer');
  const review=saved.slides.find(s=>s.id===reviewSlide).blocks.find(b=>b.type==='answer-review');
  assert.equal(review.questionId,question.questionId);assert.equal(review.aiInstruction,'Uznaj równoważny wzór chemiczny.');
});

test('touch lesson panels preserve edits and offer an optional linked review without creating it automatically', async t => {
  const h = await studio(t, { list: async kind => kind === 'lesson' ? lessonAssets : [], readLesson: async name => lessonFixture(name) }, h => {
    h.w.matchMedia = query => ({ matches: /max-width: (760|1180)px/.test(query), addEventListener() {}, removeEventListener() {} });
  });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  const workspace = h.d.getElementById('lesson-workspace');
  const view = name => h.d.querySelector(`.lesson-view-switch [data-lesson-view="${name}"]`);
  view('palette').click(); await tick();
  assert.equal(workspace.dataset.lessonView, 'palette');
  assert.equal(workspace.classList.contains('is-palette-collapsed'), false);
  assert.equal(view('palette').getAttribute('aria-pressed'), 'true');
  openLesson(h, 'a.md'); await tick();
  assert.equal(workspace.dataset.lessonView, 'canvas', 'Opening a lesson returns to its content');
  assert.ok(h.d.querySelector('.lesson-slide.is-selected'), 'The first slide is selected after opening');
  h.d.querySelector('.lesson-quick-insert [data-lesson-add="student-answer"]').click(); await tick();
  assert.equal(workspace.dataset.lessonView, 'inspector');
  assert.ok(h.d.querySelector('.open-answer-review-offer'));
  assert.equal(h.d.querySelectorAll('.answer-review-builder-node').length, 0);
  await input(h.w, h.d.querySelector('[data-lesson-field="question"]'), 'Wyjaśnij różnicę między jonem a atomem.');
  h.d.querySelector('[data-lesson-inspector-action="defer-review"]').click(); await tick();
  assert.equal(h.d.querySelector('.open-answer-review-offer'), null);
  assert.equal(h.d.querySelector('[data-lesson-field="question"]').value, 'Wyjaśnij różnicę między jonem a atomem.');
  view('preview').click(); await tick();
  assert.equal(workspace.dataset.lessonView, 'preview');
  assert.equal(h.d.getElementById('lesson-preview').hidden, false);
  assert.match(h.d.querySelector('.lesson-preview-body').textContent, /Wyjaśnij różnicę/);
  view('inspector').click(); await tick();
  h.d.querySelector('[data-lesson-inspector-action="create-review"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-lesson-field="answerKeyText"]'), 'Jon ma ładunek, a atom jest obojętny.');
  view('canvas').click(); await tick();
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const sourceIndex = saved.slides.findIndex(s => s.blocks.some(b => b.type === 'student-answer'));
  const question = saved.slides[sourceIndex].blocks.find(b => b.type === 'student-answer');
  const review = saved.slides[sourceIndex + 1].blocks.find(b => b.type === 'answer-review');
  assert.equal(review.questionId, question.questionId);
  assert.equal(review.answerKeyBlocks.find(b => b.type === 'text').text, 'Jon ma ładunek, a atom jest obojętny.');
  assert.equal(view('canvas').getAttribute('aria-pressed'), 'true');
});

test('hidden lesson previews defer media work and rebind interactions when the inspector is expanded', async t => {
  let hydrations = 0;
  const h = await studio(t, { readMediaBlob: async () => new Blob(['fixture']) }, h => {
    h.w.ChemProgressiveImage = { ...h.w.ChemProgressiveImage, loadVisible: async () => { hydrations++; } };
  });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="flashcards"]').click(); await tick();
  assert.equal(hydrations, 0, 'Typing in the inspector does not start hidden preview media work');
  h.d.querySelector('[data-lesson-panel="preview"]').click(); await tick();
  assert.equal(hydrations, 1);
  const toggle = h.d.querySelector('#lesson-workspace [data-studio-toggle="inspector"]');
  toggle.click(); await tick();
  await input(h.w, h.d.getElementById('lesson-title-input'), 'Nowa nazwa');
  assert.equal(hydrations, 1);
  toggle.click(); await tick();
  assert.equal(hydrations, 2);
  const card = h.d.querySelector('#lesson-preview .lesson-flashcard');
  assert.ok(card); card.click();
  assert.equal(card.classList.contains('is-flipped'), true);
});

test('lesson choice cards retain input DOM and correct answer through editing, reordering and type changes', async t => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="task-abcd"]').click(); await tick();
  const card = () => h.d.querySelector('.lesson-task-card');
  const field = (name, index) => card().querySelector(`[data-lesson-inline-field="${name}"]${index == null ? '' : `[data-option-index="${index}"]`}`);
  const question = field('question'); question.focus();
  await input(h.w, question, 'Ile atomów wodoru zawiera woda?');
  const answer = field('optionItem', 2); answer.focus();
  await input(h.w, answer, 'Dwa atomy\nWzór: H₂O');
  assert.equal(field('optionItem', 2), answer, 'Typing keeps the same input instead of replacing its DOM');
  answer.setSelectionRange(2, 5); answer.dispatchEvent(new h.w.Event('input', { bubbles: true })); await tick();
  assert.equal(h.d.activeElement, answer); assert.equal(answer.selectionStart, 2); assert.equal(answer.selectionEnd, 5);
  h.d.getElementById('undo-button').click(); await tick();
  assert.equal(field('optionItem', 2).value, 'Odpowiedź C', 'Undo updates the visible textarea, including when its old prop value matches the restored model');
  h.d.getElementById('redo-button').click(); await tick();
  assert.equal(field('optionItem', 2).value, 'Dwa atomy\nWzór: H₂O');
  field('correctOption', 2).checked = true;
  field('correctOption', 2).dispatchEvent(new h.w.Event('input', { bubbles: true })); await tick();
  assert.equal(card().querySelector('.lesson-task-answer.is-correct').dataset.optionIndex, '2', 'The native input event commits before React can restore the old controlled radio');
  field('correctOption', 2).click(); await tick();
  assert.equal(field('correctOption', 2).checked, true);
  card().querySelector('[data-lesson-task-editor-action="option-up"][data-option-index="2"]').click(); await tick();
  assert.equal(field('correctOption', 1).checked, true);
  assert.equal(field('optionItem', 1).value, 'Dwa atomy\nWzór: H₂O');
  await input(h.w, field('type'), 'choice');
  assert.equal(field('correctOption', 1).checked, true);
  await input(h.w, field('type'), 'abcd');
  assert.equal(field('correctOption', 1).checked, true);
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const task = saved.slides.find(s => s.task).task;
  assert.deepEqual(task.answers, ['B']);
  const runtime = h.w.ChemLesson.parseLesson(h.w.ChemLessonStudioModel.serializeLesson(saved), saved.filename).slides.find(s => s.task).task;
  assert.equal(h.w.ChemLesson.checkAnswer(runtime, 'B'), true); assert.equal(h.w.ChemLesson.checkAnswer(runtime, 'C'), false);
});

test('lesson answer lists support bulk entry, unfinished draft rows and cancellation before dropping extra answers', async t => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="task-abcd"]').click(); await tick();
  const card = () => h.d.querySelector('.lesson-task-card');
  const apply = () => card().querySelector('[data-lesson-task-editor-action="apply-options"]').click();
  await input(h.w, card().querySelector('[data-lesson-options-bulk]'), 'Jeden\nDwa\nTrzy'); apply(); await tick();
  assert.match(card().querySelector('[data-lesson-options-status]').textContent, /dokładnie 4/);
  await input(h.w, card().querySelector('[data-lesson-options-bulk]'), 'Jeden\nDwa\nTrzy\nCztery'); apply(); await tick();
  assert.equal(card().querySelector('[data-lesson-inline-field="optionItem"]').value, 'Jeden');
  await input(h.w, card().querySelector('[data-lesson-inline-field="type"]'), 'choice');
  card().querySelector('[data-lesson-task-editor-action="add-option"]').click(); await tick();
  const fresh = card().querySelector('[data-lesson-inline-field="optionItem"][data-option-index="4"]');
  assert.equal(fresh.value, '');
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const restored = h.w.ChemLessonStudioModel.createLesson(saved);
  assert.equal(restored.slides.find(s => s.task).task.options.length, 5);
  assert.equal(h.w.ChemLessonStudioModel.validateLesson(restored).valid, false, 'An unfinished option is not silently removed on publish');
  h.w.confirm = () => false;
  await input(h.w, card().querySelector('[data-lesson-inline-field="type"]'), 'abcd');
  assert.equal(card().querySelectorAll('[data-lesson-inline-field="optionItem"]').length, 5);
  assert.equal(card().querySelector('[data-lesson-inline-field="type"]').value, 'choice');
  await input(h.w, fresh, 'Pięć');
  card().querySelector('[data-lesson-task-editor-action="remove-option"][data-option-index="4"]').click(); await tick();
  assert.equal(card().querySelectorAll('[data-lesson-inline-field="optionItem"]').length, 4);
});

test('actual presentation paste ignores the media dialog and inserts only once on the originating slide', async t => {
  let uploads = 0, resolveUpload; const writes = [], owners = [];
  const h = await studio(t, { save: async (kind, value) => { writes.push({ kind, ...plain(value) }); return { sha: 'c'.repeat(40) }; }, readMediaBlob: async () => new h.w.Blob(['image']) });
  h.w.URL.createObjectURL = () => 'blob:fixture'; h.w.URL.revokeObjectURL = () => {};
  h.w.ChemMediaManager = { uploadImage: async (file, owner) => { owners.push(owner); uploads++; return new Promise(resolve => { resolveUpload = resolve; }); } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'presentation');
  const before = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  const file = new h.w.File(['png'], 'test.png', { type: 'image/png' });
  const paste = target => { const event = new h.w.Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] } }); target.dispatchEvent(event); };
  const dialog = h.d.createElement('dialog'); dialog.open = true; h.d.body.append(dialog);
  paste(dialog); await tick(); assert.equal(uploads, 0); dialog.remove();
  paste(h.d.getElementById('presentation-canvas')); paste(h.d.getElementById('presentation-canvas')); await tick(); assert.equal(uploads, 1);
  assert.equal(writes[0].kind, 'presentation'); assert.equal(owners[0].scope, 'local');
  assert.equal(owners[0].materialId, writes[0].filename); assert.equal(owners[0].materialKind, 'presentation');
  const originSlide = h.d.querySelector('[data-slide-id].is-active')?.dataset.slideId || before?.slides[0]?.slideId;
  h.d.querySelector('[data-presentation-action="add-slide"]').click(); await tick();
  resolveUpload({ reference: 'photos/test.png', filename: 'test.png', repositoryId: 'glowne' }); await tick();
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  const images = saved.slides.flatMap(slide => slide.elements.filter(item => item.type === 'image').map(item => ({ ...item, slideId: slide.slideId })));
  assert.equal(images.length, 1); assert.equal(images[0].slideId, originSlide || saved.slides[0].slideId); assert.equal(images[0].repositoryId, 'glowne');
});

test('React images distinguish identical references from different repositories', async t => {
  const h = setup(t); const requests = [];
  const question = { questionId: 'q', type: 'single', prompt: 'Obrazy', image: { ref: 'assets/shared/image.png', alt: 'Obraz', repositoryId: 'biology' }, options: [] };
  const getUrl = async (...args) => { requests.push(args); return 'blob:fixture'; };
  h.render('quiz-questions', { questions: [question], answers: {}, results: {}, getUrl, onAnswer() {} }); await tick();
  question.image = { ...question.image, repositoryId: 'chemistry' };
  h.render('quiz-questions', { questions: [question], answers: {}, results: {}, getUrl, onAnswer() {} }); await tick();
  assert.deepEqual(requests, [['assets/shared/image.png', 'biology'], ['assets/shared/image.png', 'chemistry']]);
});

test('presentation image library saves a local owner first and never opens shared storage after a failed save', async t => {
  const saved = [], pickers = []; let fail = true;
  const h = await studio(t, { save: async (kind, value) => { if (fail) throw Error('Zapis niedostępny'); saved.push({ kind, ...plain(value) }); return { sha: 'a'.repeat(40) }; } });
  h.w.ChemMediaManager = { open: async options => pickers.push(options) };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'presentation');
  h.d.querySelector('[data-presentation-action="images"]').click(); await tick();
  assert.equal(pickers.length, 0); assert.match(h.d.getElementById('presentation-status').textContent, /Zapis niedostępny/);
  fail = false; h.d.querySelector('[data-presentation-action="images"]').click(); await tick();
  assert.equal(saved.length, 1); assert.equal(pickers[0].scope, 'local'); assert.equal(pickers[0].lockLocal, true);
  assert.equal(pickers[0].materialId, saved[0].filename);
  h.d.querySelector('[data-presentation-action="images"]').click(); await tick();
  assert.equal(saved.length, 1, 'An existing owner is not saved again just to browse images');
});

test('presentation paste shows an immediate preview and discards upload results after opening another presentation', async t => {
  let resolveUpload; const saved = [];
  const h = await studio(t, { save: async (kind, value) => { saved.push(value); return { sha: 'a'.repeat(40) }; },
    readPresentation: async id => ({ content: JSON.stringify(h.w.ChemPresentationStudioModel.createPresentation({ presentationId: id })), sha: 'b'.repeat(40) }) });
  const revoked = []; h.w.URL.createObjectURL = () => 'blob:pending'; h.w.URL.revokeObjectURL = url => revoked.push(url);
  h.w.ChemMediaManager = { uploadImage: async () => new Promise(resolve => { resolveUpload = resolve; }) };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'presentation');
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => new h.w.File(['png'], 'a.png', { type: 'image/png' }) }] } });
  h.d.getElementById('presentation-canvas').dispatchEvent(event);
  assert.ok(h.d.querySelector('.presentation-upload-preview img')); await tick();
  await h.w.ChemPresentationBuilder.openAsset({ filename: 'second', repositoryId: 'glowne' });
  resolveUpload({ reference: 'photos/a.png', filename: 'a.png', repositoryId: 'glowne' }); await tick();
  const draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  assert.equal(draft.presentationId, 'second'); assert.equal(draft.slides.flatMap(slide => slide.elements).filter(element => element.type === 'image').length, 0);
  assert.equal(h.d.querySelector('.presentation-upload-preview'), null); assert.ok(revoked.includes('blob:pending'));
});

test('exam library and inline paste use only the owning exam, including before the first save', async t => {
  const saved = [], pickers = [], uploads = [];
  const h = await studio(t, { save: async (kind, value) => { saved.push({ kind, ...plain(value) }); return { sha: 'a'.repeat(40) }; }, readMediaBlob: async () => new h.w.Blob(['png']) });
  h.w.URL.createObjectURL = () => 'blob:fixture'; h.w.URL.revokeObjectURL = () => {};
  h.w.ChemMediaManager = { open: async options => pickers.push(options), uploadImage: async (file, owner) => { uploads.push(owner); return { filename: 'a.png', reference: 'photos/a.png', repositoryId: owner.repositoryId }; } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.getElementById('exam-images-button').click(); await tick();
  assert.equal(saved[0].kind, 'exam'); assert.equal(JSON.parse(saved[0].content).status, 'draft');
  assert.equal(pickers[0].lockLocal, true); assert.equal(pickers[0].scope, 'local'); assert.equal(pickers[0].materialId, saved[0].filename);
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => new h.w.File(['png'], 'a.png', { type: 'image/png' }) }] } });
  h.d.querySelector('.exam-media-dropzone').dispatchEvent(event); await tick();
  assert.equal(uploads[0].scope, 'local'); assert.equal(uploads[0].materialKind, 'exam'); assert.equal(uploads[0].materialId, saved[0].filename);
  const draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(draft.questions[0].images[0].ref, 'photos/a.png'); assert.equal(saved.length, 1);
  h.d.getElementById('exam-images-button').click(); await tick();
  assert.equal(pickers.at(-1).draftUsage.get('photos/a.png'), 1);
  assert.equal(pickers.at(-1).selectLabel, 'Dodaj do pytania');
  const target = h.d.querySelector('[data-exam-media-target]');
  await input(h.w, target, target.options[1].value);
  h.d.getElementById('exam-images-button').click(); await tick();
  assert.equal(pickers.at(-1).selectLabel, 'Dodaj do odpowiedzi');
  pickers.at(-1).onSelect({ reference:'photos/b.png', filename:'probka-mxlm6kc6-jt1qd.png' }); await tick();
  const answer = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1')).questions[0].options[0];
  assert.equal(answer.images[0].alt, 'probka');
  h.d.getElementById('exam-images-button').click(); await tick();
  assert.equal(pickers.at(-1).draftUsage.get('photos/b.png'), 1);
});

test('late exam uploads cannot attach to another exam and selection still works after changing editor sections', async t => {
  let resolveUpload, picker;
  const h = await studio(t, { save: async () => ({ sha: 'a'.repeat(40) }),
    readExam: async id => ({ content: JSON.stringify(h.w.ChemExamStudioModel.createExam({ examId: id })), sha: 'b'.repeat(40) }), readMediaBlob: async () => new h.w.Blob(['png']) });
  h.w.URL.createObjectURL = () => 'blob:fixture'; h.w.URL.revokeObjectURL = () => {};
  h.w.ChemMediaManager = { open: async options => { picker = options; }, uploadImage: async () => new Promise(resolve => { resolveUpload = resolve; }) };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => new h.w.File(['png'], 'a.png', { type: 'image/png' }) }] } });
  h.d.querySelector('.exam-media-dropzone').dispatchEvent(event); await tick();
  await h.w.ChemExamBuilder.openAsset({ filename: 'second', repositoryId: 'glowne' });
  resolveUpload({ reference: 'photos/a.png', filename: 'a.png', repositoryId: 'glowne' }); await tick();
  let draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(draft.examId, 'second'); assert.equal(draft.questions[0].images.length, 0);
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  h.d.querySelector('[data-exam-action="open-media-manager"]').click(); await tick();
  h.d.querySelector('[data-exam-tab="information"]').click(); await tick();
  picker.onSelect({ reference: 'photos/b.png', filename: 'b.png', repositoryId: 'glowne' });
  draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(draft.questions[0].images[0].ref, 'photos/b.png', 'Selection targets the original question, not the current editor DOM');
});

test('React image previews appear before full images and cannot overwrite them later', async t => {
  const h = setup(t); let resolvePreview, resolveFull;
  const getUrl = () => new Promise(resolve => { resolveFull = resolve; });
  getUrl.preview = () => new Promise(resolve => { resolvePreview = resolve; });
  const question = { questionId: 'q', type: 'single', prompt: 'Obraz', image: { ref: 'photos/a.png', alt: 'Obraz' }, options: [] };
  h.render('quiz-questions', { questions: [question], answers: {}, results: {}, getUrl, onAnswer() {} }); await tick();
  resolvePreview('blob:thumbnail'); await tick(); assert.equal(h.d.querySelector('img').getAttribute('src'), 'blob:thumbnail');
  resolveFull('blob:full'); await tick(); assert.equal(h.d.querySelector('img').getAttribute('src'), 'blob:full');
  question.image = { ...question.image, ref: 'photos/b.png' };
  h.render('quiz-questions', { questions: [question], answers: {}, results: {}, getUrl, onAnswer() {} }); await tick();
  resolveFull('blob:full-2'); await tick(); resolvePreview('blob:late'); await tick();
  assert.equal(h.d.querySelector('img').getAttribute('src'), 'blob:full-2');
});


test('prompt save survives tab reload with its repository and fresh version; failure retains edits', async t => {
  const assets = [{ kind: 'prompt', filename: 'guide.json', repositoryId: 'biology', sha: 'stale-list' }];
  const library = { repositories: async () => [{id:'biology',default:true,label:'Biologia'}], list: async kind => kind === 'prompt' ? assets : [],
    readPrompt: async () => ({content: JSON.stringify({prompt:'Pytaj krok po kroku.'}), sha:'fresh-read',repositoryId:'biology'}) };
  const first = await studio(t, library);
  await input(first.w, first.d.getElementById('studio-tool-select'), 'prompt');
  first.d.querySelector('#prompt-asset-list [data-asset-filename="guide.json"]').click(); await tick();
  first.w.dispatchEvent(new first.w.Event('pagehide'));
  const tab = first.w.sessionStorage.getItem('chemdisk.studio.prompt.v1');
  const writes = []; let fail = true;
  const h = await studio(t, {...library, save: async (kind, value) => { writes.push(plain(value)); if (fail) throw Error('offline'); return {sha:'updated',repositoryId:'biology'}; }}, h => {
    h.w.sessionStorage.setItem('chemdisk.studio.prompt.v1', tab);
  });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'prompt');
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Zmieniona instrukcja.');
  const button = h.d.getElementById('prompt-repository-save-button'); button.click(); await tick();
  assert.equal(writes[0].expectedSha, 'fresh-read'); assert.equal(button.disabled, false);
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Zmieniona instrukcja.');
  fail = false; button.click(); await tick();
  assert.equal(JSON.parse(h.w.sessionStorage.getItem('chemdisk.studio.prompt.v1')).remoteSha, 'updated');
  assert.equal(writes[1].repositoryId, 'biology');
});

test('prompt format conversion uses the current instruction and undo restores the visible TXT editor', async t => {
  const writes = [], h = await studio(t, { save: async (kind, value) => { writes.push(plain(value)); return {sha:'saved',repositoryId:'glowne'}; } });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'prompt');
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Pierwsza instrukcja.');
  await input(h.w, h.d.getElementById('prompt-format-select'), 'txt');
  const point = () => h.d.querySelector('[data-prompt-point-field="content"]');
  assert.equal(point().value, 'Pierwsza instrukcja.');
  await input(h.w, point(), 'Najnowsza instrukcja.');
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,bubbles:true})); await tick();
  assert.equal(point().value, 'Pierwsza instrukcja.', 'Undo must update the visible controlled React input');
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,shiftKey:true,bubbles:true})); await tick();
  assert.equal(point().value, 'Najnowsza instrukcja.');
  await input(h.w, h.d.getElementById('prompt-format-select'), 'json');
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Najnowsza instrukcja.');
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Jeszcze nowsza instrukcja.');
  await input(h.w, h.d.getElementById('prompt-format-select'), 'txt');
  assert.equal(point().value, 'Jeszcze nowsza instrukcja.');
  h.d.getElementById('prompt-add-point-button').click(); await tick();
  assert.equal(h.d.activeElement, h.d.querySelector('.prompt-point:last-child textarea'));
  await input(h.w, h.d.activeElement, 'Drugi wariant.');
  h.d.getElementById('prompt-repository-save-button').click(); await tick();
  assert.match(writes[0].content, /::punkt 1\nJeszcze nowsza instrukcja\.[\s\S]*::punkt 2\nDrugi wariant\./);
  assert.equal(h.d.getElementById('prompt-save-status').textContent, 'Zapisano w bibliotece');
  h.w.confirm = () => false;
  await input(h.w, h.d.getElementById('prompt-format-select'), 'json');
  assert.equal(h.d.getElementById('prompt-format-select').value, 'txt', 'Cancelling a multi-point conversion retains all points');
  assert.equal(h.d.querySelectorAll('.prompt-point').length, 2);
});

test('prompt save blocks invalid filenames and point numbers while preserving edits during a pending save', async t => {
  const writes = []; let complete;
  const h = await studio(t, {save: (kind, value) => { writes.push(plain(value)); return new Promise(resolve => {complete = resolve;}); }});
  await input(h.w, h.d.getElementById('studio-tool-select'), 'prompt');
  await input(h.w, h.d.getElementById('prompt-filename-input'), '');
  h.d.getElementById('prompt-repository-save-button').click(); await tick();
  assert.equal(writes.length, 0); assert.equal(h.d.activeElement, h.d.getElementById('prompt-filename-input'));
  assert.equal(h.d.getElementById('prompt-filename-input').value, '');
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,bubbles:true})); await tick();
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,shiftKey:true,bubbles:true})); await tick();
  assert.equal(h.d.getElementById('prompt-filename-input').value, '', 'Redo must preserve the invalid input for correction');
  await input(h.w, h.d.getElementById('prompt-filename-input'), 'instrukcja.json');
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Treść wysłana.');
  h.d.getElementById('prompt-repository-save-button').click(); await tick();
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Dalsze zmiany podczas zapisu.');
  complete({sha:'saved',repositoryId:'glowne'}); await tick();
  assert.equal(JSON.parse(writes[0].content).prompt, 'Treść wysłana.');
  assert.equal(h.d.getElementById('prompt-save-status').textContent, 'Niezapisane zmiany');
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Dalsze zmiany podczas zapisu.');
  await input(h.w, h.d.getElementById('prompt-format-select'), 'txt');
  await input(h.w, h.d.querySelector('[data-prompt-point-field="number"]'), '0');
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,bubbles:true})); await tick();
  h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'z',ctrlKey:true,shiftKey:true,bubbles:true})); await tick();
  assert.equal(h.d.querySelector('[data-prompt-point-field="number"]').value, '0', 'Redo must not renumber an invalid point');
  h.d.getElementById('prompt-repository-save-button').click(); await tick();
  assert.equal(writes.length, 1, 'An invalid point number must not be silently saved as 1');
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  const tab = h.w.sessionStorage.getItem('chemdisk.studio.prompt.v1');
  const restored = await studio(t, {}, next => next.w.sessionStorage.setItem('chemdisk.studio.prompt.v1', tab));
  await input(restored.w, restored.d.getElementById('studio-tool-select'), 'prompt');
  assert.equal(restored.d.querySelector('[data-prompt-point-field="number"]').value, '0', 'Recovery must keep unfinished edits visible');
});

test('late local prompt import never replaces newer edits or a newly created instruction', async t => {
  const h = await studio(t); let finish;
  h.w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  h.w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new h.w.Event('close')); };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'prompt');
  const fileInput = h.d.getElementById('prompt-file-input');
  const importSlow = () => {
    Object.defineProperty(fileInput, 'files', {configurable:true,value:[{name:'import.json',size:50,text:()=>new Promise(resolve=>{finish=resolve;})}]});
    fileInput.dispatchEvent(new h.w.Event('change',{bubbles:true}));
  };
  importSlow();
  await input(h.w, h.d.getElementById('prompt-instruction-input'), 'Dalsze pisanie podczas importu.');
  finish(JSON.stringify({prompt:'Stara treść z pliku.'})); await tick();
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Dalsze pisanie podczas importu.');
  importSlow(); h.d.getElementById('prompt-new-button').click(); await tick();
  finish(JSON.stringify({prompt:'Spóźniona treść.'})); await tick();
  assert.equal(h.d.getElementById('prompt-instruction-input').value, '');
  assert.equal(h.d.getElementById('prompt-filename-input').value, 'nowy-prompt.json');
  assert.equal(h.d.getElementById('prompt-save-status').textContent, 'Szkic na tym urządzeniu');
  h.d.getElementById('prompt-source-button').click(); await tick();
  assert.equal(h.d.getElementById('source-dialog').open, true, 'An empty new instruction must accept pasted JSON through the source editor');
  await input(h.w, h.d.getElementById('source-textarea'), JSON.stringify({prompt:'Instrukcja wklejona jako gotowy JSON.'}));
  h.d.getElementById('source-apply-button').click(); await tick();
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Instrukcja wklejona jako gotowy JSON.');
});

test('prompt imports choose the actual file format even when its original name has spaces or Polish letters', async t => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'prompt');
  const fileInput = h.d.getElementById('prompt-file-input');
  const load = async (name, content) => {
    Object.defineProperty(fileInput, 'files', {configurable:true,value:[{name,size:content.length,text:async()=>content}]});
    fileInput.dispatchEvent(new h.w.Event('change',{bubbles:true})); await tick();
  };
  await load('instrukcja chemii.txt', '::punkt 1\nInstrukcja TXT.');
  assert.equal(h.d.getElementById('prompt-format-select').value, 'txt');
  assert.equal(h.d.querySelector('.prompt-point textarea').value, 'Instrukcja TXT.');
  assert.equal(h.d.getElementById('prompt-filename-input').value, 'nowy-prompt.txt');
  await load('Powtórka chemii.json', JSON.stringify({prompt:'Instrukcja JSON.'}));
  assert.equal(h.d.getElementById('prompt-format-select').value, 'json');
  assert.equal(h.d.getElementById('prompt-instruction-input').value, 'Instrukcja JSON.');
  assert.equal(h.d.getElementById('prompt-filename-input').value, 'nowy-prompt.json');
});

test('lesson images can go to an unpublished lesson folder or the shared library without publishing', async t => {
  const writes = [], opens = [];
  const h = await studio(t, {save: async (...args) => writes.push(args)});
  h.w.ChemMediaManager = {open: async options => opens.push(options)};
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-add="image"]').click(); await tick();
  const select = h.d.getElementById('lesson-media-scope');
  await input(h.w, select, 'local');
  const open = () => h.d.querySelector('[data-lesson-media-manager]').click();
  open(); await tick();
  assert.equal(opens[0].scope, 'local'); assert.equal(opens[0].materialKind, 'lesson');
  assert.equal(opens[0].materialId, h.d.getElementById('lesson-filename-input').value);
  await input(h.w, select, 'shared'); open(); await tick();
  assert.equal(opens[1].scope, 'shared'); assert.equal(writes.length, 0);
});

async function lessonImageStudio(t, overrides = {}) {
  const uploads = [], reads = [];
  const h = await studio(t, {
    repositories: async () => [{ id: 'glowne', default: true, label: 'Kurs' }, { id: 'zdjecia', label: 'Zdjęcia', lessonMedia: true }],
    uploadMedia: async value => {
      uploads.push(plain(value));
      return { reference: (value.scope === 'local' ? 'photos/' : 'assets/shared/') + value.filename, thumbnailSaved: !!value.thumbnailBase64 };
    },
    readMediaBlob: async value => { reads.push(plain(value)); return new Blob(['image']); },
    ...overrides
  });
  h.w.URL.createObjectURL = () => 'blob:lesson'; h.w.URL.revokeObjectURL = () => {};
  h.w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  h.w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new h.w.Event('close')); };
  h.evalFile('assets/js/media-manager.js');
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.querySelector('[data-lesson-panel="preview"]').click();
  h.d.querySelector('.lesson-quick-insert [data-lesson-add="image"]').click(); await tick();
  assert.equal(h.d.getElementById('lesson-inspector').hidden, false);
  const images = () => {
    h.w.dispatchEvent(new h.w.Event('pagehide'));
    return JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1')).slides.flatMap(slide => slide.blocks).filter(block => block.type === 'image');
  };
  const paste = () => pasteImage(h, h.d.querySelector('[data-lesson-image-file]'), new h.w.File(['png'], 'Cząsteczka.jpg', { type: 'image/png' }), true);
  return { ...h, uploads, reads, images, paste };
}

test('lesson image paste, cancellation, ALT, owner and MIME survive preview and publication format', async t => {
  const h = await lessonImageStudio(t);
  const before = h.images();
  assert.equal(h.paste().defaultPrevented, true);
  h.d.querySelector('.chem-thumbnail-dialog').dispatchEvent(new h.w.Event('cancel', { cancelable: true })); await tick();
  assert.equal(h.uploads.length, 0); assert.deepEqual(h.images(), before);
  h.paste(); h.d.querySelector('.chem-thumbnail-dialog button:nth-child(2)').click(); await tick();
  assert.equal(h.uploads[0].repositoryId, 'zdjecia'); assert.equal(h.uploads[0].scope, 'shared');
  assert.match(h.d.querySelector('.lesson-image-status').textContent, /Zapisano oryginał/);
  assert.match(h.uploads[0].filename, /\.png$/); assert.equal(h.images().at(-1).alt, 'Cząsteczka');
  assert.equal(h.reads[0].variant, 'thumbnail'); assert.equal(h.reads[0].repositoryId, 'zdjecia');
  await input(h.w, h.d.querySelector('[data-lesson-field="alt"]'), 'Schemat wody');
  await input(h.w, h.d.querySelector('[data-lesson-image-scope]'), 'local');
  assert.equal(h.d.getElementById('lesson-media-scope').value, 'local');
  h.paste(); h.d.querySelector('.chem-thumbnail-dialog button:nth-child(2)').click(); await tick();
  const image = h.images().at(-1);
  assert.equal(image.repositoryId, 'glowne'); assert.equal(image.owner, h.d.getElementById('lesson-filename-input').value);
  assert.equal(h.uploads[1].materialId, image.owner);
  assert.equal(image.alt, 'Schemat wody');
  const model = h.w.ChemLessonStudioModel;
  const md = model.serializeLesson(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1')));
  const restored = model.parseEditableLesson(md, image.owner).slides.flatMap(slide => slide.blocks).find(block => block.ref === image.ref);
  assert.equal(restored.owner, image.owner); assert.equal(restored.alt, image.alt);
  h.d.querySelector('[data-lesson-panel="preview"]').click(); await tick();
  assert.ok(h.reads.some(read => read.materialId === image.owner && read.repositoryId === 'glowne' && !read.variant));
});

test('pasting on the compact lesson canvas does not replace an image in a hidden inspector', async t => {
  const h = await lessonImageStudio(t);
  h.w.matchMedia = query => ({ matches: query.includes('1180px'), addEventListener() {} });
  h.d.querySelector('.lesson-view-switch [data-lesson-view="canvas"]').click();
  await tick();
  const before = h.images();
  const event = pasteImage(h, h.d.querySelector('.lesson-slide'), new h.w.File(['png'], 'drugi.png', { type: 'image/png' }));
  assert.equal(event.defaultPrevented, true);
  h.d.querySelector('.chem-thumbnail-dialog button:nth-child(2)').click();
  await tick();
  const after = h.images();
  assert.equal(after.length, before.length + 1);
  assert.deepEqual(after.find(block => block.id === before.at(-1).id), before.at(-1));
  assert.ok(after.some(block => block.ref === 'assets/shared/' + h.uploads[0].filename));
});

test('late lesson image cannot publish early or replace the next draft', async t => {
  let finish;
  const h = await lessonImageStudio(t, { uploadMedia: () => new Promise(resolve => { finish = resolve; }) });
  h.paste(); h.d.querySelector('.chem-thumbnail-dialog button:nth-child(2)').click(); await tick();
  assert.equal(typeof finish, 'function');
  assert.equal(h.d.getElementById('lesson-repository-save-button').disabled, true);
  h.d.getElementById('lesson-new-button').click(); await tick();
  const next = h.images();
  finish({ reference: 'assets/shared/late.png' }); await tick();
  assert.deepEqual(h.images(), next);
  assert.equal(h.d.getElementById('lesson-repository-save-button').disabled, false);
});

test('dropping a file on another lesson slide inserts a new block on that slide only', async t => {
  const h = await lessonImageStudio(t);
  h.d.querySelector('[data-lesson-add="slide"]').click(); await tick();
  const slides = h.d.querySelectorAll('.lesson-slide');
  const target = slides[slides.length - 1];
  const drop = new h.w.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [new h.w.File(['png'], 'test.png', { type: 'image/png' })] } });
  target.dispatchEvent(drop); assert.ok(drop.defaultPrevented);
  h.d.querySelector('.chem-thumbnail-dialog button:nth-child(2)').click(); await tick();
  assert.equal(h.uploads.length, 1);
  assert.equal(h.d.querySelectorAll('.lesson-slide:last-of-type [data-block-type="image"]').length, 1);
  assert.equal(h.images().at(-1).ref, 'assets/shared/' + h.uploads[0].filename);
  h.d.getElementById('undo-button').click(); await tick();
  assert.ok(!h.images().some(block => block.ref.includes(h.uploads[0].filename)));
});

test('React exam player displays CKE source text separately and toggles the two-column layout', async t => {
  const h=setup(t,'members/module/exam/index.html','?exam=test&repo=glowne');
  h.w.ChemExamClient={mutate:async()=>({})};
  h.evalFile('assets/js/assessment-text.js');
  h.w.eval(read('members/module/exam/script.js').replace("document.addEventListener('DOMContentLoaded', start);",'window.testExam={state,bind,initializeAttempt,renderAttempt,toggleSplitScreen};'));
  const a=attempt([{questionId:'source',type:'short_text',prompt:'Podaj obserwację.',sourceText:'Wprowadzenie CKE: **Do roztworu dodano sól.**',images:[]},{questionId:'regular',type:'short_text',prompt:'Drugie pytanie',images:[]}]);
  const player=h.w.testExam;player.state.reference={repositoryId:'glowne',examId:'test'};player.initializeAttempt(a,false);player.bind();player.renderAttempt();await tick();
  assert.equal(player.state.questionDomCache.size,0,'React exams must not build a second, unused set of all question DOM trees');
  const source=h.d.querySelector('.exam-source-content');
  assert.ok(source,'The active React view must display source text, not only the legacy view');
  assert.match(source.textContent,/Do roztworu dodano sól/);assert.ok(source.querySelector('strong'));
  assert.equal(h.d.querySelector('.is-interactive h2').textContent,'Podaj obserwację.');
  await input(h.w,h.d.querySelector('[data-answer-input]'),'Powstał osad.');
  player.toggleSplitScreen();await tick();
  assert.equal(h.d.querySelector('.exam-splitscreen-layout'),null);
  assert.ok(h.d.querySelector('.exam-source-stacked'));
  assert.match(h.d.querySelector('.exam-source-content').textContent,/Wprowadzenie CKE/);
  assert.equal(h.d.querySelector('[data-answer-input]').value,'Powstał osad.');
  player.state.attempt.currentIndex=1;player.state.splitScreen=false;player.renderAttempt();await tick();
  assert.equal(h.d.querySelector('.exam-source-content'),null);
  player.toggleSplitScreen();await tick();assert.ok(h.d.querySelector('.exam-splitscreen-col.is-prompt-col'));
  player.toggleSplitScreen();await tick();assert.equal(h.d.querySelector('.exam-splitscreen-layout'),null);
});

test('exam source text and attached photos survive saving, reopening, and conversion to the student payload', async t=>{
  const model=require('../public/members/module/studio/exam-model.js'),backend=require('../netlify/exam-common.js');
  const saved=[], seed=model.createExam({examId:'source-photos',questions:[{questionId:'q1',type:'short_text',prompt:'Wyjaśnij doświadczenie.',acceptedAnswers:['osad']}]}),records=new Map([['source-photos',JSON.stringify(seed)]]);
  const h=await studio(t,{readExam:async id=>({content:records.get(id),sha:'a'.repeat(40)}),readMediaBlob:async()=>new h.w.Blob(['png']),save:async(kind,value)=>{saved.push({...plain(value),kind});records.set(value.filename,value.content);return{sha:'b'.repeat(40)};}});
  h.w.URL.createObjectURL=()=> 'blob:exam-test';h.w.URL.revokeObjectURL=()=>{};let picker;
  h.w.ChemMediaManager={open:async options=>{picker=options;}};
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="questions"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Tekst źródłowy CKE: obserwuj dwie probówki.');
  h.d.querySelector('[data-exam-action="open-media-manager"]').click();await tick();
  picker.onSelect({reference:'photos/probowki.png',repositoryId:'glowne',displayName:'Dwie probówki'});await tick();
  h.d.querySelector('[data-exam-tab="information"]').click();await tick();
  assert.match(h.d.getElementById('exam-status-badge').textContent,/Niezapisane/,'Changing tabs must not claim that the new image has been saved');
  h.d.getElementById('exam-save-draft-button').click();await tick();await tick();
  const record=JSON.parse(records.get(seed.examId)),question=backend.safeQuestion(backend.normalizeQuestion(record.questions[0]));
  assert.equal(question.sourceText,'Tekst źródłowy CKE: obserwuj dwie probówki.');
  assert.equal(question.images[0].ref,'photos/probowki.png');assert.equal(question.images[0].repositoryId,'glowne');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="questions"]').click();await tick();
  assert.equal(h.d.querySelector('[data-exam-path="@sourceText"]').value,question.sourceText);
  assert.match(h.d.querySelector('.exam-media-list').textContent,/photos\/probowki.png/);
});

test('late exam photo edits remain visibly unsaved and preview cannot show the old saved version', async t=>{
  const model=require('../public/members/module/studio/exam-model.js'),seed=model.createExam({examId:'photo-race'});
  const writes=[];let finishSave,picker,opens=0;
  const h=await studio(t,{readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readMediaBlob:async()=>new h.w.Blob(['png']),save:(kind,value)=>{writes.push(plain(value));return new Promise(resolve=>{finishSave=resolve;});}});
  h.w.ChemContentLibrary.examUrl=()=>'/members/module/exam/?exam=photo-race&repo=glowne';
  h.w.URL.createObjectURL=()=> 'blob:race';h.w.URL.revokeObjectURL=()=>{};h.w.open=()=>{opens++;};
  h.w.ChemMediaManager={open:async options=>{picker=options;}};
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="questions"]').click();await tick();
  h.d.getElementById('exam-images-button').click();await tick();
  assert.equal(typeof picker.onSelect,'function','The toolbar library can insert into the currently edited question');
  h.d.getElementById('exam-save-draft-button').click();await tick();
  picker.onSelect({reference:'photos/during-save.png',repositoryId:'glowne'});await tick();
  finishSave({sha:'b'.repeat(40)});await tick();await tick();
  assert.equal(JSON.parse(writes[0].content).questions[0].images.length,0);
  assert.match(h.d.getElementById('exam-status-badge').textContent,/Niezapisane/);
  assert.match(h.d.getElementById('exam-builder-status').textContent,/Nowsze zmiany/);
  h.d.getElementById('exam-preview-button').click();assert.equal(opens,0);
  assert.match(h.d.getElementById('exam-builder-status').textContent,/Zapisz zmiany/);
  h.d.getElementById('exam-save-draft-button').click();await tick();
  assert.equal(writes[1].expectedSha,'b'.repeat(40));
  assert.equal(JSON.parse(writes[1].content).questions[0].images[0].ref,'photos/during-save.png');
  finishSave({sha:'c'.repeat(40)});await tick();await tick();
  assert.equal(h.d.getElementById('exam-status-badge').textContent,'Zapisany szkic');
  h.d.getElementById('exam-preview-button').click();assert.equal(opens,1,h.d.getElementById('exam-builder-status').textContent);
});

test('exam upload attaches to the selected answer and a failed definition save retains both source and photo for retry', async t=>{
  const model=require('../public/members/module/studio/exam-model.js'),seed=model.createExam({examId:'answer-photo'}),writes=[],uploads=[];let fail=true;
  const h=await studio(t,{readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readMediaBlob:async()=>new h.w.Blob(['png']),save:async(kind,value)=>{writes.push(plain(value));if(fail)throw Error('Test: zapis niedostępny');return{sha:'b'.repeat(40)};}});
  h.w.URL.createObjectURL=()=> 'blob:answer';h.w.URL.revokeObjectURL=()=>{};
  h.w.ChemMediaManager={chooseThumbnails:async()=>true,uploadImage:async(file,owner)=>{uploads.push({...owner,name:file.name});return{reference:'photos/answer.png',repositoryId:'glowne'};}};
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="questions"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Opis doświadczenia z ilustracją.');
  await input(h.w,h.d.querySelector('[data-exam-media-target]'),'answer:'+seed.questions[0].options[1].answerId);
  const files=h.d.querySelector('[data-exam-media-input]');
  Object.defineProperty(files,'files',{value:[new h.w.File(['png'],'answer.png',{type:'image/png'})]});
  files.dispatchEvent(new h.w.Event('change',{bubbles:true}));await tick();await tick();
  assert.equal(uploads[0].materialId,seed.examId);assert.equal(uploads[0].createThumbnails,true);
  h.d.getElementById('exam-save-draft-button').click();await tick();
  assert.match(h.d.getElementById('exam-builder-status').textContent,/zapis niedostępny/);
  assert.match(h.d.getElementById('exam-status-badge').textContent,/Niezapisane/);
  fail=false;h.d.getElementById('exam-save-draft-button').click();await tick();await tick();
  for(const write of writes){const question=JSON.parse(write.content).questions[0];assert.equal(question.sourceText,'Opis doświadczenia z ilustracją.');assert.equal(question.images.length,0);assert.equal(question.options[1].images[0].ref,'photos/answer.png');}
  assert.equal(h.d.getElementById('exam-status-badge').textContent,'Zapisany szkic');
});

test('bank source edits stay unsaved across tabs and edits during saving are retained for the next save', async t => {
  const model=require('../public/members/module/studio/exam-model.js');
  const seed=model.createExam({examId:'bank-source',questionRefs:['bank-q']});
  const bank=model.createQuestionBank({questions:[{questionId:'bank-q',type:'short_text',prompt:'Wyjaśnij obserwację.',sourceText:'Zapisane wprowadzenie.'}]});
  const writes=[];let finishBank;
  const h=await studio(t,{readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readQuestionBank:async()=>({content:JSON.stringify(bank),sha:'b'.repeat(40)}),save:async(kind,value)=>{writes.push({kind,...plain(value)});if(kind==='question_bank')return new Promise(resolve=>{finishBank=resolve;});return{sha:'c'.repeat(40)};}});
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();
  h.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Pierwsza zmiana wprowadzenia.');
  h.d.querySelector('[data-exam-tab="information"]').click();await tick();
  assert.match(h.d.getElementById('exam-status-badge').textContent,/Niezapisane/);
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();
  h.d.getElementById('exam-save-draft-button').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Nowsza zmiana wprowadzenia.');
  finishBank({sha:'d'.repeat(40)});await tick();await tick();
  assert.equal(JSON.parse(writes[0].content).questions[0].sourceText,'Pierwsza zmiana wprowadzenia.');
  assert.match(h.d.getElementById('exam-status-badge').textContent,/Niezapisane/);
  assert.match(h.d.getElementById('exam-builder-status').textContent,/Nowsze zmiany/);
  h.d.getElementById('exam-save-draft-button').click();await tick();
  assert.equal(writes[2].kind,'question_bank');assert.equal(writes[2].expectedSha,'d'.repeat(40));
  assert.equal(JSON.parse(writes[2].content).questions[0].sourceText,'Nowsza zmiana wprowadzenia.');
  finishBank({sha:'e'.repeat(40)});await tick();await tick();
  assert.equal(h.d.getElementById('exam-status-badge').textContent,'Zapisany szkic');
});

test('reopening Studio preserves an unsaved bank introduction and uses its original revision when saving', async t => {
  const model=require('../public/members/module/studio/exam-model.js');
  const seed=model.createExam({examId:'bank-draft',questionRefs:['bank-q']});
  const bank=model.createQuestionBank({questions:[{questionId:'bank-q',type:'short_text',prompt:'Wyjaśnij.',sourceText:'Oryginał'}]});
  const library={readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readQuestionBank:async()=>({content:JSON.stringify(bank),sha:'b'.repeat(40)})};
  const h=await studio(t,library);
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();h.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Nieutrwalony tekst źródłowy.');
  h.w.ChemExamBuilder.flush();
  const storage=Object.fromEntries(Object.keys(h.w.localStorage).map(key=>[key,h.w.localStorage.getItem(key)])),writes=[];
  const next=await studio(t,{...library,save:async(kind,value)=>{writes.push({kind,...plain(value)});return{sha:'c'.repeat(40)};}},n=>{for(const [key,value] of Object.entries(storage))n.w.localStorage.setItem(key,value);});
  await input(next.w,next.d.getElementById('studio-tool-select'),'exam');
  next.d.querySelector('[data-exam-tab="bank"]').click();await tick();next.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();
  assert.equal(next.d.querySelector('[data-exam-path="@sourceText"]').value,'Nieutrwalony tekst źródłowy.');
  assert.match(next.d.getElementById('exam-status-badge').textContent,/Niezapisane/);
  next.d.getElementById('exam-save-draft-button').click();await tick();await tick();
  assert.equal(writes[0].kind,'question_bank');assert.equal(writes[0].expectedSha,'b'.repeat(40));
  assert.equal(JSON.parse(writes[0].content).questions[0].sourceText,'Nieutrwalony tekst źródłowy.');
});

test('opening another exam library never silently transfers the previous question bank', async t => {
  const model=require('../public/members/module/studio/exam-model.js'),seed=model.createExam({examId:'bank-owner'});
  const bank=model.createQuestionBank({questions:[{questionId:'bank-q',type:'short_text',prompt:'Pytanie tylko z pierwszej biblioteki.'}]}),writes=[];
  const h=await studio(t,{repositories:async()=>[{id:'glowne',default:true,label:'Pierwsza'},{id:'druga',label:'Druga'}],readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readQuestionBank:async({repositoryId})=>{if(repositoryId==='druga')throw Object.assign(Error('Brak banku'),{status:404});return{content:JSON.stringify(bank),sha:'b'.repeat(40)};},save:async(kind,value)=>{writes.push({kind,...plain(value)});return{sha:'c'.repeat(40)};}});
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();h.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();
  await input(h.w,h.d.querySelector('[data-exam-path="@sourceText"]'),'Lokalna zmiana w pierwszej bibliotece.');
  await assert.rejects(h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'druga'}),/Zapisz zmiany banku/);
  assert.equal(h.d.getElementById('exam-repository-select').value,'glowne');
  assert.equal(h.d.querySelector('[data-exam-path="@sourceText"]').value,'Lokalna zmiana w pierwszej bibliotece.');
  h.d.getElementById('exam-save-draft-button').click();await tick();await tick();writes.length=0;
  await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'druga'});
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();
  assert.equal(h.d.querySelector('[data-exam-action="select-bank-question"]'),null);
  h.d.getElementById('exam-save-draft-button').click();await tick();await tick();
  assert.deepEqual(writes.map(write=>write.kind),['exam']);assert.equal(writes[0].repositoryId,'druga');
});

test('a slow exam image upload survives changing the question type and reports a removed answer target', async t => {
  const model=require('../public/members/module/studio/exam-model.js'),seed=model.createExam({examId:'slow-photo'});let finish;
  const h=await studio(t,{readExam:async()=>({content:JSON.stringify(seed),sha:'a'.repeat(40)}),readMediaBlob:async()=>new h.w.Blob(['image'])});
  h.w.URL.createObjectURL=()=> 'blob:photo';h.w.URL.revokeObjectURL=()=>{};
  h.w.ChemMediaManager={chooseThumbnails:async()=>false,uploadImage:()=>new Promise(resolve=>{finish=resolve;})};
  const upload=async()=>{const control=h.d.querySelector('[data-exam-media-input]');Object.defineProperty(control,'files',{value:[new h.w.File(['image'],'photo.png',{type:'image/png'})]});control.dispatchEvent(new h.w.Event('change',{bubbles:true}));await tick();};
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');await h.w.ChemExamBuilder.openAsset({filename:seed.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="questions"]').click();await tick();await upload();
  await input(h.w,h.d.querySelector('[data-exam-path="@type"]'),'short_text');
  finish({reference:'photos/question.png',repositoryId:'glowne'});await tick();await tick();
  let saved=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(saved.questions[0].type,'short_text');assert.equal(saved.questions[0].images[0]?.ref,'photos/question.png');
  await input(h.w,h.d.querySelector('[data-exam-path="@type"]'),'single_choice');
  await input(h.w,h.d.querySelector('[data-exam-media-target]'),'answer:'+JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1')).questions[0].options[0].answerId);
  await upload();await input(h.w,h.d.querySelector('[data-exam-path="@type"]'),'short_text');
  finish({reference:'photos/answer.png',repositoryId:'glowne'});await tick();await tick();
  assert.match(h.d.getElementById('exam-builder-status').textContent,/bibliotece obrazów/);
  assert.ok(h.d.getElementById('exam-builder-status').classList.contains('is-error'));
  saved=JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));assert.equal(saved.questions[0].images.length,1);
});

test('a student can retry a failed exam image without changing their answer or restarting the attempt', async t => {
  const h=setup(t);let requests=0,answers=0;
  const getUrl=async()=>{requests++;if(requests===1)throw Error('Temporary network error');return'blob:recovered';};
  const a=attempt([{questionId:'retry-image',type:'single_choice',prompt:'Wybierz obraz.',images:[],options:[{answerId:'a',text:'Odpowiedź A',images:[{ref:'photos/a.png',alt:'Doświadczenie'}]},{answerId:'b',text:'Odpowiedź B'}]}]);a.answers['retry-image']='b';
  h.render('exam-questions',{indices:[0],attempt:a,typeLabel:v=>v,getUrl,onAnswer(){answers++;},onConfirm(){}});await tick();
  assert.match(h.d.querySelector('[role="status"]').textContent,/Nie udało się/);
  const retry=h.d.querySelector('[data-image-retry]');assert.ok(retry,'A transient failure must be recoverable inside the active question');
  retry.click();await tick();await tick();
  assert.equal(requests,2);assert.equal(h.d.querySelector('img').getAttribute('src'),'blob:recovered');
  assert.equal(h.d.querySelector('[data-image-retry]'),null);assert.equal(h.d.querySelector('input[value="b"]').checked,true);assert.equal(answers,0);
});

test('bank questions have a media picker and upload images that survive reopening and reuse in two exams', async t => {
  const model=require('../public/members/module/studio/exam-model.js'),backend=require('../netlify/exam-common.js');
  let exam=model.createExam({examId:'bank-images',questions:[],questionRefs:['bank-q']}),bank=model.createQuestionBank({questions:[{questionId:'bank-q',prompt:'Wybierz obraz.'}]});
  const writes=[],uploads=[];let picker;
  const api={readExam:async()=>({content:JSON.stringify(exam),sha:'a'.repeat(40)}),readQuestionBank:async()=>({content:JSON.stringify(bank),sha:'b'.repeat(40)}),save:async(kind,value)=>{writes.push({kind,...plain(value)});if(kind==='question_bank')bank=JSON.parse(value.content);else exam=JSON.parse(value.content);return{sha:'c'.repeat(40)};}};
  const h=await studio(t,api);h.w.ChemContentLibrary.readMediaBlob=async()=>new h.w.Blob(['image']);h.w.URL.createObjectURL=()=> 'blob:bank';h.w.URL.revokeObjectURL=()=>{};
  h.w.ChemMediaManager={open:async options=>{picker=options;},chooseThumbnails:async()=>true,uploadImage:async(file,owner)=>{uploads.push(owner);return{reference:'bank-photos/answer.png',repositoryId:'glowne'};}};
  await input(h.w,h.d.getElementById('studio-tool-select'),'exam');await h.w.ChemExamBuilder.openAsset({filename:exam.examId,repositoryId:'glowne'});
  h.d.querySelector('[data-exam-tab="bank"]').click();await tick();h.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();
  assert.equal(h.d.querySelector('[data-exam-path="@images"]'),null,'Bank authors should not have to type image paths');
  assert.ok(h.d.querySelector('[data-exam-media-input]'),'The same file picker is available in the bank');
  h.d.getElementById('exam-images-button').click();await tick();assert.equal(picker.materialKind,'question_bank');assert.equal(picker.materialId,'question-bank.json');assert.equal(picker.lockLocal,true);
  picker.onSelect({reference:'bank-photos/question.png',repositoryId:'glowne',displayName:'Schemat'});await tick();
  await input(h.w,h.d.querySelector('[data-exam-media-target]'),'answer:'+bank.questions[0].options[0].answerId);
  const control=h.d.querySelector('[data-exam-media-input]');Object.defineProperty(control,'files',{value:[new h.w.File(['image'],'answer.png',{type:'image/png'})]});control.dispatchEvent(new h.w.Event('change',{bubbles:true}));await tick();await tick();
  assert.equal(uploads[0].materialKind,'question_bank');assert.equal(uploads[0].materialId,'question-bank.json');assert.equal(uploads[0].createThumbnails,true);
  h.d.getElementById('exam-save-draft-button').click();await tick();await tick();
  assert.equal(bank.questions[0].images[0].ref,'bank-photos/question.png');assert.equal(bank.questions[0].options[0].images[0].ref,'bank-photos/answer.png');
  const next=await studio(t,api);next.w.ChemContentLibrary.readMediaBlob=async()=>new next.w.Blob(['image']);next.w.URL.createObjectURL=()=> 'blob:restored';next.w.URL.revokeObjectURL=()=>{};
  await input(next.w,next.d.getElementById('studio-tool-select'),'exam');await next.w.ChemExamBuilder.openAsset({filename:exam.examId,repositoryId:'glowne'});
  next.d.querySelector('[data-exam-tab="bank"]').click();await tick();next.d.querySelector('[data-exam-action="select-bank-question"]').click();await tick();assert.equal(next.d.querySelectorAll('.exam-media-item').length,2);
  await input(next.w,next.d.querySelector('[data-exam-media-alt]'),'Nowy opis ilustracji');next.d.getElementById('exam-save-draft-button').click();await tick();await tick();assert.equal(bank.questions[0].images[0].alt,'Nowy opis ilustracji');
  for(const examId of ['bank-images','second-exam']){const question=backend.safeQuestion(backend.selectAttemptQuestions({...exam,examId},backend.normalizeQuestionBank(bank))[0]);assert.equal(question.images[0].ref,'bank-photos/question.png');assert.equal(question.options[0].images[0].ref,'bank-photos/answer.png');}
  next.d.querySelector('[data-exam-action="remove-media-reference"]').click();await tick();next.d.getElementById('exam-save-draft-button').click();await tick();await tick();assert.equal(bank.questions[0].images.length,0);assert.equal(bank.questions[0].options[0].images.length,1);
});

test('pasting into a new incomplete bank question creates only its container and can retry a failed save', async t => {
  const writes = [], uploads = []; let fail = true;
  const h = await studio(t, {
    readQuestionBank: async () => { throw Object.assign(Error('Not found'), { status: 404 }); },
    save: async (kind, value) => {
      writes.push({ kind, ...plain(value) });
      if (fail) throw Error('Test: bank unavailable');
      return { sha: 'b'.repeat(40) };
    },
    readMediaBlob: async () => new h.w.Blob(['image'])
  });
  h.w.URL.createObjectURL = () => 'blob:bank'; h.w.URL.revokeObjectURL = () => {};
  h.w.ChemMediaManager = {
    chooseThumbnails: async () => false,
    uploadImage: async (file, owner) => { uploads.push(owner); return { reference: 'bank-photos/pasted.png', repositoryId: 'glowne' }; }
  };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="bank"]').click(); await tick();
  h.d.querySelector('[data-exam-action="add-bank-question"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-exam-path="@type"]'), 'short_text');
  await input(h.w, h.d.querySelector('.answer-row-list input[type="text"]'), '');
  const paste = () => pasteImage(h, h.d.querySelector('.exam-media-dropzone'), new h.w.File(['png'], 'pasted.png', { type: 'image/png' }));
  assert.equal(paste().defaultPrevented, true); await tick(); await tick();
  assert.equal(uploads.length, 0); assert.match(h.d.getElementById('exam-builder-status').textContent, /bank unavailable/);
  fail = false; paste(); await tick(); await tick();
  assert.equal(writes.length, 2); assert.ok(writes.every(write => write.kind === 'question_bank' && JSON.parse(write.content).questions.length === 0));
  assert.equal(uploads.length, 1); assert.equal(uploads[0].materialKind, 'question_bank');
  assert.equal(uploads[0].createThumbnails, false);
  assert.equal(h.d.querySelectorAll('.exam-media-item').length, 1);
  assert.equal(h.d.querySelector('[data-exam-path="@type"]').value, 'short_text');
  h.w.ChemExamBuilder.flush();
  const draft = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.question-bank.v1'));
  assert.equal(draft.questions[0].images[0].ref, 'bank-photos/pasted.png');
});

test('student media loading resolves bank images independently of the current exam and keeps ordinary images local', async t => {
  const h = setup(t, 'members/module/exam/index.html'), reads = [];
  h.w.ChemContentLibrary = { readMediaBlob: async owner => { reads.push(plain(owner)); return new h.w.Blob(['image']); } };
  h.w.eval(read('members/module/exam/script.js').replace("document.addEventListener('DOMContentLoaded', start);", 'window.testExam = { state, fetchProtectedImageBlob };'));
  const api = h.w.testExam;
  for (const examId of ['one', 'two']) {
    api.state.reference = { examId, repositoryId: 'glowne' };
    await api.fetchProtectedImageBlob('bank-photos/image.png', '', 'thumbnail');
    assert.equal(reads.at(-1).materialKind, 'question_bank'); assert.equal(reads.at(-1).materialId, 'question-bank.json');
    assert.equal(reads.at(-1).variant, 'thumbnail'); assert.equal(reads.at(-1).repositoryId, 'glowne');
    await api.fetchProtectedImageBlob('photos/image.png', '', '');
    assert.equal(reads.at(-1).materialKind, 'exam'); assert.equal(reads.at(-1).materialId, examId);
  }
  await api.fetchProtectedImageBlob('bank-photos/image.png', 'other-repository', '');
  assert.equal(reads.at(-1).repositoryId, 'other-repository');
  await api.fetchProtectedImageBlob('assets/shared/old.png', '', '');
  assert.equal(reads.at(-1).scope, 'shared'); assert.equal(reads.at(-1).materialId, '');
});

test('exam author edits answers in place, adds with focus and reorders a stable answer key', async t => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  const prompt = h.d.querySelector('.assessment-editor > textarea');
  await input(h.w, prompt, 'Wybierz prawidłowy wzór.');
  const answers = () => [...h.d.querySelectorAll('.answer-choice-card')];
  await input(h.w, answers()[1].querySelector('textarea'), 'H₂O\nCząsteczka wody');
  answers()[1].querySelector('input[type="radio"]').click();
  const correctId = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1')).questions[0].correctAnswerIds[0];
  answers()[1].querySelector('[aria-label="Przenieś wyżej odpowiedź B"]').click(); await tick();
  assert.equal(answers()[0].querySelector('textarea').value, 'H₂O\nCząsteczka wody');
  assert.equal(answers()[0].querySelector('input').checked, true);
  h.d.querySelector('.exam-answer-fields .answer-configurator > button').click(); await tick();
  assert.equal(answers().length, 5);
  assert.equal(h.d.activeElement, answers()[4].querySelector('textarea'));
  assert.equal(h.d.querySelector('.assessment-editor > textarea'), prompt, 'Adding an answer does not recreate the prompt editor');
  const fresh = answers()[4].querySelector('textarea');
  await input(h.w, fresh, 'Nowa odpowiedź');
  fresh.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); await tick();
  assert.equal(answers().length, 6); assert.equal(h.d.activeElement, answers()[5].querySelector('textarea'));
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(saved.questions[0].correctAnswerIds[0], correctId); assert.equal(saved.questions[0].options[0].answerId, correctId);
  const globalTime = saved.timing.questionLimitSeconds;
  [...h.d.querySelectorAll('.exam-preset-pill')].find(button => button.textContent === '30s').click(); await tick();
  const timed = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(timed.questions[0].timeLimitSeconds, 30); assert.equal(timed.timing.questionLimitSeconds, globalTime);
  assert.equal(h.w.ChemExamStudioModel.createExam(timed).questions[0].timeLimitSeconds, 30);
  [...h.d.querySelectorAll('.exam-preset-pill')].find(button => button.textContent === 'Domyślny z egzaminu').click(); await tick();
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1')).questions[0].timeLimitSeconds, null);
});

test('exam author creates common question types directly and navigates to the selected editor with keyboard focus', async t => {
  const h = await studio(t); await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  assert.equal(h.d.querySelector('.exam-question-settings').open, false);
  assert.equal(h.d.querySelector('.exam-question-media-details').open, false);
  assert.equal([...h.d.querySelectorAll('#exam-workspace button')].filter(button => button.textContent === 'Podgląd ucznia').length, 1);
  h.d.querySelector('[data-exam-add-type="open_answer"]').click(); await tick();
  const prompt = h.d.querySelector('.assessment-editor > textarea');
  assert.equal(h.d.querySelector('[data-exam-path="@type"]').value, 'open_answer');
  assert.equal(h.d.activeElement, prompt); assert.equal(h.d.querySelector('.exam-question-catalog').open, false);
  await input(h.w, prompt, 'Wyjaśnij działanie doświadczenia.');
  h.d.querySelector('.exam-question-navigation [aria-label="Edytuj poprzednie pytanie"]').click(); await tick();
  assert.equal(h.d.querySelector('[data-exam-path="@type"]').value, 'single_choice');
  assert.equal(h.d.activeElement, h.d.querySelector('.exam-current-question-heading h3'));
  assert.match(h.d.activeElement.textContent, /1 z 2/);
  h.d.querySelector('.exam-question-navigation [aria-label="Edytuj następne pytanie"]').click(); await tick();
  assert.equal(h.d.querySelector('.assessment-editor > textarea').value, 'Wyjaśnij działanie doświadczenia.');
  assert.equal(h.d.querySelector('.exam-question-navigation [aria-label="Edytuj następne pytanie"]').disabled, true);
  const catalog = h.d.querySelector('.exam-question-catalog'); catalog.open = true; await tick();
  h.d.querySelector('.exam-question-card [data-exam-action="select-question"]').click(); await tick();
  assert.equal(h.d.querySelector('.exam-question-catalog').open, false);
  assert.equal(h.d.activeElement, h.d.querySelector('.exam-current-question-heading h3'));
  h.d.querySelector('[data-exam-add-type="multiple_choice"]').click(); await tick();
  assert.equal(h.d.querySelector('[data-exam-path="@type"]').value, 'multiple_choice');
  assert.equal(h.d.activeElement, h.d.querySelector('.assessment-editor > textarea'));
});

test('exam author sets a custom question time and clears it back to the inherited setting', async t => {
  const h = await studio(t); await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  const draft = () => JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  const globalTime = h.w.ChemExamStudioModel.createExam().timing.questionLimitSeconds;
  const control = h.d.querySelector('[data-exam-path="@timeLimitSeconds"]');
  const preset = value => [...h.d.querySelectorAll('[data-time-preset]')].find(button => button.dataset.timePreset === value);
  await input(h.w, control, '45');
  assert.equal(draft().questions[0].timeLimitSeconds, 45); assert.equal(draft().timing.questionLimitSeconds, globalTime);
  assert.equal(preset('null').getAttribute('aria-pressed'), 'false');
  await input(h.w, control, '');
  assert.equal(draft().questions[0].timeLimitSeconds, null);
  assert.equal(preset('null').getAttribute('aria-pressed'), 'true');
  await input(h.w, control, '0'); assert.equal(draft().questions[0].timeLimitSeconds, 0);
  assert.equal(preset('0').getAttribute('aria-pressed'), 'true');
});

test('exam author does not render a hidden prompt preview and sees the latest text after opening it', async t => {
  const h = await studio(t); await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  let previews = 0;
  const observer = new h.w.MutationObserver(() => previews++);
  observer.observe(h.d.querySelector('.assessment-editor-preview'), { childList: true, subtree: true, characterData: true });
  t.after(() => observer.disconnect());
  const prompt = h.d.querySelector('.assessment-editor > textarea');
  await input(h.w, prompt, 'Aktualna treść pytania'); await new Promise(resolve => setTimeout(resolve, 210));
  assert.equal(previews, 0);
  const tools = h.d.querySelector('.assessment-tools'), preview = tools.querySelector('.assessment-preview-details');
  tools.open = true; preview.open = true; await tick();
  assert.ok(previews > 0); assert.match(h.d.querySelector('.assessment-editor-preview').textContent, /Aktualna treść/);
  tools.open = false; await tick(); const before = previews;
  await input(h.w, prompt, 'Nowsza treść pytania'); await new Promise(resolve => setTimeout(resolve, 210));
  assert.equal(previews, before);
  tools.open = true; await tick(); assert.match(h.d.querySelector('.assessment-editor-preview').textContent, /Nowsza treść/);
});

test('exam question type changes ask before losing the key and true-false creates exactly two options', async t => {
  const h = await studio(t); await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  await input(h.w, h.d.querySelector('[data-exam-path="@type"]'), 'multiple_choice');
  h.d.querySelectorAll('.answer-choice-card input')[1].click(); await tick();
  let confirms = 0; h.w.confirm = () => { confirms++; return false; };
  await input(h.w, h.d.querySelector('[data-exam-path="@type"]'), 'single_choice');
  assert.equal(h.d.querySelector('[data-exam-path="@type"]').value, 'multiple_choice');
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1')).questions[0].correctAnswerIds.length, 2);
  assert.ok(confirms > 0);
  h.w.confirm = () => true;
  await input(h.w, h.d.querySelector('[data-exam-path="@type"]'), 'true_false');
  assert.equal(h.d.querySelectorAll('.answer-choice-card').length, 2);
  assert.deepEqual([...h.d.querySelectorAll('.answer-choice-card textarea')].map(node => node.value), ['Prawda', 'Fałsz']);
});

test('exam answer paste uses the clicked answer, falls back without a thumbnail and keeps ongoing text edits', async t => {
  let completeUpload; const reads = [], uploads = [], revoked = [];
  const h = await studio(t, { save: async () => ({ sha: 'a'.repeat(40) }), readMediaBlob: async request => {
    reads.push(plain(request)); if (request.variant === 'thumbnail') throw Error('No thumbnail'); return new h.w.Blob(['png']);
  } });
  h.w.URL.createObjectURL = () => 'blob:original'; h.w.URL.revokeObjectURL = url => revoked.push(url);
  h.w.ChemMediaManager = { chooseThumbnails: async () => false, uploadImage: async (file, owner) => {
    uploads.push(plain(owner)); return new Promise(resolve => { completeUpload = resolve; });
  } };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam'); h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  const answer = h.d.querySelectorAll('.answer-choice-card')[2], target = answer.getAttribute('data-answer-target');
  pasteImage(h, answer.querySelector('textarea'), new h.w.File(['png'], 'answer.png', { type: 'image/png' })); await tick();
  assert.equal(uploads.length, 1); assert.equal(uploads[0].createThumbnails, false);
  const prompt = h.d.querySelector('.assessment-editor > textarea'); await input(h.w, prompt, 'Polecenie pisane w czasie wysyłania.');
  prompt.focus(); completeUpload({ reference: 'photos/answer.png', filename: 'answer.png', repositoryId: 'glowne' }); await tick(); await tick();
  assert.equal(h.d.querySelector('.assessment-editor > textarea'), prompt); assert.equal(h.d.activeElement, prompt);
  const saved = JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1'));
  assert.equal(saved.questions[0].prompt, prompt.value); assert.equal(saved.questions[0].images.length, 0);
  assert.equal(saved.questions[0].options.find(option => `answer:${option.answerId}` === target).images[0].ref, 'photos/answer.png');
  assert.ok(reads.some(request => request.variant === 'thumbnail')); assert.ok(reads.some(request => !request.variant));
  assert.equal(h.d.querySelector('.exam-media-item img').getAttribute('src'), 'blob:original');
  h.d.querySelector('.exam-answer-fields .answer-configurator > button').click(); await tick();
  assert.ok(revoked.includes('blob:original'), 'Replacing the media panel releases its previous preview URL');
  assert.equal(h.d.querySelector('.assessment-editor > textarea'), prompt);
});

test('exam and bank render bounded pages and search across questions outside the visible page', async t => {
  const model = require('../public/members/module/studio/exam-model.js');
  const questions = Array.from({ length: 1500 }, (_, index) => model.createQuestion({ questionId: `q-${index}`, prompt: `Pytanie ${index}`, tags: index === 1499 ? ['ostatnie'] : [] }));
  const h = await studio(t, { readQuestionBank: async () => ({ content: JSON.stringify({ questions }), sha: 'a'.repeat(40) }) }, h => {
    h.w.localStorage.setItem('chemdisk.studio.exam.v1', JSON.stringify(model.createExam({ examId: 'duzy', questions })));
  });
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam'); h.d.querySelector('[data-exam-tab="questions"]').click(); await tick();
  assert.equal(h.d.querySelectorAll('.exam-question-card').length, 12);
  h.d.querySelector('[data-paged-list-more="exam-questions"]').click(); await tick();
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^13\./);
  const prompt = h.d.querySelector('.assessment-editor > textarea');
  await input(h.w, h.d.querySelector('[data-question-search]'), 'ostatnie');
  assert.equal(h.d.querySelectorAll('.exam-question-card').length, 1); assert.equal(h.d.querySelector('.assessment-editor > textarea'), prompt);
  h.d.querySelector('[data-exam-action="select-question"]').click(); await tick();
  assert.equal(h.d.querySelector('.assessment-editor > textarea').value, 'Pytanie 1499');
  h.d.querySelector('[data-exam-tab="bank"]').click(); await tick(); assert.equal(h.d.querySelectorAll('.exam-question-card').length, 12);
  await input(h.w, h.d.querySelector('[data-bank-search]'), 'ostatnie');
  assert.equal(h.d.querySelectorAll('.exam-question-card').length, 1); assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1500\./);
});

test('exam question filters and pages reset for another exam, a new exam and another repository; deletion reveals the adjacent question', async t => {
  const model = require('../public/members/module/studio/exam-model.js');
  const questions = prefix => Array.from({ length: 30 }, (_, index) => model.createQuestion({ questionId: `${prefix}-${index}`, prompt: `${prefix} pytanie ${index}${index === 29 ? ' unikalne' : ''}` }));
  const a = model.createExam({ examId: 'exam-a', questions: questions('a') });
  const b = model.createExam({ examId: 'exam-b', questions: questions('b') });
  const h = await studio(t, {
    repositories: async () => [{ id: 'glowne', default: true, label: 'Główna' }, { id: 'druga', label: 'Druga' }],
    readExam: async id => ({ content: JSON.stringify(id === 'exam-b' ? b : a), sha: 'b'.repeat(40) }),
    readQuestionBank: async ({ repositoryId }) => ({ content: JSON.stringify({ questions: questions(repositoryId === 'druga' ? 'drugi-bank' : 'bank') }), sha: 'a'.repeat(40) })
  }, h => { h.w.localStorage.setItem('chemdisk.studio.exam.v1', JSON.stringify(a)); });
  h.w.confirm = () => true;
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  const tab = async name => { h.d.querySelector(`[data-exam-tab="${name}"]`).click(); await tick(); };
  const next = async key => {
    const button = [...h.d.querySelectorAll(`[data-paged-list-more="${key}"]`)].find(node => node.textContent === 'Następna strona');
    assert.ok(button); button.click(); await tick();
  };
  const selected = id => assert.equal(h.d.querySelector('.exam-question-editor')?.dataset.questionId, id);
  const visibleSelected = id => assert.ok(h.d.querySelector(`.exam-question-card.is-selected [data-question-id="${id}"]`), `Selected ${id} is visible on the current page`);

  await tab('questions'); await next('exam-questions');
  await input(h.w, h.d.querySelector('[data-question-search]'), 'a pytanie 29');
  await tab('bank'); await next('bank-questions');
  await input(h.w, h.d.querySelector('[data-bank-search]'), 'unikalne');
  await h.w.ChemExamBuilder.openAsset({ filename: 'exam-b', repositoryId: 'glowne' }); await tick();
  await tab('questions');
  assert.equal(h.d.querySelector('[data-question-search]').value, '');
  assert.equal(h.d.querySelectorAll('.exam-question-card').length, 12);
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1\./); selected('b-0');
  await next('exam-questions');
  h.d.querySelector('[data-exam-action="select-question"][data-question-id="b-12"]').click(); await tick();
  h.d.querySelector('[data-exam-action="delete-question"][data-question-id="b-12"]').click(); await tick();
  selected('b-13'); visibleSelected('b-13');
  await next('exam-questions');
  h.d.querySelector('[data-exam-action="delete-question"][data-question-id="b-29"]').click(); await tick();
  selected('b-28'); visibleSelected('b-28');

  await tab('bank'); assert.equal(h.d.querySelector('[data-bank-search]').value, '');
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1\./);
  await next('bank-questions');
  h.d.querySelector('[data-exam-action="select-bank-question"][data-question-id="bank-12"]').click(); await tick();
  h.d.querySelector('[data-exam-action="delete-bank-question"][data-question-id="bank-12"]').click(); await tick();
  selected('bank-13'); visibleSelected('bank-13');
  await input(h.w, h.d.querySelector('[data-bank-search]'), 'brak takiego pytania');
  await tab('questions'); await input(h.w, h.d.querySelector('[data-question-search]'), 'brak takiego pytania');
  await input(h.w, h.d.getElementById('exam-repository-select'), 'druga'); await tick();
  assert.equal(h.d.querySelector('[data-question-search]').value, '');
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1\./);
  await tab('bank'); assert.equal(h.d.querySelector('[data-bank-search]').value, '');
  assert.match(h.d.querySelector('.exam-question-card strong').textContent, /drugi-bank pytanie 0/);
  await next('bank-questions'); await input(h.w, h.d.querySelector('[data-bank-search]'), 'unikalne');
  await tab('questions'); await next('exam-questions'); await input(h.w, h.d.querySelector('[data-question-search]'), 'unikalne');
  h.d.getElementById('exam-new-button').click(); await tick(); await tab('questions');
  assert.equal(h.d.querySelector('[data-question-search]').value, '');
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1\./);
  await tab('bank'); assert.equal(h.d.querySelector('[data-bank-search]').value, '');
  assert.match(h.d.querySelector('.exam-question-card small').textContent, /^1\./);
});

test('the lesson toolbar inserts a new local photo on the chosen slide, preserves the default and supports undo', async t => {
  const opens = [], writes = [];
  const h = await studio(t, { save: async (...args) => writes.push(args), readMediaBlob: async () => new h.w.Blob(['png']) });
  h.w.URL.createObjectURL = () => 'blob:lesson-local';
  h.w.URL.revokeObjectURL = () => {};
  h.w.ChemMediaManager = { open: async options => opens.push(options) };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  const button = h.d.getElementById('lesson-images-button');
  const filename = h.d.getElementById('lesson-filename-input');
  const images = () => {
    h.w.dispatchEvent(new h.w.Event('pagehide'));
    return JSON.parse(h.w.localStorage.getItem('chemdisk.studio.lesson.v1')).slides
      .map(slide => slide.blocks.filter(block => block.type === 'image'));
  };
  await input(h.w, filename, 'brak rozszerzenia');
  button.click(); assert.equal(opens.length, 0);
  await input(h.w, filename, 'woda.md');
  h.d.querySelector('#lesson-canvas-panel [data-lesson-add="slide"]').click(); await tick();
  const initial = images();
  button.click();
  const picker = opens.at(-1);
  assert.equal(picker.materialKind, 'lesson');
  assert.equal(picker.materialId, 'woda.md');
  assert.equal(picker.repositoryId, 'glowne');
  assert.equal(picker.scope, 'local');
  assert.equal(picker.lockLocal, true);
  assert.equal(picker.selectLabel, 'Wstaw na slajd 2');
  assert.deepEqual(images(), initial);
  const photo = { reference: 'photos/woda.png', filename: 'woda.png' };
  picker.onSelect(photo); await tick();
  const after = images();
  assert.deepEqual(after[0], initial[0]);
  assert.equal(after[1].length, 1);
  assert.equal(after[1][0].owner, 'woda.md');
  assert.equal(after[1][0].repositoryId, 'glowne');
  assert.equal(h.d.getElementById('lesson-media-scope').value, 'shared');
  button.click();
  assert.equal(opens.at(-1).draftUsage.get(photo.reference), 1);
  opens.at(-1).onSelect(photo); await tick();
  assert.equal(images()[1].length, 2);
  h.d.getElementById('undo-button').click(); await tick();
  assert.deepEqual(images(), after);
  button.click();
  await input(h.w, filename, 'inna.md');
  opens.at(-1).onSelect(photo); await tick();
  assert.deepEqual(images(), after);
  button.click();
  assert.equal(opens.at(-1).draftUsage.size, 0);
  assert.equal(writes.length, 0);
});

test('creating a new lesson avoids a local folder already used by the previous draft', async t => {
  const h = await studio(t);
  const opens = [];
  h.w.ChemMediaManager = { open: async options => opens.push(options) };
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.d.getElementById('lesson-images-button').click();
  h.d.getElementById('lesson-new-button').click(); await tick();
  h.d.getElementById('lesson-images-button').click();
  assert.notEqual(opens[0].materialId, opens[1].materialId);
  assert.equal(opens[1].draftUsage.size, 0);
});

test('the exam navigator focuses the requested question when the entire exam is on one page', async t => {
  const h = setup(t, 'members/module/exam/index.html', '?exam=test&repo=glowne');
  const exam = attempt(Array.from({ length: 10 }, (_, i) => ({questionId:'q'+i,type:'short_text',prompt:'Treść '+i})));
  exam.exam.display.mode = 'all';
  const requests = [];
  h.w.ChemExamClient = { mutate: async (action, {body}) => {
    requests.push(action);
    return { attempt: { ...plain(exam), currentIndex: body.targetIndex, revision: 2 } };
  }};
  h.w.eval(read('members/module/exam/script.js').replace("document.addEventListener('DOMContentLoaded', start);", 'window.player={state,bind,initializeAttempt,renderAttempt};'));
  const player = h.w.player;
  player.state.reference = { repositoryId:'glowne', examId:'test' };
  player.bind();
  assert.equal(h.d.getElementById('exam-splitscreen-btn').hidden, true);
  h.d.getElementById('exam-splitscreen-btn').click();
  player.initializeAttempt(exam, false); player.renderAttempt();
  const grid = h.d.getElementById('exam-navigator-grid');
  assert.equal(grid.querySelectorAll('.is-current').length, 1);
  grid.children[7].click(); await tick();
  assert.equal(grid.children[7].getAttribute('aria-current'), 'step');
  assert.equal(h.d.activeElement, h.d.querySelector('.exam-question[data-question-index="7"]'));
  grid.children[7].click(); await tick();
  assert.deepEqual(requests, ['navigate']);
});

test('Studio refreshes only the changed lesson folder once after closing a batch upload', async t => {
  const calls = [];
  const h = await studio(t, {
    list: async kind => kind === 'lesson' ? [{ filename: 'woda.md', kind, repositoryId: 'glowne' }] : [],
    listMedia: async input => {
      calls.push(input);
      return input.refresh ? [{ filename: 'woda.png', displayName: 'Obieg wody', reference: 'photos/woda.png', hasThumbnail: true }] : [];
    }
  });
  const folder = '[data-explorer-owner-key="glowne:lesson:woda.md"]';
  h.d.querySelector(folder + ' > summary').click(); await tick();
  assert.equal(calls.length, 1);
  const dialog = h.d.createElement('dialog');
  dialog.className = 'chem-media-dialog';
  dialog.setAttribute('open', '');
  h.d.body.append(dialog);
  for (const materialId of ['woda.md', 'inna.md', 'woda.md']) {
    h.d.dispatchEvent(new h.w.CustomEvent('chemdisk-media-changed', {
      detail: { materialKind: 'lesson', materialId, repositoryId: 'glowne' }
    }));
  }
  assert.equal(calls.length, 1);
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new h.w.Event('close')); await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].refresh, true);
  assert.equal(calls[1].materialId, 'woda.md');
  assert.match(h.d.querySelector(folder).textContent, /Obieg wody.*miniatura/);
});

test('working on a lesson leaves exam drafts untouched and only a real exam edit marks a new draft dirty', async t => {
  const h = await studio(t);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'lesson');
  h.w.dispatchEvent(new h.w.Event('pagehide'));
  assert.equal(h.w.localStorage.getItem('chemdisk.studio.exam.v1'), null);
  await input(h.w, h.d.getElementById('studio-tool-select'), 'exam');
  const badge = h.d.getElementById('exam-status-badge');
  assert.equal(badge.textContent, 'Szkic na tym urządzeniu');
  await input(h.w, h.d.querySelector('[data-exam-path="metadata.name"]'), 'Woda');
  assert.equal(badge.textContent, 'Niezapisane zmiany');
  assert.equal(JSON.parse(h.w.localStorage.getItem('chemdisk.studio.exam.v1.owner')).dirty, true);
});

test('Studio applies AI settings to the selected slide and supports cancel and undo', async t => {
  const { w, d } = await studio(t);
  const id = key => d.getElementById(key);
  await input(w, id('studio-tool-select'), 'presentation');
  const dialog = id('presentation-ai-settings'), form = id('presentation-ai-form');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new w.Event('close')); };
  const submit = () => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  id('presentation-ai-button').click();
  assert.equal(form.elements.enabled.checked, false);
  form.elements.enabled.checked = true;
  form.elements.slideScope.value = 'author';
  submit();
  assert.equal(dialog.open, true);
  assert.match(id('presentation-ai-status').textContent, /Uzupełnij/);
  form.elements.slideContext.value = 'Własna wskazówka';
  id('presentation-ai-preview').open = true;
  form.dispatchEvent(new w.Event('input'));
  assert.equal(id('presentation-ai-preview').querySelector('pre').textContent, 'Własna wskazówka');
  submit(); await tick();
  assert.equal(dialog.open, false);
  assert.equal(id('presentation-ai-button').classList.contains('is-enabled'), true);
  id('presentation-ai-button').click();
  form.elements.enabled.checked = false;
  form.querySelector('[data-ai-dismiss]').click();
  assert.equal(id('presentation-ai-button').classList.contains('is-enabled'), true);
  d.querySelector('[data-presentation-action="undo"]').click(); await tick();
  assert.equal(id('presentation-ai-button').classList.contains('is-enabled'), false);
});

test('quiz progress ignores AI text and jumping to a required question beyond page one preserves typed answers and AI', async t => {
  const h = setup(t, 'members/module/quiz/index.html', '?quiz=test&repo=glowne');
  const quiz = { metadata: { title: 'Quiz', description: '', cover: {} },
    settings: { passingScore: 50, allowRetry: true, shuffleQuestions: false, showFeedback: true },
    questions: Array.from({ length: 26 }, (_, i) => ({ questionId: 'q' + i, type: 'text', prompt: 'Woda', points: 1,
      required: i === 0 || i === 25, image: {}, aiHelpEnabled: i === 0 })) };
  h.w.fetch = async () => ({ ok: true, json: async () => ({ quiz }) });
  h.evalFile('members/module/quiz/script.js'); await tick();
  const meter = h.d.getElementById('quiz-progress-meter'), chat = h.d.querySelector('.quiz-flashcard-ai textarea');
  await input(h.w, chat, 'Prośba o wskazówkę');
  assert.equal(meter.value, 0);
  assert.equal(h.d.querySelector('[data-question-id="q25"]'), null);
  const answer = h.d.querySelector('[data-answer-text]');
  await input(h.w, answer, 'H2O');
  assert.equal(meter.value, 1);
  h.d.getElementById('quiz-next-missing').click(); await tick();
  assert.equal(h.d.activeElement.dataset.questionId, 'q25');
  assert.equal(h.d.querySelector('[data-answer-text]').value, 'H2O');
  assert.equal(h.d.querySelector('.quiz-flashcard-ai textarea'), chat);
  assert.equal(chat.value, 'Prośba o wskazówkę');
  await input(h.w, answer, '  ');
  assert.equal(meter.value, 0);
});

test('duplicating a lesson preserves thumbnail choices per image and writes each original once', async t => {
  const saved = [], encoded = [], read = [];
  const h = await studio(t, {
    list: async kind => kind === 'lesson' ? [{ filename: 'woda.md', kind, repositoryId: 'glowne' }] : [],
    listMedia: async () => ['obraz.png', 'stary.png', 'rysunek.svg'].map((filename, index) => ({
      filename, reference: 'photos/' + filename, mimeType: index === 2 ? 'image/svg+xml' : 'image/png', hasThumbnail: index === 0
    })),
    validateFilename: (kind, name) => name,
    readLesson: async () => ({ content: '# Lekcja' }),
    save: async () => ({ sha: 'a'.repeat(40) }),
    readMediaBlob: async input => { read.push(input); return new Blob([input.reference]); },
    uploadMedia: async input => { saved.push(input); return { thumbnailSaved: !!input.thumbnailBase64 }; }
  });
  h.w.ChemMediaManager = { prepareThumbnail: async blob => {
    encoded.push(await blob.text()); return { thumbnailBase64: 'd2VicA==' };
  } };
  h.w.prompt = () => 'nowa.md';
  const folder = '[data-explorer-owner-key="glowne:lesson:woda.md"]';
  h.d.querySelector(folder + ' > summary').click(); await tick();
  h.d.querySelector(folder + ' [data-explorer-duplicate]').click();
  for (let i = 0; i < 10 && saved.length < 3; i++) await tick();
  assert.equal(saved.length, 3);
  assert.deepEqual(encoded, ['photos/obraz.png']);
  assert.ok(read.every(item => !item.variant && item.materialId === 'woda.md'));
  assert.ok(saved.every(item => item.materialId === 'nowa.md' && item.repositoryId === 'glowne' && item.scope === 'local'));
  assert.deepEqual(saved.map(item => item.thumbnailBase64), ['d2VicA==', undefined, undefined]);
});

test('Studio retries an unknown thumbnail status and refreshes the expanded folder without scanning closed lessons', async t => {
  const calls = [];
  let ready = null;
  const h = await studio(t, {
    list: async kind => kind === 'lesson' ? ['woda.md', 'sole.md'].map(filename => ({ filename, kind, repositoryId: 'glowne' })) : [],
    listMedia: async input => {
      calls.push(input);
      return [{ filename: 'woda.png', reference: 'photos/woda.png', hasThumbnail: ready }];
    }
  });
  const folder = '[data-explorer-owner-key="glowne:lesson:woda.md"]';
  h.d.querySelector(folder + ' > summary').click(); await tick();
  assert.match(h.d.querySelector(folder).textContent, /stan miniatury nieznany/);
  ready = false;
  [...h.d.querySelectorAll(folder + ' button')].find(btn => btn.textContent === 'Sprawdź ponownie miniatury').click(); await tick();
  assert.match(h.d.querySelector(folder).textContent, /bez miniatury/);
  ready = true;
  h.d.getElementById('content-explorer-refresh').click(); await tick(); await tick();
  assert.match(h.d.querySelector(folder).textContent, /woda.png.*miniatura/);
  assert.deepEqual(calls.map(call => call.materialId), ['woda.md', 'woda.md', 'woda.md']);
  assert.ok(calls.slice(1).every(call => call.refresh));
});

test('exam bank adds filtered and newly edited questions once, persists references and detaches without deleting', async t => {
  const model = require('../public/members/module/studio/exam-model.js');
  const { resolveExamQuestions } = require('../netlify/exam-common.js');
  let exam = model.createExam({ examId: 'woda', questions: Array.from({ length: 12 }, (_, i) => ({
    questionId: 'own-' + i, prompt: 'Własne ' + i
  })) });
  let bank = model.createQuestionBank({ questions: [
    { questionId: 'salt', prompt: 'Jak powstaje sól?' }, { questionId: 'water', prompt: 'Wzór wody?' }
  ] });
  const writes = [];
  const { d, w } = await studio(t, {
    readExam: async () => ({ content: JSON.stringify(exam), sha: 'a'.repeat(40) }),
    readQuestionBank: async () => ({ content: JSON.stringify(bank), sha: 'b'.repeat(40) }),
    save: async (kind, value) => {
      writes.push(kind);
      if (kind === 'question_bank') bank = JSON.parse(value.content);
      else exam = JSON.parse(value.content);
      return { sha: 'c'.repeat(40) };
    }
  });
  const open = async () => { await w.ChemExamBuilder.openAsset({ filename: 'woda', repositoryId: 'glowne' }); await tick(); };
  const click = async selector => {
    const node = d.querySelector(selector);
    assert.ok(node && !node.disabled, selector);
    node.click();
    await tick();
  };
  await input(w, d.getElementById('studio-tool-select'), 'exam');
  await open();
  await click('[data-exam-tab="questions"]');
  await click('[data-open-question-bank]');
  const search = d.querySelector('[data-bank-search]');
  await input(w, search, 'wody');
  const action = '[data-bank-list] [data-exam-action="use-bank-question"]';
  const target = d.querySelector(action);
  assert.equal(target.dataset.questionId, 'water');
  search.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(d.querySelector(action), target, 'Blur after filtering must not replace the click target');
  await click(action);
  assert.equal(search.value, 'wody');
  assert.equal(d.querySelector(action), null);
  assert.ok(d.querySelector('[data-bank-list] [data-exam-action="show-bank-reference"]'));

  await click('[data-exam-action="add-bank-question"]');
  const id = d.querySelector('[data-exam-path="@questionId"]');
  await input(w, id, 'new');
  await input(w, id, 'new-water');
  await input(w, d.querySelector('.exam-question-editor .assessment-editor > textarea'), 'Temperatura wrzenia wody?');
  await click('.exam-bank-link [data-exam-action="use-bank-question"]');
  assert.match(d.querySelector('.exam-bank-count').textContent, /2$/);
  await click('.exam-bank-link [data-exam-action="show-bank-reference"]');
  assert.ok(d.querySelector('.exam-question-catalog').open);
  assert.equal(d.querySelector('.exam-question-card.is-selected .exam-question-select').dataset.questionId, 'new-water');
  await click('#exam-save-draft-button');
  await tick();
  assert.deepEqual(writes, ['question_bank', 'exam']);
  assert.deepEqual(exam.questionRefs, ['water', 'new-water']);
  assert.deepEqual(resolveExamQuestions(exam, bank).slice(12).map(q => q.prompt), ['Wzór wody?', 'Temperatura wrzenia wody?']);

  await open();
  await click('[data-exam-tab="bank"]');
  await click('[data-bank-list] [data-exam-action="show-bank-reference"][data-question-id="water"]');
  await click('.exam-question-card.is-selected [data-exam-action="remove-bank-reference"]');
  await click('#exam-save-draft-button');
  await tick();
  assert.deepEqual(writes, ['question_bank', 'exam', 'exam']);
  assert.deepEqual(exam.questionRefs, ['new-water']);
  assert.ok(bank.questions.some(q => q.questionId === 'water'));
});

for (const kind of ['lesson','presentation','quiz','deck','exam']) {
  test('Studio fills imported image slots, keeps edits and undoes the import for ' + kind, async t => {
    const mode = kind === 'deck' ? 'quiz' : kind;
    const writes = [];
    const {w,d} = await studio(t, {
      save: async (type, value) => { writes.push({type,value}); return {sha:'a'.repeat(40)}; },
      readMediaBlob: async () => new w.Blob(['png'])
    });
    let picker;
    w.ChemMediaManager = { open: async opts => { picker = opts; } };
    w.URL.createObjectURL = () => 'blob:example';
    w.URL.revokeObjectURL = () => {};
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    const get = id => d.getElementById(id);
    const open = () => get(mode + '-source-button').click();
    const area = get('source-textarea');
    const dialog = get('source-dialog');
    await input(w, get('studio-tool-select'), mode);
    open();
    const before = area.value;
    dialog.close();
    get(mode + '-instructions-button').click();
    const sample = area.value.split(/~~~~(?:md|json)\n/)[kind === 'deck' ? 3 : 2].split('\n~~~~')[0];
    const doc = mode === 'lesson' ? null : JSON.parse(sample);
    const alt = 'Schemat z podpisami';
    if (mode === 'presentation') {
      doc.slides = [doc.slides.find(s => s.elements.some(e => e.type === 'image'))];
      const image = doc.slides[0].elements.find(e => e.type === 'image');
      image.alt = alt;
    } else if (mode === 'exam') doc.questions[0].images = [{ref:'',alt}];
    else if (mode === 'quiz') {
      if (kind === 'deck') doc.questions = doc.questions.filter(q => q.type === 'image_occlusion');
      doc.questions[0].image = {ref:'',alt};
    }
    get('source-to-editor').click();
    area.value = doc ? JSON.stringify(doc) : '# Woda\n\n:::image\nref: \nalt: ' + alt + '\nwidth: 75\nalign: right\n:::';
    get('source-apply-button').click();
    await tick();
    assert.equal(dialog.open, false, get('source-dialog-status').textContent);
    assert.equal(writes.length, 0, 'Applying source only edits the local draft');
    if (mode === 'lesson') {
      d.querySelector('.lesson-block[data-block-type="image"] .lesson-select').click();
      await tick();
    }
    const selector = {
      lesson:'[data-lesson-media-manager].source-image-slot',
      quiz:'[data-quiz-action="select-media"]',
      deck:'.io-editor .io-toolbar button',
      exam:'.exam-media-item .source-image-slot',
      presentation:'.presentation-element .source-image-slot'
    }[kind];
    const slot = d.querySelector(selector);
    assert.ok(slot, selector);
    slot.click();
    await tick();
    assert.ok(picker, 'Opened a library');
    const reference = (mode === 'quiz' || mode === 'lesson' ? 'assets/shared/' : 'photos/') + 'woda.webp';
    await picker.onSelect({reference, repositoryId:'glowne', filename:'woda.webp'});
    await tick();
    const edit = 'Opis po imporcie';
    const control = mode === 'exam' ? d.querySelector('[data-exam-path="@sourceText"]')
      : get(mode === 'lesson' ? 'lesson-title-input' : mode + '-title');
    await input(w,control,edit);
    open();
    const after = area.value;
    assert.ok(after.includes(edit), 'Saved manual edit');
    assert.ok(after.includes(reference), 'Added picked image');
    assert.ok(after.includes(alt), 'Kept ALT');
    if (mode === 'lesson') assert.match(after,/width: 75\nalign: right/);
    else {
      const updated = JSON.parse(after);
      const old = JSON.parse(before);
      assert.equal(updated[mode+'Id'], old[mode+'Id']);
      if (mode === 'presentation') {
        const getImage = data => data.slides[0].elements.find(e => e.type === 'image');
        const image = getImage(updated);
        for (const field of ['x','y','width','height','crop','rotation','elementId']) assert.deepEqual(image[field],getImage(doc)[field]);
      }
      if (kind === 'deck') assert.deepEqual(updated.questions[0].occlusion, doc.questions[0].occlusion);
    }
    dialog.close();
    w.confirm = () => false;
    get(mode + '-undo-source').click();
    open();
    assert.equal(area.value, after, 'Cancelling undo preserves manual edits');
    dialog.close();
    w.confirm = () => true;
    get(mode + '-undo-source').click();
    await tick();
    open();
    assert.equal(area.value, before, 'Restored original draft');
  });
}

async function examConflictFixture(t, failures) {
  const model = require('../public/members/module/studio/exam-model.js');
  const exam = model.createExam({ examId:'egzamin-iii', metadata:{ name:'Egzamin III' }, questionRefs:['bank-q'] });
  const bank = model.createQuestionBank({ questions:[{ questionId:'bank-q', type:'short_text', prompt:'Wyjaśnij.', sourceText:'Pierwszy tekst.' }] });
  const writes = [], reads = [];
  const revisions = { exam:'a'.repeat(40), question_bank:'b'.repeat(40) };
  const readFile = (kind, item, options) => {
    reads.push({kind,...plain(options)});
    return {content:JSON.stringify(item), sha:revisions[kind], repositoryId:'glowne'};
  };
  const {w,d} = await studio(t, {
    readExam:async (id, opts) => readFile('exam',exam,opts),
    readQuestionBank:async opts => readFile('question_bank',bank,opts),
    save: async (kind,value) => {
      writes.push({kind,...plain(value)});
      if (failures[0] === kind) {
        failures.shift();
        revisions[kind] = 'c'.repeat(40);
        throw Object.assign(new Error('Konflikt'),{code:'CONTENT_WRITE_CONFLICT',status:409});
      }
      revisions[kind] = 'd'.repeat(40);
      return { sha:revisions[kind] };
    }
  });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const get = id => d.getElementById(id);
  const click = async id => { get(id).click(); await tick(); };
  const change = (field,value) => input(w,d.querySelector('[data-exam-path="'+field+'"]'),value);
  const editBank = async () => {
    d.querySelector('[data-exam-tab="bank"]').click(); await tick();
    d.querySelector('[data-exam-action="select-bank-question"]').click(); await tick();
    await change('@sourceText','Mój tekst.');
  };
  await input(w,get('studio-tool-select'),'exam');
  await w.ChemExamBuilder.openAsset({ filename:exam.examId, repositoryId:'glowne' });
  return { w,d,exam,bank,writes,reads,change,editBank,click,get };
}

test('exam conflict lets the author cancel, compare fresh versions and save explicitly against the selected revision', async t => {
  const {w,d,exam,writes,reads,change,click,get} = await examConflictFixture(t,['exam']);
  await change('metadata.name','Egzamin III — autorka');
  await change('metadata.description','Własny opis');
  exam.metadata.name = 'Egzamin III — korekta';
  exam.metadata.instruction = 'Instrukcja z biblioteki';
  await click('exam-save-draft-button');
  assert.equal(get('exam-conflict').open,true);
  assert.equal(get('exam-conflict-apply').disabled,true);
  await click('exam-conflict-cancel');
  assert.equal(get('exam-conflict-notice').hidden,false);
  assert.equal(w.ChemExamBuilder.currentModel().metadata.name,'Egzamin III — autorka');
  assert.equal(writes[0].expectedSha,'a'.repeat(40));
  exam.metadata.instruction = 'Nowsza instrukcja';
  await click('exam-compare-versions');
  assert.equal(reads.filter(r => r.kind==='exam').length,3);
  assert.ok(reads.every(r => r.refresh && r.repositoryId === 'glowne'));
  d.querySelector('#exam-conflict .needs-choice input[value=local]').click();
  assert.equal(get('exam-conflict-apply').disabled,false);
  await click('exam-conflict-apply');
  assert.equal(writes.length,1);
  assert.equal(get('exam-conflict-notice').hidden,true);
  assert.equal(get('exam-conflict').open,false);
  assert.match(get('exam-status-badge').textContent,/Niezapisane/);
  await click('exam-save-draft-button');
  assert.equal(writes[1].expectedSha,'c'.repeat(40));
  const result = JSON.parse(writes[1].content);
  assert.equal(result.metadata.description,'Własny opis');
  assert.equal(result.metadata.name,'Egzamin III — autorka');
  assert.equal(result.metadata.instruction,'Nowsza instrukcja');
  assert.equal(get('exam-status-badge').textContent,'Zapisany szkic');
});

test('exam conflict cannot apply a different file and can retry after a broken read', async t => {
  const {w,d,exam,writes,change,click,get} = await examConflictFixture(t,['exam']);
  await change('metadata.description','Własny tekst');
  const id = exam.examId;
  exam.examId = 'inny-egzamin';
  await click('exam-save-draft-button');
  assert.equal(get('exam-conflict-apply').disabled,true);
  assert.match(get('exam-conflict-description').textContent,/Nie udało się porównać/);
  assert.equal(w.ChemExamBuilder.currentModel().metadata.description,'Własny tekst');
  exam.examId = id;
  d.querySelector('#exam-conflict-differences button').click();
  await tick();
  assert.equal(get('exam-conflict-apply').disabled,false);
  await click('exam-conflict-apply');
  assert.equal(writes.length,1);
  await click('exam-save-draft-button');
  assert.equal(writes[1].filename,id);
  assert.equal(writes[1].expectedSha,'c'.repeat(40));
  assert.equal(JSON.parse(writes[1].content).metadata.description,'Własny tekst');
});

test('slow exam read leaves changes made during loading in the editor', async t => {
  const {w,change,get} = await examConflictFixture(t,[]);
  let finish;
  w.ChemContentLibrary.readExam = () => new Promise(resolve => { finish = resolve; });
  const opening = w.ChemExamBuilder.openAsset({filename:'drugi',repositoryId:'glowne'});
  await tick();
  await change('metadata.description','Nadal edytuję pierwszy egzamin.');
  finish({content:JSON.stringify({examId:'drugi'}), sha:'e'.repeat(40)});
  await opening;
  const model = w.ChemExamBuilder.currentModel();
  assert.equal(model.examId,'egzamin-iii');
  assert.equal(model.metadata.description,'Nadal edytuję pierwszy egzamin.');
  assert.match(get('exam-builder-status').textContent,/Podczas pobierania/);
});

test('exam conflict after saving the bank retains the bank revision and never replays the first write', async t => {
  const {w,exam,writes,change,editBank,click,get} = await examConflictFixture(t,['exam']);
  await change('metadata.name','Moja zmiana');
  await editBank();
  exam.metadata.description = 'Dopisek';
  await click('exam-save-draft-button');
  const owner = JSON.parse(w.localStorage.getItem('chemdisk.studio.exam.v1.owner'));
  assert.equal(owner.bankSha,'d'.repeat(40));
  assert.equal(owner.bankDirty,false);
  assert.equal(owner.dirty,true);
  assert.match(get('exam-conflict-title').textContent,/egzaminu/);
  await click('exam-conflict-apply');
  await click('exam-save-draft-button');
  assert.deepEqual(writes.map(r => r.kind),['question_bank','exam','exam']);
  assert.equal(writes[2].expectedSha,'c'.repeat(40));
  assert.equal(JSON.parse(writes[2].content).metadata.description,'Dopisek');
});

test('exam conflict in the bank blocks exam writes and preserves the local question until a decision', async t => {
  const {d,bank,writes,editBank,click,get} = await examConflictFixture(t,['question_bank']);
  await editBank();
  bank.questions[0].sourceText = 'Treść z biblioteki.';
  await click('exam-save-draft-button');
  assert.match(get('exam-conflict-title').textContent,/bank pytań/);
  assert.equal(get('exam-conflict-apply').disabled,true);
  assert.match(get('exam-conflict-differences').textContent,/Wprowadzenie\s+Mój tekst/);
  assert.match(get('exam-conflict-differences').textContent,/Wprowadzenie\s+Treść z biblioteki/);
  assert.doesNotMatch(get('exam-conflict-differences').textContent,/sourceText|caseInsensitive/);
  d.querySelector('#exam-conflict .needs-choice input[value=local]').click();
  await click('exam-conflict-apply');
  assert.equal(writes.length,1);
  await click('exam-save-draft-button');
  assert.deepEqual(writes.map(r => r.kind),['question_bank','question_bank','exam']);
  assert.equal(writes[1].expectedSha,'c'.repeat(40));
  assert.equal(JSON.parse(writes[1].content).questions[0].sourceText,'Mój tekst.');
  assert.equal(writes[2].expectedSha,'a'.repeat(40));
});

test('saved AI instructions can be edited directly as JSON and TXT and saved to the opened file', async t => {
  const files = { 'guide.json':'{"prompt":"Poprzednia instrukcja."}', 'guide.txt':'::punkt 1\nPoprzednia instrukcja.' };
  const writes = [], reads = [];
  const {w,d} = await studio(t,{
    list:async kind => kind === 'prompt' ? Object.keys(files).map(filename => ({kind,filename,repositoryId:'glowne'})) : [],
    readPrompt:async (filename,options) => { reads.push(plain(options)); return {content:files[filename],sha:'loaded-'+filename,repositoryId:'glowne'}; },
    save:async (kind,value) => { writes.push({kind,...plain(value)}); return {sha:'saved',repositoryId:'glowne'}; }
  });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const get = id => d.getElementById(id);
  await input(w,get('studio-tool-select'),'prompt');
  for (const [filename,content] of Object.entries(files)) {
    d.querySelector('#prompt-asset-list [data-asset-filename="'+filename+'"]').click(); await tick();
    d.querySelector('[data-source-shortcut="prompt-source-button"]').click();
    assert.equal(get('source-dialog').open,true);
    assert.match(get('source-textarea').value,/Poprzednia instrukcja/);
    await input(w,get('source-textarea'),content.replace('Poprzednia','Nowa'));
    const count = writes.length;
    get('source-apply-button').click(); await tick();
    assert.equal(get('source-dialog').open,false, get('source-dialog-status').textContent);
    assert.equal(writes.length,count);
    get('prompt-repository-save-button').click(); await tick();
    assert.equal(writes.length,count+1);
    assert.equal(writes.at(-1).kind,'prompt');
    assert.equal(writes.at(-1).filename,filename);
    assert.equal(writes.at(-1).expectedSha,'loaded-'+filename);
    assert.match(writes.at(-1).content,/Nowa instrukcja/);
    assert.equal(reads.at(-1).refresh,true);
  }
});

test('scored interactions stay editable in all four Studio workspaces', async t=>{
  const h=await studio(t), {w,d}=h;
  const tool=kind=>input(w,d.getElementById('studio-tool-select'),kind);
  await tool('lesson');
  d.querySelector('[data-lesson-add="task-slider"]').click(); await tick();
  const target=d.querySelectorAll('#lesson-workspace .sq-editor input')[3];
  await input(w,target,'34');
  await input(w,d.querySelector('[data-lesson-field="points"]'),'4');
  d.querySelector('[data-lesson-panel="preview"]').click();await tick();
  await input(w,d.querySelector('.preview-quiz input[type=range]'),'34');
  d.querySelector('.preview-quiz-submit').click();
  assert.equal(d.querySelector('.preview-quiz').dataset.state,'success');
  w.dispatchEvent(new w.Event('pagehide'));
  const lesson=JSON.parse(w.localStorage.getItem('chemdisk.studio.lesson.v1'));
  const task=w.ChemLesson.parseLesson(w.ChemLessonStudioModel.serializeLesson(lesson)).slides.find(s=>s.task).task;
  assert.equal(task.interaction.target,34);assert.equal(task.points,4);
  await tool('presentation');
  d.querySelector('[data-presentation-add="quiz"]').click();await tick();
  await input(w,d.querySelector('.presentation-quiz-inline-toolbar select'),'matching');
  d.querySelector('.presentation-builder-quiz .presentation-quiz-inline-add').click();
  assert.equal(d.activeElement,d.querySelector('.presentation-quiz-properties .sq-editor input'));
  await input(w,d.querySelector('.presentation-quiz-properties .sq-editor input'),'Węgry');
  await input(w,d.querySelector('[data-presentation-field="points"]'),'5');
  const deck=JSON.parse(w.localStorage.getItem('chemdisk.studio.presentation.v1'));
  const item=deck.slides.flatMap(s=>s.elements).find(el=>el.type==='quiz');
  assert.equal(item.interaction.pairs[0][0],'Węgry');assert.equal(item.points,5);
  await tool('quiz');
  d.querySelector('[data-quiz-add="fill_blanks"]').click();await tick();
  await input(w,d.querySelector('#quiz-workspace .sq-editor input'),'Warszawa | warsaw');
  w.dispatchEvent(new w.Event('pagehide'));
  const quiz=JSON.parse(w.localStorage.getItem('chemdisk.studio.quiz.v1'));
  assert.deepEqual(quiz.questions.at(-1).interaction.blanks,[['Warszawa','warsaw']]);
  await tool('exam');d.querySelector('[data-exam-tab="questions"]').click();await tick();
  await input(w,d.querySelector('.exam-quick-template-select'),'slider');
  const inputs=d.querySelectorAll('.exam-question-editor .sq-editor input[type=number]');
  assert.equal(inputs.length,5);await input(w,inputs[3],'19');
  await input(w,d.querySelector('.exam-quick-template-select'),'hotspot');
  assert.ok(d.querySelector('.exam-question-editor .sq-editor input[type=file]'));
});

test('scored React exam inputs record zero and pin, restore values and lock after confirmation',async t=>{
  const h=setup(t), {w,d}=h;
  const questions=['slider','hotspot'].map(type=>({questionId:type,type,prompt:'Zadanie',images:[],
    interaction:type==='slider'?{min:-3,max:3,step:1}:{image:'/assets/water-molecule.svg',alt:'H2O'}}));
  const a=attempt(questions);
  const props={indices:[0,1],attempt:a,typeLabel:v=>v,getUrl:async()=>'',onConfirm(){},onAnswer(id,v){a.answers[id]=v;}};
  h.render('exam-questions',props);
  d.querySelector('.sq-control button').click();
  const map=d.querySelector('.sq-map');
  map.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown'}));
  await tick();assert.deepEqual(a.answers,{slider:'0',hotspot:'50,51'});
  a.confirmedQuestionIds.push('slider','hotspot');h.render('exam-questions',props); await tick();
  assert.equal(d.querySelector('.sq-control input').disabled,true);
  assert.equal(d.querySelector('.sq-map span').style.top,'51%');
});

test('exam matching tiles keep opaque IDs, order drag keeps item IDs and both respect lock',async t=>{
  const h=setup(t), {w,d}=h;
  const a=attempt([{questionId:'pairs',type:'matching',prompt:'Połącz',images:[],
    left:[{pairId:'p1',text:'Na'},{pairId:'p2',text:'Ca'}],
    right:[{answerId:'opaque-r1',text:'Wapń'},{answerId:'opaque-r2',text:'Sód'}]},
    {questionId:'order',type:'ordering',prompt:'Ułóż',images:[],items:[{itemId:'id1',text:'B'},{itemId:'id2',text:'A'}]}]);
  const props={indices:[0,1],attempt:a,typeLabel:v=>v,getUrl:async()=>'',onConfirm(){},onAnswer(id,v){a.answers[id]=v;}};
  h.render('exam-questions',props);
  const [left,right]=d.querySelectorAll('.sq-pair-columns>div');
  left.children[0].click();right.children[1].click();await tick();
  assert.equal(a.answers.pairs.p1,'opaque-r2');
  const rows=d.querySelectorAll('.exam-order-item');
  rows[0].dispatchEvent(new w.Event('dragstart'));rows[1].dispatchEvent(new w.Event('drop'));
  assert.deepEqual([...a.answers.order],['id2','id1']);
  a.confirmedQuestionIds.push('pairs','order');h.render('exam-questions',props); await tick();
  assert.equal(d.querySelectorAll('.sq-pairs button:enabled').length,0);
  assert.equal(d.querySelector('[data-match-left]').value,'opaque-r2');
  rows[0].dispatchEvent(new w.Event('dragstart'));rows[1].dispatchEvent(new w.Event('drop'));
  assert.deepEqual([...a.answers.order],['id2','id1']);
});

test('tldraw shortcut inserts a lesson block without replacing the question, round trips board mode and loads only after a click in preview',async t=>{
  const {w,d}=await studio(t);
  await input(w,d.getElementById('studio-tool-select'),'lesson');
  d.querySelector('[data-lesson-add="task-slider"]').click();await tick();
  d.querySelector('[data-lesson-board-shortcut]').click();await tick();
  const mode=()=>d.querySelector('[data-lesson-field="boardMode"]');
  assert.equal(mode().value,'inline');
  await input(w,mode(),'auto');
  w.dispatchEvent(new w.Event('pagehide'));
  const api=w.ChemLessonStudioModel;
  const source=api.serializeLesson(JSON.parse(w.localStorage.getItem('chemdisk.studio.lesson.v1')));
  assert.match(source,/board_mode: auto/);
  assert.ok(w.ChemLesson.parseLesson(source).slides.some(slide=>slide.task?.type==='slider' && slide.html.includes('data-lesson-board="auto"')));
  d.querySelector('[data-lesson-panel="preview"]').click();await tick();
  assert.equal(d.querySelector('.lesson-scratchpad iframe'),null);
  d.querySelector('.lesson-preview-body [data-lesson-board]').click();
  assert.equal(d.querySelector('.lesson-scratchpad iframe').src,'https://www.tldraw.com/');
});

for(const react of [true,false]) test('scored quiz tiles preserve answers during grading, notify notebook and reset on retry '+(react?'React':'native'),async t=>{
  const h=setup(t,'members/module/quiz/index.html','?quiz=tile-test&repo=glowne'),{d,w}=h;
  if(!react) w.NextMedUI={...w.NextMedUI,render:()=>false};
  const quiz=require('../public/members/module/studio/quiz-model').createQuiz({
    quizId:'tile-test',metadata:{status:'published'},settings:{showFeedback:true,shuffleQuestions:false,allowRetry:true},
    questions:[{type:'matching',questionId:'pairs',points:2},{type:'slider',questionId:'range',points:2}]
  });
  w.fetch=async()=>new Response(JSON.stringify({quiz,repositoryId:'glowne'}));
  w.ChemProgress={load:async()=>{},materialId:()=> 'quiz:glowne:tile-test',record:()=>null,update:async()=>({})};
  const answers=[];
  w.ChemNotebook={card:(_,file,step)=>({kind:'quiz',file,step}),button:()=>d.createElement('span'),rate:(r,correct,v)=>answers.push([r.step,correct,plain(v)])};
  h.evalFile('members/module/quiz/script.js');await tick();
  const field=id=>d.querySelector('[data-question-id="'+id+'"] .sq-control');
  for(const [i,text] of ['Paryż','Warszawa'].entries()){
    const [left,right]=field('pairs').querySelectorAll('.sq-pair-columns>div');
    left.children[i].click();[...right.children].find(el=>el.textContent.includes(text)).click();await tick();
  }
  field('range').querySelector('button').click();await tick();
  d.getElementById('quiz-player-check').click();await tick();
  assert.equal(d.querySelector('#quiz-player-result > strong').textContent,'50%');
  assert.deepEqual(answers,[['pairs',false,['1','0']],['range',true,'50']]);
  assert.equal(field('pairs').querySelectorAll('select:enabled,button:enabled').length,0);
  assert.equal(field('range').querySelector('input').disabled,true);
  d.getElementById('quiz-player-retry').click();await tick();
  assert.equal(field('pairs').querySelectorAll('.sq-linked').length,0);
  assert.equal(field('range').querySelector('input').disabled,false);
});

test('lesson Google Slides selector switches to Drive PDF, toggles controls and uploads a file in a separate folder',async t=>{
  const writes=[], ref='documents/'+'c'.repeat(64)+'.pdf';
  const {w,d}=await studio(t,{uploadLessonPdf:async input=>{writes.push(input);return {reference:ref,repositoryId:'glowne'};}});
  await input(w,d.getElementById('studio-tool-select'),'lesson');
  d.querySelector('[data-lesson-add="slides"]').click();await tick();
  const field=name=>d.querySelector('[data-lesson-field="'+name+'"]');
  assert.equal(field('documentSource').value,'slides');
  field('controls').click();await tick();
  await input(w,field('documentSource'),'drive');
  assert.equal(field('controls').checked,false);
  await input(w,field('pdfId'),'https://drive.google.com/file/d/DriveLessonPDF123/view');
  d.querySelector('[data-lesson-panel="preview"]').click();await tick();
  const view=d.querySelector('.lesson-preview-body .lesson-pdf-view');
  assert.equal(view.querySelector('iframe').src,'https://drive.google.com/file/d/DriveLessonPDF123/preview');
  assert.equal(view.querySelector('.lesson-pdf-toolbar').hidden,true);
  d.querySelector('[data-lesson-panel="inspector"]').click();await tick();
  await input(w,field('documentSource'),'local');
  const file=d.querySelector('[data-lesson-pdf-file]');
  const data=new Uint8Array([37,80,68,70]);
  w.ChemLessonPdf={...w.ChemLessonPdf,verify:async bytes=>assert.equal(bytes.byteLength,4)};
  Object.defineProperty(file,'files',{value:[{name:'Ćwiczenia.pdf',size:4,arrayBuffer:async()=>data.buffer}]});
  file.dispatchEvent(new w.Event('change',{bubbles:true}));await tick();await tick();
  assert.equal(writes.length,1,d.querySelector('#lesson-inspector')?.textContent);
  await input(w,field('documentSource'),'drive');
  assert.match(field('pdfId').value,/DriveLessonPDF123/);
  await input(w,field('documentSource'),'local');
  assert.equal(field('title').value,'Ćwiczenia');
  assert.equal(writes[0].repositoryId,'glowne'); assert.match(writes[0].owner,/\.md$/);
  w.dispatchEvent(new w.Event('pagehide'));
  const api=w.ChemLessonStudioModel;
  const source=api.serializeLesson(JSON.parse(w.localStorage.getItem('chemdisk.studio.lesson.v1')));
  const block=api.parseLesson(source,writes[0].owner).slides.flatMap(slide=>slide.blocks).find(b=>b.type==='pdf');
  assert.equal(block.pdfId,ref);assert.equal(block.controls,false);assert.equal(block.title,'Ćwiczenia');
  assert.equal(block.owner,writes[0].owner);
  assert.equal(block.repositoryId,'glowne');assert.equal(block.pdfMode,'local');
  assert.doesNotMatch(source,/DriveLessonPDF123/);
});
