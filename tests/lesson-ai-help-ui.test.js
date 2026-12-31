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
  ['assets/js/google-media.js','assets/js/lesson-pdf.js','assets/js/lesson-board.js','assets/js/scored-questions.js','assets/js/notebook-model.js','assets/js/lesson-navigation.js', 'assets/js/study-search.js', 'assets/js/progressive-image.js', 'members/module/lesson/lesson-parser.js', 'assets/js/lesson-answer-ai.js'].forEach(file => w.eval(read(file)));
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

test('lesson matching records the wrong and corrected pair arrays and awards points only once',async t=>{
  const source=seed({});
  source.slides[0].task={type:'matching',points:4,question:'Dopasuj stolice.'};
  const h=await player(t,{},model.serializeLesson(model.createLesson(source)));
  const {w,d}=h, calls=[];
  w.ChemNotebook={rate:(ref,ok,value,kind)=>calls.push([ref.kind,ok,[...value],kind])};
  function pair(a,b) {
    d.querySelectorAll('.task-controls select').forEach((el,i)=>{el.value=[a,b][i];el.dispatchEvent(new w.Event('change',{bubbles:true}));});
    d.querySelector('.task-submit').click();
  }
  pair('1','0'); assert.equal(d.querySelector('.task-submit').disabled,false);
  pair('0','1'); assert.equal(d.querySelector('.task-submit').disabled,true);
  assert.match(d.querySelector('.task-feedback').textContent,/4 pkt/);
  assert.deepEqual(calls,[['lesson',false,['1','0'],'lesson'],['lesson',true,['0','1'],'lesson']]);
});

test('lesson tldraw opens on demand, keeps the same iframe across hiding and navigation, and never fills in the answer',async t=>{
  const task={type:'number',question:'Ile to dwa razy trzy?',answers:['6']};
  const source=model.serializeLesson(model.createLesson({title:'Notatki',filename:'pomoc.md',navigation:'free',slides:[
    {blocks:[{type:'board',variant:'whiteboard',boardMode:'inline',button:'Licz na tablicy'}],task},
    {blocks:[{type:'text',text:'Bez tablicy'}]},
    {blocks:[{type:'board',variant:'whiteboard',boardMode:'auto'}]}
  ]}));
  const {w,d,opened}=await player(t,{},source);
  const card=d.querySelector('#slide-card'), link=card.querySelector('[data-lesson-board]');
  assert.equal(link.dataset.lessonBoard,'inline');
  assert.equal(card.querySelector('iframe'),null);
  const answer=card.querySelector('.task-controls input');
  answer.value='3';answer.dispatchEvent(new w.Event('input',{bubbles:true}));
  link.click();
  const panel=card.querySelector('.lesson-scratchpad'), frame=panel.querySelector('iframe');
  assert.equal(panel.hidden,false);assert.equal(link.getAttribute('aria-expanded'),'true');
  assert.equal(frame.src,'https://www.tldraw.com/');
  assert.equal(frame.referrerPolicy,'no-referrer');
  assert.ok(frame.hasAttribute('sandbox'));assert.equal(opened.length,0);
  assert.equal(answer.value,'3');
  panel.querySelector('button').click();assert.ok(panel.classList.contains('is-large'));
  panel.querySelector('button:last-child').click();assert.ok(panel.hidden);
  link.click();assert.equal(panel.querySelector('iframe'),frame);
  answer.value='6';answer.dispatchEvent(new w.Event('input',{bubbles:true}));card.querySelector('.task-submit').click();
  d.querySelector('#next-button').click();await tick();
  assert.ok(panel.hidden);assert.ok(frame.isConnected);
  d.querySelector('#next-button').click();await tick();
  assert.equal(panel.hidden,false);assert.equal(card.querySelector('iframe'),frame);
  assert.equal(card.querySelectorAll('iframe').length,1);
});

test('lesson tldraw auto mode opens at step entry and legacy board links keep their target',async t=>{
  const source=model.serializeLesson(model.createLesson({title:'Tablice',filename:'pomoc.md',slides:[{blocks:[
    {type:'board',variant:'whiteboard',newTab:false},
    {type:'board',variant:'bitpaper',path:'plan.json',newTab:true},
    {type:'board',variant:'whiteboard',boardMode:'auto'}
  ]}]}));
  const {d}=await player(t,{},source);
  const links=d.querySelectorAll('#slide-card .lesson-board-card');
  assert.equal(links[0].target,'');assert.equal(links[0].dataset.lessonBoard,undefined);
  assert.equal(links[1].target,'_blank');assert.match(links[1].href,/bitpaper\/\?path=plan\.json/);
  assert.equal(links[2].getAttribute('aria-expanded'),'true');
  assert.equal(d.querySelectorAll('#slide-card .lesson-scratchpad:not([hidden]) iframe').length,1);
});

test('lesson PDF preview preserves Drive keys, controls, reader limits and unloads on navigation',async t=>{
  const drive='https://drive.google.com/file/d/DriveLessonPDF123/view?resourcekey=abc-001&usp=sharing';
  const source=model.serializeLesson(model.createLesson({title:'Notatki',filename:'pomoc.md',slides:[
    {blocks:[{type:'pdf',pdfId:drive,pdfMode:'drive',controls:false,protection:'1'},
      {type:'pdf',pdfId:'DriveOtherPDF123',pdfMode:'drive',controls:true,protection:'3'}]},
    {blocks:[{type:'pdf',pdfId:'DriveOtherPDF123',protection:'3'}]}
  ]}));
  const {d}=await player(t,{},source);
  const [clean,normal]=d.querySelectorAll('.lesson-pdf-view');
  assert.equal(clean.querySelector('iframe').src,'https://drive.google.com/file/d/DriveLessonPDF123/preview?resourcekey=abc-001');
  assert.equal(clean.querySelector('.lesson-pdf-toolbar').hidden,true);
  assert.ok(clean.querySelector('iframe').hasAttribute('sandbox'));
  assert.equal(clean.querySelector('a'),null);
  assert.equal(normal.querySelector('.lesson-pdf-toolbar').hidden,false);
  assert.equal(normal.querySelector('a').href,'https://drive.google.com/file/d/DriveOtherPDF123/view');
  assert.equal(normal.querySelector('iframe').hasAttribute('sandbox'),false);
  d.querySelector('#next-button').click();await tick();
  assert.equal(clean.querySelector('iframe'),null);
  assert.match(d.querySelector('.lesson-pdf-card a').href,/module\/pdf\/\?id=DriveOtherPDF123&type=3/);
});
