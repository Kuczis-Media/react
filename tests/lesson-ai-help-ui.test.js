'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const model = require('../public/members/module/studio/lesson-model');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const seed = settings => ({ title: 'Lekcja AI', filename: 'pomoc.md', slides: [{ blocks: [
  { type: 'text', text: 'WIDOCZNY MATERIAŁ: reakcja wodoru z tlenem.' },
  { type: 'ai', title: 'Pomoc AI', repositoryId: 'chemia', promptFile: 'tutor.json', authorContext: 'KONTEKST AUTORA: wyjaśnij zależności.', ...settings }
], task: { type: 'text', question: 'POLECENIE: wyjaśnij wynik.', answers: ['woda'] } }] });

function page(t, file) {
  const errors = [], output = new VirtualConsole(); output.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read(file), { url: 'https://course.test/members/module/lesson/?file=pomoc.md&repo=chemia', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: output });
  const w = dom.window, opened = [];
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.open = url => { opened.push(new URL(url)); return null; };
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return { w, d: w.document, opened };
}

async function player(t, settings, source) {
  const h = page(t, 'members/module/lesson/index.html'), { w } = h;
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getUser: () => ({ id: 'lesson-student', app_metadata: { roles: ['admin'] } }), getAccessToken: async () => 'fixture-token' };
  const markdown = source || model.serializeLesson(model.createLesson(seed(settings)));
  w.ChemContentLibrary = { readLesson: async () => ({ content: markdown }), repositories: async () => [], list: async () => [] };
  w.ChemProgress = { load: async () => {}, record: () => null, materialId: (_, value) => value, update: async () => ({ saved: true }) };
  ['assets/js/lesson-navigation.js', 'assets/js/study-search.js', 'assets/js/progressive-image.js', 'members/module/lesson/lesson-parser.js', 'assets/js/lesson-answer-ai.js'].forEach(file => w.eval(read(file)));
  await w.eval(read('members/module/lesson/script.js'));
  assert.equal(h.d.getElementById('error-state').hidden, true);
  return h;
}

function blockTransfer(h, mode) {
  const original = h.w.Storage.prototype.setItem; let blocked = true, attempts = 0;
  h.w.Storage.prototype.setItem = function (key, value) {
    if (blocked && key.startsWith('chem.lesson-ai-context.')) { attempts++; if (mode === 'throw') throw Error('Storage unavailable'); return; }
    return original.call(this, key, value);
  };
  return { allow() { blocked = false; }, attempts: () => attempts };
}

for (const mode of ['throw', 'drop']) test(`student AI help blocks a ${mode === 'throw' ? 'failed' : 'silently discarded'} context write and retries with the full selected material`, async t => {
  const h = await player(t), blocked = blockTransfer(h, mode), button = h.d.querySelector('[data-lesson-ai-open]');
  h.d.querySelector('.task-controls input').value = 'AKTUALNA ODPOWIEDŹ UCZNIA';
  button.click();
  assert.equal(h.opened.length, 0); assert.equal(blocked.attempts(), 1);
  const status = h.d.querySelector('[data-lesson-ai-status]');
  assert.equal(status.hidden, false); assert.equal(status.dataset.state, 'error'); assert.match(status.textContent, /Czat nie został otwarty.*Kliknij ponownie/);
  blocked.allow(); button.click();
  assert.equal(h.opened.length, 1); assert.equal(h.opened[0].searchParams.get('prompt'), 'tutor.json'); assert.equal(h.opened[0].searchParams.get('repo'), 'chemia');
  const token = h.opened[0].searchParams.get('lesson_context'); assert.ok(token);
  const transferred = JSON.parse(h.w.localStorage.getItem(`chem.lesson-ai-context.${token}`));
  assert.equal(transferred.userId, 'lesson-student');
  assert.match(transferred.context, /WIDOCZNY MATERIAŁ/); assert.match(transferred.context, /KONTEKST AUTORA/);
  assert.match(transferred.context, /POLECENIE/); assert.match(transferred.context, /AKTUALNA ODPOWIEDŹ UCZNIA/);
  assert.notEqual(status.dataset.state, 'error');
});

