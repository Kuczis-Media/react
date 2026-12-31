const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const model=require('../public/members/module/studio/presentation-model.js');
const backend=require('../netlify/presentation-common.js');
const read=file=>fs.readFileSync(path.join(__dirname,'../public',file),'utf8');
async function player(t,{definition,roles=[],draft=false,readMedia,prepare}={}) {
  const errors=[],console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(read('members/module/presentation/index.html'),{url:'https://course.example/members/module/presentation/?presentation=test&repo=bio',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
  const w=dom.window,d=w.document;
  w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLCanvasElement.prototype.getContext=()=>null;
  w.ChemAuth={ready:Promise.resolve({authenticated:true,session:{ok:true}}),getUser:()=>({id:'user',app_metadata:{roles}}),getAccessToken:async()=>'test'};
  w.ChemContentLibrary={repositories:async()=>[{id:'bio'}], readMediaBlob:readMedia || (async()=>new w.Blob(['image']))};
  let urls = 0; w.URL.createObjectURL=()=>`blob:fixture-${++urls}`; w.URL.revokeObjectURL=()=>{};
  w.ChemPresentationStudioModel=model;
  ['assets/js/scored-questions.js','assets/js/notebook-model.js','assets/js/presentation-layout.js','assets/js/presentation-preview.js','assets/js/study-search.js', 'assets/js/progressive-image.js'].forEach(file=>w.eval(read(file)));
  let fetches=0,progress=0;
  w.fetch=async()=>{fetches++;return{ok:true,json:async()=>({presentation:backend.normalizeDefinition(definition)})}};
  w.ChemProgress={materialId:()=> 'test',load:async()=>{},record:()=>null,update:async()=>{progress++;return {saved:true};}};
  if(draft){const token=w.ChemPresentationPreview.write(w.localStorage,{userId:'user',repositoryId:'bio',definition});w.history.replaceState({},'',`?presentation=test&repo=bio&preview=1&draft=${token}`);}
  t.after(()=>{w.close();assert.deepEqual(errors,[])});
  if (prepare) prepare(w);
  await w.eval(read('members/module/presentation/script.js'));
  return {w,d,fetches:()=>fetches,progress:()=>progress};
}

test('published slide quiz blocks navigation, renders chemical indices and treats authored explanation as text', async t=>{
  const definition=model.createPresentation({presentationId:'test',metadata:{status:'published'},slides:[{slideId:'s1',elements:[
    {elementId:'text',type:'text',content:'H<sub>2</sub>O'},
    {elementId:'quiz',type:'quiz',question:'Co powstaje?',options:[{id:'a',text:'Tlen',correct:false},{id:'b',text:'Woda',correct:true}],blockNextUntilCorrect:true,explanation:'<img src=x onerror="window.pwned=true">'}
  ]},{slideId:'s2',layout:'title'}]});
  const h=await player(t,{definition}),next=h.d.getElementById('presentation-player-next');
  assert.equal(h.d.getElementById('presentation-player').hidden,false);
  assert.equal(h.d.querySelector('.presentation-text-run').textContent,'H2O');
  assert.equal(h.d.querySelector('.presentation-text-run sub').textContent,'2');
  next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
  h.d.querySelectorAll('.presentation-quiz-option')[0].click();next.click();
  assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
  h.d.querySelectorAll('.presentation-quiz-option')[1].click();
  assert.equal(h.d.querySelector('.presentation-quiz-feedback img'),null);
  assert.match(h.d.querySelector('.presentation-quiz-feedback').textContent, /<img/);
  next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'2 / 2');
  h.d.getElementById('presentation-player-previous').click();
  assert.equal(h.d.querySelector('.presentation-quiz-feedback img'),null);
  assert.equal(h.w.pwned,undefined);
});

test('a mobile quiz remains usable after resize, preserves the answer and still blocks navigation', async t => {
  const definition=model.createPresentation({presentationId:'test',metadata:{status:'published'},slides:[
    {slideId:'one',elements:[{elementId:'quiz',type:'quiz',question:'Długie pytanie o doświadczenie',animationType:'fade-in',animationOrder:1,
      options:[{id:'a',text:'Niepoprawna odpowiedź',correct:false},{id:'b',text:'Poprawna odpowiedź',correct:true}],blockNextUntilCorrect:true,explanation:'Wyjaśnienie.'}]},
    {slideId:'two',layout:'title'}]});
  const h=await player(t,{definition,prepare:w=>Object.defineProperty(w,'innerWidth',{value:390,writable:true})});
  const panel=h.d.getElementById('presentation-mobile-quizzes'),next=h.d.getElementById('presentation-player-next');
  assert.equal(panel.hidden,false);assert.equal(panel.querySelectorAll('.presentation-quiz-option').length,2);
  assert.ok(panel.querySelector('.is-anim-hidden'));
  next.click();assert.ok(panel.querySelector('.is-anim-visible'));
  next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
  assert.notEqual(panel.querySelector('.presentation-quiz-locked-msg').style.display,'none');
  panel.querySelectorAll('.presentation-quiz-option')[0].click();assert.match(panel.querySelector('[role=status]').textContent,/Spróbuj/);
  h.w.innerWidth=1024;h.w.dispatchEvent(new h.w.Event('resize'));await settle();
  assert.equal(panel.hidden,true);assert.ok(h.d.querySelector('#presentation-player-stage .presentation-quiz-option.is-incorrect'));
  h.w.innerWidth=390;h.w.dispatchEvent(new h.w.Event('resize'));await settle();
  panel.querySelectorAll('.presentation-quiz-option')[1].click();assert.match(panel.querySelector('[role=status]').textContent,/Wyjaśnienie/);
  next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'2 / 2');
  h.d.getElementById('presentation-player-previous').click();assert.ok(panel.querySelector('.presentation-quiz-option.is-correct'));
});

