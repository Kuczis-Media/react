'use strict';
const {createHash}=require('node:crypto');
const {encodeId,readEntry,updateJson}=require('./progress-storage');
const {source,clean,fail}=require('./notebook-source');
const limits=require('./message-limits');
const model=require('../public/assets/js/notebook-model');

const prefix='messages/v1/';
const threadKey=id=>prefix+'thread/'+id;
const staffKey=shard=>prefix+'staff/'+shard;
const personalKey=owner=>prefix+'student/'+encodeId(owner);
const shards=Array.from('0123456789abcdef');
const readerKey=actor=>encodeId(actor.id);
const actorFor=(auth,staff)=>{
  const {email='',user_metadata:meta={}}=auth.user||{};
  return {id:auth.userId,staff,email:clean(email,254),
    name:clean(meta?.full_name||meta?.name||[meta?.first_name,meta?.last_name].filter(Boolean).join(' '),90)||clean(String(email||'').split('@')[0],80)||(staff?'Prowadzący':'Kursant')};
};
function visible(thread,actor){
  if (!thread || (!actor.staff && thread.student.id!==actor.id)) fail('NOT_FOUND',404);
  return thread;
}
function messageFor(message,actor) {
  const {sender,at,text}=message;
  return {text,at,staff:sender.staff,name:sender.name,mine:sender.staff===actor.staff && sender.id===actor.id,
    ...(actor.staff?{email:sender.email}:{})};
}
function detail(thread,actor) {
  const {id,subject,context,closed,revision,student,messages}=thread;
  return {id,subject,context,closed,revision,...(actor.staff?{student:student.name,email:student.email}:{}),
    messages:messages.map(m=>messageFor(m,actor))};
}

async function material(store,auth,input) {
  const ref=model.reference(input);
  if (!ref || !['lesson','presentation','quiz'].includes(ref.kind) || (ref.kind!=='quiz' && ref.part)) fail('INVALID_REFERENCE',400);
  const ctx={store,auth,admin:auth.roles.includes('admin'),config:{courses:[]},cache:new Map(),skipRevision:true};
  const {summary,extra,data,repo}=await source(ctx,ref);
  let buttons;
  if (ref.kind==='lesson') {
    buttons=Array.from(extra.slide.html.matchAll(/<a class="lesson-support-card lesson-contact-card" [^>]+>/g),([tag],i)=>{
      const attr=name=>tag.match(new RegExp('data-'+name+'="([^"]*)"'))?.[1];
      return {elementId:attr('contact-id')||'@'+i,contactDaily:Number(attr('daily-limit')),
        contactWeekly:Number(attr('weekly-limit')),contactMonthly:Number(attr('monthly-limit'))};
    });
  } else if (ref.kind==='presentation') buttons=extra.slide.elements.filter(el=>el.type==='contact');
  else buttons=extra.question.contactEnabled?[{...extra.question,elementId:extra.question.questionId}]:[];
  const button=input.button===undefined && buttons.length===1 ? buttons[0] : buttons.find(el=>el.elementId===input.button);
  if (!button) fail('BLOCK_DISABLED',403);
  // Legacy Markdown steps can be keyed by a hash of the entire text.
  // Prefer persistent button IDs so editing text or a limit preserves usage.
  const identity=ref.kind==='lesson' && button.elementId.startsWith('@')
    ? [ref.step,ref.occurrence,button.elementId] : [button.elementId];
  const scope=createHash('sha256').update(JSON.stringify([ref.kind,repo,ref.file,...identity])).digest('hex').slice(0,32);
  const block={scope,limits:{daily:button.contactDaily,weekly:button.contactWeekly,monthly:button.contactMonthly}};
  const kind=data.deck?'Fiszki':model.types[ref.kind];
  const unit=ref.kind==='lesson'?'Krok':ref.kind==='presentation'?'Slajd':summary.type==='card'?'Fiszka':'Pytanie';
  const params=new URLSearchParams();
  if (data.deck) {
    params.set('study','all');
    params.set('cards',[ref.step,ref.part].filter(Boolean).join('/'));
  }
  return {block,context:{title:summary.source,place:kind+' · '+unit+' '+summary.number,
    url:model.url(ref)+(data.deck?'&'+params:'')}};
}

