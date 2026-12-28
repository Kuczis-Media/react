(function(root) {
  'use strict';
  const M=root.NotebookModel, auth=root.ChemAuth, current=()=>auth?.getUser()?.id;
  let owner, timer, saving, retry, toastTimer, last=0, disabled=false, configRequest;
  const keys=new Set(), removed=new Set(), materials=new Map(), queue=new Map();
  const prefix=()=> 'nextmed.notebook.v1:'+encodeURIComponent(owner)+':';
  const listeners=new Set();
  const valid=()=>owner && owner===current();
  const ready=Promise.resolve(auth?.ready).then(()=>{
    owner=current();
    if (!owner) return;
    try {
      for (let i=0;i<localStorage.length;i++) {
        const k=localStorage.key(i);
        if (!k?.startsWith(prefix())) continue;
        const op=JSON.parse(localStorage.getItem(k));
        if (op?.uid) queue.set(op.uid,op);
      }
    } catch {}
    if (queue.size) schedule();
  });
  async function post(data,keepalive=false) {
    await ready;
    if (!valid()) throw Error('Zaloguj się ponownie.');
    const token=await auth.getAccessToken(), body=JSON.stringify({...data,owner});
    if (!valid()) throw Error('Konto się zmieniło.');
    const res=await fetch('/.netlify/functions/notebook',{method:'POST',body,keepalive:keepalive && body.length<24000,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},cache:'no-store'});
    if (!valid()) throw Error('Konto się zmieniło.');
    const out=await res.json();
    if (out.error==='DISABLED'&&!disabled){
      setDisabled(true);
      configRequest=null;
      root.dispatchEvent(new CustomEvent('notebook-config-changed'));
    }
    if (!res.ok) {
      const errors={DISABLED:'Zeszyt jest wyłączony.',LOCKED:'Brak dostępu do tego materiału.',NOT_AVAILABLE:'Materiał jest niedostępny.',
        INVALID_PROMPT:'Sprawdź dane instrukcji AI.',AI_DISABLED:'Pomoc AI jest niedostępna.',AI_FAILED:'Nie udało się uzyskać odpowiedzi AI. Spróbuj ponownie.',
        DOCUMENT_TOO_LARGE:'Sesja jest zbyt duża. Wybierz mniej pytań.'};
      throw Object.assign(Error(errors[out.error]||'Nie udało się zsynchronizować zeszytu.'),{status:res.status,code:out.error});
    }
    return out;
  }
  function toast(message,fn) {
    let box=document.getElementById('nb-toast');
    if (!box) {
      box=document.createElement('div');box.id='nb-toast';box.setAttribute('role','status');
    }
    (document.querySelector('dialog[open]')||document.fullscreenElement||document.body).append(box);
    box.textContent=message;
    if (fn) {
      const add=document.createElement('button');add.type='button';add.textContent='Dodaj notatkę';
      add.onclick=()=>{box.remove();fn();};box.append(add);
    }
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.remove(),5500);
  }
  function setDisabled(value) {
    const changed=disabled!==value;
    disabled=value;
    document.documentElement.classList.toggle('nb-disabled',disabled);
    if (changed) {
      materials.clear();
      notify(true);
    }
  }
  function config(refresh=false) {
    if (!configRequest || refresh) configRequest=post({action:'config'}).then(data=>{
      setDisabled(!data.enabled);
      return data;
    }).catch(error=>{configRequest=null;throw error;});
    return configRequest;
  }
  function paint(button) {
    button.hidden=disabled;
    const saved=keys.has(button.dataset.nbId);
    button.setAttribute('aria-pressed',String(saved));
    button.title=saved?'Usuń z zeszytu błędów':'Zapisz do zeszytu błędów';
    button.lastElementChild.textContent=saved?'W zeszycie':'Zapisz do zeszytu';
  }
  function notify(remote=false,changes=[]) {
    document.querySelectorAll('button[data-nb-id]').forEach(paint);
    listeners.forEach(fn=>fn({remote,disabled,pending:queue.size,changes}));
  }
  function register(id,present) {
    if(present){keys.add(id);removed.delete(id);}
    else {keys.delete(id);removed.add(id);}
  }
  function optimistic(op) {
    if (['remove','add'].includes(op.action)) register(M.key(op.ref),op.action==='add');
  }
  const channel=root.BroadcastChannel?new BroadcastChannel('nb-changes-v1'):null;
  if (channel) channel.onmessage=({data})=>{
    if(data.action==='configuration'&&valid()){
      materials.clear();
      void config(true).then(()=>{
        root.dispatchEvent(new CustomEvent('notebook-config-changed'));
        if(!disabled && queue.size)schedule();
      }).catch(()=>{});
      return;
    }
    if (!valid()||data.owner!==owner) return;
    for (const change of data.changed||[]) register(change.id,change.present);
    for (const uid of data.uids||[]) queue.delete(uid);
    if(data.action==='preferences') materials.clear();
    queue.forEach(optimistic);notify(true);
  };
  function schedule(ms=250) {
    clearTimeout(timer);
    timer=setTimeout(()=>void flush(),ms);
  }
  function push(data,delay=250) {
    if (!valid()||disabled) return;
    last=Math.max(last+1,Date.now());
    const op={...data,uid:data.uid||crypto.randomUUID(),at:last};
    // An in-flight retry must serialize the same answers as the offline queue.
    if(data.action==='session')op.session=structuredClone(data.session);
    if(queue.has(op.uid))return queue.get(op.uid);
    const superseded=[];
    if (op.action==='session') {
      for(const row of queue.values()) if(row.action==='session'&&op.id===row.id) superseded.push(row);
    }
    queue.set(op.uid,op);
    try {
      localStorage.setItem(prefix()+op.uid,JSON.stringify(op));
      superseded.forEach(drop);
    }catch {toast('Brak miejsca na zapis offline. Pozostań na stronie do synchronizacji.');}
    optimistic(op);notify();schedule(delay);
    return op;
  }
  function drop(op) {
    queue.delete(op.uid);
    try {localStorage.removeItem(prefix()+op.uid);} catch {}
  }
  async function send(batch,keepalive) {
    const first=batch[0];
    let out;
    try {
      out=await post(first.ref?{action:'events',ops:batch}:{action:'save',op:first},keepalive);
    } catch(err) {
      if (err.code==='DISABLED'||err.code==='ACCOUNT_CHANGED'||![400,403,404,413,422].includes(err.status)) throw err;
      if(batch.length>1) { for(const op of batch) await send([op],keepalive);return; }
      if(first.action==='add') register(M.key(first.ref),false);
      if(first.action!=='rate'||first.practice) toast(err.message);
      drop(first);notify();return;
    }
    if(out.saved===false) toast('Zachowano nowszą wersję. Odśwież zeszyt.');
    batch.forEach(drop);
    for(const change of out.changed||[]) register(change.id,change.present);
    queue.forEach(optimistic);
    channel?.postMessage({owner,changed:out.changed,action:first.action,uids:batch.map(op=>op.uid)});
    notify(false,out.changed);
  }
  async function drain(keepalive) {
    while(queue.size && valid() && !disabled) {
      const ops=[...queue.values()].sort((a,b)=>a.at-b.at),first=ops[0], batch=[first];
      if(first.ref) for(const op of ops.slice(1,40)) {
        if(!op.ref || op.ref.file!==first.ref.file || op.ref.kind!==first.ref.kind) break;
        batch.push(op);
      }
      try {await send(batch,keepalive);retry=0;}
      catch {
        if(disabled)break;
        if(!retry) toast('Zapis oczekuje na synchronizację. Ponowimy go automatycznie.');
        retry=Math.min((retry||2000)*2,60000);schedule(retry);break;
      }
    }
    return !queue.size;
  }
  async function flush(keepalive=false) {
    await ready;
    if (saving) return saving;
    saving=drain(keepalive).finally(()=>{saving=null;});
    return saving;
  }
  root.addEventListener('online',()=>void flush());
  root.addEventListener('pagehide',()=>void flush(true));
  document.addEventListener('visibilitychange',()=>{if(queue.size) void flush(document.hidden);});
  function marks(material) {
    const k=JSON.stringify([material.kind,material.repo||'default',material.file]);
    if(!materials.has(k)) materials.set(k,post({action:'marks',material}).then(data=>{
      data.keys.forEach(id=>register(id,true));data.removed.forEach(id=>register(id,false));
      queue.forEach(optimistic);notify();return data;
    }).catch(err=>{materials.delete(k);return {disabled:err.code==='DISABLED'};}));
    return materials.get(k);
  }
  function toggle(input,active) {
    const ref=M.reference(input);
    if (!ref||!valid()||disabled) return;
    const save=active??!keys.has(M.key(ref));
    push({action:save?'add':'remove',ref});
    if(save) toast('Dodano do zeszytu',()=>{
      const note=prompt('Prywatna notatka (do 8000 znaków)');
      if(note) push({action:'note',ref,note:note.slice(0,8000)});
    });
    else toast('Usunięto z zeszytu');
  }
  function button(input,allowUnknown=false) {
    const ref=M.reference(input);
    if(!ref) return document.createDocumentFragment();
    const b=document.createElement('button');
    b.className='nb-save';b.type='button';b.dataset.nbId=M.key(ref);
    b.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z"/></svg><span></span>';
    b.onclick=e=>{e.preventDefault();e.stopPropagation();toggle(ref);};
    b.disabled=true;b.hidden=true;
    marks(ref).then(data=>{
      b.disabled=false;paint(b);
      if(!allowUnknown||!data.auto?.unknown||disabled||!b.isConnected)return;
      const unknown=document.createElement('button');
      unknown.className='nb-unknown';unknown.type='button';unknown.textContent='Nie wiem';
      unknown.title='Zapisz w zeszycie do powtórki. Odpowiedź w materiale pozostanie bez zmian.';
      unknown.onclick=e=>{
        e.preventDefault();e.stopPropagation();
        unknown.disabled=true;
        rate(ref,false,undefined,'unknown');
        toast('Zapisano do powtórki. Dokończ zadanie w materiale.');
      };
      b.after(unknown);
    });
    return b;
  }
  function rate(input,correct,answer,trigger,grade=correct?3:1,uid,attemptId) {
    const ref=M.reference(input);
    if(!ref||disabled)return;
    void marks(ref).then(data=>{
      if(!data.disabled && (keys.has(M.key(ref)) || ((correct!==true||trigger==='hard') && data.auto?.[trigger]))) {
        push({action:'rate',ref,correct,answer,trigger,grade,uid,attemptId});
      }
    });
  }
  function card(repo,file,studyKey) {
    const [step,part]=String(studyKey).split('/');
    return M.reference({kind:'quiz',repo,file,step,part});
  }
  async function migrate() {
    await ready;
    if(!valid()) return;
    try {
      const k='nb.migrated:'+owner;
      if(localStorage.getItem(k)) return;
      for(const ref of M.legacy(localStorage,owner)) push({action:'import',ref});
      if(await flush()) localStorage.setItem(k,'1');
    }catch{}
  }
  root.ChemNotebook={config,get disabled(){return disabled;},announceConfig(){channel?.postMessage({action:'configuration'});},post,flush,push,button,rate,toggle,card,marks,keys,removed,toast,migrate,ready,
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
  if(document.getElementById('nb-dashboard')) void config().catch(()=>{});
  root.addEventListener('pageshow',e=>{
    if(e.persisted && valid())void config(true).then(()=>root.dispatchEvent(new CustomEvent('notebook-config-changed'))).catch(()=>{});
  });
})(window);