test('multiple choice requires the exact set and keeps selections when revisiting a slide', async t => {
  const definition=model.createPresentation({presentationId:'test',slides:[{slideId:'one',elements:[
    {elementId:'multi',type:'quiz',quizType:'multiple_choice',question:'Wybierz pierwiastki',blockNextUntilCorrect:true,
      options:[{id:'a',text:'Tlen',correct:true},{id:'b',text:'Woda',correct:false},{id:'c',text:'Wodór',correct:true}]}]}, {slideId:'two',elements:[]}]});
  const h=await player(t,{definition}),next=h.d.getElementById('presentation-player-next');
  const buttons=()=>h.d.querySelectorAll('.presentation-quiz-option');
  buttons()[0].click();h.d.querySelector('.presentation-quiz-submit').click();next.click();
  assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
  buttons()[1].click();buttons()[2].click();h.d.querySelector('.presentation-quiz-submit').click();
  assert.match(h.d.querySelector('[role=status]').textContent,/Spróbuj/);
  buttons()[1].click();h.d.querySelector('.presentation-quiz-submit').click();
  assert.match(h.d.querySelector('[role=status]').textContent,/Poprawna/);assert.ok([...buttons()].every(button=>button.disabled));
  next.click();h.d.getElementById('presentation-player-previous').click();
  assert.deepEqual([...buttons()].filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.dataset.optionId),['a','c']);
});

test('short and open responses retain drafts and use the correct completion rule on mobile', async t => {
  for(const type of ['short_text','open_answer']) {
    const definition=model.createPresentation({presentationId:'test',metadata:{status:'published'},slides:[{slideId:'one',elements:[
      {elementId:'text-response',type:'quiz',quizType:type,question:'Opisz lub nazwij substancję.',acceptedAnswers:['Woda','H2O'],blockNextUntilCorrect:true,explanation:'Omówienie: woda.'}]}, {slideId:'two',elements:[]}]});
    const h=await player(t,{definition,prepare:w=>Object.defineProperty(w,'innerWidth',{value:390,writable:true})});
    const response=h.d.querySelector('.presentation-quiz-response'),submit=h.d.querySelector('.presentation-quiz-submit'),next=h.d.getElementById('presentation-player-next');
    submit.click();next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
    response.value=type==='short_text'?'Niepoprawna':'To moja samodzielna dłuższa odpowiedź.';response.dispatchEvent(new h.w.Event('input',{bubbles:true}));
    if(type==='short_text'){submit.click();assert.match(h.d.querySelector('.presentation-quiz-feedback').textContent,/Spróbuj/);response.value='  WODA  ';response.dispatchEvent(new h.w.Event('input',{bubbles:true}));}
    submit.click();assert.ok(response.readOnly);assert.ok(submit.disabled);assert.match(h.d.querySelector('.presentation-quiz-feedback').textContent,/Omówienie/);
    if(type==='open_answer')assert.doesNotMatch(h.d.querySelector('.presentation-quiz-feedback').textContent,/Poprawna odpowiedź/);
    h.d.querySelector('.presentation-quiz-edit-answer').click();assert.equal(response.readOnly,false);next.click();assert.equal(h.d.getElementById('presentation-player-position').textContent,'1 / 2');
    submit.click();assert.ok(response.readOnly);
    next.click();h.d.getElementById('presentation-player-previous').click();assert.equal(h.d.querySelector('.presentation-quiz-response').value,response.value);
  }
});

