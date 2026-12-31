(function() {
  'use strict';
  const M=NotebookModel, api=ChemNotebook, $=id=>document.getElementById(id);
  const items=new Map(), sets=new Map(), sessions=new Map(), selected=new Set();
  const tabs={all:'Wszystkie',lesson:'Lekcje',presentation:'Prezentacje',question:'Pytania',card:'Fiszki',sets:'Moje zestawy',history:'Historia',stats:'Statystyki'};
  const scopes={all:'Wszystkie',pending:'Do powtórki',wrong:'Błędne',mastered:'Opanowane',today:'Na dziś'};
  let cfg,prefs,plan,admin,tab='all',filters={},page=0,grid=false,found=[],index=0,searchTimer,loading=false,pending=0;
  const pageSize=24;
  const all=()=>[...items.values()], unique=a=>[...new Set(a.filter(Boolean))];
  const stamp=t=>t?new Date(t).toLocaleDateString('pl-PL'):'—';
  const pc=(a,b)=>b?Math.round(a*100/b)+'%':'—';
  const priority=(a,b)=>M.priority(b)-M.priority(a)||(a.last||0)-(b.last||0);
  const sum=(rows,key)=>rows.reduce((n,r)=>n+(Number(r[key])||0),0);
  const belongs=(r,t)=>t==='all'||(['lesson','presentation'].includes(t)?r.ref.kind===t:r.type===t);
  const active=()=>selected.size?all().filter(r=>selected.has(r.id)):found;
  function el(tag,text,cls) {
    const n=document.createElement(tag);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function line(...nodes){const n=el('div',null,'line');n.append(...nodes.filter(Boolean));return n;}
  function btn(label,fn,cls='',title='') {
    const b=el('button',label,cls);
    b.type='button';
    if(title){b.title=title;b.setAttribute('aria-label',title);}
    b.onclick=async()=>{
      try{await fn(b);} catch(e){api.toast(e.message);}
    };
    return b;
  }
  function field(label,control) {
    const l=el('label',label);l.append(control);return l;
  }
  function input(value='',type='text',min,max) {
    const n=el('input');n.type=type;n.value=value??'';
    if(min!=null)n.min=min;
    if(max!=null)n.max=max;
    return n;
  }
  function check(label,value=false) {
    const n=el('label',null,'check'), c=input('1','checkbox');
    c.checked=value;n.append(c,label);n.box=c;return n;
  }
  function select(options,value,empty) {
    const s=el('select');
    if(empty)s.add(new Option(empty,''));
    for(const [id,label] of (Array.isArray(options)?options.map(o=>[o,o]):Object.entries(options))) s.add(new Option(label,id));
    if(value!=null)s.value=value;
    return s;
  }
  const dialog=$('modal');
  let onDismiss;
  function dismiss(){
    const finish=onDismiss;onDismiss=null;finish?.();
  }
  function close(){dismiss();dialog.close();}
  dialog.addEventListener('close',()=>{if(!dialog.open)dismiss();});
  dialog.addEventListener('cancel',dismiss);
  function modal(title,...body) {
    if(dialog.open)close();
    const h=el('h2',title);h.id='modal-heading';
    const bar=line(h,btn('×',close,'flat close','Zamknij'));bar.classList.add('bar');
    dialog.replaceChildren(bar,...body.filter(Boolean));dialog.showModal();dialog.scrollTop=0;
  }
  const muted=t=>el('p',t,'muted');
  function saveDoc(action,data) {api.push({...data,action});}
  const indexRow=r=>{if(r.mastered&&r.due&&r.due<=Date.now())r.mastered=false;r.search=M.search(r);r.random=Math.random();items.set(r.id,r);return r;};
  const media=(r,image,variant='')=>{
    const ref=image.ref,shared=ref.startsWith('assets/shared/'),bank=ref.startsWith('bank-photos/');
    return ChemContentLibrary.readMediaBlob({scope:shared?'shared':'local',materialKind:shared?'':bank?'question_bank':r.kind,
      materialId:shared?'':bank?'question-bank.json':image.owner||r.file,reference:ref,repositoryId:image.repositoryId||r.repo,variant});
  };
  const previews=new Map();
  const lazy=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) if(isIntersecting) {
      lazy.unobserve(target);
      const r=items.get(target.dataset.id);
      if(!r?.image)continue;
      const image=r.image;
      media(r.ref,image,'thumbnail').catch(()=>media(r.ref,image)).then(blob=>{
        if(target.isConnected) {
          const url=URL.createObjectURL(blob);previews.set(target,url);target.src=url;
        }
      }).catch(()=>target.remove());
    }
  },{rootMargin:'100px'});
  function clearImages(){lazy.disconnect();for(const url of previews.values())URL.revokeObjectURL(url);previews.clear();}
  function sourceLink(r) {
    if(r.ref.kind==='generated')return;
    const a=el('a','Otwórz w źródle');
    a.target='_blank';a.rel='noopener';a.href=M.url(r.ref)+(r.type==='card'?'&study=all&cards='+encodeURIComponent(r.ref.step+(r.ref.part?'/'+r.ref.part:'')):'');
    return a;
  }
  function open(r){return player.open(r);}
  function review(rows,name='Powtórka',count=prefs.daily,minutes=0) {
    if(!rows.length) return api.toast('Brak materiałów do powtórki w tym zakresie.');
    player.start(rows.slice(0,count),{mode:'mixed',name,minutes,feedback:true,back:true});
  }
  function runWrong(){
    const rows=active().filter(M.mistake).sort(priority);
    if(!rows.length)return api.toast('Nie ma błędów w tym wyborze.');
    review(rows,'Powtórka błędów');
  }
  function heading() {
    const rows=all(),counts={all:rows.length,pending:0,wrong:0,mastered:0,today:0};
    for(const r of rows){
      counts[r.mastered?'mastered':'pending']++;
      if(M.mistake(r))counts.wrong++;
      if(M.isDue(r))counts.today++;
    }
    $('counts').replaceChildren(...Object.entries(scopes).map(([id,title])=>{
      const b=btn('',()=>{tab='all';filters={scope:id==='all'?'':id};page=0;render();},'count');
      b.title=title;
      b.dataset.short={all:'Razem',pending:'Do nauki',wrong:'Błędy',mastered:'Umiem',today:'Dziś'}[id];
      b.append(el('strong',counts[id]),el('span',title));b.setAttribute('aria-pressed',String((filters.scope||'all')===id));
      return b;
    }));
    const choose=id=>{tab=id;filters={};page=0;render();};
    const mobile=select({});
    mobile.setAttribute('aria-label','Widok zeszytu');
    mobile.onchange=()=>choose(mobile.value);
    $('tabs').replaceChildren(mobile,...Object.entries(tabs).map(([id,title])=>{
      const size=id==='sets'?sets.size:id==='history'?sessions.size:id==='stats'?null:rows.filter(r=>belongs(r,id)).length;
      mobile.add(new Option(title+(size==null?'':' ('+size+')'),id,false,tab===id));
      const b=btn(title,()=>choose(id),'flat');
      if(size!=null)b.append(el('span',size));
      if(tab===id)b.setAttribute('aria-current','page');
      return b;
    }));
    $('actions').replaceChildren(...[btn('Rozpocznij powtórkę',()=>review([...active()].sort(priority)),'primary'),
      cfg.tests&&btn('Utwórz test',()=>player.wizard(active())),btn('Powtórz błędy',runWrong),btn('Przed egzaminem',planner)].filter(Boolean));
    const last=[...sessions.values()].filter(s=>!s.done).sort((a,b)=>b.start-a.start)[0];
    $('resume').replaceChildren();
    if(last)$('resume').append(line(el('strong',last.name),muted((last.index+1)+' z '+last.count),btn('Kontynuuj',()=>player.resume(last.id))));
    $('tools').replaceChildren(btn('Odśwież',reload,'flat'),btn('Ustawienia',preferences,'flat'));
    if(admin)$('tools').append(btn('Studio',configuration,'flat','Zarządzaj zeszytem w Studio'));
    for(const [i,path] of ['M20 5v6h-6 M4 19v-6h6 M20 11a8 8 0 0 0-15-3 M4 13a8 8 0 0 0 15 3',
      'M4 7h3m5 0h8M4 17h8m5 0h3M7 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M12 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0'].entries()){
      const button=$('tools').children[i];
      button.title=button.textContent;
      button.setAttribute('aria-label',button.title);
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
      icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
      const p=document.createElementNS(icon.namespaceURI,'path');p.setAttribute('d',path);icon.append(p);button.prepend(icon);
    }
    $('book').classList.toggle('empty',!items.size);
    for(const button of $('actions').children)button.disabled=!items.size;
    if(last&&!cfg.tests&&last.options?.mode!=='mixed')$('resume').replaceChildren();
  }
  function controls(){
    const search=input(filters.query,'search');search.placeholder='Szukaj w zeszycie';search.setAttribute('aria-label','Szukaj');
    search.oninput=()=>{filters.query=search.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=0;list();},130);};
    const sort=select({...filters.set?{set:'Kolejność zestawu'}:{},new:'Ostatnio zapisane',old:'Najstarsze',errors:'Najwięcej błędów',success:'Najniższa skuteczność',last:'Najdawniej powtarzane',next:'Najbliższa powtórka',name:'Alfabetycznie',random:'Losowo'},filters.sort);
    sort.setAttribute('aria-label','Sortowanie');sort.onchange=()=>{filters.sort=sort.value;page=0;list();};
    const count=Object.keys(filters).filter(k=>filters[k]&&!['query','sort'].includes(k)).length;
    const clear=btn('Wyczyść',()=>{filters={};page=0;render();},'flat');
    const sync=()=>{clear.hidden=!(count||search.value||sort.value!=='new');};
    search.addEventListener('input',sync);sort.addEventListener('change',sync);sync();
    $('filters').append(line(search,btn('Filtry'+(count?' · '+count:''),()=>filterModal()),sort,btn(grid?'Lista':'Kafelki',()=>{grid=!grid;render();}),clear));
    if(filters.set && sets.has(filters.set))$('filters').append(el('h2',sets.get(filters.set).name));
  }
  function filterModal(initial=filters,onApply) {
    const fields={},form=el('div',null,'form'),rows=all();
    const values=key=>unique(rows.map(r=>r[key])).sort();
    const sources=new Map();
    for(const r of rows)sources.set([r.ref.kind,r.ref.repo,r.ref.file].join('/'),M.types[r.ref.kind]+' · '+r.source+' ('+r.ref.file+')');
    for(const [k,label,options] of [
      ['set','Zestaw',Object.fromEntries([...sets].map(([id,s])=>[id,s.name]))],['kind','Źródło',M.types],['type','Rodzaj',M.categories],
      ['course','Kurs',values('course')],['section','Dział',values('section')],['source','Materiał',Object.fromEntries(sources)],
      ['tag','Tag',unique(rows.flatMap(r=>r.tags||[])).sort()],['reason','Przyczyna',M.reasons],['difficulty','Trudność',{hard:'Trudne',regular:'Pozostałe'}],
      ['status','Status',['Nowe','Do nauki','W trakcie nauki','Do powtórki','Opanowane']],['mode','Sposób zapisu',{manual:'Ręcznie',auto:'Automatycznie'}],
      ['scope','Zakres',{pending:'Nieopanowane',wrong:'Błędne',mastered:'Opanowane',today:'Na dziś'}],['bad','Minimum błędów'],['from','Zapisano od'],['to','Zapisano do'],['due','Powtórka do']
    ]) {
      const n=options?select(options,initial[k],'Dowolne'):input(initial[k],k==='bad'?'number':'date',k==='bad'?0:undefined);
      fields[k]=n;form.append(field(label,n));
    }
    function apply(f) {
      close();if(onApply)return onApply(f);
      filters=f;page=0;render();
    }
    modal('Wybierz materiały',form,line(btn('Zastosuj',()=>{
      const f={...initial};for(const [k,n] of Object.entries(fields))f[k]=n.value;
      if(f.set)f.sort='set';else if(f.sort==='set')delete f.sort;
      apply(f);
    },'primary'),btn('Wyczyść',()=>apply({}))));
  }
  function filtered(f=filters,t=tab) {
    const set=f.set && sets.get(f.set);
    return M.filter(all().filter(r=>belongs(r,t)),f,set?new Map(set.ids.map((id,i)=>[id,i])):null);
  }
  function selection() {
    const n=$('selection');
    const toggle=found.length && found.every(r=>selected.has(r.id));
    n.replaceChildren(muted('Wyniki · '+found.length));
    if(found.length)n.append(btn(toggle?'Odznacz wyniki':'Zaznacz wszystkie wyniki',()=>{
      for(const r of found) if(toggle)selected.delete(r.id);else selected.add(r.id);
      list();
    },'flat'));
    if(selected.size){
      n.append(el('strong','Wybrano '+selected.size),btn('Do zestawu',()=>addSet([...selected])));
      if(cfg.tests)n.append(btn('Do testu',()=>player.wizard(active())));
      n.append(btn('Odznacz',()=>{selected.clear();list();},'flat'));
    }
  }
  function card(r){
    const row=el('article',null,'entry'),box=el('div',null,'summary'),mark=input('1','checkbox');
    mark.checked=selected.has(r.id);mark.setAttribute('aria-label','Zaznacz '+r.title);
    mark.onchange=()=>{if(mark.checked)selected.add(r.id);else selected.delete(r.id);selection();};
    row.append(mark);
    if(r.image){
      const img=el('img');img.dataset.id=r.id;img.alt=r.image.alt||'';img.loading='lazy';row.append(img);lazy.observe(img);
    }
    const title=btn(r.title||'Otwórz materiał',()=>open(r),'entry-title');
    box.append(el('small',[M.categories[r.type]||M.types[r.ref.kind],r.number?'nr '+r.number:'',r.source,r.course].filter(Boolean).join(' · ')),title);
    const snippet=r.text?.startsWith(r.title)?r.text.slice(r.title.length).trim():r.text;
    if(snippet&&r.type!=='card'&&r.type!=='question')box.append(el('p',snippet,'clip'));
    if(r.note)box.append(el('p',r.note,'note clip'));
    const meta=line(el('span',M.status(r),r.mastered?'ok':r.hard?'bad':''),
      r.bad?el('span','Błędy · '+r.bad):null,el('span',stamp(r.created)),r.tags?.length?el('span',r.tags.slice(0,3).join(' · ')):null);
    meta.classList.add('meta');box.append(meta);
    row.append(box,line(btn('Otwórz',()=>open(r)),btn('•••',()=>more(r),'flat','Więcej opcji · '+r.title)));
    return row;
  }
  function paginate(rows,renderRow) {
    const count=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(page,count-1);
    $('rows').replaceChildren(...rows.slice(page*pageSize,(page+1)*pageSize).map(renderRow));
    const pages=$('pages');pages.replaceChildren();
    if(count>1) {
      const go=p=>{page=p;render();$('tabs').scrollIntoView();};
      const prev=btn('← Poprzednia',()=>go(page-1)),next=btn('Następna →',()=>go(page+1));
      prev.disabled=!page;next.disabled=page+1===count;
      const number=input(page+1,'number',1,count);number.setAttribute('aria-label','Strona');number.onchange=()=>{if(number.checkValidity()&&number.value)go(+number.value-1);};
      pages.append(prev,number,' z '+count,next);
    }
  }
  function list() {
    clearImages();found=filtered();selection();
    $('rows').className=grid?'grid':'';
    paginate(found,card);
    if(!found.length)$('rows').append(muted('Brak wyników. Zmień filtry lub wyszukiwane słowa.'));
  }
  function render() {
    clearTimeout(searchTimer);clearImages();heading();
    for(const id of ['filters','selection','pages','rows'])$(id).replaceChildren();
    $('rows').className='';found=all();
    if(tab==='sets')return renderSets();
    if(tab==='history')return history();
    if(tab==='stats')return statistics();
    if(!items.size){
      const empty=el('section',null,'panel welcome');
      empty.append(el('h2','Zapisz pierwszy materiał'),muted('Otwórz lekcję, prezentację, quiz albo fiszkę. Kliknij zakładkę przy slajdzie lub pytaniu, żeby wrócić do niego tutaj.'));
      const link=el('a','Przejdź do materiałów →');link.href='/members/';
      empty.append(line(link,cfg.automatic&&btn('Wybierz, które błędy zapisywać',preferences)));
      $('rows').append(empty);return;
    }
    controls();list();
  }
  function mark(r,state) {
    api.push({action:'mark',ref:r.ref,state});r.mastered=state==='mastered';r.hard=state==='hard';r.due=r.mastered?null:Date.now();
    close();render();
  }
  function more(r){
    const actions=line(btn('Powtórz',()=>{close();review([r]);},'primary'),sourceLink(r),btn('Do zestawu',()=>addSet([r.id])),
      btn('Notatka i historia',()=>note(r)),btn('Opanowane',()=>mark(r,'mastered')),btn('Trudne',()=>mark(r,'hard')),btn('Wróć do nauki',()=>mark(r,'reset')));
    if(cfg.tests)actions.append(btn('Dodaj do testu',()=>{selected.add(r.id);close();selection();player.wizard(active());}));
    if(filters.set)actions.append(btn('Usuń z zestawu',()=>{
      const s=sets.get(filters.set);saveSet({...s,ids:s.ids.filter(id=>id!==r.id)});
    }));
    actions.append(btn('Usuń z zeszytu',()=>{
      if(!confirm('Usunąć ten wpis z notatką i statystykami?'))return;
      api.push({action:'remove',ref:r.ref});items.delete(r.id);selected.delete(r.id);
      close();render();
    },'danger'));
    modal(r.title,muted([r.source,r.section,r.course,...(r.tags||[]),r.mode==='auto'?'Automatycznie':'Ręcznie'].filter(Boolean).join(' · ')),actions);
  }
  function note(r) {
    const n=el('textarea');n.value=r.note||'';n.maxLength=8000;n.rows=6;
    const reason=select(M.reasons,r.reason,'Bez oznaczenia'),preview=el('div',null,'note'),info=muted('');
    let timer;
    function draw(){
      preview.replaceChildren();
      for(const part of n.value.split(/(\*\*[^*\n]+\*\*)/)) {
        if(part.startsWith('**')&&part.endsWith('**'))preview.append(el('strong',part.slice(2,-2)));
        else preview.append(part.replace(/^- /gm,'• '));
      }
      window.MathJax?.typesetPromise?.([preview]).catch(()=>{});
    }
    function save(){
      clearTimeout(timer);
      if(n.value===(r.note||'')&&reason.value===(r.reason||''))return;
      r.note=n.value;r.reason=reason.value;r.search=M.search(r);
      api.push({action:'note',ref:r.ref,note:r.note,reason:r.reason});draw();
    }
    n.oninput=reason.onchange=()=>{clearTimeout(timer);timer=setTimeout(save,500);};
    modal('Notatka i historia',field('Przyczyna błędu',reason),field('Prywatna notatka',n),muted('Zapis automatyczny · **pogrubienie**, lista od „- ”, wzór \\(x^2\\)'),preview,
      muted('Poprawne '+r.good+' · Błędy '+r.bad+' · Skuteczność '+pc(r.good,r.good+r.bad)+' · Pierwszy błąd '+stamp(r.firstError)+' · Następna powtórka '+stamp(r.due)),info,btn('Gotowe',close));
    draw();
    const persist=()=>{save();void api.flush(true);};
    window.addEventListener('pagehide',persist);
    onDismiss=()=>{
      window.removeEventListener('pagehide',persist);save();
      if($('player').hidden)render();
      else {
        const stage=$('player').querySelector('.stage'),shown=stage?.querySelector('.student-note');
        if(shown)shown.textContent=r.note;
        else if(stage&&r.note)stage.append(el('p',r.note,'note student-note'));
      }
    };
    api.post({action:'item',ref:r.ref}).then(x=>{
      const describe=value=>window.ChemScored?.display(x.data,value)||JSON.stringify(value);
      info.textContent=(x.lastWrong!=null?'Ostatni błąd · '+describe(x.lastWrong)+'\n':'')+
        (x.answer!=null&&JSON.stringify(x.answer)!==JSON.stringify(x.lastWrong)?'Ostatnia odpowiedź · '+describe(x.answer)+'\n':'')+x.timeline.map(t=>stamp(t.at)+' · '+(t.correct==null?['','Nie pamiętam','Jeszcze powtórzę','Umiem','Łatwe'][t.grade]:t.correct?'Poprawnie':'Błąd')).join('\n');
    }).catch(()=>info.textContent='Źródło niedostępne. Notatka pozostaje dostępna.');
  }

  function saveSet(s) {
    if(!s.name.trim())return api.toast('Podaj nazwę zestawu.');
    saveDoc('set',s);
    if(s.removed)sets.delete(s.id);else sets.set(s.id,s);
    close();if($('player').hidden)render();
  }
  function editSet(s={},ids=[]) {
    const name=input(s.name||''),text=el('textarea'),color=input(s.color||'#157567','color');
    name.maxLength=180;text.maxLength=800;text.value=s.description||'';
    const list=el('div',null,'order'),ordered=unique([...(s.ids||[]),...ids]);
    let dragging,offset=0;
    function move(i,j){
      if(j<0||j>=ordered.length||i===j)return;
      ordered.splice(j,0,...ordered.splice(i,1));offset=Math.floor(j/30)*30;draw();
    }
    function draw(){
      if(offset>=ordered.length)offset=Math.max(0,offset-30);
      list.replaceChildren();
      ordered.slice(offset,offset+30).forEach((id,k)=>{
        const i=k+offset;
        const row=line(el('span',(i+1)+'. '+(items.get(id)?.title||'Brak materiału')),
          btn('↑',()=>move(i,i-1),'flat','Przesuń wyżej'),btn('↓',()=>move(i,i+1),'flat','Przesuń niżej'),
          btn('×',()=>{ordered.splice(i,1);draw();},'flat','Usuń z zestawu'));
        row.draggable=true;row.ondragstart=e=>{dragging=i;e.dataTransfer.setData('text/plain',id);};
        row.ondragover=e=>e.preventDefault();row.ondrop=e=>{e.preventDefault();if(Number.isInteger(dragging))move(dragging,i);};
        row.ondragend=()=>{dragging=null;};list.append(row);
      });
      if(offset)list.append(btn('Poprzednie',()=>{offset-=30;draw();}));
      if(offset+30<ordered.length)list.append(btn('Dalej',()=>{offset+=30;draw();}));
    }
    draw();
    modal(s.id?'Edytuj zestaw':'Nowy zestaw',field('Nazwa',name),field('Opis',text),field('Kolor',color),list,
      btn('Zapisz zestaw',()=>saveSet({id:s.id||crypto.randomUUID(),ids:ordered,name:name.value.trim(),description:text.value,color:color.value}),'primary'));
  }
  function addSet(ids){
    const choices=el('div',null,'stack');
    for(const s of sets.values())choices.append(btn(s.name,()=>saveSet({...s,ids:unique([...s.ids,...ids])})));
    modal('Dodaj do zestawu',btn('Nowy zestaw',()=>editSet({},ids),'primary'),choices);
  }
  function renderSets(){
    $('filters').append(btn('Nowy zestaw',()=>editSet({},[...selected]),'primary'));
    paginate([...sets.values()],s=>{
      const rows=s.ids.map(id=>items.get(id)).filter(Boolean);
      const n=el('article',null,'panel');n.style.borderLeft='4px solid '+s.color;
      const last=rows.reduce((t,r)=>Math.max(t,r.last||0),0);
      n.append(btn(s.name,()=>{tab='all';filters={set:s.id,sort:'set'};page=0;render();},'entry-title'),
        muted(s.description),muted(rows.length+' materiałów · Opanowane '+pc(rows.filter(r=>r.mastered).length,rows.length)+' · Ostatnia powtórka '+stamp(last)),
        line(rows.length&&btn('Powtórz',()=>review(rows,s.name,rows.length)),rows.length&&cfg.tests&&btn('Test',()=>player.wizard(rows)),
          btn('Edytuj',()=>editSet(s)),btn('Duplikuj',()=>editSet({...s,id:null,name:s.name+' · kopia'})),
          btn('Usuń',()=>{if(confirm('Usunąć zestaw? Materiały zostaną w zeszycie.'))saveSet({...s,removed:true});},'danger')));
      return n;
    });
    if(!sets.size)$('rows').append(muted('Zaznacz materiały i wybierz „Do zestawu”. Materiał może należeć do kilku zestawów.'));
  }
  function history() {
    paginate([...sessions.values()].sort((a,b)=>b.start-a.start),s=>{
      const n=el('article',null,'panel');
      n.append(el('strong',s.name),muted(stamp(s.start)+' · '+s.count+' pozycji · '+Math.ceil(s.elapsed/60000)+' min · '+(s.done?(s.max?'Wynik '+pc(s.earned,s.max)+' · Błędy '+s.wrong:'Zakończono'):'W trakcie')),
        btn(s.done?'Zobacz wynik':'Kontynuuj',()=>player.resume(s.id)));
      return n;
    });
    if(!sessions.size)$('rows').append(muted('Tutaj znajdziesz rozpoczęte powtórki i wyniki testów.'));
  }
  function chart(title,groups) {
    const box=el('section',null,'panel');box.append(el('h3',title));
    for(const [label,{good,bad}] of groups) {
      const meter=el('progress');meter.value=good;meter.max=good+bad;
      box.append(line(el('span',label),meter,el('small',pc(good,good+bad)+' · '+bad+' bł.')));
    }
    return box;
  }
  function statistics(){
    const rows=all(),history=[...sessions.values()],host=$('rows'),good=sum(rows,'good'),bad=sum(rows,'bad');
    host.append(el('h2','Postępy w nauce'),muted(sum(rows,'reviews')+' powtórek · '+Math.round(sum(history,'elapsed')/60000)+' min w sesjach · Skuteczność '+pc(good,good+bad)));
    const dates=history.filter(h=>h.done&&h.max).sort((a,b)=>b.end-a.end).slice(0,12);
    if(dates.length)host.append(chart('Ostatnie testy · zdobyte punkty',dates.map(h=>[stamp(h.end)+' · '+h.name,{good:h.earned,bad:h.max-h.earned}])));
    if(!good&&!bad)return host.append(muted('Po sprawdzeniu pierwszych odpowiedzi pojawi się tu analiza błędów.'));
    for(const [key,title] of [['course','Kursy'],['section','Najtrudniejsze działy'],['type','Rodzaje materiałów'],['reason','Przyczyny błędów']]){
      const groups=new Map();
      for(const row of rows) {
        const name=key==='type'?M.categories[row.type]:row[key];if(!name||!row.good&&!row.bad)continue;
        if(!groups.has(name))groups.set(name,{good:0,bad:0});
        const g=groups.get(name);g.good+=row.good;g.bad+=row.bad;
      }
      if(groups.size)host.append(chart(title,[...groups].sort((a,b)=>b[1].bad-a[1].bad).slice(0,15)));
    }
    host.append(el('h3','Najwięcej błędów'));
    for(const r of rows.filter(r=>r.bad).sort((a,b)=>b.bad-a.bad).slice(0,8))host.append(card(r));
  }
  function preferences(){
    const checks={},fields={},form=el('div',null,'form'),auto=el('div',null,'stack');
    const daily=input(prefs.daily,'number',1,500);
    if(cfg.automatic)for(const [k,v] of Object.entries(M.auto)){checks[k]=check(v,prefs.auto[k]);auto.append(checks[k]);}
    form.append(field('Dzienny cel powtórek',daily));
    const labels={againMinutes:'Nie pamiętam (minuty)',hardMinutes:'Trudne (minuty)',goodDays:'Umiem (dni)',easyDays:'Łatwe (dni)',intervalMultiplier:'Mnożnik',maxIntervalDays:'Maksymalny odstęp (dni)'};
    for(const [k,limits] of Object.entries(ChemStudyScheduler.SETTINGS_LIMITS)){
      fields[k]=input(prefs.schedule[k],'number',...limits);
      if(k==='intervalMultiplier')fields[k].step='0.1';
      form.append(field(labels[k],fields[k]));
    }
    modal('Ustawienia powtórek',cfg.automatic&&el('h3','Automatycznie zapisuj'),auto,el('h3','Odstępy w zeszycie'),form,btn('Zapisz',()=>{
      const schedule=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,+v.value]));
      if(!daily.value||!daily.reportValidity()||!ChemStudyScheduler.validSettings(schedule))return api.toast('Sprawdź zakresy i rosnącą kolejność odstępów.');
      prefs={daily:+daily.value,schedule,auto:Object.fromEntries(Object.entries(checks).map(([k,v])=>[k,v.box.checked]))};
      saveDoc('preferences',prefs);close();
    },'primary'));
  }
  function planner(){
    const p=plan||{},date=input(p.date||'','date',M.day()),name=input(p.name||'Egzamin'),count=input(p.count||prefs.daily,'number',1,500),minutes=input(p.minutes||30,'number',1,720);
    const form=el('div',null,'form'),options=el('div',null,'stack'),choices=new Map(),progress=muted('');
    for(const s of sets.values()){const choice=check(s.name,p.sets?.includes(s.id));choices.set(s.id,choice.box);options.append(choice);}
    const ids=()=>[...choices].filter(([,n])=>n.checked).map(([id])=>id);
    function scope(){
      const groups=ids(),within=new Set(groups.flatMap(id=>sets.get(id).ids));
      return all().filter(r=>!groups.length||within.has(r.id)).sort(priority);
    }
    function update(){
      const rows=scope(),left=rows.filter(r=>!r.mastered).length,days=Math.max(1,Math.ceil((Date.parse(date.value)-Date.parse(M.day()))/86400000)||1);
      const done=rows.filter(r=>r.last&&M.day(r.last)===M.day()).length;
      progress.textContent='Opanowane '+(rows.length-left)+' z '+rows.length+' · Dzisiaj '+done+' z '+count.value+
        (date.value?' · Pozostało '+days+' dni. '+Math.ceil(left/days)+' materiałów dziennie do opanowania.':'');
    }
    form.append(field('Nazwa egzaminu',name),field('Termin',date),field('Pytania dziennie',count),field('Minuty dziennie',minutes));
    form.oninput=options.onchange=update;update();
    function start(n,title,limit,hard=false) {
      const sorted=scope().filter(r=>!hard||r.hard||M.mistake(r));
      const rows=sorted.filter(r=>!r.mastered&&(!r.last||M.day(r.last)!==M.day()));
      if(!sorted.length)return api.toast('Brak pasujących materiałów.');
      close();review(rows.length?rows:sorted,title,limit,n);
    }
    modal('Przed egzaminem',progress,line(...[5,15,30,60].map(n=>btn(n+' min',()=>start(n,'Szybka powtórka',n))),
      btn('Dzień przed egzaminem',()=>start(0,'Ostatnia powtórka',50)),btn('Najtrudniejsze',()=>start(0,'Najtrudniejsze',25,true))),
      form,sets.size&&muted('Zestawy · bez zaznaczenia uwzględnimy cały zeszyt'),options,line(btn('Zapisz plan',()=>{
        if(!date.value||!date.reportValidity()||!count.value||!count.reportValidity()||!minutes.value||!minutes.reportValidity())return api.toast('Sprawdź datę i dzienne limity.');
        plan={name:name.value,date:date.value,count:+count.value,minutes:+minutes.value,sets:ids()};saveDoc('plan',plan);close();
      }),btn('Zacznij na dziś',()=>start(+minutes.value,name.value,+count.value),'primary')));
  }
  function configuration(){location.assign('/members/module/studio/notebook/');}
  async function docs(action) {
    const result=new Map();let cursor;
    do{
      const data=await api.post({action,cursor});cursor=data.cursor;
      for(const row of data.values)result.set(row.id,row);
    }while(cursor);
    return result;
  }
  function replace(map,next){map.clear();for(const [key,value] of next)map.set(key,value);}
  async function reload() {
    if(loading)return;
    loading=true;const status=$('sync');
    status.textContent='Synchronizacja…';
    try {
      const auth=await window.ChemAuth.ready;
      if(!auth?.authenticated||!auth.session?.ok)throw Error('Zaloguj się, aby otworzyć zeszyt.');
      if(new URLSearchParams(location.search).has('settings'))return configuration();
      const access=await api.config(true);
      if(!access.enabled) {
        items.clear();selected.clear();sets.clear();sessions.clear();clearImages();
        if(dialog.open)close();
        for(const id of ['actions','counts','resume','tabs','filters','selection','pages','tools','player'])$(id).replaceChildren();
        $('book').hidden=false;
        $('player').hidden=true;
        status.textContent='Moduł niedostępny';
        const notice=el('section',null,'panel');
        notice.append(el('h2','Zeszyt jest wyłączony'),muted('Zapisane materiały pozostają na Twoim koncie. Po włączeniu modułu będzie można do nich wrócić.'));
        if(access.admin)notice.append(btn('Zarządzaj zeszytem w Studio',configuration,'primary'));
        $('rows').replaceChildren(notice);
        return;
      }
      await api.migrate();
      if(!(await api.flush())){
        status.textContent='Zapis lokalny · oczekiwanie na połączenie';
        if(!cfg)$('rows').replaceChildren(btn('Spróbuj ponownie',reload));
        return;
      }
      const init=await api.post({action:'init'});
      cfg=init.config;prefs=init.prefs;plan=init.plan;admin=init.admin;
      const loadRows=async()=>{
        const result=[];let offset=0,after='';
        do {
          const data=await api.post({action:'items',offset,after});result.push(...data.rows);offset=data.next;after=data.after;
          if(offset!=null)status.textContent='Wczytano '+result.length+'…';
        }while(offset!=null);
        return result;
      };
      const [rows,groups,history]=await Promise.all([loadRows(),docs('sets'),docs('history')]);
      if(pending)return;
      items.clear();rows.forEach(indexRow);
      for(const id of selected)if(!items.has(id))selected.delete(id);
      replace(sets,groups);replace(sessions,history);
      status.textContent='Zsynchronizowano';
      if($('player').hidden)render();
    }catch(error){
      status.textContent=error.message;
      if(!$('tools').children.length)$('rows').replaceChildren(btn('Spróbuj ponownie',reload));
    }finally{loading=false;}
  }
  const player=window.NotebookPlayer({M,api,el,line,btn,field,input,check,select,modal,close,muted,stamp,pc,items,sets,sessions,
    cfg:()=>cfg,filtered,filterModal,sourceLink,media,saveDoc,addSet,note,indexRow,render,clearImages,priority});
  api.subscribe(event=>{
    pending=event.pending;
    let refreshed=false;
    for(const {id,progress} of event.changes){
      const row=items.get(id);
      if(!progress || !row || row.last>progress.last)continue;
      Object.assign(row,progress);refreshed=true;
    }
    if(refreshed&&!pending&&$('player').hidden&&!dialog.open&&!$('filters').contains(document.activeElement))render();
    if(!pending&&!cfg&&!loading&&!api.disabled&&!event.remote)void reload();
    $('sync').textContent=pending?'Do zapisu · '+pending:event.remote?'Zmiany w innej karcie · odśwież':'Zsynchronizowano';
    if(event.remote&&!pending&&$('player').hidden&&!dialog.open&&!document.hidden) {
      clearTimeout(index);index=setTimeout(reload,700);
    }
  });
  window.addEventListener('online',reload);
  window.addEventListener('notebook-config-changed',()=>{
    if(api.disabled)location.reload();
    else if($('player').hidden&&!dialog.open)void reload();
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)reload();});
  let owner;
  api.ready.then(()=>{owner=ChemAuth.getUser()?.id;});
  window.addEventListener('chem-auth-user-changed',e=>{
    if(owner && (!e.detail?.authenticated||ChemAuth.getUser()?.id!==owner)){
      document.body.replaceChildren();location.replace('/members/');
    }
  });
  void reload();
})();