// The transcript is authoritative. Both indexes hold short previews only.
// Revision checks prevent late writes from replacing a newer preview or read cursor.
async function indexThread(store,thread) {
  const {id,student,subject,context,closed,revision,messages}=thread;
  const last=messages.at(-1), count=messages.length;
  await Promise.all([true,false].map(staff=>{
    const key=staff?staffKey(id[0]):personalKey(student.id);
    return updateJson(store,key,{},rows=>{
      const prev=rows[id];
      if (prev?.revision>=revision) return {abort:true};
      const read=prev?.read||{};
      if (last.sender.staff===staff) read[readerKey(last.sender)]=count;
      rows[id]={id,subject,place:context?.place||'',title:context?.title||'',closed,revision,count,read,
        ...(staff?{student:student.name,email:student.email}:{}),
        at:last.at,preview:clean(last.text,125),author:last.sender.name,answered:last.sender.staff};
      return {value:rows};
    });
  }));
}
async function markRead(store,actor,thread) {
  const {id,messages}=thread;
  const key=actor.staff?staffKey(id[0]):personalKey(actor.id);
  const reader=readerKey(actor);
  await updateJson(store,key,{},rows=>{
    const item=rows[id];
    if (!item || (item.read[reader]||0)>=messages.length) return {abort:true};
    item.read[reader]=messages.length;
    return {value:rows};
  });
}
async function inbox(store,actor,body){
  const keys=actor.staff?shards.map(staffKey):[personalKey(actor.id)];
  const buckets=await Promise.all(keys.map(key=>readEntry(store,key)));
  const reader=readerKey(actor);
  const rows=buckets.flatMap(b=>Object.values(b?.value||{})).map(({read,...row})=>({
    ...row,unread:(read[reader]||0)<row.count
  }));
  const unread=rows.filter(row=>row.unread).length;
  if (body.action==='count') return {unread};
  const query=model.fold(clean(body.query,100));
  const filtered=rows.filter(row=>{
    if (body.filter==='unread'&&!row.unread || body.filter==='waiting'&&(row.answered||row.closed)
      || body.filter==='closed'&&!row.closed || body.filter==='open'&&row.closed) return false;
    return !query || model.fold([row.student,row.email,row.subject,row.place,row.title,row.preview,row.author].join(' ')).includes(query);
  }).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
  const limit=Math.max(1,Math.min(150,Number(body.limit)||40));
  const offset=Number.isSafeInteger(body.offset)?Math.max(0,body.offset):0;
  return {unread,total:filtered.length,rows:filtered.slice(offset,offset+limit)};
}
async function handle(store,auth,body) {
  const staff=body.staff===true;
  if (staff && !auth.roles.includes('admin')) fail('ADMIN_REQUIRED',403);
  const actor=actorFor(auth,staff);
  const {action,uid}=body;
  if (action==='settings'||action==='configure') {
    if (!staff) fail('ADMIN_REQUIRED',403);
    return action==='settings'?limits.settings(store):limits.configure(store,body);
  }
  if (action==='quota') {
    if (staff) fail('STUDENT_ONLY',403);
    const source=body.ref?await material(store,auth,body.ref):null;
    return {quota:await limits.status(store,actor,source?.block)};
  }
  if (action==='list'||action==='count') return inbox(store,actor,body);
  const create=action==='start', sending=create||action==='reply';
  if (!sending && !['read','close'].includes(action)) fail('BAD_ACTION',400);
  if (create && staff) fail('STUDENT_ONLY',403);
  if (sending && (typeof uid!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(uid))) fail('BAD_ID',400);
  const id=create?createHash('sha256').update(JSON.stringify([actor.id,uid])).digest('hex').slice(0,32):body.id;
  if (typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)) fail('NOT_FOUND',404);
  const key=threadKey(id);
  if (action==='read') {
    // Polls normally need just a HEAD, even for long transcripts. Verify
    // ownership on this fast path too, before revealing any revision.
    if (Number.isSafeInteger(body.revision) && body.revision>0 && store.getMetadata) {
      const entry=await store.getMetadata(key,{consistency:'strong'});
      if (entry?.metadata?.revision===body.revision) {
        if (!actor.staff && entry.metadata.owner!==readerKey(actor)) fail('NOT_FOUND',404);
        return {unchanged:true};
      }
    }
    const thread=visible((await readEntry(store,key))?.value,actor);
    if (body.revision===thread.revision) return {unchanged:true};
    await markRead(store,actor,thread);
    return {thread:detail(thread,actor)};
  }
  const text=typeof body.text==='string'?body.text.trim():'';
  if (sending && (!text || text.length>4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))) fail('INVALID_TEXT',400);
  if (action==='close' && typeof body.closed!=='boolean') fail('INVALID_STATE',400);
  let context,reserved=false;
  const result=await updateJson(store,key,null,async (thread,current,attempt)=>{
    if (!create || thread) visible(thread,actor);
    if (sending) {
      if (thread?.messages.some(m=>m.uid===uid && m.sender.id===actor.id && m.sender.staff===staff)) return {abort:true,value:thread};
      if (create && thread) fail('CONFLICT',409);
      if (thread?.messages.length>=250) fail('FULL',409);
      if (!attempt) {
        const source=create && body.ref?await material(store,auth,body.ref):null;
        context=source?.context;
        await limits.reserve(store,actor,id,uid,create,source?.block);
        reserved=create;
      }
      if (create) {
        const subject=clean(body.subject,120)||clean(context?.title,120)||clean(text,80);
        thread={id,subject,context,student:actor,revision:0,messages:[]};
      }
      thread.messages.push({sender:actor,uid,at:Date.now(),text});
      thread.closed=false;
    } else {
      if (thread.closed===body.closed) return {abort:true,value:thread};
      if (body.revision!==thread.revision) fail('CONFLICT',409);
      thread.closed=body.closed;
    }
    thread.revision++;
    return {value:thread};
  },thread=>({owner:readerKey(thread.student),revision:thread.revision})).catch(async error=>{
    if (reserved) await limits.releaseFailed(store,actor,id).catch(()=>{});
    throw error;
  });
  // Replaying the same send after a network interruption also repairs either index.
  await indexThread(store,result.value);
  return {thread:detail(result.value,actor)};
}
module.exports={handle};