test('current draft preview requires an admin and never fetches the stale remote definition or writes learner progress', async t=>{
  const definition=model.createPresentation({presentationId:'test',metadata:{title:'Bieżący szkic'}});
  const h=await player(t,{definition,roles:['admin'],draft:true});
  assert.equal(h.d.getElementById('presentation-player-title').textContent,'Bieżący szkic');
  assert.equal(h.fetches(),0);assert.equal(h.progress(),0);
  assert.equal(h.w.localStorage.getItem('chem.last-studied'),null);
  const denied=await player(t,{definition,draft:true});
  assert.equal(denied.d.getElementById('presentation-player-error').hidden,false);
  assert.equal(denied.fetches(),0);assert.equal(denied.progress(),0);
});

const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const pending = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('presentation reuses nearby images, ignores stale decodes and keeps the outline controls stable', async t => {
  const full = pending(), reads = [];
  const definition=model.createPresentation({presentationId:'test',metadata:{status:'published'},slides:[
    {slideId:'one',elements:[{type:'image',ref:'photos/a.png',alt:'Pierwszy'}]},
    {slideId:'two',elements:[{type:'text',content:'Drugi slajd'}]}
  ]});
  const h=await player(t,{definition,readMedia:async input=>{reads.push(input);return input.variant ? new Blob(['small']) : full.promise;}});
  await settle();
  const image=h.d.querySelector('#presentation-player-stage img'), outline=h.d.querySelector('#presentation-player-outline button');
  assert.equal(image.dataset.mediaQuality,'thumbnail');
  h.d.getElementById('presentation-player-next').click();
  full.resolve(new Blob(['full'])); await settle();
  assert.match(h.d.getElementById('presentation-player-stage').textContent,/Drugi/);
  assert.equal(h.d.querySelector('#presentation-player-outline button'),outline);
  h.d.getElementById('presentation-player-previous').click(); await settle();
  assert.equal(h.d.querySelector('#presentation-player-stage img').dataset.mediaQuality,'full');
  assert.equal(reads.filter(input=>!input.variant).length,1,'Revisiting uses the cached URL, not another full image request');
});

test('presentation PDF waits for image and background decoding and keeps the active slide after print cleanup', async t=>{
  const full=pending(); let prints=0, printed=[];
  const definition=model.createPresentation({presentationId:'test',metadata:{status:'published'},slides:[
    {slideId:'one',backgroundType:'image',backgroundRef:'photos/background.png',elements:[{type:'image',ref:'photos/a.png'}]}
  ]});
  const h=await player(t,{definition,readMedia:async input=>input.variant?new Blob(['small']):full.promise,
    prepare(w){w.print=()=>{prints++;printed=[...w.document.querySelectorAll('#presentation-print-container img')].map(img=>img.dataset.mediaQuality);};}});
  h.d.getElementById('presentation-player-pdf').click(); await settle(); assert.equal(prints,0);
  full.resolve(new Blob(['full'])); await new Promise(resolve=>setTimeout(resolve,60));
  assert.equal(prints,1); assert.deepEqual(printed,['full','full']);
  h.w.dispatchEvent(new h.w.Event('afterprint'));
  assert.equal(h.d.getElementById('presentation-print-container'),null);
  assert.equal(h.d.querySelector('#presentation-player-stage img').dataset.mediaQuality,'full');
});

