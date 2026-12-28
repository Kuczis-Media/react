(function(root, make) {
  const api = make();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NotebookModel = api;
})(globalThis, function() {
  'use strict';
  const kinds = ['lesson','presentation','quiz','exam','generated'];
  const reasons = ['Brak wiedzy','Nieuwaga','Niezrozumienie polecenia','Błąd obliczeniowy','Pomylenie pojęć','Brak czasu','Inne'];
  const types = {lesson:'Lekcja',presentation:'Prezentacja',quiz:'Quiz',exam:'Egzamin',generated:'Zestaw AI'};
  const categories = {slide:'Slajd',question:'Pytanie',card:'Fiszka'};
  const defaults = {enabled:true, dashboard:true, automatic:true, tests:true, assistant:true, generation:false,
    maxGenerated:10, daily:25, roles:[], courses:[], prompt:null};
  const auto = {quiz:'Błędy w quizach', lesson:'Błędy w lekcjach', presentation:'Błędy w prezentacjach',
    hard:'Trudne fiszki', unknown:'Odpowiedzi „Nie wiem”', partial:'Częściowe oceny odpowiedzi otwartych', exam:'Błędy z udostępnionych wyników egzaminu'};
  const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
  function reference(r) {
    if (!r || !kinds.includes(r.kind)) return null;
    const {kind,file} = r, repo = r.repo || 'default';
    if (typeof file !== 'string' || typeof repo !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(repo)) return null;
    if (kind === 'lesson' ? !/^(?!.*\.\.)[a-z0-9][a-z0-9_.-]{0,119}\.md$/i.test(file) : !/^[a-z0-9][a-z0-9-]{0,79}$/.test(file)) return null;
    const step = String(r.step || ''), part = String(r.part || ''), occurrence = Number(r.occurrence || 0);
    if (!idPattern.test(step) || part && !idPattern.test(part) || !Number.isInteger(occurrence) || occurrence < 0 || occurrence > 500) return null;
    if (kind === 'exam' && !/^[a-f0-9-]{20,64}$/i.test(part)) return null;
    return {kind,repo,file,step,part,occurrence,...(idPattern.test(r.material || '') ? {material:r.material} : {})};
  }
  const key = r => [r.kind,r.repo || 'default',r.file,r.step,r.kind === 'exam' ? '' : r.part || '',r.occurrence || 0].join('/');
  function fromKey(s) {
    if (typeof s !== 'string') return null;
    const [kind,repo,file,step,part,occurrence] = s.split('/');
    const r = reference({kind,repo,file,step,part:kind === 'exam' ? '0'.repeat(20) : part,occurrence});
    return r && key(r) === s ? r : null;
  }
  function slide(kind,repo,file,slides,index,part='',material='') {
    const row = slides[index];
    const getId = (s,i) => String(s.slideId || s.id || i);
    const step = getId(row,index);
    const occurrence = slides.slice(0,index).filter((s,i) => getId(s,i) === step).length;
    return reference({kind,repo,file,step,occurrence,part,material});
  }
  function indexOf(slides,ref) {
    let count = 0;
    return slides.findIndex((s,i) => String(s.slideId || s.id || i) === ref.step && count++ === ref.occurrence);
  }
  function url(r) {
    const params = new URLSearchParams({repo:r.repo,[r.kind==='lesson'?'file':r.kind]:r.file,reviewItem:r.step});
    if (r.occurrence) params.set('occurrence', r.occurrence);
    if (r.part) params.set('part',r.part);
    if (r.material) params.set('material',r.material);
    return '/members/module/'+r.kind+'/?'+params;
  }
  const fold = value => String(value ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/ł/g,'l').replace(/\s+/g,' ').trim();
  const day = (t=Date.now()) => {
    const date = new Date(t);
    return new Date(+date - date.getTimezoneOffset()*60000).toISOString().slice(0,10);
  };
  function status(row, now=Date.now()) {
    if (row.mastered && (!row.due || row.due>now)) return 'Opanowane';
    if (row.hard || row.lastGrade === 1) return 'Do nauki';
    if (!row.last) return 'Nowe';
    return row.due <= now ? 'Do powtórki' : 'W trakcie nauki';
  }
  const accuracy = r => r.good+r.bad ? Math.round(r.good*100/(r.good+r.bad)) : null;
  const isDue = (r,t=Date.now()) => r.due ? r.due<=t : !r.mastered;
  const mistake = r => r.bad>0 && r.lastCorrect!==true;
  const priority = r => (mistake(r)?100:0) + (r.hard?60:0) + (isDue(r)?40:0) + Math.min(r.bad||0,15)*3 - (accuracy(r)||0)/5;
  function search(row) {
    return fold([row.title,row.source,row.text,row.course,row.section,row.note,row.reason,row.ref.file,...(row.tags||[])].join(' '));
  }
  function filter(rows,f={},selectedSet) {
    const query = fold(f.query);
    const list = rows.filter(r => (!query || (r.search || search(r)).includes(query)) &&
      (!f.kind || r.ref.kind===f.kind) && (!f.type || r.type===f.type) &&
      (!f.source || r.ref.kind+'/'+r.ref.repo+'/'+r.ref.file===f.source) &&
      (!f.course || r.course===f.course) && (!f.section || r.section===f.section) &&
      (!f.tag || r.tags?.includes(f.tag)) && (!f.reason || r.reason===f.reason) &&
      (!f.status || status(r)===f.status) && (!f.mode || r.mode===f.mode) &&
      (!f.from || day(r.created)>=f.from) && (!f.to || day(r.created)<=f.to) &&
      (!f.due || !r.due || day(r.due)<=f.due) && (!f.bad || r.bad>=Number(f.bad)) &&
      (!f.difficulty || (f.difficulty==='hard' ? r.hard : !r.hard)) &&
      (!f.scope || (f.scope==='wrong'?mistake(r):f.scope==='mastered'?r.mastered:f.scope==='today'?isDue(r):!r.mastered)) &&
      (!selectedSet || selectedSet.has(r.id)));
    const sorts = {old:(a,b)=>a.created-b.created, errors:(a,b)=>b.bad-a.bad, success:(a,b)=>(accuracy(a)??101)-(accuracy(b)??101),
      last:(a,b)=>(a.last||0)-(b.last||0), next:(a,b)=>(a.due||0)-(b.due||0), name:(a,b)=>a.title.localeCompare(b.title,'pl'),
      random:(a,b)=>a.random-b.random, set:(a,b)=>selectedSet?selectedSet.get(a.id)-selectedSet.get(b.id):0};
    return list.sort(sorts[f.sort] || ((a,b)=>b.created-a.created));
  }
  function legacy(storage,user) {
    const refs = [];
    for (let i=0;i<storage.length;i++) {
      const k = storage.key(i);
      if (!k?.startsWith('chem.bookmarks.v1:')) continue;
      try {
        const [owner,kind,repo,file] = JSON.parse(k.slice('chem.bookmarks.v1:'.length));
        if (owner!==user || !['lesson','presentation'].includes(kind)) continue;
        for (const id of JSON.parse(storage.getItem(k))) {
          const [step,occurrence] = JSON.parse(id);
          const ref = reference({kind,repo,file,step,occurrence});
          if (ref) refs.push(ref);
        }
      } catch {}
    }
    return refs;
  }
  return {reference,key,fromKey,slide,indexOf,url,fold,day,status,accuracy,isDue,mistake,priority,search,filter,
    legacy,auto,reasons,types,categories,defaults,idPattern};
});
