'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {handle}=require('../netlify/messages');
const {handler}=require('../netlify/functions/messages');
const storage=require('../netlify/progress-storage');
const repository=require('../netlify/content-repository');
const quiz=require('../public/members/module/studio/quiz-model');
const slides=require('../public/members/module/studio/presentation-model');
const parser=require('../public/members/module/lesson/lesson-parser');
const model=require('../public/assets/js/notebook-model');

function person(id,name,role='active') {
  return {userId:id,roles:[role],user:{id,email:id+'@example.test',user_metadata:{full_name:name},app_metadata:{roles:[role]}}};
}
const alice=person('alice','Alicja Nowak'), bob=person('bob','Jan Kowalski');
const anna=person('anna','Anna Maria','admin'), ola=person('ola','Ola Nowak','admin');
function setup(){
  const entries=new Map();
  const store={
    async getWithMetadata(key){return entries.get(key);},
    async getMetadata(key){return entries.get(key);},
    async set(key,data,options){
      if(options.onlyIfNew?entries.has(key):entries.get(key)?.etag!==options.onlyIfMatch)return {modified:false};
      entries.set(key,{data,etag:randomUUID(),metadata:options.metadata});return {modified:true};
    }
  };
  const send=(user,action,params={})=>handle(store,user,{uid:randomUUID(),action,staff:user.roles.includes('admin'),...params});
  const start=(params={})=>send(alice,'start',{subject:'Oddychanie komórkowe',text:'Jak powstaje ATP?',...params});
  return {send,start,store,entries};
}
test('inbox is scoped by authenticated account, role and origin, even with a stale admin token',async t=>{
  const {store}=setup();
  storage.setStoreFactory(()=>store);
  t.after(()=>storage.setStoreFactory(null));
  const context={clientContext:{identity:{url:'https://course.example/.netlify/identity'},user:{...alice.user,app_metadata:{roles:['admin']}}}};
  t.mock.method(global,'fetch',async()=>new Response(JSON.stringify(alice.user)));
  const post=(body,origin='https://course.example')=>handler({httpMethod:'POST',headers:{host:'course.example',origin,'x-forwarded-proto':'https','content-type':'application/json',authorization:'Bearer fixture'},body:JSON.stringify({owner:'alice',action:'list',...body})},context);
  assert.equal((await post({})).statusCode,200);
  await handle(store,anna,{staff:true,action:'configure',limits:{daily:1,weekly:0,monthly:0},revision:0});
  assert.equal((await post({action:'start',uid:randomUUID(),text:'Pierwsze'})).statusCode,200);
  const throttled=await post({action:'start',uid:randomUUID(),text:'Drugie'});
  assert.equal(throttled.statusCode,429);
  assert.equal(JSON.parse(throttled.body).quota[0].remaining,0);
  assert.equal((await post({staff:true})).statusCode,403);
  assert.equal((await post({owner:bob.userId})).statusCode,403);
  assert.equal((await post({},'https://elsewhere.test')).statusCode,403);
  assert.equal((await post({text:'x'.repeat(33000)})).statusCode,413);
  assert.equal((await handler({httpMethod:'GET'})).statusCode,405);
});
test('students cannot open, append or close each other’s messages or impersonate the team',async()=>{
  const {send,start}=setup();
  const {thread}=await start({sender:anna.user,context:{url:'https://elsewhere.test'},name:'Anna',student:bob});
  assert.equal(thread.context,undefined);
  assert.equal(thread.messages[0].name,alice.user.user_metadata.full_name);
  assert.equal(thread.messages[0].staff,false);
  assert.equal((await send(bob,'list')).total,0);
  assert.deepEqual(await send(alice,'read',{id:thread.id,revision:1}),{unchanged:true});
  await assert.rejects(send(bob,'read',{id:thread.id,revision:1}),{status:404});
  for (const action of ['read','reply','close']) {
    await assert.rejects(send(bob,action,{id:thread.id,closed:true,text:'cudze'}),{status:404});
    await assert.rejects(send(alice,action,{id:thread.id,staff:true,text:'rola'}),{status:403});
  }
  await assert.rejects(send(anna,'read',{id:thread.id,staff:false}),{status:404});
  await assert.rejects(start({text:'   '}),{status:400});
  await assert.rejects(start({text:'a'.repeat(4001)}),{status:400});
  await assert.rejects(send(anna,'reply',{id:'../other',text:'x'}),{status:404});
});
test('read state is per administrator, replies identify their authors and concurrent appends are lossless',async()=>{
  const {send,start}=setup();
  const {thread:{id}}=await start();
  assert.equal((await send(anna,'count')).unread,1);
  assert.equal((await send(anna,'read',{id})).thread.email,alice.user.email);
  assert.equal((await send(anna,'count')).unread,0);
  assert.equal((await send(ola,'count')).unread,1);
  assert.equal((await send(anna,'list',{filter:'waiting'})).total,1);
  const x={id,uid:randomUUID(),text:'Pierwsza odpowiedź'};
  await Promise.all([send(anna,'reply',x),send(ola,'reply',{id,text:'Druga odpowiedź'}),send(anna,'reply',x)]);
  const staffView=(await send(anna,'read',{id})).thread;
  assert.equal(staffView.messages.length,3);
  assert.deepEqual(staffView.messages.slice(1).map(m=>m.email).sort(),[anna.user.email,ola.user.email]);
  assert.equal((await send(ola,'list',{filter:'waiting'})).total,0);
  assert.equal((await send(alice,'list',{filter:'unread'})).total,1);
  const studentView=(await send(alice,'read',{id})).thread;
  assert.deepEqual(studentView.messages.slice(1).map(m=>m.name).sort(),['Anna Maria','Ola Nowak']);
  assert.doesNotMatch(JSON.stringify(studentView),/example\.test|sender|userId/);
  assert.equal((await send(alice,'count')).unread,0);
  await assert.rejects(send(anna,'close',{id,closed:true,revision:1}),{status:409});
  await send(anna,'close',{id,closed:true,revision:staffView.revision});
  assert.equal((await send(alice,'list',{filter:'closed'})).total,1);
  await send(alice,'reply',{id,text:'Dziękuję!'});
  assert.equal((await send(anna,'list',{filter:'waiting'})).total,1);
  assert.equal((await send(anna,'list',{query:'oddychanie komorkowe'})).total,1);
  assert.equal((await send(anna,'list',{query:alice.user.email})).total,1);
});
test('a retry after a broken index write repairs both lists without duplicating the message',async()=>{
  const {start,send,store}=setup();
  const set=store.set,uid=randomUUID();
  store.set=async(key,...args)=>{
    if(key.includes('/staff/'))throw Error('offline');
    return set(key,...args);
  };
  await assert.rejects(start({uid}),/offline/);
  store.set=set;
  const {thread}=await start({uid});
  assert.equal((await start({uid})).thread.id,thread.id);
  for(const who of [alice,anna]){
    const {rows}=await send(who,'list');
    assert.equal(rows.length,1);
    assert.equal(rows[0].count,1);
  }
  for(let i=0;i<19;i++)await start({subject:'Temat '+i});
  assert.equal((await send(anna,'list',{offset:15,limit:10})).rows.length,5);
  await assert.rejects(start(),{status:429});
});
test('published contact blocks point at the actual lesson step, slide, question or flashcard, independently of the notebook',async t=>{
  const {start,entries}=setup();
  const lesson='# Jak działa serce?\n\n:::contactform\ntitle: Zapytaj\n:::\n';
  const parsed=parser.parseLesson(lesson,'bio.md');
  const metadata={title:'Biologia',status:'published'};
  const presentation=slides.createPresentation({presentationId:'pres',metadata,slides:[{slideId:'slajd',notes:'Prywatne notatki',elements:[{type:'contact',href:'https://evil.test'}]}]});
  const q=quiz.createQuiz({quizId:'bio',metadata,questions:[
    {type:'single',questionId:'q1',prompt:'Wybierz',contactEnabled:true,aiContext:'Sekret',options:[{text:'A',correct:true},{text:'B'}]},
    {type:'single',questionId:'q2',prompt:'Wybierz',options:[{text:'A',correct:true},{text:'B'}]}
  ]});
  const deck=quiz.createQuiz({quizId:'deck',mode:'deck',metadata:{...metadata,active:true,courseId:'bio'},questions:[{type:'flashcard',questionId:'card1',contactEnabled:true,front:{text:'ATP'},back:{text:'Ukryta odpowiedź'}}]});
  const assets={'lesson/bio.md':lesson,'presentation/pres':slides.serialize(presentation),'quiz/bio':quiz.serialize(q),'quiz/deck':quiz.serialize(deck)};
  t.mock.method(repository,'publicConfigurations',()=>[{id:'course',default:true}]);
  t.mock.method(repository,'readAsset',async(kind,file)=>({content:assets[kind+'/'+file],sha:'v1'}));
  for (const ref of [model.slide('lesson','course','bio.md',parsed.slides,0),
    {kind:'presentation',file:'pres',step:'slajd'},{kind:'quiz',file:'bio',step:'q1'},{kind:'quiz',file:'deck',step:'card1'}]){
    const {thread}=await start({ref:{...ref,repo:'course',title:'Sfałszowane'}});
    assert.ok(thread.context.url.startsWith('/members/module/'+ref.kind+'/?repo=course&'));
    assert.equal(new URL(thread.context.url,'https://course.example').searchParams.get('reviewItem'),ref.step);
    if(ref.file==='deck')assert.match(thread.context.url,/study=all&cards=card1/);
    assert.doesNotMatch(JSON.stringify(thread),/Sekret|Sfałszowane|Ukryta odpowiedź|Prywatne notatki|evil\.test/);
  }
  assert.ok([...entries.keys()].every(k=>k.startsWith('messages/v1/')));
  await assert.rejects(start({ref:{kind:'quiz',file:'bio',step:'q2'}}),{code:'BLOCK_DISABLED'});
  await assert.rejects(start({ref:{kind:'quiz',file:'bio',step:'q99'}}),{status:404});
  await assert.rejects(start({ref:{kind:'quiz',file:'../bio',step:'q1'}}),{status:400});
  await assert.rejects(start({ref:{kind:'generated',file:'other',step:'q1'}}),{status:400});
  assets['quiz/bio']=JSON.stringify({...q,metadata:{...q.metadata,status:'draft'}});
  await assert.rejects(start({ref:{kind:'quiz',file:'bio',step:'q1'}}),{status:404});
});