test('presentation keyboard and swipe gestures do not steal actions from buttons or drawing tools',async t=>{
  const definition=model.createPresentation({presentationId:'test',slides:[{slideId:'one',elements:[]},{slideId:'two',elements:[]}]});
  const h=await player(t,{definition,roles:['admin']});
  const stage=h.d.getElementById('presentation-player-stage'), pos=h.d.getElementById('presentation-player-position');
  const button=h.d.getElementById('presentation-player-outline-toggle');
  button.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));assert.equal(pos.textContent,'1 / 2');
  function swipe(){for(const [type,x] of [['touchstart',200],['touchend',60]]){const event=new h.w.Event(type,{bubbles:true});Object.defineProperty(event,'changedTouches',{value:[{clientX:x,clientY:50}]});stage.dispatchEvent(event);}}
  h.d.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'p',bubbles:true})); swipe(); assert.equal(pos.textContent,'1 / 2');
  h.d.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'p',bubbles:true})); swipe(); assert.equal(pos.textContent,'2 / 2');
});

test('opening a presentation does not wait for the repository catalogue and loads progress concurrently', async t => {
  const definition=model.createPresentation({presentationId:'test',slides:[{slideId:'one'},{slideId:'two'}]});
  const progress=pending(); let started=false, catalogueReads=0;
  const h=await player(t,{definition,prepare(w){
    w.ChemContentLibrary.repositories=()=>{catalogueReads++;return new Promise(()=>{});};
    w.ChemProgress.load=()=>{started=true;return progress.promise;};
    w.ChemProgress.record=()=>({details:{lastSlideId:'two'}});
    w.fetch=async()=>{assert.equal(started,true);progress.resolve();return{ok:true,json:async()=>({presentation:backend.normalizeDefinition(definition)})};};
  }});
  assert.equal(catalogueReads,0);
  assert.equal(h.d.getElementById('presentation-player-position').textContent,'2 / 2');
});

test('an explicit missing repository never opens a same-named presentation from another repository', async t => {
  const reads=[];
  const h=await player(t,{prepare(w){
    w.ChemContentLibrary.repositories=async()=>[{id:'other',default:true}];
    w.fetch=async url=>{reads.push(url.searchParams.get('repo'));return{ok:false,status:400,json:async()=>({error:'INVALID_CONTENT_REPOSITORY'})};};
  }});
  assert.deepEqual(reads,['bio']);
  assert.equal(h.d.getElementById('presentation-player-error').hidden,false);
  assert.equal(h.d.getElementById('presentation-player').hidden,true);
});

test('default alias uses the resolved repository for progress, editing and explicitly owned images', async t => {
  const reads=[],materials=[];
  const definition=model.createPresentation({presentationId:'test',slides:[{elements:[{type:'image',ref:'assets/shared/a.png',repositoryId:'chem'}]}]});
  const h=await player(t,{definition,roles:['admin'],readMedia:async input=>{reads.push(input.repositoryId);return new Blob(['image']);},prepare(w){
    w.history.replaceState({},'','?presentation=test');
    w.ChemProgress.materialId=(kind,source)=>{materials.push(source);return'test';};
    w.fetch=async()=>({ok:true,json:async()=>({presentation:backend.normalizeDefinition(definition),repositoryId:'bio'})});
  }});
  await settle();
  assert.deepEqual(materials,['bio:test']);assert.deepEqual(reads,['chem','chem']);
  assert.match(h.d.getElementById('presentation-player-edit').href,/repo=bio/);
});

test('a presentation body timeout is shown accurately and Retry recovers', async t => {
  const timers=new Map();let seq=0,w,attempts=0;
  const definition=model.createPresentation({presentationId:'test'});
  const loading=player(t,{definition,prepare(win){
    w=win;
    w.setTimeout=(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;};w.clearTimeout=id=>timers.delete(id);
    w.fetch=async(url,{signal})=>({ok:true,json:()=>++attempts===1
      ?new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new w.DOMException('timeout','AbortError'))))
      :Promise.resolve({presentation:backend.normalizeDefinition(definition)})});
  }});
  await settle();[...timers.values()].find(timer=>timer.ms===12000).fn();
  const h=await loading;
  assert.match(h.d.getElementById('presentation-player-error-copy').textContent,/zbyt długo/);
  h.d.getElementById('presentation-player-retry').click();await settle();
  assert.equal(h.d.getElementById('presentation-player').hidden,false);assert.equal(attempts,2);
});

