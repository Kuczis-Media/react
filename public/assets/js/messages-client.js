(function(root){
  'use strict';
  const base='/members/module/contact/';
  const errors={
    ACCOUNT_CHANGED:'Konto się zmieniło. Odśwież stronę.',
    ADMIN_REQUIRED:'Wspólna skrzynka jest dostępna tylko dla administratorów.',
    NOT_FOUND:'Nie znaleziono rozmowy.', CONFLICT:'Rozmowa się zmieniła. Odśwież ją i spróbuj ponownie.',
    LOCKED:'Brak dostępu do materiału.', BLOCK_DISABLED:'Autor wyłączył pytania w tym miejscu.',
    INVALID_REFERENCE:'Nie udało się rozpoznać materiału.', NOT_AVAILABLE:'Materiał jest niedostępny.',
    FULL:'Wątek osiągnął limit 250 wiadomości. Rozpocznij nową rozmowę.',
    SLOW_DOWN:'Wysłano wiele wiadomości. Spróbuj ponownie później.',
    LIMIT_REACHED:'Limit nowych pytań został wykorzystany. Nadal możesz odpowiadać w swoich rozmowach.',
    SETTINGS_CHANGED:'Inny administrator zmienił limity. Wczytaj je ponownie przed zapisem.',
    INVALID_LIMIT:'Podaj liczbę całkowitą od 0 do 9999.',
    INVALID_TEXT:'Wpisz wiadomość do 4000 znaków.'
  };
  const id=()=>crypto.randomUUID();
  const user=()=>root.ChemAuth?.getUser?.()?.id;
  let owner;
  async function post(data){
    await root.ChemAuth?.ready;
    owner ||= user();
    if (!owner || user()!==owner) throw Error(errors.ACCOUNT_CHANGED);
    const token=await root.ChemAuth.getAccessToken();
    if (user()!==owner) throw Error(errors.ACCOUNT_CHANGED);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try {
      const result=await fetch('/.netlify/functions/messages',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({...data,owner})});
      const out=await result.json();
      if (user()!==owner) throw Error(errors.ACCOUNT_CHANGED);
      if (!result.ok) {
        const message=errors[out.error]||(result.status===401?'Zaloguj się ponownie.':'Nie udało się połączyć ze skrzynką. Spróbuj ponownie.');
        throw Object.assign(Error(message),{code:out.error,quota:out.quota,status:result.status});
      }
      return out;
    } catch (e) {
      if (['AbortError','TypeError','SyntaxError'].includes(e.name)) throw Error('Brak połączenia ze skrzynką. Spróbuj ponownie.');
      throw e;
    } finally {clearTimeout(timer);}
  }
  const title=s=>String(s||'').replace(/\s+/g,' ').trim().slice(0,120);
  function url(ref,subject=''){
    const params=new URLSearchParams({internal:subject||'Pytanie o materiał'});
    if (ref) params.set('ref',JSON.stringify(ref));
    return base+'?'+params;
  }
  const drafts=new Map();
  function compose({ref,subject='',onSent}={}){
    subject=title(subject);
    const account=user();
    const key=JSON.stringify([account,ref,subject]);
    const progress=ref && ['lesson','presentation'].includes(ref.kind)
      ? root.ChemProgress?.flush?.()?.catch(()=>{}) : null;
    const dialog=document.createElement('dialog');
    dialog.className='mail-dialog';
    dialog.setAttribute('aria-labelledby','mail-compose-title');
    dialog.innerHTML=`<form>
      <header><h2 id="mail-compose-title">Zapytaj prowadzącego</h2><button type="button" aria-label="Zamknij">×</button></header>
      <p>Wiadomość zobaczą administratorzy platformy. Odpowiedź znajdziesz w swojej skrzynce.</p>
      <div class="mail-quota" role="status" hidden></div>
      <label>Temat<input name="subject" maxlength="120" placeholder="Czego dotyczy pytanie?"></label>
      <label>Wiadomość<textarea name="text" rows="5" required maxlength="4000" placeholder="Napisz, w czym możemy pomóc…"></textarea></label>
      <small role="alert"></small>
      <footer><a href="/members/module/contact/" target="_blank" rel="noopener">Moje wiadomości ↗</a><button type="submit">Wyślij</button></footer>
    </form>`;
    const form=dialog.firstElementChild, {text,subject:topic}=form.elements;
    const submit=form.querySelector('button[type=submit]'),cancel=form.querySelector('header button'),status=form.querySelector('small');
    const draft=drafts.get(key);
    function accountChanged(event){
      if(event.detail?.authenticated && account===user())return;
      drafts.clear();sent=true;dialog.close();
    }
    root.addEventListener('chem-auth-user-changed',accountChanged);
    text.value=draft?.text||'';
    topic.value=draft?.subject??subject;
    if(ref) {
      const note=document.createElement('p');
      note.className='mail-location';
      note.textContent='Dołączymy odnośnik do tego miejsca w materiale.';
      form.querySelector('p').after(note);
    }
    const panel=form.querySelector('.mail-quota');
    let uid=draft?.uid||id(),sent=false,checking=0,retry=draft?.retry||false,blocked=false;
    function showQuota(quota) {
      panel.replaceChildren();
      panel.hidden=!quota?.length;
      blocked=!!quota?.some(row=>!row.remaining);
      submit.disabled=blocked&&!retry;
      if (panel.hidden) return;
      const periods={daily:'Dzień',weekly:'Tydzień',monthly:'Miesiąc'};
      for (const scope of ['global','button']) {
        const rows=quota.filter(row=>row.scope===scope);
        if (!rows.length) continue;
        const heading=document.createElement('strong');
        heading.textContent=scope==='global'?'Pozostałe pytania łącznie':'Z tego przycisku';
        panel.append(heading);
        for (const row of rows) {
          const line=document.createElement('div');
          const reset=row.reset.split('-').reverse().join('.');
          line.textContent=periods[row.period]+' · '+row.remaining+' z '+row.limit+' · od '+reset;
          panel.append(line);
        }
      }
      const help=document.createElement('div');
      help.textContent='Podane daty oznaczają odnowienie limitu o północy czasu polskiego.';
      panel.append(help);
      if (blocked) {
        const note=document.createElement('strong'),refresh=document.createElement('button');
        note.textContent=retry?'Sprawdź, czy poprzednia wysyłka dotarła, klikając „Wyślij ponownie”.':errors.LIMIT_REACHED;
        refresh.type='button';refresh.textContent='Sprawdź ponownie';refresh.onclick=checkQuota;
        panel.append(note,refresh);
      }
    }
    async function checkQuota() {
      if(sent || text.readOnly)return;
      const version=++checking;
      try {
        await progress;
        if(version!==checking || sent || !dialog.open)return;
        const {quota}=await post({action:'quota',ref});
        if(version===checking && !sent && dialog.open) showQuota(quota);
      } catch {
        if(version===checking && dialog.open && !sent) {
          panel.hidden=false;
          panel.textContent='Nie udało się pobrać limitów. Sprawdzimy je przy wysyłaniu.';
          blocked=submit.disabled=false;
        }
      }
    }
    if (retry) submit.textContent='Wyślij ponownie';
    form.oninput=()=>{
      if (retry) {retry=false;submit.disabled=blocked;submit.textContent='Wyślij';void checkQuota();}
      uid=id();status.textContent='';text.setCustomValidity('');
    };
    cancel.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(text.readOnly&&!sent)e.preventDefault();};
    dialog.onclose=()=>{
      root.removeEventListener('chem-auth-user-changed',accountChanged);
      if (!sent && account===user() && (text.value || topic.value!==subject)) drafts.set(key,{uid,text:text.value,subject:topic.value,retry});
      else drafts.delete(key);
      dialog.remove();
    };
    dialog.addEventListener('keydown',e=>{
      e.stopPropagation();
      if (!sent&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)) {e.preventDefault();form.requestSubmit();}
    });
    form.onsubmit=async e=>{
      e.preventDefault();
      if (sent||submit.disabled) return;
      if(!account || account!==user()){status.textContent=errors.ACCOUNT_CHANGED;return;}
      if (!text.value.trim()){text.setCustomValidity('Wpisz wiadomość.');text.reportValidity();return;}
      status.textContent='';
      checking++;
      submit.disabled=cancel.disabled=text.readOnly=topic.readOnly=true;
      submit.textContent='Wysyłanie…';
      try {
        await progress;
        if(sent || !dialog.open)return;
        const {thread}=await post({action:'start',ref,subject:topic.value,text:text.value,uid});
        sent=true;
        drafts.delete(key);
        if(onSent){dialog.close();onSent(thread);return;}
        form.querySelector('h2').textContent='Pytanie wysłane';
        form.querySelector('p').textContent='Możesz wrócić do nauki. Odpowiedź pojawi się w sekcji Wiadomości w panelu kursanta.';
        form.querySelectorAll('label,.mail-location,.mail-quota').forEach(el=>el.remove());
        const link=form.querySelector('a');
        link.href=base+'?thread='+thread.id;
        link.textContent='Otwórz rozmowę ↗';
        cancel.disabled=false;submit.disabled=false;submit.type='button';
        submit.textContent='Wróć do nauki';submit.onclick=()=>dialog.close();submit.focus();
      } catch(error) {
        submit.disabled=cancel.disabled=text.readOnly=topic.readOnly=false;
        retry=!error.status||error.status>=500||error.status===409;
        submit.textContent='Wyślij ponownie';
        if (error.quota) showQuota(error.quota);
        else status.textContent=error.message;
      }
    };
    (document.fullscreenElement||document.body).append(dialog);
    dialog.showModal();
    (topic.value?text:topic).focus();
    void checkQuota();
  }
  function bind(link,ref,subject=''){
    if (!ref) {
      link.removeAttribute('href');
      link.setAttribute('aria-disabled','true');
      link.title='Wysyłanie pytań jest dostępne w opublikowanym materiale.';
      link.onclick=e=>e.preventDefault();
      return link;
    }
    subject=title(subject);
    link.href=url(ref,subject);
    link.addEventListener('click',e=>{
      if (e.ctrlKey||e.metaKey||e.shiftKey||link.target==='_blank') {
        if (['lesson','presentation'].includes(ref.kind)) void root.ChemProgress?.flush?.()?.catch(()=>{});
        return;
      }
      e.preventDefault(); e.stopPropagation();
      compose({ref,subject});
    });
    return link;
  }
  function button(ref,title){
    const link=document.createElement('a');
    link.className='mail-question';
    link.textContent='Zapytaj prowadzącego';
    return bind(link,ref,title);
  }
  root.ChemMessages={post,compose,button,bind,id};
  async function badge(){
    const link=document.getElementById('mail-dashboard');
    const staff=document.getElementById('mail-staff-count');
    if (!link && !staff) return;
    try {
      if(staff) {
        await root.ChemAuth?.ready;
        if(!root.ChemAuth?.getUser?.()?.app_metadata?.roles?.includes('admin'))return;
        const {unread}=await post({action:'count',staff:true});
        staff.textContent=String(unread);
        staff.setAttribute('aria-label','Nieprzeczytane rozmowy · '+unread);
        staff.title='Nieprzeczytane rozmowy · '+unread;
        staff.hidden=!unread;
        return;
      }
      const {unread}=await post({action:'count'});
      link.querySelector('small').textContent=unread?'Nieprzeczytane rozmowy · '+unread:'Kontakt z prowadzącymi';
      link.classList.toggle('has-unread',unread>0);
    } catch {}
  }
  root.addEventListener('pageshow',badge);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)badge();});
})(window);
