(async function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const api=window.ChemMessages;
  const params=new URLSearchParams(location.search), staff=params.get('staff')==='1';
  const drafts=new Map(), limit=40;
  let thread=null, selected='', busy=false, opening=false, ended=false, offset=0, listVersion=0, viewVersion=0, timer;
  const call=data=>api.post({...data,staff});
  const shortDate=new Intl.DateTimeFormat('pl',{day:'numeric',month:'short'});
  const time=new Intl.DateTimeFormat('pl',{hour:'2-digit',minute:'2-digit'});
  const stamp=at=>new Date(at).toDateString()===new Date().toDateString()?time.format(at):shortDate.format(at);
  const node=(tag,text,cls='')=>{
    const el=document.createElement(tag);el.className=cls;el.textContent=text;return el;
  };
  function error(message='') {
    $('error').textContent=message;
    $('error').hidden=!message;
  }
  function select(id){
    selected=id;
    const url=new URL(location.href);
    ['internal','ref','thread'].forEach(k=>url.searchParams.delete(k));
    if(id) url.searchParams.set('thread',id);
    history.replaceState(null,'',url);
    $('box').classList.toggle('reading',!!id);
    $('empty').hidden=!!id;
    $('thread').hidden=!id;
    $('rows').querySelectorAll('button').forEach(el=>el.setAttribute('aria-current',String(el.dataset.id===id)));
  }
  function paintList({rows,total,unread}){
    $('unread').textContent=unread?String(unread):'';
    $('unread').title=unread+' nieprzeczytanych rozmów';
    const list=$('rows');
    const frag=document.createDocumentFragment();
    if (!rows.length) frag.append(node('p',$('search').value||$('filter').value?'Brak pasujących rozmów.':
      staff?'Na razie nie ma pytań.':'Tutaj pojawią się Twoje pytania i odpowiedzi prowadzących.'));
    for (const row of rows) {
      const item=node('button','',row.unread?'unread':'');
      item.type='button';item.dataset.id=row.id;
      item.setAttribute('aria-current',String(selected===row.id));
      const top=node('span','','line');
      top.append(node('strong',staff?row.student:row.subject),node('time',stamp(row.at)));
      if(row.unread) top.prepend(node('i',''));
      item.append(top);
      if(staff) item.append(node('span',row.subject,'topic'));
      item.append(node('span',row.author+' · '+row.preview,'snippet'));
      const label=row.closed?'Zakończona':row.answered?'Odpowiedź prowadzącego':staff?'Do odpowiedzi':'Oczekuje na odpowiedź';
      item.append(node('small',label+(row.place?'  ·  '+row.place:''),row.closed?'closed':row.answered?'answered':'waiting'));
      item.onclick=()=>open(row.id);
      frag.append(item);
    }
    const focused=document.activeElement?.dataset?.id;
    list.replaceChildren(frag);
    if(focused) [...list.children].find(el=>el.dataset.id===focused)?.focus({preventScroll:true});
    $('pages').hidden=total<=limit;
    $('range').textContent=(offset+1)+'–'+(offset+rows.length)+' z '+total;
    $('prev').disabled=!offset;$('next').disabled=offset+limit>=total;
  }
  let signature='';
  async function refresh(poll=false){
    if (ended) return;
    const version=++listVersion;
    if (!poll) {error();$('refresh').disabled=true;}
    try {
      const data=await call({action:'list',query:$('search').value,filter:$('filter').value,limit,offset});
      if(version!==listVersion)return;
      if (!data.rows.length && offset) {offset=0;return refresh();}
      const next=JSON.stringify(data);
      if(signature!==next){paintList(data);signature=next;}
      const active=selected && data.rows.find(row=>row.id===selected);
      if (thread && !busy && active && active.revision>thread.revision) await open(selected,true);
    } catch(e) {if (version===listVersion) error(e.message);}
    finally {if (version===listVersion) $('refresh').disabled=false;}
  }
  function show(next){
    const changed=thread?.id!==next.id;
    const log=$('history');
    const follow=changed||log.scrollHeight-log.scrollTop-log.clientHeight<70;
    if(changed) {
      log.replaceChildren();
      $('text').value=drafts.get(next.id)?.text||'';
    }
    thread=next;
    select(thread.id);
    $('subject').textContent=thread.subject;
    $('student').hidden=!staff;
    if(staff) $('student').textContent=[thread.student,thread.email].filter(Boolean).join(' · ');
    $('close').textContent=thread.closed?'Otwórz ponownie':'Zakończ';
    $('source').hidden=!thread.context;
    if(thread.context) {
      $('source').href=thread.context.url;
      $('source').textContent=thread.context.place+' · '+thread.context.title+' ↗';
    }
    for (const m of thread.messages.slice(log.childElementCount)) {
      const entry=node('article','',m.mine?'mine':'');
      const author=m.mine?'Ty':m.name+(m.staff?' · Prowadzący':'');
      const meta=node('div',author+(staff&&!m.mine&&m.staff&&m.email?' · '+m.email:''));
      const date=node('time',new Date(m.at).toLocaleString('pl',{dateStyle:'short',timeStyle:'short'}));
      date.dateTime=new Date(m.at).toISOString();
      meta.append(date);
      entry.append(meta,node('p',m.text));
      log.append(entry);
    }
    if(follow)log.scrollTop=log.scrollHeight;
    $('hint').textContent=thread.closed?'Rozmowa zakończona. Odpowiedź otworzy ją ponownie.':'Ctrl / ⌘ + Enter, aby wysłać';
    $('send').disabled=!$('text').value.trim();
    if (changed) $('subject').focus({preventScroll:true});
  }
  async function open(id,background=false){
    if (ended||busy||!id||(background&&opening)) return;
    const version=++viewVersion;
    opening=true;
    $('rows').setAttribute('aria-busy','true');
    if(!background)error();
    try {
      const result=await call({action:'read',id,revision:thread?.id===id?thread.revision:0});
      if(version!==viewVersion||busy)return;
      if (result.thread) {
        show(result.thread);
        void refresh(true);
      }
    } catch(e){if(version===viewVersion)error(e.message);}
    finally {
      if(version===viewVersion){opening=false;$('rows').removeAttribute('aria-busy');}
    }
  }
  function compose(ref,subject){
    if (ended||busy)return;
    api.compose({ref,subject,onSent:next=>{
      if (ended)return;
      viewVersion++;opening=false;$('rows').removeAttribute('aria-busy');
      $('search').value=$('filter').value='';offset=0;
      error();show(next);void refresh();
    }});
  }
  async function mutate(action){
    if (!thread||busy) return;
    opening=false;$('rows').removeAttribute('aria-busy');
    const draft=drafts.get(selected);
    if(action==='reply'&&!draft?.text.trim())return;
    viewVersion++; busy=true;error();
    $('send').disabled=$('close').disabled=$('back').disabled=$('text').readOnly=true;
    if(action==='reply') $('send').textContent='Wysyłanie…';
    try {
      const result=await call({action,id:selected,...(action==='reply'?draft:{closed:!thread.closed,revision:thread.revision})});
      if(ended)return;
      if(action==='reply'){
        drafts.delete(selected);
        $('text').value='';
      }
      show(result.thread);
      if(action==='reply'){
        $('history').scrollTop=$('history').scrollHeight;
        $('text').focus();
      }
      void refresh();
    } catch(e){error(e.message);}
    finally {
      busy=false;$('send').textContent='Wyślij';
      $('close').disabled=$('back').disabled=$('text').readOnly=false;
      $('send').disabled=!$('text').value.trim();
    }
  }
  function setupLimits() {
    const dialog=$('settings'),cancel=dialog.querySelector('header button');
    const limits=window.ChemMessageLimits.bind($('limits-form'),{
      onSave(){if(!ended)dialog.close();},
      onBusy(busy){cancel.disabled=busy;}
    });
    $('limits').hidden=false;
    $('limits').onclick=()=>{
      dialog.showModal();
      void limits.load();
    };
    dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault();};
    cancel.onclick=()=>dialog.close();
  }
  let auth;
  try { auth=await window.ChemAuth.ready; } catch {auth=null;}
  if(!auth?.authenticated || !auth.session?.ok){
    $('box').hidden=true;
    error('Zaloguj się na konto z dostępem do kursu, aby otworzyć wiadomości.');
    return;
  }
  const account=window.ChemAuth.getUser()?.id;
  const admin=window.ChemAuth.getUser()?.app_metadata?.roles?.includes('admin');
  function checkAccount(event) {
    const current=window.ChemAuth.getUser();
    if (event.detail?.authenticated!==false && current?.id===account &&
        (!staff || !admin || current.app_metadata?.roles?.includes('admin'))) return;
    ended=true;
    viewVersion++; listVersion++; clearTimeout(timer);
    drafts.clear();
    document.querySelectorAll('.mail-dialog').forEach(el=>el.remove());
    $('box').hidden=true;
    $('rows').replaceChildren();$('history').replaceChildren();
    $('subject').textContent=$('student').textContent=$('source').textContent=$('search').value=$('text').value='';
    $('source').removeAttribute('href');
    selected=signature='';thread=null;
    $('new').hidden=true;$('limits').hidden=true;$('switch').hidden=true;
    error('Konto się zmieniło. Odśwież stronę, aby otworzyć skrzynkę.');
  }
  window.addEventListener('chem-auth-user-changed',checkAccount);
  window.addEventListener('pageshow',checkAccount);
  if (staff && !admin) {
    $('box').hidden=true;
    error('Wspólna skrzynka jest dostępna tylko dla administratorów.');
    return;
  }
  if (staff) {
    setupLimits();
    $('title').textContent='Wiadomości od kursantów';
    $('home').textContent='← Studio';$('home').href='/members/module/studio/';
    $('empty').querySelector('h2').textContent='Wspólna skrzynka';
    $('empty').querySelector('p').textContent='Wybierz rozmowę, aby zobaczyć pytanie i odpowiedzi całego zespołu.';
    $('filter').querySelector('[value=waiting]').textContent='Czekają na odpowiedź';
  } else {
    $('new').hidden=false;
    $('new').onclick=()=>compose();
  }
  if(admin) {
    $('switch').hidden=false;
    $('switch').textContent=staff?'Moje wiadomości':'Skrzynka zespołu';
    $('switch').href='/members/module/contact/'+(staff?'':'?staff=1');
  }
  $('back').onclick=()=>{viewVersion++;opening=false;$('rows').removeAttribute('aria-busy');thread=null;select('');$('search').focus();};
  $('reply').onsubmit=e=>{e.preventDefault();void mutate('reply');};
  $('text').oninput=()=>{
    drafts.set(selected,{uid:api.id(),text:$('text').value});
    $('send').disabled=!$('text').value.trim();
  };
  $('text').onkeydown=e=>{
    if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();$('reply').requestSubmit();}
  };
  $('close').onclick=()=>mutate('close');
  $('filter').onchange=()=>{offset=0;refresh();};
  $('search').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{offset=0;refresh();},280);};
  $('refresh').onclick=async()=>{await refresh();if(selected)await open(selected);};
  $('prev').onclick=()=>{offset=Math.max(0,offset-limit);refresh();$('rows').scrollTop=0;};
  $('next').onclick=()=>{offset+=limit;refresh();$('rows').scrollTop=0;};
  if(params.has('thread')) void open(params.get('thread'));
  else if (!staff&&params.has('internal')) {
    let ref;
    try{ref=JSON.parse(params.get('ref'));}catch{}
    compose(ref,params.get('internal'));
    const url=new URL(location.href);
    url.searchParams.delete('ref');url.searchParams.delete('internal');history.replaceState(null,'',url);
  }
  await refresh();
  let tick=0,polling=false;
  async function poll(force=false){
    if(ended||document.hidden||polling||busy||document.querySelector('dialog[open]'))return;
    polling=true;
    try {
      if(selected) await open(selected,true);
      if(force||++tick%4===0) await refresh(true);
    } finally {polling=false;}
  }
  document.addEventListener('visibilitychange',()=>poll(true));
  setInterval(()=>poll(),12000);
})();
