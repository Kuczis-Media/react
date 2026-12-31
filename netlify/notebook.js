'use strict';
const storage = require('./progress-storage');
const repository = require('./content-repository');
const model = require('../public/assets/js/notebook-model');
const scheduler = require('../public/assets/js/study-scheduler');
const {source,accessContext,fail,clean} = require('./notebook-source');
const {validatePromptConfig}=require('./chat-prompts');
const configKey='config/notebook-v1';
const read=async(ctx,k)=> (await storage.readEntry(ctx.store,ctx.prefix+k))?.value;
const integer=(n,min,max,base=min)=>Number.isInteger(n) && n>=min && n<=max ? n : base;
const validId = id=>typeof id==='string' && /^[a-z0-9-]{8,80}$/i.test(id);
function configuration(input) {
  const result={...model.defaults};
  for (const key of Object.keys(result)) if (typeof result[key]==='boolean' && typeof input[key]==='boolean') result[key]=input[key];
  for (const key of ['roles','courses']) {
    const ids=input[key]||[];
    if (!Array.isArray(ids) || ids.length>200 || ids.some(id=>!model.idPattern.test(id))) fail('INVALID_GROUP',400);
    result[key]=[...new Set(ids)];
  }
  result.daily=integer(input.daily,1,500,25);
  result.maxGenerated=integer(input.maxGenerated,1,20,10);
  const prompt=validatePromptConfig(input.prompt);
  if (!prompt.ok) fail('INVALID_PROMPT',400);
  result.prompt=prompt.value||null;
  return result;
}
function preferences(input,cfg) {
  const auto={};
  for (const key of Object.keys(model.auto)) auto[key]=cfg.automatic && input?.auto?.[key]===true;
  return {auto,daily:integer(input?.daily,1,500,cfg.daily),schedule:scheduler.normalizeSettings(input?.schedule)};
}
async function context(store,auth) {
  const saved=await storage.readEntry(store,configKey);
  const config={...model.defaults,...saved?.value};
  const admin=auth.roles.includes('admin');
  const enabled=config.enabled && (!config.roles.length || admin || auth.roles.some(role=>config.roles.includes(role)));
  const ctx={store,auth,config,admin,enabled,revision:saved?.etag||'',prefix:'notebook/v1/'+storage.encodeId(auth.userId)+'/',cache:new Map()};
  return ctx;
}
function bucket(id) {
  let n=0;
  for (const c of id.split('/').slice(0,3).join('/')) n=(Math.imul(n,31)+c.charCodeAt(0))>>>0;
  return (n%64).toString().padStart(2,'0');
}
function rowKey(id) { return 'items/'+bucket(id); }
const ids = value => {
  if (!Array.isArray(value) || value.length>10000 || value.some(id=>!model.fromKey(id))) fail('INVALID_ITEMS',400);
  return [...new Set(value)];
};
function stamp(op) {
  if (!validId(op.uid) || !Number.isSafeInteger(op.at) || op.at<1 || op.at>Date.now()+300000) fail('INVALID_EVENT',400);
  return String(op.at).padStart(15,'0')+op.uid;
}
function apply(prev,op,entry,prefs) {
  const version=stamp(op), old=prev||{}, ref=model.reference(op.ref);
  if (old.removed && (op.action==='import' || (op.action!=='add' && op.action!=='rate') || old.removed>=version)) return old;
  if (op.action==='remove') return !prev || version>=(old.updated||'') ? {removed:version,ref} : old;
  if (op.action==='import' && prev) return old;
  const row=old.removed||!prev?{ref,created:op.at,good:0,bad:0,mode:op.action==='rate'?'auto':'manual'}:{...old};
  if (entry && (!row.updated || version>=row.updated)) {
    row.ref=ref; row.meta=entry.summary;row.gate=entry.gate;
  }
  if (['add','import'].includes(op.action)) row.mode='manual';
  if (op.action==='note') {
    if (!prev || version<=String(old.noteAt||'')) return old;
    if (typeof op.note!=='string' || op.note.length>8000) fail('INVALID_NOTE',400);
    row.note=op.note;
    row.reason=model.reasons.includes(op.reason)?op.reason:'';
    row.noteAt=version;
  }
  if (op.action==='mark' && (!old.markAt || version>old.markAt)) {
    if (!prev) return old;
    row.mastered=op.state==='mastered';
    row.hard=op.state==='hard';
    row.markAt=version;
    row.due=row.mastered?null:op.at;
  }
  if (op.action==='rate') {
    if (![1,2,3,4].includes(op.grade) || JSON.stringify(op.answer??'').length>48000) fail('INVALID_RATING',400);
    const correct=typeof op.correct==='boolean'?op.correct:null;
    if (correct!==null) {
      if (correct) row.good++; else {row.bad++;row.firstError=Math.min(row.firstError||op.at,op.at);}
    }
    const grade=correct===false?1:op.grade;
    row.reviews=(row.reviews||0)+1;
    row.timeline=[{at:op.at,grade,correct},...(row.timeline||[])].sort((a,b)=>b.at-a.at).slice(0,40);
    if (correct===false && op.answer!=null && (!row.lastWrongAt || op.at>=row.lastWrongAt)) {
      row.lastWrong=op.answer;
      row.lastWrongAt=op.at;
    }
    if (!row.last || op.at>=row.last) {
      const review=scheduler.review(row.schedule,grade,op.at,null,correct,{schedule:prefs.schedule});
      row.schedule={ease:review.ease,interval:review.interval,repetitions:review.repetitions};
      row.last=op.at;
      if (op.answer!=null) row.answer=op.answer;
      if (correct!==null) row.lastCorrect=correct;
      row.lastGrade=grade;
      row.streak=grade>=3?(row.streak||0)+1:0;
      if (!old.markAt || old.markAt<version) {
        row.hard=grade<=2;
        row.mastered=grade===4 || row.streak>=3;
        row.due=Date.parse(review.dueAt);
        row.markAt=version;
      }
    }
  }
  row.updated=version>String(old.updated||'')?version:old.updated;
  return row;
}
async function mutate(ctx,ops,prefs) {
  if (!Array.isArray(ops)|| !ops.length || ops.length>50) fail('INVALID_EVENTS',400);
  const groups=new Map();
  for (const op of ops) {
    if (!op || !['add','remove','rate','mark','note','import'].includes(op.action)) fail('INVALID_EVENT',400);
    stamp(op);
    const r=model.reference(op.ref);
    if (!r) fail('INVALID_REFERENCE',400);
    const id=model.key(r), path=rowKey(id);
    if (!groups.has(path)) groups.set(path,[]);
    let entry;
    if (['import','add','rate'].includes(op.action)) {
      try { entry=await source(ctx,r); }
      catch (error) {
        if (op.action!=='import'||![403,404,422].includes(error.status)) throw error;
      }
    }
    if (r.kind==='quiz' && op.action==='rate' && !op.practice && op.answer==null &&
        entry?.extra?.question?.type==='open' && validId(op.attemptId)) {
      const quizStore=require('./quiz-storage');
      const key='quizAttempt/'+r.repo+'/'+r.file+'/'+op.attemptId;
      if(!ctx.cache.has(key))ctx.cache.set(key,quizStore.readAttempt(quizStore.getQuizStore(),r.repo,r.file,ctx.auth.userId,op.attemptId));
      const attempt=(await ctx.cache.get(key))?.value;
      if(attempt?.userId===ctx.auth.userId && attempt.status==='submitted' && !attempt.resetAt)
        op.answer=attempt.answers?.[r.step];
    }
    groups.get(path).push({op,id,entry});
  }
  const changed=[];
  for (const [path,events] of groups) {
    const {value}=await storage.updateJson(ctx.store,ctx.prefix+path,{version:1,items:{},receipts:[]},doc=>{
      const items={...doc.items}, receipts=new Set(doc.receipts);
      for (const {op,id,entry} of events) {
        if (receipts.has(op.uid)) continue;
        const before=items[id];
        if(before?.gate?.catalogued && entry && !entry.gate?.catalogued && !ctx.admin)fail('LOCKED',403);
        const automatic=op.action==='rate' && !op.practice;
        if (automatic && (!before || before.removed) && (!prefs.auto[op.trigger] || op.correct===true && op.trigger!=='hard' || !ctx.config.automatic)) continue;
        if (op.action==='rate' && op.practice && (!before || before.removed)) continue;
        const result=apply(before,op,entry,prefs);
        if (result!==before && result.ref) items[id]=result;
        receipts.add(op.uid);
      }
      if (receipts.size===doc.receipts.length) return {abort:true,value:doc};
      return {version:1,items,receipts:[...receipts].slice(-2048)};
    });
    for (const id of new Set(events.map(e=>e.id))) {
      const row=value.items[id];
      if(!row||row.removed){changed.push({id,present:false});continue;}
      const {good,bad,firstError,reviews,last,lastCorrect,lastGrade,streak,hard,mastered,due}=row;
      changed.push({id,present:true,progress:{good,bad,firstError,reviews,last,lastCorrect,lastGrade,streak,hard,mastered,due}});
    }
  }
  return {changed};
}
function rLabel(r) {
  return r.kind==='exam'?'Pytanie z wyniku egzaminu':r.kind==='generated'?'Pytanie z zestawu AI':'Materiał do sprawdzenia';
}
function summary(id,row,visible) {
  const {meta,gate,schedule,timeline,answer,lastWrong,lastWrongAt,noteAt,markAt,updated,...privateData}=row;
  return {...privateData,id,...(visible?meta:{title:rLabel(row.ref),number:row.meta?.number,type:row.meta?.type,gradable:row.meta?.gradable,requiresAi:row.meta?.requiresAi,source:'Otwórz, aby sprawdzić dostęp',unavailable:true})};
}
async function items(ctx,query) {
  const offset=integer(Number(query.offset),0,64,0);
  const prefix=ctx.prefix+'items/';
  const listing=await ctx.store.list({prefix});
  const paths=listing.blobs.map(b=>typeof b==='string'?b:b.key).filter(k=>k.startsWith(prefix)&&/^\d\d$/.test(k.slice(prefix.length))).sort();
  const result=[];
  // Use fixed shard numbers for the cursor. A concurrent insert cannot shift the next page.
  const pathsLeft=paths.filter(k=>Number(k.slice(prefix.length))>=offset);
  const group=pathsLeft.slice(0,6);
  if(!group.length)return {rows:[],next:null};
  const [{check},records]=await Promise.all([accessContext(ctx),Promise.all(group.map(k=>storage.readEntry(ctx.store,k))) ]);
  const availability=new Map();
  let bytes=0,lastId='';
  for (const record of records) for (const id of Object.keys(record?.value?.items||{}).sort()) {
    if (typeof query.after==='string' && Number(bucket(id))===offset && id<=query.after) continue;
    const row=record.value.items[id];
    if (row.removed) continue;
    const r=row.ref;
    let visible=Boolean(row.meta);
    try { check(r,row.meta?.courseId,row.gate); } catch {visible=false;}
    if (visible && r.kind!=='generated' && r.kind!=='exam') {
      const key=r.kind+'/'+r.repo;
      if (!availability.has(key)) availability.set(key,repository.listAssets(r.kind,{repositoryId:r.repo,verifyNested:false})
        .then(list=>new Map(list.map(a=>[a.filename,a.sha]))).catch(()=>new Map()));
      const current=(await availability.get(key)).get(r.file);
      visible=Boolean(current && current===row.meta.revision);
    }
    if (r.kind==='generated' || r.kind==='exam') {
      // Results and generated derivatives always depend on current source permissions.
      visible=false;
    }
    const item=summary(id,row,visible);
    // Keep room for the function envelope even with long notes and a skewed bucket.
    bytes+=Buffer.byteLength(JSON.stringify(item))+1;
    if(bytes>3600000&&result.length)return {rows:result,next:Number(bucket(id)),after:bucket(lastId)===bucket(id)?lastId:''};
    lastId=id;
    result.push(item);
  }
  return {rows:result,next:pathsLeft.length>group.length?Number(pathsLeft[group.length].slice(prefix.length)):null};
}
async function writeDoc(ctx,k,value,op) {
  const updated=stamp(op);
  if (Buffer.byteLength(JSON.stringify(value))>2500000) fail('DOCUMENT_TOO_LARGE',413);
  const result=await storage.updateJson(ctx.store,ctx.prefix+k,{},old=>{
    if (old.updated>=updated || old.removed && !value.removed) return {abort:true,value:old};
    if (old.done) return {abort:true,value:old};
    return {value:{...value,version:1,updated}};
  });
  return {saved:result.value.updated===updated,updated:result.value.updated};
}
async function documentAction(ctx,op) {
  if (op.action==='preferences') return writeDoc(ctx,'preferences',preferences(op,ctx.config),op);
  if (op.action==='plan') return writeDoc(ctx,'plan',{name:clean(op.name),date:/^\d{4}-\d\d-\d\d$/.test(op.date)?op.date:'',
    minutes:integer(op.minutes,1,720,30),count:integer(op.count,1,500,25),sets:(op.sets||[]).filter(validId).slice(0,200)},op);
  if (!validId(op.id)) fail('INVALID_ID',400);
  if (op.action==='set') {
    const value=op.removed?{removed:true}:{name:clean(op.name),description:clean(op.description,800),
      color:/^#[0-9a-f]{6}$/i.test(op.color)?op.color:'#147968',ids:ids(op.ids)};
    return writeDoc(ctx,'sets/'+op.id,{...value,id:op.id},op);
  }
  if (op.action!=='session'||!op.session) fail('INVALID_ACTION',400);
  const s=op.session;
  if (!Array.isArray(s.ids)||!s.ids.length||!['mixed','exam','knowledge','wrong'].includes(s.options?.mode))fail('INVALID_SESSION',400);
  if (!ctx.config.tests && s.options?.mode!=='mixed') fail('TESTS_DISABLED',403);
  const session={id:op.id,ids:ids(s.ids),index:integer(s.index,0,s.ids.length-1,0),name:clean(s.name),
    start:s.start,end:s.end||0,done:s.done===true,options:s.options,results:s.results||{},answers:s.answers||{},
    flags:s.flags||{},times:s.times||{},elapsed:s.elapsed||0,questionAt:s.questionAt||null};
  const saved=await writeDoc(ctx,'sessions/'+op.id,session,op);
  if (saved.saved) {
    const {results,ids:questions,id,name,start,end,done,elapsed,index}=session;
    const metadata={id,name,start,end,done,elapsed,index,options:{mode:session.options.mode}};
    const scores=Object.values(results).filter(q=>q?.max>0);
    const earned=scores.reduce((a,q)=>a+Number(q.points||0),0),max=scores.reduce((a,q)=>a+Number(q.max),0);
    // A compact index keeps years of results out of the initial session reads.
    const path=ctx.prefix+'history/'+bucket(op.id);
    await storage.updateJson(ctx.store,path,{version:1,entries:{}},doc=>{
      const old=doc.entries[op.id];
      if(old?.updated>=saved.updated)return {abort:true};
      doc.entries[op.id]={...metadata,updated:saved.updated,earned,max,count:questions.length,wrong:scores.filter(q=>q.correct===false).length};
      return doc;
    });
  }
  return saved;
}
async function listDocs(ctx,folder,cursor) {
  const page=await storage.listEntries(ctx.store,{prefix:ctx.prefix+folder+'/',limit:60,cursor});
  const values=page.entries.flatMap(e=>folder==='history'&&e.value.entries?Object.values(e.value.entries):[e.value]);
  return {values:values.filter(x=>!x.removed),cursor:page.cursor};
}
async function handle(ctx,body) {
  const {admin,config,enabled}=ctx;
  const {roles,courses,prompt,...publicConfig}=config;
  if (body.action==='config') return admin ? {enabled,admin,config,revision:ctx.revision} : {enabled,admin,config:publicConfig};
  if (body.action==='configure') {
    if (!admin) fail('ADMIN_REQUIRED',403);
    if (!body.config || typeof body.config.enabled!=='boolean') fail('INVALID_SETTINGS',400);
    const next=configuration(body.config);
    await storage.updateJson(ctx.store,configKey,{},(_,current)=>{
      if(body.revision!==(current?.etag||''))fail('CONFIG_CHANGED',409);
      return {value:next};
    });
    return {config:next};
  }
  if (!enabled) fail('DISABLED',403);
  const prefs=['marks','init','events'].includes(body.action)?preferences(await read(ctx,'preferences'),config):null;
  switch(body.action) {
    case 'init':return {user:ctx.auth.userId,admin,config:admin?config:publicConfig,prefs,plan:await read(ctx,'plan')};
    case 'marks': {
      const r=model.reference({...body.material,step:'x',part:body.material?.kind==='exam'?'0'.repeat(20):''});
      if (!r) fail('INVALID_REFERENCE',400);
      const path=rowKey(model.key(r)), doc=await read(ctx,path);
      const prefix=model.key(r).split('/').slice(0,3).join('/')+'/';
      const keys=[],removed=[];
      for (const [id,row] of Object.entries(doc?.items||{})) if(id.startsWith(prefix)) (row.removed?removed:keys).push(id);
      return {keys,removed,auto:prefs.auto};
    }
    case 'items':return items(ctx,body);
    case 'events':return mutate(ctx,body.ops,prefs);
    case 'history': case 'sets': return listDocs(ctx,body.action,body.cursor);
    case 'sessionRead': if (validId(body.id)) return {session:await read(ctx,'sessions/'+body.id)}; break;
    case 'item': {
      const ref=model.reference(body.ref);
      if (!ref) fail('INVALID_REFERENCE',400);
      const id=model.key(ref);
      const record=(await read(ctx,rowKey(id)))?.items[id];
      if (!record || record.removed) fail();
      const resolved=await source(ctx,record.ref,record.gate);
      if (!record.meta || record.meta.revision!==resolved.summary.revision || !record.gate || record.gate.catalogued!==resolved.gate.catalogued) {
        await storage.updateJson(ctx.store,ctx.prefix+rowKey(id),{},doc=>{
          const row=doc.items?.[id];
          if (!row || row.removed || row.updated!==record.updated) return {abort:true};
          row.meta=resolved.summary;row.gate=resolved.gate;
          return doc;
        });
      }
      return {summary:summary(id,{...record,meta:resolved.summary},true),data:resolved.data,answer:record.answer,lastWrong:record.lastWrong,timeline:record.timeline||[]};
    }
    case 'save':return documentAction(ctx,body.op);
    case 'grade':case 'ask':case 'generate':return require('./notebook-training').processRequest(ctx,body);
  }
  fail('INVALID_ACTION',400);
}
module.exports={handle,context,bucket,apply,preferences,items,read,mutate,configuration};