test('an expired presentation token refreshes once and invalid successful JSON is a readable error', async t=>{
  const refreshes=[];let calls=0;
  const h=await player(t,{prepare(w){
    w.ChemAuth.getAccessToken=async options=>{refreshes.push(options.forceRefresh);return'fixture';};
    w.fetch=async()=>++calls===1?{ok:false,status:401,json:async()=>({})}:{ok:true,json:async()=>({})};
  }});
  assert.deepEqual(refreshes,[false,true]);assert.equal(calls,2);
  assert.match(h.d.getElementById('presentation-player-error-copy').textContent,/nieprawidłowy/);
});

test('failed and out-of-order presentation saves never claim the latest progress was saved', async t=>{
  const saves=[];
  const definition=model.createPresentation({presentationId:'test',slides:[{slideId:'one'},{slideId:'two'}]});
  const h=await player(t,{definition,prepare(w){w.ChemProgress.update=()=>{const p=pending();saves.push(p);return p.promise;};}});
  h.d.getElementById('presentation-player-next').click();
  saves[1].resolve(null);await settle();
  assert.match(h.d.getElementById('presentation-player-save').textContent,/Nie udało/);
  saves[0].resolve({saved:true});await settle();
  assert.match(h.d.getElementById('presentation-player-save').textContent,/Nie udało/);
  h.d.querySelector('.presentation-save-retry').click();saves[2].resolve({saved:true});await settle();
  assert.equal(h.d.getElementById('presentation-player-save').textContent,'Postęp zapisany');
});

test('AI helpers keep separate slide discussions, cancel pending calls and clear history on request', async t => {
  const definition = model.createPresentation({ presentationId: 'test', settings: { aiHelpEnabled: true },
    slides: [{ slideId: 's1' }, { slideId: 's2' }, { slideId: 's3', aiScope: 'off' }] });
  const { w, d } = await player(t, { definition, prepare(w) { w.eval(read('assets/js/quiz-flashcards.js')); } });
  const calls = [], byId = id => d.getElementById(id);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  w.fetch = async (url, options) => {
    calls.push(JSON.parse(options.body));
    if (calls.length === 2) return new Promise(() => {});
    return new Response(JSON.stringify({ text: 'Wskazówka' }));
  };
  byId('presentation-ask').click();
  const first = d.querySelector('#presentation-help textarea');
  d.querySelector('.study-help-suggestions button').click();
  assert.match(first.value, /prostszy/);
  assert.equal(calls.length, 0);
  d.querySelector('.study-help-actions button').click();
  await tick();
  assert.equal(calls[0].slideId, 's1');
  assert.equal(calls[0].draft, undefined);
  assert.match(d.querySelector('.quiz-flashcard-ai-message').textContent, /Wskazówka/);
  first.value = 'Kolejne pytanie';
  d.querySelector('.study-help-actions button').click();
  await tick();
  assert.equal(calls[1].history.length, 2);
  byId('presentation-player-next').click();
  await tick();
  assert.equal(d.querySelector('.quiz-flashcard-ai-message'), null);
  assert.equal(d.querySelector('#presentation-help textarea').value, '');
  byId('presentation-player-previous').click();
  assert.equal(d.querySelector('#presentation-help textarea'), first);
  assert.equal(first.readOnly, false);
  assert.match(d.querySelector('.quiz-flashcard-ai-status').textContent, /anulowano/);
  d.querySelector('.study-help-actions button:last-child').click();
  assert.equal(d.querySelector('.quiz-flashcard-ai-message'), null);
  d.querySelector('.study-help-actions button').click();
  await tick();
  assert.deepEqual(calls[2].history, []);
  byId('presentation-player-next').click();
  byId('presentation-player-next').click();
  assert.equal(byId('presentation-ask').hidden, true);
  assert.equal(byId('presentation-help').hidden, true);
});

