window.NotebookPlayer=function(ui) {
  'use strict';
  const {M,api,el,line,btn,field,input,check,select,modal,close,muted,stamp,pc,items,sets,sessions,cfg,filtered,filterModal,sourceLink,media,saveDoc,addSet,note,indexRow,render,clearImages,priority}=ui;
  const host=document.getElementById('player'),book=document.getElementById('book');
  let session,version=0,clock,activeAt,scroll=0,current,content,cache,frame,nav,timer,busy=false,disabled=false;
  const currentId=()=>session.ids[session.index];
  const seconds=t=>Math.max(0,Math.floor(t/1000));
  const duration=t=>Math.floor(seconds(t)/60)+':'+String(seconds(t)%60).padStart(2,'0');
  const present=v=>typeof v==='string'?!!v.trim():Array.isArray(v)?v.some(present):v&&typeof v==='object'?Object.values(v).some(present):v!=null;
  const wrong=s=>s.ids.filter(id=>s.results[id]?.correct===false);
  function shuffle(rows,seed=Math.random()*4294967296){
    const copy=rows.slice();
    for(let i=copy.length-1;i>0;i--){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(seed/4294967296*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
  }
  function wizard(initial) {
    if(!cfg().tests)return;
    const groups=Object.fromEntries([...sets].map(([id,s])=>[id,s.name]));
    const modes={knowledge:'Test wiedzy',mixed:'Powtórka mieszana',wrong:'Test z błędów',exam:'Symulacja egzaminu'};
    if(cfg().generation&&cfg().assistant)modes.ai='Wygeneruj z AI';
    const scope=select({current:'Bieżący wybór ('+initial.length+')',all:'Cały zeszyt',wrong:'Błędne',pending:'Nieopanowane',hard:'Najtrudniejsze',...groups}),mode=select(modes);
    const name=input(''),num=input(10,'number',1,10000),minutes=input(0,'number',0,1440),per=input(0,'number',0,3600),pass=input(60,'number',0,100);
    const checks={},info=muted(''),form=el('div',null,'form'),opts=el('div',null,'form'),extra=el('div',null,'stack');
    const data={random:'Losuj kolejność',choices:'Losuj warianty odpowiedzi',feedback:'Pokaż wynik po pytaniu',back:'Pozwól wracać',skip:'Pozwól pomijać',repeat:'Powtórz błędy na końcu',mastered:'Uwzględnij opanowane'};
    const difficulty=select(['Podstawowy','Średni','Zaawansowany'],'Średni'),ratio=input(0,'number',0,100),instructions=el('textarea');
    const type=select({single:'Jedna odpowiedź',multiple:'Wiele odpowiedzi',text:'Krótka odpowiedź',flashcard:'Fiszki'});
    const include=check('Dołącz prywatne notatki');
    extra.append(field('Poziom',difficulty),field('Typ',type),field('Procent otwartych do samooceny',ratio),field('Wskazówki dla AI',instructions),include,
      muted('Do AI trafi treść wybranych materiałów dopuszczonych przez autora (maks. 10), ilustracje i historia błędów. Wygenerowany zestaw będzie prywatny. Operacja korzysta z limitu AI.'));
    function rows(){
      const s=scope.value,all=s==='current'||sets.has(s)?[]:[...items.values()];
      const base=s==='current'?initial:sets.has(s)?sets.get(s).ids.map(id=>items.get(id)).filter(Boolean):s==='wrong'?all.filter(M.mistake):
        s==='pending'?all.filter(r=>!r.mastered):s==='hard'?all.filter(r=>r.hard||M.mistake(r)).sort(priority):all;
      return base.filter(r=>(checks.mastered.checked||!r.mastered)&&(mode.value==='mixed'||(mode.value==='ai'?r.ai:r.type==='question'&&r.gradable!==false&&(!r.requiresAi||cfg().assistant)&&(mode.value!=='wrong'||M.mistake(r)))));
    }
    function update(){
      const available=rows().length,ai=mode.value==='ai',exam=mode.value==='exam';
      extra.hidden=!ai;checks.feedback.disabled=exam;
      if(exam)checks.feedback.checked=false;
      info.textContent=ai?'Dostępne źródła · '+available+' · Limit pytań '+cfg().maxGenerated:
        !available?'Brak pasujących pozycji. Zmień zakres lub wybierz powtórkę mieszaną.':
        'Dostępne pozycje · '+available+(+num.value>available?' · W teście użyjemy wszystkich dostępnych pozycji po jednym razie.':'');
    }
    for(const [k,v] of Object.entries(data)){
      const opt=check(v,!['repeat','choices','random'].includes(k));checks[k]=opt.box;opts.append(opt);
    }
    const presets=line(...[10,25,50,'Wszystkie'].map(n=>btn(String(n),()=>{num.value=typeof n==='number'?n:rows().length;update();},'flat')));
    presets.append(btn('Wszystkie błędy',()=>{mode.value=scope.value='wrong';num.value=rows().length||1;update();},'flat'));
    form.append(field('Materiały',scope),field('Rodzaj testu',mode),field('Liczba pozycji',num),field('Minuty (0 bez limitu)',minutes));
    const details=el('details'),settings=el('div',null,'form');
    settings.append(field('Nazwa (opcjonalna)',name),field('Próg zaliczenia (%)',pass),field('Sekundy na pytanie (0 bez limitu)',per));
    details.append(el('summary','Nazwa, punktacja i zasady testu'),settings,opts);
    mode.onchange=()=>{
      if(mode.value==='exam'&&!+minutes.value)minutes.value=30;
      if(mode.value==='ai')num.value=Math.min(cfg().maxGenerated,+num.value);
      checks.feedback.checked=mode.value!=='exam';update();
    };
    form.oninput=opts.oninput=update;
    if(!rows().length&&initial.length)mode.value='mixed';
    update();
    const actions=line(btn('Wybierz filtry',()=>filterModal({},f=>wizard(filtered(f,'all')))),btn('Rozpocznij',async b=>{
      if(!pass.checkValidity()||!per.checkValidity()||!pass.value||!per.value)details.open=true;
      if(![num,pass,minutes,per].every(n=>n.value&&n.reportValidity()))return;
      const options={name:name.value.trim()||modes[mode.value],mode:mode.value,minutes:+minutes.value,per:+per.value,pass:+pass.value};
      for(const [k,n] of Object.entries(checks))options[k]=n.checked;
      if(options.mode==='exam'&&!options.minutes)return api.toast('Ustaw czas symulacji.');
      let chosen=rows();
      if(!chosen.length)return api.toast('Brak pasujących pozycji. Do teorii i fiszek wybierz powtórkę mieszaną.');
      if(options.random)chosen=shuffle(chosen);
      if(options.mode==='ai'){
        if(+num.value>cfg().maxGenerated||!ratio.reportValidity())return api.toast('Sprawdź liczbę pytań i proporcje.');
        if(!confirm('Utworzyć prywatny zestaw z '+Math.min(10,chosen.length)+' materiałów? Liczba pytań: '+num.value+'. Zostanie użyty limit AI.'))return;
        b.disabled=true;b.textContent='Generowanie…';
        try{
          const data=await api.post({action:'generate',refs:chosen.slice(0,10).map(r=>r.ref),count:+num.value,type:type.value,ratio:+ratio.value,
            difficulty:difficulty.value,instructions:instructions.value,notes:include.box.checked,name:options.name});
          sets.set(data.set.id,data.set);chosen=data.rows.map(indexRow);
          options.mode=type.value==='flashcard'||+ratio.value?'mixed':'knowledge';
          if(!b.isConnected)return;
        }finally{b.disabled=false;b.textContent='Rozpocznij';}
      }
      close();start(chosen.slice(0,+num.value),options);
    },'primary'));
    actions.classList.add('dialog-actions');
    modal('Utwórz test',form,presets,info,extra,details,actions);
  }
  function cleanup(){
    version++;clearInterval(clock);clearTimeout(timer);
    window.MathJax?.typesetClear?.([host]);window.NextMedUI?.releaseWithin(host);
    window.ChemLessonPdf?.release(host);
    cache?.clear();frame=null;content=null;current=null;activeAt=0;host.replaceChildren();
  }
  function enter(){
    if(host.hidden)scroll=window.scrollY;
    book.hidden=true;host.hidden=false;clearImages();
  }
  function elapsed(){
    if(!activeAt||session?.done)return;
    const now=Date.now(),gap=Math.max(0,now-activeAt),id=currentId();
    session.elapsed+=gap;session.times[id]=(session.times[id]||0)+gap;activeAt=now;
  }
  function save() {
    if(!session||session.preview||session.done&&session.finalized)return;
    elapsed();
    saveDoc('session',{id:session.id,session});
    const {results,ids,id,name,start,end,done,elapsed:spent,index,options}=session;
    const summary={id,name,start,end,done,elapsed:spent,index,options};
    const scores=Object.values(results).filter(g=>g.max>0);
    sessions.set(session.id,{...summary,count:ids.length,wrong:wrong(session).length,earned:scores.reduce((a,g)=>a+g.points,0),max:scores.reduce((a,g)=>a+g.max,0)});
    if(session.done)session.finalized=true;
  }
  function leave(){
    if(busy)return;
    if(document.fullscreenElement)void document.exitFullscreen();
    if(session&&!session.done)save();
    cleanup();session=null;host.hidden=true;book.hidden=false;
    render();window.scrollTo(0,scroll);void api.flush();
  }
  function start(rows,options,preview=false){
    if(!rows.length)return api.toast('Nie znaleziono materiałów.');
    enter();
    session={id:crypto.randomUUID(),ids:[...new Set(rows.map(r=>r.id))],name:options.name,start:Date.now(),index:0,done:false,
      answers:{},times:{},results:{},flags:{},elapsed:0,options:{skip:true,...options,seed:Math.floor(Math.random()*4294967296)},preview};
    save();void show();
  }
  async function resume(id) {
    if(!await api.flush())return api.toast('Zaczekaj na synchronizację przed wznowieniem sesji.');
    const s=(await api.post({action:'sessionRead',id})).session;
    if(!s?.ids?.length)return api.toast('Brak zapisu sesji.');
    if(!cfg().tests&&!s.done&&s.options.mode!=='mixed')return api.toast('Tworzenie i rozwiązywanie testów zostało wyłączone.');
    session=s;enter();
    if(session.done)summary();else await show();
  }
  function jump(i){
    if(busy||i<0||i>=session.ids.length||i===session.index&&current)return;
    if(!session.done){
      if(!session.options.back && i<session.index)return;
      if(i>session.index && !session.options.skip&&!session.results[currentId()])return api.toast('Najpierw odpowiedz lub wybierz „Nie wiem”.');
      elapsed();session.questionAt=null;session.index=i;save();
    }else session.index=i;
    void show();
  }
  function list() {
    let offset=Math.floor(session.index/50)*50;
    const box=el('div',null,'stack');
    function draw(){
      box.replaceChildren();
      for(const [n,id] of session.ids.slice(offset,offset+50).entries()){
        const i=offset+n,marked=session.flags[id],g=session.results[id];
        const b=btn([i+1,marked?'⚑':'',g?'✓':'',items.get(id)?.title||'Brak dostępu'].filter(Boolean).join(' · '),()=>{close();jump(i);});
        b.disabled=!session.done&&(!session.options.back&&i<session.index||!session.options.skip&&i>session.index+(session.results[currentId()]?1:0));
        box.append(b);
      }
      if(offset)box.append(btn('Poprzednie',()=>{offset-=50;draw();}));
      if(offset+50<session.ids.length)box.append(btn('Dalej',()=>{offset+=50;draw();}));
    }
    draw();modal('Materiały sesji',box);
  }
  function renderLesson(data,box,change,value) {
    const doc=el('div',null,'slide-content');
    doc.innerHTML=data.html;
    for(const node of doc.querySelectorAll('script,form,iframe:not(.lesson-youtube iframe),.lesson-answer-review,.lesson-support-card,button,input,textarea,select'))node.remove();
    for(const node of doc.querySelectorAll('.lesson-student-answer')){
      const question=node.querySelector('.lesson-student-answer-question');
      if(!question||node.dataset.questionId===current.ref.part)node.remove();
      else node.replaceWith(question);
    }
    if(data.heading&&!doc.querySelector('h1,h2,h3'))box.append(el('h2',data.heading));
    for(const figure of doc.querySelectorAll('[data-lesson-media-ref]')){
      const img=ChemQuizFlashcards.image({ref:figure.dataset.lessonMediaRef,alt:figure.dataset.lessonMediaAlt,repositoryId:figure.dataset.lessonMediaRepository},cache.get);
      figure.replaceChildren(img);
    }
    box.append(doc);
    window.ChemLessonPdf?.bind(doc);
    const t=data.task;
    if(!t)return;
    if(!doc.querySelector('.lesson-question'))box.append(el('h3',t.question||t.label));
    if(window.ChemScored?.lesson.includes(t.type)) box.append(ChemScored.control(t.type,t.interaction,value,change,disabled));
    else if(t.type==='gaps'||t.type==='gaps-text'){
      let i=0;
      const text=el('div',null,'gaps'),answers=Array.isArray(value)?[...value]:[];
      for(const segment of t.text.split(/(\{\{[^{}]*\}\})/g)){
        if(!segment.startsWith('{{')){text.append(segment);continue;}
        const n=i++,label=segment.slice(2,-2)||'Luka '+i;
        const c=t.type==='gaps'?select(t.options,answers[n],label):input(answers[n]||'');
        c.placeholder=label;c.setAttribute('aria-label','Luka '+i);
        c.oninput=()=>{answers[n]=c.value;change([...answers]);};text.append(c);
      }
      box.append(text);
    }else if(t.type==='choice'){
      choices(t.options.map(text=>({id:text,text})),false,value,change,box);
    }else textInput(t.type==='open',value,change,box);
  }
  function textInput(long,value,change,box){
    const n=long?el('textarea'):input();n.value=value??'';n.maxLength=long?8000:2000;n.placeholder='Wpisz odpowiedź…';
    n.oninput=()=>change(n.value);box.append(field('Twoja odpowiedź',n));
  }
  function choices(options,multi,value,change,box){
    const chosen=new Set([].concat(value||[]));
    const ordered=session.options.choices?shuffle(options,session.options.seed+session.index):options;
    for(const opt of ordered){
      const label=el('label',null,'answer'),c=input(opt.id,multi?'checkbox':'radio');
      c.name='choice';c.checked=chosen.has(opt.id);
      c.onchange=()=>{
        if(!multi)chosen.clear();
        if(c.checked)chosen.add(opt.id);else chosen.delete(opt.id);
        change(multi?[...chosen]:opt.id);
      };
      label.append(c,ChemQuizFlashcards.text(opt.text,cache.get));
      if(opt.image?.ref)label.append(ChemQuizFlashcards.image(opt.image,cache.get));
      box.append(label);
    }
  }
  function question(row,data,box,change,value) {
    const q=data.question||data.item;
    const rich=value=>{const n=el('div');ChemAssessmentText.render(n,value,q.promptFormat);box.append(n);};
    if(row.type==='card') {
      box.append(q.type==='image_occlusion'?ChemQuizOcclusion.card(q,cache.get):ChemQuizFlashcards.card(q,cache.get));return;
    }
    if(row.ref.kind==='exam'){
      if(q.sourceText)rich(q.sourceText);
      rich(q.prompt||q.template);
      for(const image of q.images||[]){
        const figure=el('figure',null,'quiz-flashcard-image'),img=el('img'),status=muted('Wczytywanie ilustracji…');
        img.alt=image.alt||'Ilustracja';
        figure.append(img,status);box.append(figure);
        ChemProgressiveImage.load(img,cache.get,{reference:image.ref,repositoryId:image.repositoryId,
          onDisplay:()=>status.hidden=true,onError:()=>status.textContent='Ilustracja niedostępna.'});
      }
      if(q.type==='ordering'&&!value&&!disabled)change(q.items.map(item=>item.itemId));
      const mount=el('div');box.append(mount);
      if(!NextMedUI.render('notebook-answer',mount,{question:q,initial:value,onChange:change,disabled,getUrl:cache.get}))throw Error('Nie można wyświetlić formularza zadania.');
      return;
    }
    box.append(ChemQuizFlashcards.text(q.prompt||q.question,cache.get));
    if(q.image?.ref)box.append(ChemQuizFlashcards.image(q.image,cache.get));
    if(window.ChemScored?.[data.item?'presentation':'quiz'].includes(q.quizType||q.type)) box.append(ChemScored.control(q.quizType||q.type,q.interaction,value,change,disabled));
    else if(q.options?.length && !['open_answer','short_text'].includes(q.quizType)){
      const multi=['multiple','multiple_choice'].includes(q.type)||q.quizType==='multiple_choice';
      choices(q.options.map(o=>({...o,id:o.id||o.optionId})),multi,value,v=>change(!data.item&&!multi?[v]:v),box);
    }else textInput(['open','open_answer'].includes(q.type)||q.quizType==='open_answer',value,change,box);
  }
  window.NotebookSlide=win=>frame?.contentWindow===win?content?.data:null;
  function presentation(row,box) {
    frame=el('iframe');frame.title=row.title;frame.className='slide-frame';
    frame.src=M.url(row.ref)+'&notebook=1';
    box.append(frame);
  }
  async function show(cached){
    cleanup();
    const turn=version,id=currentId(),row=items.get(id),s=session,opt=s.options;
    window.scrollTo(0,0);
    const top=line(btn('← Zeszyt',leave,'flat'),el('strong',s.name),btn((s.index+1)+' / '+s.ids.length,list));
    top.classList.add('top');
    if(document.documentElement.requestFullscreen)top.append(btn('⛶',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen(),'flat','Pełny ekran'));
    const progress=el('progress');progress.max=s.ids.length;progress.value=s.index+1;
    const stage=el('article',null,'stage'),bar=line(),noteLine=muted('Wczytywanie materiału…');
    const time=el('strong');nav=line();nav.classList.add('nav');host.append(top,progress,bar,stage,nav);
    stage.append(noteLine);
    try{
      if(!row)throw Error('Usunięto z zeszytu.');
      const payload=cached?.summary?.id===id?cached:await api.post({action:'item',ref:row.ref});
      if(turn!==version)return;
      content=payload;current=indexRow(payload.summary);stage.replaceChildren();
      const {data}=payload;
      const readImage=(ref,repositoryId,variant)=>{
        const owner=data.images?.find(i=>i.ref===ref&&(i.repositoryId||'')===(repositoryId||''))?.owner;
        return media(row.ref,{ref,owner,repositoryId},variant);
      };
      cache=ChemQuizFlashcards.imageCache(readImage,(ref,repositoryId)=>readImage(ref,repositoryId,'thumbnail'));
      disabled=!!s.results[id]||s.done;
      const change=value=>{
        if(disabled||busy||turn!==version)return;
        s.answers[id]=value;clearTimeout(timer);timer=setTimeout(save,400);
      };
      bar.append(muted(current.source+' · '+M.categories[current.type]+' '+current.number),time);
      if(!s.done&&!s.preview)bar.append(btn(s.flags[id]?'⚑ Oflagowano':'⚐ Flaga',b=>{s.flags[id]=!s.flags[id];b.textContent=s.flags[id]?'⚑ Oflagowano':'⚐ Flaga';save();},'flat'));
      if(s.done||s.preview||opt.mode==='mixed'||opt.feedback&&disabled) {
        const a=sourceLink(current);if(a)bar.append(a);
        bar.append(btn('Notatka',()=>note(current),'flat'));
        if(current.ai&&cfg().assistant)bar.append(btn('Zapytaj AI',()=>ask(current)));
      }
      if(data.html!=null)renderLesson(data,stage,change,s.answers[id]);
      else if(data.slide&&!data.item)presentation(current,stage);
      else question(current,data,stage,change,s.answers[id]);
      if(disabled && current.type==='question')stage.querySelectorAll('input,textarea,select,.exam-order-item button').forEach(n=>n.disabled=true);
      for(const img of stage.querySelectorAll('.quiz-flashcard-image img')){
        if(img.closest('.answer,.quiz-flashcard,button'))continue;
        img.tabIndex=0;img.setAttribute('role','button');img.title='Powiększ ilustrację';
        img.onclick=()=>{
          if(!img.src)return;
          const large=el('img');large.src=img.src;large.alt=img.alt;
          large.className='enlarged';modal(img.alt||'Ilustracja',large);
        };
        img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click();}};
      }
      if((s.done||s.preview)&&payload.lastWrong!=null && window.ChemScored){
        const history=el('details',null,'note');
        history.append(el('summary','Ostatnia błędna odpowiedź'),el('p',ChemScored.display(data,payload.lastWrong)));
        stage.append(history);
      }
      if((s.done||s.preview)&&current.note)stage.append(el('p',current.note,'note student-note'));
      if(s.results[id]&&(s.done||opt.feedback))await feedback(stage,s.results[id],turn);
      if(turn!==version)return;
      window.MathJax?.typesetPromise?.([stage]).catch(()=>{});
      if(!s.done){
        activeAt=Date.now();
        if(!s.times[id])s.times[id]=0;
        if(opt.per&&!s.results[id]){
          if(s.questionAt?.id!==id||!Number.isFinite(s.questionAt.until)){
            s.questionAt={id,until:activeAt+opt.per*1000-s.times[id]};
            save();
          }else s.times[id]=Math.max(s.times[id],opt.per*1000-(s.questionAt.until-activeAt));
        }
        const tick=()=>{
          if(busy||turn!==version)return;
          const now=Date.now(),total=opt.minutes?opt.minutes*60000-(now-s.start):Infinity,
            part=opt.per&&!s.results[id]?s.questionAt.until-now:Infinity;
          time.textContent=Number.isFinite(Math.min(total,part))?'Pozostało '+duration(Math.min(total,part)):duration(s.elapsed+now-activeAt);
          if(total<=0){clearInterval(clock);void expire(true);}
          else if(part<=0){clearInterval(clock);void expire(false);}
        };
        if(!s.preview){clock=setInterval(tick,500);tick();if(turn!==version)return;}
      }
      navigation();
    }catch(err){
      if(turn!==version)return;
      stage.replaceChildren(muted(err.message+' Możesz ponowić próbę lub pominąć materiał.'),btn('Ponów',show));
      if(row)stage.append(btn('Moja notatka',()=>note(row)));
      nav.append(btn('Pomiń',()=>{if(!s.done&&!s.results[id])s.results[id]={missing:true};next();}));
    }
  }

  function gradeLocal(data,value) {
    const {task,item,question:q}=data;
    let correct,expected,max=1,feedback='';
    if(task){
      if(task.type==='open')return {self:true};
      correct=ChemLesson.checkAnswer(task,value);
      max=task.points??1;
      expected=task.interaction ? ChemScored.evaluate(task.type,task.interaction,value).correctAnswers : task.answers;feedback=correct?task.success:task.hint;
    }else if(item){
      const grade=ChemPresentationStudioModel.evaluateQuiz(item,value);
      if(!grade.automatic)return {self:true};
      correct=grade.passed;
      max=item.points??1;
      expected=item.interaction ? ChemScored.evaluate(item.quizType,item.interaction,value).correctAnswers : item.quizType==='short_text'?item.acceptedAnswers:item.options.filter(o=>o.correct).map(o=>o.text);
      feedback=item.explanation;
    }else if(q?.type==='open')return {self:true};
    else {
      const result=ChemQuizPractice.evaluate(q,value??'');
      correct=result.correct;expected=result.correctAnswers;max=q.points??1;feedback=data.showFeedback&&q.explanation;
    }
    return {correct,points:correct?max:0,max,feedback,expected};
  }
  async function feedback(box,g,turn) {
    if(g.missing)return;
    const block=el('div',null,'feedback'),id=currentId();
    box.append(block);
    if(g.grade && g.correct==null)block.append(el('strong',['','Nie pamiętam','Jeszcze powtórzę','Umiem','Łatwe'][g.grade]));
    else block.append(el('strong',g.skipped?'Pominięto':g.self?'Do samooceny':g.correct?'Poprawnie':'Do powtórki',g.correct?'ok':'bad'));
    if(g.max)block.append(el('p',g.points+' / '+g.max+' pkt'));
    if(current.type!=='question')return;
    let details;
    if(current.ref.kind==='exam')details=await api.post({action:'grade',ref:current.ref,answer:session.answers[id]});
    else if(content.data.question?.type!=='open')details=gradeLocal(content.data,session.answers[id]);
    if(turn!==version)return;
    if(details?.expected?.length)block.append(ChemQuizFlashcards.text('Poprawna odpowiedź · '+details.expected.join(' / '),cache.get));
    if(g.feedback||details?.feedback)block.append(ChemQuizFlashcards.text(g.feedback||details.feedback,cache.get));
    if(g.self)block.append(muted('Odpowiedź zapisana bez automatycznej punktacji.'));
  }
  function record(grade,correct) {
    const id=currentId(),s=session;
    if(!current||s.done)return;
    api.push({action:'rate',practice:true,uid:s.id+'-'+s.index,ref:current.ref,grade,correct,answer:s.answers[id]});
    if(correct!=null){current[correct?'good':'bad']++;current.lastCorrect=correct;}
    current.last=Date.now();current.lastGrade=grade;current.hard=grade<=2;
    current.mastered=grade===4;current.reviews=(current.reviews||0)+1;
  }
  async function grade(unknown=false,timeout=false) {
    if(!current||busy||disabled)return false;
    const s=session,id=currentId(),answer=s.answers[id],data=content.data;
    const isAI=cfg().assistant&&data.question?.gradingMode==='ai'&&data.question?.type==='open';
    const source=data.task||data.item||data.question;
    if(!unknown && source?.interaction && typeof source.interaction==='object' &&
       !ChemScored.answered(source.quizType||source.type,source.interaction,answer)) {
      if(!timeout) {api.toast('Uzupełnij całą odpowiedź lub wybierz „Nie wiem”.');return false;}
      unknown=true;
    }
    if(!unknown&&!present(answer)){api.toast('Wpisz odpowiedź lub wybierz „Nie wiem”.');return false;}
    if(!unknown&&isAI&&!confirm('Przesłać pełną odpowiedź do oceny AI? Operacja korzysta z limitu AI.'))return false;
    busy=true;nav.inert=true;
    const waiting=muted(isAI&&!unknown?'Trwa ocenianie przez AI…':'Zapisywanie…');nav.append(waiting);
    try {
      let g;
      if(unknown)g={correct:false,points:0,max:current.gradable===false?0:data.question?.points??data.task?.points??data.item?.points??1,unknown:true,skipped:timeout};
      else if(current.ref.kind==='exam'||isAI)g=await api.post({action:'grade',ref:current.ref,answer,useAi:isAI});
      else g=gradeLocal(data,answer);
      if(!g.self)record(g.correct?3:1,g.correct);
      s.results[id]={points:g.points,max:g.max,correct:g.correct,self:g.self,unknown:g.unknown,skipped:g.skipped,
        ...(isAI&&g.feedback?{feedback:g.feedback}:{})};
      save();return true;
    }catch(err){api.toast(err.message);return false;}
    finally{busy=false;nav.inert=false;waiting.remove();}
  }
  function next(){
    if(session.index+1===session.ids.length)return finish();
    jump(session.index+1);
  }
  async function advance(unknown=false) {
    if(!await grade(unknown))return;
    if(session.options.feedback||session.preview)await show(content);
    else next();
  }
  function self(grade) {
    const id=currentId();
    if(!session.results[id]||session.results[id].self) {
      record(grade);session.results[id]={grade};
    }
    save();next();
  }
  async function expire(total){
    if(document.getElementById('modal').open)close();
    if(!disabled&&current?.type==='question'){
      const manual=content.data.question?.gradingMode==='ai';
      if(manual && present(session.answers[currentId()]))session.results[currentId()]={self:true};
      else if(!await grade(!present(session.answers[currentId()]),true)){
        session.results[currentId()]={self:true,skipped:true};
      }
    }
    if(total||session.index===session.ids.length-1)finish(true);else next();
  }
  function navigation(){
    const s=session,o=s.options,id=currentId();
    nav.replaceChildren();
    if(!s.preview&&(s.done||o.back)){
      const prev=btn('← Poprzedni',()=>jump(s.index-1));prev.disabled=s.index===0;nav.append(prev);
    }
    if(!s.done&&!disabled){
      if(current.type==='question'){
        nav.append(btn('Nie wiem',()=>advance(true)),btn(content.data.question?.gradingMode==='ai'&&cfg().assistant?'Oceń przez AI':o.feedback?'Sprawdź':'Zatwierdź',()=>advance(),'primary'));
      }else nav.append(btn('Nie pamiętam',()=>self(1)),btn('Jeszcze powtórzę',()=>self(2)),btn('Umiem',()=>self(3),'primary'));
    }
    if(!s.done&&s.results[id]?.self&&o.feedback){
      nav.append(btn('Nie pamiętam',()=>self(1)),btn('Jeszcze powtórzę',()=>self(2)),btn('Umiem',()=>self(3),'primary'));
    }else if(s.done||disabled||o.skip&&!s.preview){
      const last=s.index+1===s.ids.length;
      nav.append(btn(last?(s.done?'Wynik':s.preview?'Wróć do zeszytu':'Zakończ'):disabled||s.done?'Następny →':'Pomiń →',()=>s.done&&last?summary():next(),disabled?'primary':''));
    }
    if(!s.done&&!s.preview&&s.index+1<s.ids.length)nav.append(btn('Zakończ sesję',()=>finish(false,true),'flat'));

  }
  function finish(expired=false,early=false){
    if(busy)return;
    const s=session;
    if(s.preview)return leave();
    if(s.done)return summary();
    const skipped=s.ids.filter(id=>!s.results[id]);
    if(!expired&&(early||skipped.length)&&!confirm('Zakończyć sesję? Pozycje bez zatwierdzonej odpowiedzi: '+skipped.length+'.'))return;
    for(const id of skipped) {
      const r=items.get(id);
      s.results[id]={skipped:true,max:r?.type==='question'&&r.gradable!==false?(r.points??1):0,points:0};
    }
    elapsed();s.done=true;s.end=Date.now();save();summary();
    if(s.options.repeat&&wrong(s).length&&confirm('Powtórzyć teraz błędne odpowiedzi?'))retry(wrong(s));
  }
  function retry(ids) {
    const rows=ids.map(id=>items.get(id)).filter(Boolean);
    start(rows,{...session.options,...(!cfg().tests?{mode:'mixed'}:{}),repeat:false});
  }
  function summary(){
    cleanup();
    const s=session,all=Object.values(s.results),graded=all.filter(g=>g.max>0),bad=wrong(s);
    const earned=graded.reduce((a,g)=>a+g.points,0),max=graded.reduce((a,g)=>a+g.max,0);
    const previous=[...sessions.values()].filter(h=>h.done&&h.name===s.name&&h.max&&h.end<s.end).sort((a,b)=>b.end-a.end)[0];
    const box=el('article',null,'stage');
    box.append(el('h1',s.name),muted(stamp(s.end)+' · Czas nauki '+duration(s.elapsed)));
    if(max){
      box.append(el('h2',pc(earned,max)+' · '+Number(earned.toFixed(3))+' / '+max+' pkt'),
        muted('Próg '+(s.options.pass??60)+'% · '+(earned/max*100>=(s.options.pass??60)?'Zaliczono':'Poniżej progu')+(previous?' · Poprzednio '+pc(previous.earned,previous.max):'')));
    }
    const skipped=all.filter(g=>g.skipped||g.missing).length;
    box.append(muted('Poprawne '+all.filter(g=>g.correct===true).length+' · Błędy '+bad.length+' · Pominięte lub niedostępne '+skipped+' · Samoocena '+all.filter(g=>g.grade||g.self).length));
    const sections=new Map();
    for(const id of s.ids){
      const r=items.get(id),g=s.results[id];if(!r||!g?.max)continue;
      const title=r.section||r.course||r.source;
      const v=sections.get(title)||{points:0,max:0};v.points+=g.points;v.max+=g.max;sections.set(title,v);
    }
    for(const [name,v] of sections)box.append(muted(name+' · '+pc(v.points,v.max)));
    const buttons=line(btn('Przejrzyj odpowiedzi',()=>jump(0),'primary'),btn('Lista pytań',list),bad.length&&btn('Powtórz błędy',()=>retry(bad)),
      (cfg().tests||s.options.mode==='mixed')&&btn('Rozwiąż ponownie',()=>retry(s.ids)),cfg().tests&&btn('Podobny test',()=>wizard(s.ids.map(id=>items.get(id)).filter(Boolean))),
      btn('Zapisz jako zestaw',()=>addSet(s.ids)),btn('Wróć do zeszytu',leave));
    host.append(box,buttons);window.scrollTo(0,0);
  }
  function ask(row) {
    const query=el('textarea'),include=check('Dołącz moją notatkę'),output=el('div',null,'note');
    const template=select(['Wyjaśnij mi to zagadnienie','Dlaczego moja odpowiedź jest błędna?','Wytłumacz prościej','Podaj podobny przykład','Stwórz podobne zadanie','Sprawdź, czy już to rozumiem','Przygotuj krótkie podsumowanie','Zaproponuj fiszki']);
    query.value=template.value;query.maxLength=4000;template.onchange=()=>{query.value=template.value;};
    modal('Zapytaj AI',template,query,include,muted('Wyślemy kontekst dozwolony przez autora, odpowiedź i statystyki. Zapytanie korzysta z limitu AI.'),btn('Wyślij',async b=>{
      if(!query.value.trim())return;
      b.disabled=true;output.textContent='Czekam na odpowiedź…';
      try{
        const data=await api.post({action:'ask',ref:row.ref,message:query.value,answer:session.answers[row.id],notes:include.box.checked});
        output.textContent=data.text+(data.warning?'\n'+data.warning:'');
        window.MathJax?.typesetPromise?.([output]).catch(()=>{});
      }catch(err){output.textContent=err.message;}finally{b.disabled=false;}
    },'primary'),output);
  }
  const editing=e=>e.target.closest?.('input,textarea,select,button,a,[contenteditable=true],iframe,dialog,.quiz-flashcard,.gaps,.sq-control,.lesson-pdf-view')||document.getElementById('modal').open;
  function navigate(dir) {
    if(!session||!current||busy)return;
    if(dir===1&&(disabled||session.options.skip)&&session.index+1<session.ids.length)jump(session.index+1);
    if(dir===-1)jump(session.index-1);
  }
  document.addEventListener('keydown',e=>{
    if(editing(e)||e.altKey||e.ctrlKey||e.metaKey||!session)return;
    if(e.key==='ArrowRight')navigate(1);
    if(e.key==='ArrowLeft')navigate(-1);
    if(e.key==='Escape'&&!document.fullscreenElement)leave();
  });
  let touch;
  host.addEventListener('touchstart',e=>{touch=!editing(e)&&e.touches.length===1?e.touches[0]:null;},{passive:true});
  host.addEventListener('touchend',e=>{
    if(!touch)return;
    const end=e.changedTouches[0],x=end.clientX-touch.clientX;
    if(Math.abs(x)>85&&Math.abs(end.clientY-touch.clientY)<40)navigate(x<0?1:-1);
    touch=null;
  },{passive:true});
  function persist(){if(session&&!session.done){save();void api.flush(true);}}
  window.addEventListener('pagehide',persist);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
  return {start,resume,wizard,open:r=>start([r],{name:'Podgląd',mode:'mixed',feedback:true,back:true},true)};
};