test('only admins configure global limits, a stale save cannot overwrite changes, and parallel sends share one allowance',async()=>{
  const {send,start}=setup();
  const preferences={limits:{daily:1,weekly:3,monthly:10},revision:0};
  await assert.rejects(send(alice,'settings'),{status:403});
  await assert.rejects(send(alice,'configure',{...preferences,staff:true}),{status:403});
  await assert.rejects(send(anna,'configure',{...preferences,limits:{daily:-1,weekly:1,monthly:1}}),{status:400});
  const settings=await send(anna,'configure',preferences);
  assert.deepEqual(await send(ola,'settings'),settings);
  await assert.rejects(send(ola,'configure',preferences),{code:'SETTINGS_CHANGED'});
  const ids=[randomUUID(),randomUUID()];
  const sends=await Promise.allSettled(ids.map(uid=>start({uid})));
  assert.equal(sends.filter(r=>r.status==='fulfilled').length,1);
  const successful=sends.findIndex(r=>r.status==='fulfilled');
  const {thread}=await start({uid:ids[successful]});
  assert.equal(thread.id,sends[successful].value.thread.id);
  const rejected=sends[1-successful].reason;
  assert.equal(rejected.code,'LIMIT_REACHED');
  assert.equal(rejected.status,429);
  assert.equal(rejected.quota[0].remaining,0);
  await send(bob,'start',{text:'Pytanie innego ucznia'});
  await send(anna,'reply',{id:thread.id,text:'Odpowiedź'});
  await send(alice,'reply',{id:thread.id,text:'Dziękuję'});
  assert.deepEqual((await send(alice,'quota')).quota.map(row=>row.remaining),[0,2,9]);
  await send(anna,'configure',{limits:{daily:0,weekly:0,monthly:0},revision:1});
  assert.deepEqual((await send(alice,'quota')).quota,[]);
  await start();
});
test('limits reset at Warsaw midnight, on Monday and on the first, including across daylight saving time',async t=>{
  const {send,start}=setup();
  let time=Date.parse('2026-03-28T22:59:00Z');
  t.mock.method(Date,'now',()=>time);
  const remaining=async()=>(await send(alice,'quota')).quota.map(row=>row.remaining);
  await start();
  await send(anna,'configure',{limits:{daily:1,weekly:2,monthly:3},revision:0});
  assert.deepEqual(await remaining(),[0,1,2]);
  assert.deepEqual((await send(alice,'quota')).quota.map(row=>row.reset),['2026-03-29','2026-03-30','2026-04-01']);
  time=Date.parse('2026-03-28T23:00:00Z');
  await start();
  time=Date.parse('2026-03-29T21:59:59Z');
  await assert.rejects(start(),{code:'LIMIT_REACHED'});
  time+=1000;
  assert.deepEqual(await remaining(),[1,2,1]);
  await start();
  time=Date.parse('2026-03-31T21:59:59Z');
  assert.deepEqual(await remaining(),[1,1,0]);
  await assert.rejects(start(),{code:'LIMIT_REACHED'});
  time+=1000;
  assert.deepEqual(await remaining(),[1,1,3]);
  await start();
  time+=86400000;
  assert.deepEqual(await remaining(),[1,0,2]);
  await assert.rejects(start(),{code:'LIMIT_REACHED'});
});
test('failed transcript write releases the slot, but saved transcript with failed index is retriable at the limit',async()=>{
  const {start,send,store}=setup();
  await send(anna,'configure',{limits:{daily:1,weekly:0,monthly:0},revision:0});
  const set=store.set,uid=randomUUID();
  let failKey='/thread/';
  store.set=async(key,...args)=>{
    if(key.includes(failKey)) throw Error('offline');
    return set(key,...args);
  };
  await assert.rejects(start({uid}),/offline/);
  assert.equal((await send(alice,'quota')).quota[0].remaining,1);
  failKey='/student/';
  await assert.rejects(start({uid}),/offline/);
  assert.equal((await send(alice,'quota')).quota[0].remaining,0);
  store.set=set;
  await start({uid});
  assert.equal((await send(alice,'list')).total,1);
  await assert.rejects(start(),{code:'LIMIT_REACHED'});
});
test('each published button has its own server-controlled quota, nested inside the account limit',async t=>{
  const {start,send}=setup();
  const lesson='# Serce\n\n:::contactform\ncontact_id: abc\ndaily_limit: 1\n:::\n\n:::contactform\ncontact_id: xyz\nweekly_limit: 2\n:::\n';
  const parsed=parser.parseLesson(lesson,'bio.md');
  const metadata={title:'Biologia',status:'published'};
  const slide={slideId:'slajd',elements:[{type:'contact',elementId:'first',contactWeekly:1},{type:'contact',elementId:'second',contactMonthly:2}]};
  const pres=slides.createPresentation({presentationId:'pres',metadata,slides:[slide]});
  const q=quiz.createQuiz({quizId:'bio',metadata,questions:[{type:'single',questionId:'q1',prompt:'Wybierz',contactEnabled:true,contactDaily:1,options:[{text:'A',correct:true},{text:'B'}]}]});
  const deck=quiz.createQuiz({quizId:'deck',mode:'deck',metadata:{...metadata,active:true,courseId:'bio'},questions:[{type:'flashcard',questionId:'card1',contactEnabled:true,contactMonthly:1,front:{text:'ATP'},back:{text:'Opis'}}]});
  const assets={'lesson/bio.md':lesson,'presentation/pres':slides.serialize(pres),'quiz/bio':quiz.serialize(q),'quiz/deck':quiz.serialize(deck)};
  t.mock.method(repository,'publicConfigurations',()=>[{id:'course',default:true}]);
  t.mock.method(repository,'readAsset',async(kind,file)=>({content:assets[kind+'/'+file],sha:'v1'}));
  await send(anna,'configure',{limits:{daily:6,weekly:0,monthly:0},revision:0});
  const lessonRef=model.slide('lesson','course','bio.md',parsed.slides,0);
  const presRef={kind:'presentation',file:'pres',step:'slajd'};
  await assert.rejects(start({ref:lessonRef}),{code:'BLOCK_DISABLED'});
  await assert.rejects(start({ref:{...presRef,button:'invented'}}),{code:'BLOCK_DISABLED'});
  for(const ref of [{...lessonRef,button:'abc'},{...presRef,button:'first'},
      {kind:'quiz',file:'bio',step:'q1'},{kind:'quiz',file:'deck',step:'card1'}]){
    await start({ref});
    const {quota}=await send(alice,'quota',{ref});
    assert.equal(quota.find(row=>row.scope==='button')?.remaining,0,JSON.stringify(ref));
    await assert.rejects(start({ref:{...ref,repo:'course',contactDaily:999,material:'fake',...(ref.kind==='quiz'?{occurrence:20}:{})}}),{code:'LIMIT_REACHED'});
  }
  const updated=lesson.replace('# Serce','# Budowa serca').replace('daily_limit: 1','daily_limit: 2');
  assets['lesson/bio.md']=updated;
  const newRef=model.slide('lesson','course','bio.md',parser.parseLesson(updated,'bio.md').slides,0);
  assert.notEqual(newRef.step,lessonRef.step);
  const updatedQuota=await send(alice,'quota',{ref:{...newRef,button:'abc'}});
  assert.equal(updatedQuota.quota.find(row=>row.scope==='button').remaining,1);
  await start({ref:{...newRef,button:'xyz'}});
  await start({ref:{...presRef,button:'second'}});
  await assert.rejects(start({ref:{...newRef,button:'xyz'}}),{code:'LIMIT_REACHED'});
  await assert.rejects(start(),{code:'LIMIT_REACHED'});
});