test('local preview only sends the fields needed for AI, with no notes, media paths or quiz keys', async t => {
  const definition = model.createPresentation({ presentationId: 'test', settings: { aiHelpEnabled: true },
    slides: [{ slideId: 'x', notes: 'Prywatne', aiContext: 'Wskazówka', elements: [
      { type: 'image', ref: 'photos/secret.jpg', alt: 'Ilustracja' },
      { type: 'quiz', question: 'Pytanie', explanation: 'Omówienie', options: [{ text: 'A', correct: true }, { text: 'B' }] }
    ] }, { slideId: 'y', aiContext: 'Inny kontekst', elements: [{ type: 'text', content: 'Inny slajd' }] }] });
  const { w, d } = await player(t, { definition, draft: true, roles: ['admin'], prepare(w) { w.eval(read('assets/js/quiz-flashcards.js')); } });
  let body;
  w.fetch = async (_, options) => { body = options.body; return new Response(JSON.stringify({ text: 'Test' })); };
  d.getElementById('presentation-ask').click();
  d.querySelector('#presentation-help textarea').value = 'Test';
  d.querySelector('.study-help-actions button').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.doesNotMatch(body, /Prywatne|secret.jpg|correct|Omówienie|Inny kontekst|Inny slajd/);
  assert.equal(JSON.parse(body).preview, true);
  assert.equal(model.aiContext(backend.normalizeDefinition(JSON.parse(body).draft), 0).text, model.aiContext(definition, 0).text);
});

test('sparse animations move in both directions with one click per group and slide search handles numbers and Polish letters', async t => {
  const definition = model.createPresentation({ presentationId: 'test', slides: [
    { title: 'Żółć 2', elements: [3, 10, 10].map(animationOrder => ({ type: 'text', content: 'Test', animationOrder, animationType: 'fade-in' })) },
    { title: 'Slajd 2', elements: [{ type: 'text', content: 'Ładunek' }] }
  ] });
  const { w, d } = await player(t, { definition });
  const count = () => d.querySelectorAll('#presentation-player-stage .is-anim-visible').length;
  const next = d.getElementById('presentation-player-next'), prev = d.getElementById('presentation-player-previous');
  assert.equal(count(), 0);
  next.click(); assert.equal(count(), 1);
  next.click(); assert.equal(count(), 3);
  prev.click(); assert.equal(count(), 1);
  prev.click(); assert.equal(count(), 0);
  const search = d.getElementById('presentation-slide-search');
  const go = query => { search.value = query; search.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); };
  go('2'); assert.equal(d.getElementById('presentation-player-position').textContent, '2 / 2');
  go('zolc'); assert.equal(d.getElementById('presentation-player-position').textContent, '1 / 2');
  go('ladunek'); assert.equal(d.getElementById('presentation-player-position').textContent, '2 / 2');
});

test('rich math and quiz formatting retain the authored slide scale and formula color in dark mode', async t => {
  const definition = model.createPresentation({ presentationId: 'test', slides: [{ elements: [
    { type: 'formula', expression: 'H2O', color: '#193a55', fontSize: 64 },
    { type: 'quiz', question: 'Co to jest?', fontSize: 26, options: [{ text: 'Woda', correct: true }, { text: 'Tlen' }] }
  ] }] });
  const { d } = await player(t, { definition, prepare(w) {
    w.document.documentElement.dataset.theme = 'dark';
    w.eval(read('assets/js/assessment-text.js'));
  } });
  const formula = d.querySelector('.presentation-player-formula');
  assert.equal(formula.style.color, 'rgb(25, 58, 85)');
  assert.match(formula.style.fontSize, /cqi/);
  const question = d.querySelector('.presentation-quiz-question');
  assert.equal(question.style.fontWeight, '700');
  assert.match(question.style.fontSize, /cqi/);
  assert.equal(d.querySelector('.presentation-quiz-opt-text').style.fontSize, 'inherit');
});

