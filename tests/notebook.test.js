'use strict';
const book=require('../netlify/notebook');
const M=require('../public/assets/js/notebook-model');
const repository=require('../netlify/content-repository');
const exams=require('../netlify/exam-storage');
const storage=require('../netlify/progress-storage');
const parser=require('../public/members/module/lesson/lesson-parser');
const pres=require('../public/members/module/studio/presentation-model');
const image={ref:'',alt:''};
const metadata={title:'Biologia komórki',tags:['biologia'],description:'',cover:image,status:'published'};
const base={questionId:'q1',type:'single',prompt:'Które organellum wytwarza ATP?',points:2,required:true,explanation:'Oddychanie komórkowe',image,acceptedAnswers:[],options:[{optionId:'a1',text:'Mitochondrium',correct:true},{optionId:'a2',text:'Lizosom',correct:false}],aiHelpEnabled:true,aiContext:'Wskazówka autora'};
function fixtures(){
  const data=new Map(),assets=new Map();
  const db={
    async getWithMetadata(k){return data.get(k);},
    async list({prefix}){return {blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};},
    async set(k,value,opt){
      if(opt.onlyIfNew?data.has(k):data.get(k)?.etag!==opt.onlyIfMatch)return {modified:false};
      data.set(k,{data:value,etag:crypto.randomUUID()});return {modified:true};
    }
  };
  const put=(key,value)=>data.set(key,{data:JSON.stringify(value),etag:crypto.randomUUID()});
  const auth={userId:'alice',roles:['active']};
  const call=async(body,user=auth)=>book.handle(await book.context(db,user),body);
  let at=Date.now()-1e4;
  const op=(action,fields)=>({action,uid:crypto.randomUUID(),at:at++,...fields});
  const events=(...ops)=>call({action:'events',ops});
  const save=(action,fields)=>call({action:'save',op:op(action,fields)});
  const ref=(kind,file,step,part='')=>M.reference({kind,file,step,part,repo:'course'});
  const lesson='# Budowa komórki\n\nBłona komórkowa oddziela wnętrze komórki od otoczenia.';
  const presentation=pres.createPresentation({presentationId:'pres',metadata:{...metadata,title:'Energia komórki'},settings:{aiHelpEnabled:true},slides:[{slideId:'slajd',title:'Oddychanie',notes:'Tajne notatki',elements:[{type:'text',content:'Wytwarzanie ATP',x:10,y:15,width:70,height:40}]}]});
  const quiz={version:1,mode:'quiz',quizId:'bio',metadata,settings:{passingScore:60,shuffleQuestions:false,showFeedback:true,allowRetry:true},questions:[structuredClone(base),
    {...base,type:'text',prompt:'Jaki pierwiastek ma symbol O?',explanation:'Symbol pochodzi od nazwy oxygenium.',questionId:'q2',options:[],acceptedAnswers:['tlen']},
    {...base,questionId:'card1',type:'flashcard',prompt:'',points:0,required:false,options:[],front:{text:'ATP',images:[]},back:{text:'Adenozynotrifosforan',images:[]}}]};
  assets.set('quiz/bio',quiz);
  assets.set('presentation/pres',presentation);
  assets.set('lesson/test.md',lesson);
  const a=ref('lesson','test.md',parser.parseLesson(lesson,'test.md').slides[0].id),b=ref('presentation','pres','slajd'),
    q=ref('quiz','bio','q1'),text=ref('quiz','bio','q2'),card=ref('quiz','bio','card1');
  const refs=[a,b,q,text,card];
  repository.publicConfigurations=()=>[{id:'course',default:true}];
  repository.readAsset=async(kind,file)=>{
    const asset=assets.get(kind+'/'+file);
    if(!asset)throw Object.assign(Error('Missing'),{status:404});
    return {content:typeof asset==='string'?asset:JSON.stringify(asset),sha:'v1',repositoryId:'course'};
  };
  repository.listAssets=async kind=>[...assets.keys()].filter(k=>k.startsWith(kind+'/')).map(k=>({filename:k.split('/')[1],sha:'v1'}));
  storage.setStoreFactory(()=>db);exams.setStoreFactory(()=>db);
  return {db,data,put,call,op,events,save,ref,refs,assets,quiz,lesson,presentation,q,card,text,a,b,auth};
}
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const handler=require('../netlify/functions/notebook').handler;
const training=require('../netlify/notebook-training');
const router=require('../netlify/ai-router');
const asAdmin={userId:'admin',roles:['admin']};
const configure=async(call,config)=>{
  const {revision}=await call({action:'config'},asAdmin);
  return call({action:'configure',config:{enabled:true,...config},revision},asAdmin);
};
test('Studio enables and disables the notebook independently of the tile and preserves student records',async()=>{
  const {call,op,events,q}=fixtures();
  await events(op('add',{ref:q}));
  await assert.rejects(call({action:'configure',config:{enabled:false},revision:''}),{status:403});
  await configure(call,{dashboard:false});
  assert.equal((await call({action:'config'})).config.dashboard,false);
  assert.equal((await call({action:'items'})).rows.length,1);
  await assert.rejects(call({action:'configure',config:{enabled:false},revision:''},asAdmin),{status:409});
  await configure(call,{enabled:false});
  for(const action of ['init','items','marks','ask','generate','events','save','history','sessionRead','grade'])
    await assert.rejects(call({action}),{code:'DISABLED'});
  assert.equal((await call({action:'config'},asAdmin)).admin,true);
  await configure(call,{roles:['group1']});
  assert.equal((await call({action:'config'})).enabled,false);
  await configure(call,{});
  assert.equal((await call({action:'items'})).rows.length,1);
});
test('canonical token owner, role and same origin are checked by the Notebook function',async t=>{
  const {op,q}=fixtures();
  const user={id:'alice',app_metadata:{roles:['active']}};
  const context={clientContext:{identity:{url:'https://course.example/.netlify/identity'},user:{...user,app_metadata:{roles:['admin']}}}};
  t.mock.method(global,'fetch',async()=>new Response(JSON.stringify(user),{status:200}));
  const send=(payload,origin='https://course.example')=>handler({httpMethod:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json',host:'course.example','x-forwarded-proto':'https',origin},body:JSON.stringify({owner:'alice',...payload})},context);
  assert.equal((await send({action:'config'})).statusCode,200);
  assert.equal((await send({action:'events',ops:[op('add',{ref:q})]})).statusCode,200);
  assert.equal((await send({action:'items',owner:'bob'})).statusCode,403);
  assert.equal((await send({action:'configure',config:{enabled:false}})).statusCode,403);
  assert.equal((await send({action:'config'},'https://other.invalid')).statusCode,403);
});
test('old slides import once, retain stable duplicate ordinals and respect deletions',async()=>{
  const {call,events,op,a}=fixtures();
  const dom=new JSDOM('',{url:'https://example.test/'}),s=dom.window.localStorage;
  for(const user of ['alice','bob'])s.setItem('chem.bookmarks.v1:'+JSON.stringify([user,'lesson','course','test.md']),JSON.stringify([JSON.stringify([a.step,0])]));
  assert.deepEqual(M.legacy(s,'alice'),[a]);
  const slides=[{id:'one'},{id:'one'}],r=M.slide('lesson','course','test.md',slides,1);
  assert.equal(M.indexOf([{id:'two'},...slides],r),2);
  await events(op('import',{ref:a}),op('import',{ref:a}));
  assert.equal((await call({action:'items'})).rows.length,1);
  await events(op('remove',{ref:a}),op('import',{ref:a}));
  assert.equal((await call({action:'items'})).rows.length,0);
  assert.equal(s.length,2);dom.window.close();
});
test('five mistakes produce one entry, deduplicate retries, ignore stale notes and never update official progress',async()=>{
  const {call,events,save,op,q,data}=fixtures();
  const miss=()=>op('rate',{ref:q,answer:['a2'],correct:false,trigger:'quiz',grade:1});
  await events(miss());
  assert.equal((await call({action:'items'})).rows.length,0);
  await save('preferences',{auto:{quiz:true}});
  const batch=Array.from({length:5},miss);
  await Promise.all([events(...batch),events(...batch)]);
  const old=op('note',{ref:q,note:'stara'}),recent=op('note',{ref:q,note:'żółć'});
  await events(recent,old);
  const {summary,answer,timeline}=await call({action:'item',ref:q});
  assert.equal(summary.mode,'auto');assert.equal(summary.bad,5);assert.equal(summary.note,'żółć');
  assert.equal(timeline.length,5);assert.deepEqual(answer,['a2']);
  assert.ok(summary.due>summary.last);assert.equal(summary.firstError,batch[0].at);
  const other={userId:'bob',roles:['active']};
  assert.deepEqual((await call({action:'items'},other)).rows,[]);
  await assert.rejects(call({action:'item',ref:q},other),{status:404});
  assert.ok([...data.keys()].every(k=>k.startsWith('notebook/v1/')));
});
test('mixed sources are resolved on demand and a locked parent or missing file hides content but retains the note',async()=>{
  const {call,events,op,refs,q,b,put,assets}=fixtures();
  await events(...refs.map(ref=>op('add',{ref})),op('note',{ref:q,note:'moja notatka'}));
  const {rows}=await call({action:'items'});
  assert.equal(rows.length,5);assert.equal(rows.filter(r=>r.type==='card').length,1);
  assert.ok(!JSON.stringify(await call({action:'item',ref:b})).includes('Tajne notatki'));
  put(storage.CATALOG_KEY,{nodes:[{id:'course1',type:'course',title:'Biologia'},{id:'unit',type:'quiz',parentId:'course1',settings:{repositoryId:'course',quizId:'bio'}}]});
  put(storage.userKey('alice'),{preferences:{lockedStepIds:['course1']}});
  await assert.rejects(call({action:'item',ref:q}),{code:'LOCKED'});
  const row=(await call({action:'items'})).rows.find(r=>r.id===M.key(q));
  assert.equal(row.note,'moja notatka');assert.equal(row.text,undefined);
  assets.delete('presentation/pres');
  assert.equal((await call({action:'items'})).rows.find(r=>r.id===M.key(b)).unavailable,true);
  await assert.rejects(call({action:'item',ref:b}),{status:404});
});
test('sets and private sessions are isolated, resumable and completed work resists stale writes',async()=>{
  const {call,save,events,op,q,card}=fixtures();
  await events(op('add',{ref:q}),op('add',{ref:card}));
  const id=crypto.randomUUID(),ids=[M.key(q),M.key(card)];
  await save('set',{id,ids:[...ids,...ids],name:'Moje pytania'});
  assert.deepEqual((await call({action:'sets'})).values[0].ids,ids);
  const session={ids,start:Date.now(),options:{mode:'mixed'},name:'Test',index:1,answers:{[ids[0]]:['a1']},results:{[ids[0]]:{max:2,points:2,correct:true}}};
  await save('session',{id,session});
  assert.equal((await call({action:'sessionRead',id})).session.index,1);
  await save('session',{id,session:{...session,done:true,end:Date.now()}});
  assert.equal((await save('session',{id,session})).saved,false);
  assert.equal((await call({action:'history'})).values[0].earned,2);
  assert.equal((await call({action:'sessionRead',id},{userId:'bob',roles:['active']})).session,undefined);
  await save('set',{id,removed:true});
  assert.equal((await call({action:'items'})).rows.length,2);
});
test('exam uses the student snapshot and current result settings, never accepting active or hidden attempts',async()=>{
  const {call,events,op,ref,put,assets}=fixtures();
  const exam=require('../netlify/exam-common');
  const def=exam.normalizeDefinition({examId:'test',status:'published',metadata:{name:'Sprawdzian'},questions:[{type:'single_choice',questionId:'q',prompt:'Pytanie',points:2,options:[{answerId:'x',text:'X'},{answerId:'y',text:'Y'}],correctAnswerIds:['x']}],
    resultVisibility:{studentResultVisible:true,feedbackMode:'after_submit',ownAnswers:true,correctAnswers:true}},'test');
  assets.set('exam/test',def);
  const attemptId=crypto.randomUUID(),r=ref('exam','test','q',attemptId),key=exams.attemptKey('course','test','alice',attemptId);
  const attempt={attemptId,userId:'alice',definitionSnapshot:def,questions:def.questions,result:{questionResults:[]},status:'active'};
  put(key,attempt);await assert.rejects(events(op('add',{ref:r})),{status:404});
  put(key,{...attempt,status:'submitted'});await events(op('add',{ref:r}));
  assert.equal((await call({action:'item',ref:r})).data.question.correctAnswerIds,undefined);
  assert.equal((await call({action:'grade',ref:r,answer:'x'})).correct,true);
  def.resultVisibility.studentResultVisible=false;
  await assert.rejects(call({action:'grade',ref:r,answer:'x'}),{status:404});
});
test('AI uses server content, explicit notes and verified private generated questions only',async t=>{
  const {call,events,op,q,assets}=fixtures();
  await events(op('add',{ref:q}),op('note',{ref:q,note:'Notatka prywatna'}));
  const sent=[];
  t.mock.method(router,'sendRequest',async input=>{
    sent.push(input);
    return {text:JSON.stringify({questions:[{prompt:'Wzór wody?',answer:'H2O'}]})};
  });
  await call({action:'ask',ref:q,message:'Pomóż',answer:'moja odpowiedź'});
  const payload=sent[0].messages[0].content;
  assert.ok(payload.includes('moja odpowiedź')&&payload.includes('Wskazówka autora')&&payload.includes('Lizosom'));
  assert.ok(!payload.includes('Notatka prywatna'));
  await call({action:'ask',ref:q,message:'Pomóż',notes:true});
  assert.match(sent[1].messages[0].content,/Notatka prywatna/);
  const input={action:'generate',type:'text',ratio:0,count:1,refs:[q]};
  await assert.rejects(call(input),{code:'AI_DISABLED'});
  await configure(call,{generation:true});
  const result=await call(input);assert.equal(result.rows[0].title,'Wzór wody?');
  assert.equal(result.set.ids.length,1);
  assert.throws(()=>training.generatedDefinition('{"questions":[{"prompt":"X"}]}','quiz','Quiz',1,'single',0));
  assets.delete('quiz/bio');
  await assert.rejects(call({action:'item',ref:result.rows[0].ref}),{status:404});
});
test('client initializes, recovers pending changes and does not send them from another account',async()=>{
  const dom=new JSDOM('<div></div>',{runScripts:'outside-only',url:'https://course.test/'});
  const w=dom.window;let id='alice',online=false;
  w.ChemAuth={ready:Promise.resolve(),getUser:()=>({id}),getAccessToken:async()=>'token'};
  const posts=[];
  w.fetch=async(_,options)=>{
    if(!online)throw Error('offline');
    posts.push(JSON.parse(options.body));
    return new Response(JSON.stringify({changed:[]}),{status:200});
  };
  for(const name of ['model','client'])w.eval(fs.readFileSync('public/assets/js/notebook-'+name+'.js','utf8'));
  const api=w.ChemNotebook;await api.ready;
  api.push({action:'mark',ref:{kind:'quiz',file:'bio',step:'a'}});
  assert.equal(await api.flush(),false);assert.equal(w.localStorage.length,1);
  id='bob';online=true;await api.flush();assert.equal(posts.length,0);
  id='alice';await api.flush();assert.equal(posts[0].owner,'alice');assert.equal(w.localStorage.length,0);
  dom.window.close();
});
test('10k entries support accent-insensitive search, combined filters and selecting all results',t=>{
  const rows=Array.from({length:10000},(_,i)=>{
    const r={ref:{file:'test',kind:'quiz'},id:String(i),tags:['błona'],bad:i%5,good:0,note:i%2?'żółć':'tlen',type:'question',title:'Pytanie '+i,created:i};
    r.search=M.search(r);return r;
  });
  const start=performance.now();
  const results=M.filter(rows,{query:'zolc',type:'question',bad:3,sort:'errors'});
  t.diagnostic('10 000 · wyszukiwanie i sortowanie '+(performance.now()-start).toFixed(2)+' ms');
  assert.equal(results.length,2000);assert.equal(new Set(results.map(r=>r.id)).size,2000);
});

test('deferred partial grade has the full answer and a stable attempt receipt',async()=>{
  const {quiz,q,put,save,call,events,op}=fixtures();
  Object.assign(quiz.questions[0],{type:'open',options:[],multiline:true,answerKey:'Klucz nauczyciela',aiInstruction:'Rubryka',gradingMode:'manual'});
  await save('preferences',{auto:{partial:true}});
  const attemptId=crypto.randomUUID(),answer='ą'.repeat(7990)+' Ostatnie.';
  put(exams.attemptKey('course','quiz:bio','alice',attemptId),{userId:'alice',attemptId,status:'submitted',answers:{q1:answer}});
  const partial=()=>op('rate',{ref:q,attemptId,uid:'quiz-'+attemptId+'-0',grade:1,correct:false,trigger:'partial'});
  await events(partial());
  await events(partial());
  const item=await call({action:'item',ref:q});
  assert.equal(item.answer,answer);
  assert.equal(item.summary.bad,1);
  assert.equal(item.data.question.answerKey,undefined);
  assert.equal(item.data.question.aiInstruction,undefined);
  assert.equal(item.summary.gradable,false);
});
test('unknowns and hard flashcards have independent opt-in settings and return only progress',async()=>{
  const {q,card,save,events,op,call}=fixtures();
  const hard=()=>op('rate',{ref:card,correct:true,trigger:'hard',grade:2});
  const unknown=()=>op('rate',{ref:q,correct:false,trigger:'unknown',grade:1});
  await save('preferences',{auto:{unknown:true}});
  await events(unknown(),hard());
  assert.equal((await call({action:'items'})).rows.length,1);
  await save('preferences',{auto:{hard:true}});
  const {changed}=await events(hard());
  assert.equal(changed[0].progress.hard,true);
  assert.equal(changed[0].progress.good,1);
  assert.equal((await call({action:'items'})).rows.length,2);
  assert.ok(!JSON.stringify(changed).includes('Adenozynotrifosforan'));
});
test('question deadlines persist, and two devices cannot replace an already completed score',async()=>{
  const {q,save,call}=fixtures(),k=M.key(q),id=crypto.randomUUID();
  const questionAt={id:k,until:Date.now()+10000};
  const session={id,ids:[k],index:0,start:Date.now(),options:{mode:'exam',per:10},questionAt,name:'Próbny'};
  await save('session',{id,session});
  assert.deepEqual((await call({action:'sessionRead',id})).session.questionAt,questionAt);
  const completed=points=>({...session,done:true,end:Date.now(),results:{[k]:{correct:points>0,points,max:2}}});
  await save('session',{id,session:completed(2)});
  assert.equal((await save('session',{id,session:completed(0)})).saved,false);
  const {values}=await call({action:'history'});
  assert.equal(values.length,1);assert.equal(values[0].earned,2);assert.equal(values[0].questionAt,undefined);
  assert.equal((await call({action:'sessionRead',id})).session.results[k].points,2);
});
test('lesson images use the owner, and AI assessment requires consent and gets the complete answer',async t=>{
  const {quiz,q,assets,ref,events,op,call}=fixtures();
  const md='# Komórka\n\n:::image\nref: photos/dna.png\nowner: inna.md\nalt: Lizosom\n:::\n';
  assets.set('lesson/obraz.md',md);
  const slide=ref('lesson','obraz.md',parser.parseLesson(md,'obraz.md').slides[0].id);
  Object.assign(quiz.questions[0],{type:'open',options:[],multiline:true,answerKey:'Klucz',aiInstruction:'Rubryka',gradingMode:'ai'});
  await events(op('add',{ref:slide}),op('add',{ref:q}));
  const image=(await call({action:'item',ref:slide})).summary.image;
  assert.equal(image.owner,'inna.md');assert.equal(image.alt,'Lizosom');
  const grade=require('../netlify/open-answer-grader');
  const answer='Z'.repeat(7999)+'ą';
  let sent=0;
  t.mock.method(grade,'evaluateAiQuestions',async (qs,answers)=>{
    sent++;
    assert.equal(qs[0].answerKey,'Klucz');assert.equal(answers.q1,answer);
    return {grades:{q1:{points:1,feedback:'Połowa'}}};
  });
  const request={action:'grade',ref:q,answer};
  await assert.rejects(call(request),{code:'AI_DISABLED'});
  assert.equal(sent,0);
  assert.equal((await call({...request,useAi:true})).points,1);
  await configure(call,{assistant:false});
  await assert.rejects(call({...request,useAi:true}),{code:'AI_DISABLED'});
  assert.equal(sent,1);
});
test('a large single material splits summaries into pages within the same bucket without losing any row',async()=>{
  const {db,auth,put,q,call}=fixtures();
  const prefix=(await book.context(db,auth)).prefix+'items/',items={};
  for(let i=0;i<330;i++){
    const ref={...q,step:'q'+i};
    items[M.key(ref)]={ref,meta:{title:'Pytanie',revision:'v1'},note:'ą'.repeat(8000)};
  }
  put(prefix+book.bucket(M.key(q)),{items});
  const first=await call({action:'items'});
  assert.ok(first.after);assert.ok(first.rows.length<330);
  const last=await call({action:'items',offset:first.next,after:first.after});
  assert.equal(last.next,null);
  assert.equal(new Set([...first.rows,...last.rows].map(r=>r.id)).size,330);
});

test('lesson progress reset, removed courses and reordered slides cannot expose stale previews',async()=>{
  const {assets,ref,put,call,events,op,presentation,auth}=fixtures();
  const md='# Start\n\n---\n\n# Drugi krok\n\nTekst po odblokowaniu';
  assets.set('lesson/lekcja.md',md);
  const step=parser.parseLesson(md,'lekcja.md').slides[1].id;
  const r=ref('lesson','lekcja.md',step);
  put(storage.CATALOG_KEY,{nodes:[{id:'course1',type:'course',title:'Kurs'},{id:'chapter',type:'lesson',parentId:'course1',settings:{repositoryId:'course',contentFile:'lekcja.md'}}]});
  await assert.rejects(events(op('add',{ref:r})),{code:'LOCKED'});
  put(storage.userKey(auth.userId),{records:{chapter:{materialType:'lesson',details:{currentStepId:step}}}});
  await events(op('add',{ref:r}),op('note',{ref:r,note:'Prywatna'}));
  assert.equal((await call({action:'items'})).rows[0].number,2);
  put(storage.userKey(auth.userId),{});
  const hidden=(await call({action:'items'})).rows[0];
  assert.equal(hidden.text,undefined);assert.equal(hidden.note,'Prywatna');
  await assert.rejects(call({action:'item',ref:r}),{code:'LOCKED'});
  put(storage.CATALOG_KEY,{nodes:[]});
  put(storage.userKey(auth.userId),{preferences:{skipMode:'ALLOW'}});
  await assert.rejects(call({action:'item',ref:r}),{code:'LOCKED'});
  const b=ref('presentation','pres','slajd');
  await events(op('add',{ref:b}));
  presentation.slides.unshift(pres.createSlide({slideId:'new',title:'Nowy początek'}));
  const result=await call({action:'item',ref:b});
  assert.equal(result.summary.number,2);
  assert.equal(result.summary.title,'Oddychanie');
});
test('a saved presentation behind a mandatory exercise needs a recorded visit',async()=>{
  const {put,auth,ref,op,call,events,presentation}=fixtures();
  const first=pres.createSlide({slideId:'gate',elements:[{type:'quiz',elementId:'ask',blockNextUntilCorrect:true,question:'Zaznacz',options:[{id:'a',text:'a',correct:true},{id:'b',text:'b',correct:false}]}]});
  presentation.slides.unshift(first);
  const target=ref('presentation','pres','slajd');
  put(storage.CATALOG_KEY,{nodes:[{id:'intro',type:'presentation',settings:{repositoryId:'course',contentFile:'pres'}}]});
  await assert.rejects(events(op('add',{ref:target})),{code:'LOCKED'});
  put(storage.userKey(auth.userId),{records:{intro:{materialType:'presentation',details:{visitedSlides:['slajd']}}}});
  await events(op('add',{ref:target}));
  assert.equal((await call({action:'item',ref:target})).summary.number,2);
  put(storage.userKey(auth.userId),{});
  assert.equal((await call({action:'items'})).rows[0].unavailable,true);
});

test('Studio notebook shortcut opens the administrator controls and can save when the student module is disabled',async t=>{
  const {call}=fixtures();
  await configure(call,{enabled:false});
  const read=file=>fs.readFileSync('public/members/module/studio/'+file,'utf8');
  const dom=new JSDOM(read('notebook/index.html'),{runScripts:'outside-only',url:'https://course.test/members/module/studio/notebook/'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  w.ChemAuth={ready:Promise.resolve({authenticated:true,session:{ok:true}})};
  w.NotebookModel=M;
  w.ChemNotebook={post:body=>call(body,asAdmin),announceConfig(){}};
  w.eval(read('navigation.js'));
  await w.eval(read('notebook/script.js'));
  assert.equal(d.querySelector('form').hidden,false);
  assert.equal(d.querySelector('#enabled').checked,false);
  assert.equal(d.querySelector('#open').hidden,true);
  assert.equal(d.querySelector('.studio-shell-nav [aria-current=page]').dataset.studioSection,'notebook');
  assert.equal(d.querySelector('.studio-shell-mobile option:checked').dataset.section,'notebook');
  assert.equal(new URL(d.querySelector('[data-studio-section=message-settings]').href).pathname,'/members/module/studio/messages/');
  d.querySelector('#enabled').click();
  assert.equal(d.querySelector('#save').disabled,false);
  await d.querySelector('form').onsubmit({preventDefault(){}});
  assert.equal((await call({action:'config'},asAdmin)).config.enabled,true);
  assert.equal(d.querySelector('#open').hidden,false);
  assert.equal(d.querySelector('#save').disabled,true);
});

test('scored interactions from live sources retain the mistake after correction and grade released exam snapshots only', async()=>{
  const {call,events,save,op,ref,put,assets}=fixtures();
  const exam=require('../netlify/exam-common');
  const lesson=require('../public/members/module/studio/lesson-model');
  const quiz=require('../public/members/module/studio/quiz-model');
  const scored=require('../public/assets/js/scored-questions');
  require('../public/members/module/studio/source-guides');
  const tasks=globalThis.ChemSourceGuides.tasks;
  const samples={
    true_false:['0','1'], multiple_choice:[['0','2'],['1','0']], ordering:[['2','1','0'],['0','1','2']],
    matching:[['1','0'],['0','1']], fill_blanks:[['lód'],['skraplanie']],slider:['-9','0'], hotspot:['0,0','50,36']
  };
  await save('preferences',{auto:{lesson:true,presentation:true,quiz:true,hard:true,exam:true}});
  const sources=[];
  const doc=lesson.createLesson({filename:'test.md',title:'Woda',navigation:'free',slides:tasks('lesson').map(q=>({
    task:{type:q.type,question:q.prompt,interaction:q.interaction,points:q.points}
  }))});
  const md=lesson.serializeLesson(doc);
  assets.set('lesson/test.md',md);
  for(const s of parser.parseLesson(md,'test.md').slides) sources.push([ref('lesson','test.md',s.id),s.task.type,'lesson']);
  const slides=tasks('presentation').map(({type,prompt,points,interaction},i)=>({
    slideId:'slide-'+i,elements:[{elementId:'item-'+i,type:'quiz',quizType:type,question:prompt,points,interaction}]
  }));
  assets.set('presentation/pres',pres.createPresentation({presentationId:'pres',metadata,slides}));
  for(const s of slides) sources.push([ref('presentation','pres',s.slideId,s.elements[0].elementId),s.elements[0].quizType,'presentation']);
  for(const mode of ['quiz','deck']){
    const questions=tasks('quiz').map(q=>({...q,questionId:'q-'+q.type}));
    assets.set('quiz/'+mode,quiz.createQuiz({mode,quizId:mode,metadata:{...metadata,courseId:'test'},questions}));
    for(const q of questions)sources.push([ref('quiz',mode,q.questionId),q.type,mode==='deck'?'hard':'quiz']);
  }
  const questions=tasks('exam').map(q=>({...q,questionId:'q-'+q.type}));
  const def=exam.normalizeDefinition({examId:'test',status:'published',metadata:{name:'Sprawdzian'},questions,
    resultVisibility:{studentResultVisible:true,feedbackMode:'after_submit',ownAnswers:true,correctAnswers:true}},'test');
  const attemptId=crypto.randomUUID();
  assets.set('exam/test',def);
  put(exams.attemptKey('course','test','alice',attemptId),{attemptId,userId:'alice',definitionSnapshot:def,questions:def.questions,result:{questionResults:[]},status:'submitted'});
  for(const q of questions)sources.push([ref('exam','test',q.questionId,attemptId),q.type,'exam']);
  for(const [r,type,trigger] of sources){
    const [wrong,right]=samples[type];
    await events(op('rate',{ref:r,grade:1,correct:false,answer:wrong,trigger}));
    const item=await call({action:'item',ref:r});
    assert.equal(item.summary.gradable,true);
    assert.equal(item.summary.points,2);
    assert.equal(item.summary.bad,1);
    assert.ok(scored.display(item.data,wrong));
    if(r.kind==='exam'){
      assert.equal(item.data.question.interaction.target,undefined);
      assert.equal(item.data.question.interaction.x,undefined);
      assert.equal((await call({action:'grade',ref:r,answer:right})).points,2);
      assert.equal((await call({action:'grade',ref:r,answer:wrong})).points,0);
    }
    await events(op('rate',{ref:r,grade:3,correct:true,answer:right,practice:true}));
    const updated=await call({action:'item',ref:r});
    assert.deepEqual(updated.lastWrong,wrong);
    assert.deepEqual(updated.answer,right);
    assert.equal(updated.summary.lastWrong,undefined);
  }
});
