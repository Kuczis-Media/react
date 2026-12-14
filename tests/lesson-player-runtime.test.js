'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM, VirtualConsole} = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes,no) => { resolve=yes; reject=no; }); return {promise,resolve,reject}; };
const markdown = '# Pierwszy\n\nTreść pierwszego kroku.\n\n---\n\n# Drugi\n\nTreść drugiego kroku.';
async function player(t, prepare) {
  const errors=[], console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));
  const dom=new JSDOM(read('members/module/lesson/index.html'),{url:'https://course.test/members/module/lesson/?file=demo.md&repo=bio',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
  const w=dom.window,d=w.document;
  w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
  w.ChemAuth={ready:Promise.resolve({authenticated:true,session:{ok:true}}),getUser:()=>({app_metadata:{roles:['admin']}})};
  w.ChemContentLibrary={readLesson:async()=>({content:markdown}),repositories:async()=>[{id:'bio',default:true,label:'Biologia'},{id:'chem',label:'Chemia'}],list:async()=>[],search:(assets,query)=>assets.filter(asset=>asset.title.includes(query))};
  w.ChemProgress={load:async()=>{},record:()=>null,materialId:(kind,source)=>source,update:async()=>({saved:true}),reset:async()=>{}};
  for(const file of ['assets/js/lesson-navigation.js','assets/js/study-search.js', 'assets/js/progressive-image.js','members/module/lesson/lesson-parser.js']) w.eval(read(file));
  t.after(()=>{w.close();assert.deepEqual(errors,[]);});
  if(prepare) prepare(w);
  await w.eval(read('members/module/lesson/script.js'));
  assert.equal(d.getElementById('error-state').hidden,true,d.getElementById('error-message').textContent);
  return {w,d};
}
const choose=(h,repo)=>{const select=h.d.getElementById('lesson-library-repository');select.value=repo;select.dispatchEvent(new h.w.Event('change'));};

test('the lesson library bounds 10,000 entries to 20 rows and searches beyond the current page',async t=>{
  const assets=Array.from({length:10000},(_,i)=>({filename:`lesson-${i}.md`,title:`Lekcja ${String(i).padStart(5,'0')}`,repositoryId:'bio'}));
  const h=await player(t,w=>{w.ChemContentLibrary.list=async()=>assets;});
  h.d.getElementById('lesson-library-button').click();await tick();
  const rows=()=>h.d.querySelectorAll('.lesson-library-item');
  assert.equal(rows().length,20);
  for(let i=0;i<25;i++) h.d.getElementById('lesson-library-next').click();
  assert.equal(rows().length,20);assert.match(rows()[0].textContent,/00500/);
  const input=h.d.getElementById('lesson-library-search');input.value='09999';input.dispatchEvent(new h.w.Event('input'));
  assert.equal(rows().length,1);assert.match(rows()[0].textContent,/09999/);
  assert.equal(h.d.getElementById('lesson-library-next').disabled,true);
  assert.equal(h.d.getElementById('lesson-library-previous').disabled,true);
});

test('switching library repositories ignores stale responses and leaves the open lesson repository unchanged',async t=>{
  const old=deferred(),next=deferred();
  const h=await player(t,w=>{w.ChemContentLibrary.list=(kind,{repositoryId})=>repositoryId==='bio'?old.promise:next.promise;});
  h.d.getElementById('lesson-library-button').click();await tick();choose(h,'chem');await tick();
  next.resolve([{filename:'chem.md',title:'Nowa chemia'}]);await tick();
  old.resolve([{filename:'bio.md',title:'Stara biologia'}]);await tick();
  assert.match(h.d.getElementById('lesson-library-list').textContent,/Nowa chemia/);
  assert.doesNotMatch(h.d.getElementById('lesson-library-list').textContent,/Stara biologia/);
  h.d.getElementById('lesson-library-close').click();h.d.getElementById('next-button').click();await tick();
  assert.ok(h.w.sessionStorage.getItem('chemdisk.lesson.v1:bio:demo.md'));
  assert.equal(h.w.sessionStorage.getItem('chemdisk.lesson.v1:chem:demo.md'),null);
});

test('a failed lesson library read can be retried and late errors from a closed dialog are ignored',async t=>{
  let attempts=0;const late=deferred();
  const h=await player(t,w=>{w.ChemContentLibrary.list=async(kind,{repositoryId})=>{
    if(repositoryId==='chem') return late.promise;
    if(++attempts===1) throw Error('offline');return [{filename:'ok.md',title:'Lekcja po ponowieniu'}];
  };});
  h.d.getElementById('lesson-library-button').click();await tick();
  assert.equal(h.d.getElementById('lesson-library-retry').hidden,false);
  h.d.getElementById('lesson-library-retry').click();await tick();
  assert.equal(attempts,2);assert.equal(h.d.getElementById('lesson-library-retry').hidden,true);
  choose(h,'chem');await tick();h.d.getElementById('lesson-library-close').click();
  h.d.getElementById('lesson-library-button').click();await tick();
  late.reject(Error('stale error'));await tick();
  assert.match(h.d.getElementById('lesson-library-list').textContent,/po ponowieniu/);
  assert.doesNotMatch(h.d.getElementById('lesson-library-status').textContent,/stale/);
});

test('lesson and progress requests start together and a failed progress read preserves the local resume position',async t=>{
  let started=false;
  const h=await player(t,w=>{
    const lesson=w.ChemLesson.parseLesson(markdown,'demo.md');
    w.sessionStorage.setItem('chemdisk.lesson.v1:bio:demo.md',JSON.stringify({signature:lesson.signature,index:1,maxReached:1}));
    w.ChemProgress.load=async()=>{started=true;throw Error('offline');};
    w.ChemContentLibrary.readLesson=async()=>{assert.equal(started,true);return{content:markdown};};
  });
  assert.match(h.d.getElementById('slide-content').textContent,/drugiego/);
});

test('resetting a lesson blocks duplicate navigation and its late response cannot rerender a new lesson',async t=>{
  const reset=deferred();let resets=0;
  const h=await player(t,w=>{w.ChemProgress.reset=()=>{resets++;return reset.promise;};});
  h.d.getElementById('reset-progress-button').click();h.d.getElementById('next-button').click();
  assert.equal(resets,1);assert.equal(h.d.getElementById('next-button').disabled,true);
  h.w.ChemContentLibrary.readLesson=async()=>({content:'# Nowa\n\nNowa treść.'});
  h.w.history.pushState({},'','?file=new.md&repo=chem');h.w.dispatchEvent(new h.w.PopStateEvent('popstate'));await tick();
  const current=h.d.getElementById('slide-content').firstChild;
  reset.resolve();await tick();
  assert.equal(h.d.getElementById('slide-content').firstChild,current);
  assert.match(h.d.getElementById('slide-content').textContent,/Nowa treść/);
});

test('the lesson plan names completed steps and ignores shortcuts while a dialog is open', async t => {
  const h = await player(t);
  const steps = h.d.querySelectorAll('#outline-list button');
  const dialog = h.d.querySelector('dialog');
  dialog.setAttribute('open', '');
  const right = () => h.d.body.dispatchEvent(new h.w.KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true}));
  right();
  assert.equal(steps[0].getAttribute('aria-current'), 'step');
  dialog.removeAttribute('open');
  right(); await tick();
  assert.match(steps[0].getAttribute('aria-label'), /Krok 1.*Pierwszy.*ukończony/);
  assert.match(steps[1].getAttribute('aria-label'), /Krok 2.*Drugi/);
  assert.equal(steps[1].getAttribute('aria-current'), 'step');
  assert.equal(steps[0].hasAttribute('aria-current'), false);
});