test('a deliberately general AI tile clearly says that no material is attached and needs no context storage', async t => {
  const h = await player(t, { includeSlide: false, includeTask: false, authorContext: '' }), blocked = blockTransfer(h, 'throw');
  const card = h.d.querySelector('.lesson-ai-help');
  assert.match(card.textContent, /Rozmowa bez kontekstu slajdu/); assert.match(card.textContent, /Autor nie dołącza/);
  card.querySelector('[data-lesson-ai-open]').click();
  assert.equal(h.opened.length, 1); assert.equal(h.opened[0].searchParams.has('lesson_context'), false); assert.equal(blocked.attempts(), 0);
  assert.match(card.querySelector('[data-lesson-ai-status]').textContent, /bez kontekstu slajdu/);
});

function studio(t) {
  const h = page(t, 'members/module/studio/index.html'), { w, d } = h;
  w.ChemAuth = { getUser: () => ({ id: 'studio-author' }) };
  ['members/module/studio/paged-list.js', 'members/module/studio/lesson-model.js', 'members/module/lesson/lesson-parser.js'].forEach(file => w.eval(read(file)));
  const source = read('members/module/studio/script.js').replace("  document.addEventListener('DOMContentLoaded', start);", `
    window.aiStudioTest = {
      seed(raw) {
        state.mode = 'lesson'; state.lesson.model = lessonModelApi.createLesson(raw);
        state.lesson.selectedId = state.lesson.model.slides[0].blocks.find(block => block.type === 'ai').id;
        state.contentLibrary.repositories = [{ id: 'chemia', label: 'Chemia', default: true }]; state.contentLibrary.selectedRepositoryId = 'chemia';
        elements.lessonWorkspace.hidden = true;
        renderLessonPreview(); renderLessonInspector(); bindPreviewAiHelp(elements.lessonPreview);
      }, refresh: refreshLessonAiContextPreview, handleInput: handleLessonInspectorInput,
      open() { openPreviewAiHelp(elements.lessonPreview.querySelector('[data-lesson-ai-open]'), elements.lessonPreview); },
      get model() { return state.lesson.model; }
    };`);
  w.eval(source); w.aiStudioTest.seed(seed());
  d.getElementById('lesson-inspector').addEventListener('input', w.aiStudioTest.handleInput);
  return h;
}

function studioField(h, name, value) {
  const field = h.d.querySelector(`[data-lesson-field="${name}"]`); assert.ok(field, name);
  if (typeof value === 'boolean') field.checked = value; else field.value = value;
  field.dispatchEvent(new h.w.Event('input', { bubbles: true })); return field;
}

test('Studio AI inspector updates the final material for both scope checkboxes and author notes without replacing the input', t => {
  const h = studio(t), output = h.d.querySelector('[data-lesson-ai-context-preview]');
  assert.ok(output.readOnly); assert.match(output.value, /WIDOCZNY MATERIAŁ/); assert.match(output.value, /KONTEKST AUTORA/); assert.match(output.value, /POLECENIE/);
  assert.match(h.d.getElementById('lesson-inspector').textContent, /Nie ocenia odpowiedzi według klucza/);
  studioField(h, 'includeSlide', false); assert.doesNotMatch(output.value, /WIDOCZNY MATERIAŁ/); assert.match(output.value, /POLECENIE/);
  studioField(h, 'includeTask', false); assert.doesNotMatch(output.value, /POLECENIE/);
  const notes = h.d.querySelector('[data-lesson-field="authorContext"]'); notes.focus();
  studioField(h, 'authorContext', 'NOWY KONTEKST AUTORA');
  assert.equal(h.d.activeElement, notes); assert.equal(h.d.querySelector('[data-lesson-ai-context-preview]'), output); assert.match(output.value, /NOWY KONTEKST AUTORA/);
  studioField(h, 'includeSlide', true);
  const root = h.d.querySelector('.lesson-preview-shell'), hidden = h.d.createElement('section'); hidden.className = 'lesson-answer-review'; hidden.innerHTML = '<div class="lesson-answer-key">UKRYTY KLUCZ<img alt="UKRYTA ILUSTRACJA"></div>'; root.append(hidden);
  h.w.aiStudioTest.refresh(); assert.doesNotMatch(output.value, /UKRYT/); assert.match(output.value, /WIDOCZNY MATERIAŁ/);
  studioField(h, 'includeSlide', false); studioField(h, 'authorContext', '');
  assert.equal(output.value, ''); assert.match(h.d.querySelector('[data-lesson-ai-context-summary]').textContent, /Rozmowa ogólna/);
});

