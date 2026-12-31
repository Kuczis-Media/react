'use strict';
const {encodeId,readEntry,updateJson}=require('./progress-storage');
const {fail}=require('./notebook-source');

const settingsKey='messages/v1/config';
const usageKey=actor=>'messages/v1/limits/'+encodeId(actor.id);
const initial={revision:0,limits:{daily:0,weekly:0,monthly:0}};
const periods=Object.keys(initial.limits);

async function settings(store) {
  return (await readEntry(store,settingsKey))?.value || initial;
}
async function configure(store,body) {
  const limits={};
  for (const key of periods) {
    const n=body.limits?.[key];
    if (!Number.isInteger(n) || n<0 || n>9999) fail('INVALID_LIMIT',400);
    limits[key]=n;
  }
  return (await updateJson(store,settingsKey,initial,current=>{
    if (body.revision!==current.revision) fail('SETTINGS_CHANGED',409);
    return {value:{revision:current.revision+1,limits}};
  })).value;
}

// UTC numbers here represent calendar dates in Poland, not instants. This
// keeps midnight and Monday boundaries independent of 23/25-hour DST days.
const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
const day=86400000;
function calendar(now) {
  const today=Date.parse(localDate.format(now)+'T00:00:00Z');
  const date=new Date(today),year=date.getUTCFullYear(),month=date.getUTCMonth();
  const monday=today-((date.getUTCDay()+6)%7)*day;
  return {daily:[today,today+day],weekly:[monday,monday+7*day],monthly:[Date.UTC(year,month,1),Date.UTC(year,month+1,1)]};
}
function summary(entries,windows,global,block) {
  const quota=[];
  for (const period of periods) {
    const [since,until]=windows[period];
    const reset=new Date(until).toISOString().slice(0,10);
    for (const scope of ['global','button']) {
      const limit=scope==='global'?global[period]:block?.limits[period];
      if (!limit) continue;
      const used=entries.filter(item=>item.create && item.day>=since && (scope==='global'||item.scope===block.scope)).length;
      quota.push({scope,period,limit,remaining:Math.max(0,limit-used),reset});
    }
  }
  return quota;
}

// A single conditional write reserves all applicable slots for one account.
// Confirm reservations lazily on the next write. If a function died before
// creating the transcript, its abandoned reservation expires after two minutes.
async function recent(store,entries,now,windows,writing) {
  const keepFrom=Math.min(windows.weekly[0],windows.monthly[0]);
  const recent=[];
  for (const item of entries) {
    if (!item.create && item.at<=now-60000) continue;
    if (item.create) {
      item.day??=calendar(item.at).daily[0];
      if (item.day<keepFrom && item.at<=now-3600000) continue;
      if (item.pending && (writing || item.at<=now-120000)) {
        const key='messages/v1/thread/'+item.pending;
        const saved=store.getMetadata?await store.getMetadata(key,{consistency:'strong'}):await readEntry(store,key);
        if (saved) delete item.pending;
        else if (item.at<=now-120000) continue;
      }
    }
    recent.push(item);
  }
  return recent;
}
async function status(store,actor,block) {
  const [config,usage]=await Promise.all([settings(store),readEntry(store,usageKey(actor))]);
  const now=Date.now(),windows=calendar(now);
  return summary(await recent(store,usage?.value||[],now,windows,false),windows,config.limits,block);
}
async function reserve(store,actor,id,uid,create,block) {
  const config=create?await settings(store):null;
  await updateJson(store,usageKey(actor),[],async entries=>{
    const now=Date.now(),windows=calendar(now);
    const rows=await recent(store,entries,now,windows,true);
    const token=id+'-'+uid;
    const duplicate=rows.find(item=>item.uid===token);
    if (duplicate) {
      if (duplicate.pending || duplicate.scope!==block?.scope) fail('CONFLICT',409);
      return {abort:true};
    }
    if (create) {
      const quota=summary(rows,windows,config.limits,block);
      if (quota.some(q=>!q.remaining)) throw Object.assign(Error('LIMIT_REACHED'),{code:'LIMIT_REACHED',status:429,quota});
    }
    if (rows.filter(item=>item.at>now-60000).length>=30 ||
        (create && rows.filter(item=>item.create && item.at>now-3600000).length>=20)) fail('SLOW_DOWN',429);
    rows.push({uid:token,at:now,create,...(create?{day:windows.daily[0],scope:block?.scope,pending:id}:{})});
    return {value:rows};
  });
}
async function releaseFailed(store,actor,id) {
  await updateJson(store,usageKey(actor),[],async entries=>{
    if (!entries.some(item=>item.pending===id) || await readEntry(store,'messages/v1/thread/'+id)) return {abort:true};
    return {value:entries.filter(item=>item.pending!==id)};
  });
}
module.exports={settings,configure,status,reserve,releaseFailed};