test('slide lookup respects locked quizzes, skips answers and notes, and cycles through matching bodies', async t => {
  const definition = model.createPresentation({ presentationId: 'test', slides: [
    { slideId: 'a', title: 'Pytanie', elements: [
      {elementId:'quiz', type:'quiz', question:'Co powstaje?', blockNextUntilCorrect:true,
        options:[{text:'Woda',correct:true},{text:'Tlen'}], explanation:'sekretne'} ] },
    { slideId: 'b', title: 'Drugi', notes:'sekretne', elements:[{type:'text',content:'Ładunek ujemny'}] },
    { slideId: 'c', title: 'Trzeci', elements:[{type:'text',content:'Ładunek dodatni'}] }
  ] });
  const { w, d } = await player(t, {definition});
  const input = d.getElementById('presentation-slide-search');
  const go = (text, shiftKey = false) => {
    input.value = text;
    input.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter', bubbles:true, shiftKey}));
  };
  const visible = () => d.querySelectorAll('#presentation-player-outline button:not([hidden])').length;
  d.getElementById('presentation-bookmark').click();
  go('ladunek');
  assert.equal(visible(), 0);
  d.querySelector('.presentation-quiz-option').click();
  assert.equal(visible(), 2);
  assert.equal(d.querySelector('.study-match mark').textContent, 'Ładunek');
  go('ladunek');
  assert.equal(d.getElementById('presentation-player-position').textContent, '2 / 3');
  go('ladunek');
  assert.equal(d.getElementById('presentation-player-position').textContent, '3 / 3');
  go('ladunek', true);
  assert.equal(d.getElementById('presentation-player-position').textContent, '2 / 3');
  go('sekretne');
  assert.equal(visible(), 0);
  d.querySelector('#presentation-search [data-reset]').click();
  d.querySelector('#presentation-search [data-saved]').click();
  assert.equal(visible(), 1);
  assert.equal(d.querySelector('#presentation-player-outline button:not([hidden])').textContent, '1Pytanie');
});

test('direct jumps, End and lookup stop at a required quiz between the current slide and the target', async t => {
  const definition = model.createPresentation({ presentationId:'test', slides:[
    {slideId:'a', title:'Wstęp'},
    {slideId:'b', title:'Pytanie', elements:[{elementId:'q',type:'quiz',question:'Co powstaje?',options:[{text:'Woda',correct:true},{text:'Tlen'}],blockNextUntilCorrect:true}]},
    {slideId:'c', title:'Finał', elements:[{type:'text',content:'Ostatni tekst'}]}
  ]});
  const {w,d} = await player(t, {definition});
  const pos = () => d.getElementById('presentation-player-position').textContent;
  const input = d.getElementById('presentation-slide-search');
  input.value = 'ostatni';
  input.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter'}));
  assert.equal(pos(), '1 / 3');
  assert.equal(d.querySelector('#presentation-player-outline mark'), null);
  d.querySelector('#presentation-search [data-reset]').click();
  d.querySelectorAll('#presentation-player-outline button')[2].click();
  assert.equal(pos(), '2 / 3');
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Home', bubbles:true}));
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key:'End', bubbles:true}));
  assert.equal(pos(), '2 / 3');
  d.querySelector('.presentation-quiz-option').click();
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key:'End', bubbles:true}));
  assert.equal(pos(), '3 / 3');
});

test('scored slide preserves gating and sends a wrong answer to the notebook before success',async t=>{
  const definition=model.createPresentation({presentationId:'test',slides:[{slideId:'one',elements:[
    {elementId:'inter',type:'quiz',quizType:'slider',question:'Ustaw liczbę',points:3,blockNextUntilCorrect:true}]},{slideId:'two',elements:[]}]});
  const h=await player(t,{definition}), {w,d}=h, results=[];
  w.ChemNotebook={rate:(ref,ok,v,kind)=>results.push([ref.part,ok,v,kind])};
  const choose=v=>{
    const slider=d.querySelector('.sq-control input');slider.value=v;slider.dispatchEvent(new w.Event('input',{bubbles:true}));
    d.querySelector('.presentation-quiz-submit').click();
  };
  choose(10);d.getElementById('presentation-player-next').click();
  assert.equal(d.getElementById('presentation-player-position').textContent,'1 / 2');
  choose(52);assert.match(d.querySelector('.presentation-quiz-feedback').textContent,/3 \/ 3 pkt/);
  assert.deepEqual(results,[['inter',false,'10','presentation'],['inter',true,'52','presentation']]);
  assert.equal(d.querySelector('.sq-control input').disabled,true);
});