test('Studio preview refuses to open AI after a failed transfer and retries with exactly the displayed context', t => {
  const h = studio(t), blocked = blockTransfer(h, 'throw');
  h.w.aiStudioTest.open(); assert.equal(h.opened.length, 0);
  assert.match(h.d.querySelector('[data-lesson-ai-status]').textContent, /Czat nie został otwarty/);
  assert.match(h.d.getElementById('toast-region').textContent, /Kontekst AI nie został przekazany/);
  blocked.allow(); h.w.aiStudioTest.open(); assert.equal(h.opened.length, 1);
  const token = h.opened[0].searchParams.get('lesson_context'), value = JSON.parse(h.w.localStorage.getItem(`chem.lesson-ai-context.${token}`));
  assert.equal(value.userId, 'studio-author');
  assert.equal(value.context, h.d.querySelector('[data-lesson-ai-context-preview]').value);
  studioField(h, 'includeSlide', false); studioField(h, 'includeTask', false); studioField(h, 'authorContext', '');
  h.w.aiStudioTest.open(); assert.equal(h.opened.length, 2); assert.equal(h.opened[1].searchParams.has('lesson_context'), false);
  assert.match(h.d.querySelector('[data-lesson-ai-status]').textContent, /bez kontekstu slajdu/);
});

test('author context above the documented limit is rejected before normalization, import or export can cut off text', () => {
  const context = `${'x'.repeat(16000)}NIE WOLNO USUNĄĆ KOŃCA`, input = seed({ authorContext: context }), before = JSON.stringify(input);
  assert.throws(() => model.createBlock('ai', { authorContext: context }), error => error.code === 'AI_CONTEXT_TOO_LONG');
  assert.equal(model.validateLesson(input).valid, false); assert.equal(model.validateLesson(input).errors[0].code, 'AI_CONTEXT_TOO_LONG');
  assert.throws(() => model.serializeLesson(input), error => error.code === 'AI_CONTEXT_TOO_LONG');
  assert.throws(() => model.parseLesson(`# AI\n\n:::aihelp\ncontext_json: ${JSON.stringify(context)}\n:::`), error => error.code === 'AI_CONTEXT_TOO_LONG');
  assert.equal(JSON.stringify(input), before);
  const exact = 'x'.repeat(16000), roundtrip = model.parseLesson(model.serializeLesson(model.createLesson(seed({ authorContext: exact }))));
  assert.equal(roundtrip.slides[0].blocks.find(block => block.type === 'ai').authorContext, exact);
});

test('AI context preview respects the task switch when the visual slide preview is not mounted', t => {
  const h = studio(t), output = h.d.querySelector('[data-lesson-ai-context-preview]');
  h.d.querySelectorAll('.lesson-preview-shell').forEach(node => node.remove());
  studioField(h, 'includeTask', false);
  h.w.aiStudioTest.refresh();
  assert.match(output.value, /WIDOCZNY MATERIAŁ/);
  assert.match(output.value, /KONTEKST AUTORA/);
  assert.doesNotMatch(output.value, /POLECENIE/);
  studioField(h, 'includeTask', true);
  assert.match(output.value, /POLECENIE/);
});