async function mailbox(t,store,person,{settings=false,actions=[]}={}) {
  const {JSDOM}=require('jsdom');
  const read=file=>require('node:fs').readFileSync('public/'+file,'utf8');
  const path=settings?'members/module/studio/messages/':'members/module/contact/';
  const dom=new JSDOM(read(path+'index.html'),{url:'https://course.example/'+path+(!settings && person.roles.includes('admin')?'?staff=1':''),runScripts:'outside-only'});
  const w=dom.window;
  t.after(()=>w.close());
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.ChemAuth={ready:Promise.resolve({authenticated:true,session:{ok:true}}),getUser:()=>person.user,getAccessToken:async()=>'fixture'};
  w.fetch=async (url,options)=>{
    assert.equal(url,'/.netlify/functions/messages');
    const body=JSON.parse(options.body);
    assert.equal(body.owner,person.userId);
    actions.push(body.action);
    try {
      const result=await handle(store,person,body);
      return {ok:true,json:async()=>result};
    } catch (e) {
      return {ok:false,status:e.status,json:async()=>({error:e.code,quota:e.quota})};
    }
  };
  w.eval(read('assets/js/messages-client.js'));
  w.eval(read('members/module/contact/limits.js'));
  if(settings)w.eval(read('members/module/studio/navigation.js'));
  w.eval(read(path+'script.js'));
  await tick();
  return selector=>w.document.querySelector(selector);
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('staff limits dialog saves and detects concurrent changes, student keeps draft through a quota race',async t=>{
  const {store,start,send}=setup();
  const staff=await mailbox(t,store,anna);
  const student=await mailbox(t,store,alice);
  assert.equal(student('#limits').hidden,true);
  assert.equal(staff('#limits').hidden,false);
  staff('#limits').click();await tick();
  const form=staff('#limits-form');
  assert.ok(staff('#settings').open);
  const changeDaily=value=>{
    form.elements.daily.value=value;
    form.elements.daily.dispatchEvent(new form.ownerDocument.defaultView.Event('input',{bubbles:true}));
  };
  changeDaily('1');
  form.requestSubmit();await tick();
  assert.equal(staff('#settings').open,false);
  assert.equal((await send(anna,'settings')).limits.daily,1);
  staff('#limits').click();await tick();
  assert.equal(form.elements.daily.value,'1');
  student('#new').click();await tick();
  const message=student('dialog[open] [name=text]');
  assert.match(student('.mail-quota').textContent,/1 z 1/);
  message.value='Jeszcze jedno pytanie';
  const {thread}=await start();
  message.form.requestSubmit();await tick();
  assert.match(student('.mail-quota').textContent,/0 z 1/);
  assert.ok(message.form.querySelector('[type=submit]').disabled);
  assert.equal(message.value,'Jeszcze jedno pytanie');
  await send(ola,'configure',{limits:{daily:2,weekly:3,monthly:0},revision:1});
  changeDaily('3');
  form.requestSubmit();await tick();
  assert.match(form.querySelector('small').textContent,/Inny administrator/);
  staff('#reload-settings').click();await tick();
  assert.equal(form.elements.weekly.value,'3');
  student('.mail-quota button').click();await tick();
  assert.equal(message.form.querySelector('[type=submit]').disabled,false);
  message.form.requestSubmit();await tick();
  assert.match(student('#history').textContent,/Jeszcze jedno pytanie/);
  assert.equal((await send(alice,'list')).total,2);
  assert.notEqual(student('#rows [aria-current=true]').dataset.id,thread.id);
  student('#new').click();await tick();
  assert.ok(student('dialog[open] [type=submit]').disabled);
  student('dialog[open] header button').click();
  assert.equal(student('dialog[open]'),null);
});

test('Studio message settings load no conversations and share configuration with the inbox',async t=>{
  const {store,send}=setup(),actions=[];
  const page=await mailbox(t,store,anna,{settings:true,actions});
  const form=page('form'),w=form.ownerDocument.defaultView;
  assert.equal(form.hidden,false);
  assert.deepEqual(actions,['settings']);
  assert.equal(page('.studio-shell-nav [aria-current=page]').dataset.studioSection,'message-settings');
  assert.equal(page('.studio-shell-mobile option:checked').dataset.section,'message-settings');
  assert.equal(new URL(page('[data-studio-section=notebook]').href).pathname,'/members/module/studio/notebook/');
  assert.equal(page('.heading a').href,page('[data-studio-section=messages]').href);
  assert.equal(page('#save').disabled,true);
  form.elements.daily.value='3';
  form.elements.weekly.value='6';
  form.elements.weekly.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(page('#save').disabled,false);
  assert.equal(w.dispatchEvent(new w.Event('beforeunload',{cancelable:true})),false);
  form.requestSubmit();await tick();
  assert.match(page('#status').textContent,/Zapisano/);
  assert.deepEqual(actions,['settings','configure']);
  assert.equal(w.dispatchEvent(new w.Event('beforeunload',{cancelable:true})),true);
  assert.deepEqual((await send(anna,'settings')).limits,{daily:3,weekly:6,monthly:0});
  const staff=await mailbox(t,store,ola);
  staff('#limits').click();await tick();
  assert.equal(staff('[name=weekly]').value,'6');
  w.dispatchEvent(new w.CustomEvent('chem-auth-user-changed',{detail:{authenticated:false}}));
  assert.equal(form.hidden,true);
  const student=await mailbox(t,store,alice,{settings:true,actions});
  assert.equal(student('form').hidden,true);
  assert.deepEqual(actions,['settings','configure']);
});