test('lesson search follows access, keeps drafts and excludes the task key', async t => {
  const {w,d} = await player(t, w => {
    w.ChemAuth.getUser = () => ({ id: 'student', app_metadata: { roles: ['active'] } });
    w.ChemContentLibrary.readLesson = async () => ({ content:
      '# Pierwszy\n\nWzór H₂O i żółć.\n\n:::task\ntype: text\nlabel: Podaj nazwę\nanswer: SekretnyKlucz\n:::\n\n---\n\n# Drugi\n\nUkryty fragment.' });
  });
  const input = d.getElementById('lesson-step-search');
  const field = d.querySelector('#task-host input');
  field.value = 'moja odpowiedź';
  const go = query => {
    input.value = query;
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  for (const q of ['sekretnyklucz', 'ukryty', '2']) {
    go(q);
    assert.equal(d.getElementById('lesson-search-status').textContent, 'Brak wyników');
  }
  go('h2o');
  assert.equal(d.querySelector('#outline-list mark').textContent, 'H₂O');
  go('zolc');
  assert.equal(d.querySelector('#outline-list mark').textContent, 'żółć');
  assert.equal(d.querySelector('#task-host input').value, 'moja odpowiedź');
  field.dispatchEvent(new w.KeyboardEvent('keydown', {key: '/', bubbles: true}));
  assert.notEqual(d.activeElement, input);
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', {key: '/', bubbles: true}));
  assert.equal(d.activeElement, input);
});

test('lesson bookmarks survive reload for the same learner only, without saving a search phrase', async t => {
  const load = (id, storage) => player(t, w => {
    w.ChemAuth.getUser = () => ({ id, app_metadata: {roles:['admin']} });
    if (storage) w.localStorage.setItem(...storage);
  });
  const {w,d} = await load('A');
  d.querySelector('#lesson-bookmark').click();
  d.querySelector('#lesson-reading-size').click();
  assert.ok(d.getElementById('app').classList.contains('is-large-type'));
  const storage = Object.entries(w.localStorage).find(([key]) => key.startsWith('chem.bookmarks.'));
  assert.ok(storage);
  assert.doesNotMatch(storage[1], /Treść/);
  d.querySelectorAll('#outline-list button')[1].click();
  d.querySelector('#lesson-search [data-saved]').click();
  assert.equal(d.querySelectorAll('#outline-list li:not([hidden])').length, 1);
  d.querySelector('#outline-list .has-bookmark').click();
  assert.equal(d.querySelector('#lesson-bookmark').getAttribute('aria-pressed'), 'true');
  const same = await load('A', storage), other = await load('B', storage);
  assert.equal(same.d.querySelectorAll('#outline-list .has-bookmark').length, 1);
  assert.equal(other.d.querySelectorAll('#outline-list .has-bookmark').length, 0);
});

test('a skipped task retains the learner’s own draft, including after a jump back from search', async t => {
  const {w,d} = await player(t, w => {
    w.ChemContentLibrary.readLesson = async () => ({content:
      '# Zadanie\n\n:::task\ntype: text\nlabel: Odpowiedz\nanswer: tak\n:::\n\n---\n\n# Koniec\n\nPodsumowanie lekcji.'});
  });
  const field = d.querySelector('#task-host input');
  field.value = 'robocza odpowiedź';
  field.dispatchEvent(new w.Event('input'));
  const search = d.querySelector('#lesson-step-search');
  search.value = 'podsumowanie';
  search.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter'}));
  await new Promise(resolve => w.requestAnimationFrame(resolve));
  assert.match(d.querySelector('#slide-content .lesson-search-hit').textContent, /Podsumowanie lekcji/);
  const jump = d.getElementById('lesson-return-step');
  assert.equal(jump.hidden, false);
  jump.click();
  assert.equal(d.querySelector('#task-host input').value, 'robocza odpowiedź');
  assert.equal(jump.hidden, true);
  assert.equal(search.value, '');
});

test('completed lessons can be reviewed and searched without a reset or extra progress writes', async t => {
  let updates = 0, resets = 0;
  const {w,d} = await player(t, w => {
    w.ChemProgress.update = async () => { updates++; };
    w.ChemProgress.reset = async () => { resets++; };
  });
  d.getElementById('next-button').click(); await tick();
  d.getElementById('next-button').click(); await tick();
  assert.equal(d.getElementById('completion-state').hidden, false);
  const before = updates;
  d.getElementById('lesson-review').click();
  assert.equal(d.getElementById('slide-status').textContent, 'Powtórka');
  const search = d.getElementById('lesson-step-search');
  search.value = '2';
  search.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter'}));
  assert.match(d.getElementById('slide-content').textContent, /Drugi/);
  d.getElementById('next-button').click(); await tick();
  assert.equal(d.getElementById('completion-state').hidden, false);
  w.confirm = () => false;
  d.getElementById('restart-button').click();
  assert.equal(resets, 0);
  assert.equal(updates, before);
});