for (const legacy of [false, true]) test(`the student task scope excludes question text and its image ALT from ${legacy ? 'older plain-paragraph' : 'explicitly bounded'} lesson questions`, async t => {
  const raw = seed({ includeTask: false }), question = 'TASK_SCOPE_SECRET — zinterpretuj ![TASK_ALT_SECRET](https://images.test/task.png)';
  raw.slides[0].task.question = question;
  raw.slides[0].blocks.unshift({ type: 'image', url: 'https://images.test/slide.png', alt: 'SLIDE_ALT_SAFE' });
  raw.slides[0].blocks.unshift({ type: 'student-answer', questionId: 'q_scope', question: 'OPEN_QUESTION_SECRET ![OPEN_ALT_SECRET](https://images.test/open.png)' });
  let source = model.serializeLesson(model.createLesson(raw));
  if (legacy) source = source.replace(`:::question\n${question}\n:::`, question);
  const h = await player(t, undefined, source), card = h.d.querySelector('.lesson-ai-help'), button = card.querySelector('[data-lesson-ai-open]');
  button.click();
  const transferred = () => JSON.parse(h.w.localStorage.getItem(`chem.lesson-ai-context.${h.opened.at(-1).searchParams.get('lesson_context')}`)).context;
  assert.match(transferred(), /WIDOCZNY MATERIAŁ/); assert.match(transferred(), /SLIDE_ALT_SAFE/);
  assert.doesNotMatch(transferred(), /TASK_SCOPE_SECRET|TASK_ALT_SECRET|OPEN_QUESTION_SECRET|OPEN_ALT_SECRET/);
  assert.match(h.d.querySelector('.lesson-question').textContent, /TASK_SCOPE_SECRET/, 'Scope changes never hide the question from the student');
  card.dataset.aiIncludeTask = 'true'; card.dataset.aiIncludeSlide = 'false'; button.click();
  assert.match(transferred(), /TASK_SCOPE_SECRET/); assert.match(transferred(), /TASK_ALT_SECRET/); assert.match(transferred(), /OPEN_QUESTION_SECRET/);
  assert.doesNotMatch(transferred(), /WIDOCZNY MATERIAŁ|SLIDE_ALT_SAFE/);
});

test('Studio applies the task switch to both the displayed context and the actual transfer, including task-owned media', t => {
  const h = studio(t), raw = seed({ includeTask: false });
  raw.slides[0].task.question = 'TASK_SCOPE_SECRET\n\n![TASK_ALT_SECRET](https://images.test/task.png)';
  raw.slides[0].blocks.unshift({ type: 'image', url: 'https://images.test/slide.png', alt: 'SLIDE_ALT_SAFE' });
  h.w.aiStudioTest.seed(raw);
  const output = h.d.querySelector('[data-lesson-ai-context-preview]');
  assert.match(output.value, /WIDOCZNY MATERIAŁ|SLIDE_ALT_SAFE/); assert.doesNotMatch(output.value, /TASK_SCOPE_SECRET|TASK_ALT_SECRET/);
  h.w.aiStudioTest.open();
  const token = h.opened.at(-1).searchParams.get('lesson_context'), value = JSON.parse(h.w.localStorage.getItem(`chem.lesson-ai-context.${token}`));
  assert.equal(value.context, output.value); assert.doesNotMatch(value.context, /TASK_SCOPE_SECRET|TASK_ALT_SECRET/);
  studioField(h, 'includeTask', true); assert.match(output.value, /TASK_SCOPE_SECRET/); assert.match(output.value, /TASK_ALT_SECRET/);
});

test('Studio warns when final context reaches 48000 characters and keeps the existing transfer budget', t => {
  const h = studio(t), raw = seed(); raw.slides[0].blocks[0].text = 'DŁUGI MATERIAŁ. '.repeat(4500);
  h.w.aiStudioTest.seed(raw);
  const output = h.d.querySelector('[data-lesson-ai-context-preview]'), summary = h.d.querySelector('[data-lesson-ai-context-summary]');
  assert.equal(output.value.length, 48000); assert.equal(summary.dataset.state, 'warning');
  assert.match(summary.textContent, /Osiągnięto limit kontekstu.*Końcowa część materiału może być pominięta/);
  h.w.aiStudioTest.open();
  const token = h.opened.at(-1).searchParams.get('lesson_context');
  assert.equal(JSON.parse(h.w.localStorage.getItem(`chem.lesson-ai-context.${token}`)).context.length, 48000);
  h.w.aiStudioTest.seed(seed()); assert.equal(h.d.querySelector('[data-lesson-ai-context-summary]').dataset.state, '');
});
