'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const scored=require('../public/assets/js/scored-questions');
const quiz=require('../public/members/module/studio/quiz-model');
const exam=require('../netlify/exam-common');
const backend=require('../netlify/quiz-common');
const lesson=require('../public/members/module/lesson/lesson-parser');
const pres=require('../public/members/module/studio/presentation-model');
const scheduler=require('../public/assets/js/study-scheduler');
const practice=require('../public/assets/js/quiz-practice');
require('../public/members/module/studio/source-guides');
const fixture=kind=>globalThis.ChemSourceGuides.tasks('lesson').find(q=>q.type===kind);
const samples={
  true_false:['1','0'],multiple_choice:[['1','0'],['0','2']],
  ordering:[['0','1','2'],['2','0','1']],matching:[['0','1'],['1','0']],
  fill_blanks:[[' KONDENSACJĘ '],['krzepnięcie']],slider:['-1','2'],hotspot:['50,44','50,44.01']
};
function browser(t) {
  const {window:w}=new JSDOM('<main/>',{runScripts:'outside-only',url:'https://test.invalid/'});
  t.after(()=>w.close());
  for(const name of ['scored-questions','quiz-practice','quiz-flashcards','study-scheduler','study-view']){
    w.eval(fs.readFileSync(require.resolve('../public/assets/js/'+name+'.js'),'utf8'));
  }
  return w;
}
for(const kind of scored.lesson) test('scored '+kind+' validates, grades and rejects blank or malformed answers across adapters',()=>{
  const question=fixture(kind), d=question.interaction, [right,wrong]=samples[kind];
  assert.equal(scored.validate(kind,d),'');
  assert.ok(scored.validate(kind,{}));
  assert.equal(scored.evaluate(kind,d,right).correct,true);
  assert.equal(scored.answered(kind,d,wrong),true);
  for(const invalid of [wrong,null,undefined,'',[],{},[''],false,0,[[0]],['0','0']]){
    assert.equal(scored.evaluate(kind,d,invalid).correct,false,JSON.stringify(invalid));
    assert.equal(lesson.checkAnswer(question,invalid),false);
  }
  assert.equal(lesson.checkAnswer(question,right),true);
  if(scored.presentation.includes(kind)){
    const item={...question,quizType:kind,type:'quiz'};
    assert.equal(pres.gradeQuiz(item,right).points,2);
    assert.equal(pres.gradeQuiz(item,wrong).points,0);
    assert.equal(pres.gradeQuiz(item,'').valid,false);
  }
  if(scored.quiz.includes(kind)){
    for(const mode of ['deck','quiz']){
      const doc=quiz.createQuiz({mode,quizId:'scored',metadata:{courseId:'test',status:'published'},questions:[{...question,questionId:'q'}]});
      const restored=quiz.parse(quiz.serialize(doc));
      assert.ok(backend.validateDefinition(restored,'scored').valid);
      for(const [a,points] of [[right,2],[wrong,0]]){
        assert.equal(quiz.score(restored,{q:a}).earned,points);
        assert.equal(backend.gradeQuiz(restored,{q:a}).earned,points);
      }
      const card=scheduler.cards(restored.questions)[0];
      assert.equal(practice.evaluate(card,right).correct,true);
      assert.equal(practice.evaluate(card,wrong).correct,false);
      restored.questions[0].interaction={};
      assert.equal(backend.validateDefinition(restored,'scored').valid,false);
    }
  }
  if(scored.exam.includes(kind)){
    const def=exam.normalizeDefinition({examId:'test',questions:[{...question,negativePoints:1}]});
    const q=def.questions[0], safe=exam.safeQuestion(q);
    assert.deepEqual(Object.keys(safe.interaction).sort(),kind==='slider'?['max','min','step']:['alt','image']);
    assert.equal(exam.gradeQuestion(q,right).points,2);
    assert.equal(exam.gradeQuestion(q,wrong,{negativePointsEnabled:true}).points,-1);
    assert.equal(exam.gradeQuestion(q,'',{negativePointsEnabled:true}).points,0);
    assert.ok(exam.displayCorrectAnswer(q).length);
  }
});
test('scored numeric grids, incomplete fields, repeated blanks and malformed hotspot images',()=>{
  const slider={min:-1,max:1,step:0.1,target:0.3,tolerance:0.1};
  assert.equal(scored.evaluate('slider',slider,'0.4').correct,true);
  assert.equal(scored.evaluate('slider',slider,'0.35').correct,false);
  for(const patch of [{step:0},{target:2},{max:0.95},{tolerance:-1},{step:null},{max:Infinity}]){
    assert.ok(scored.validate('slider',{...slider,...patch}));
  }
  const d={template:'{{}} oraz {{}}',blanks:[['A'],['A','B']]};
  assert.equal(scored.evaluate('fill_blanks',d,['A','A']).correct,true);
  assert.equal(scored.answered('fill_blanks',d,['A','']),false);
  const pin={...fixture('hotspot').interaction,x:0,y:0};
  assert.equal(scored.evaluate('hotspot',pin,'0,0').correct,true);
  for(const bad of [',','0,','0,0,0','0,-1',' ',['0','0']]) assert.equal(scored.evaluate('hotspot',pin,bad).correct,false);
  assert.ok(scored.validate('hotspot',{...pin,image:'javascript:void(0)'}));
});
test('all interaction editors save their fields and the responsive controls accept a graded answer',t=>{
  const w=browser(t), api=w.ChemScored, host=w.document.querySelector('main');
  for(const kind of scored.lesson){
    const d=fixture(kind).interaction;
    let edit, result;
    const editor=api.editor(kind,d,v=>{edit=v;});
    host.replaceChildren(editor);
    const field=editor.querySelector('input,select,textarea');
    if(kind==='hotspot') editor.querySelector('input[type=text]').oninput();
    else if(field.type==='checkbox') field.click();
    else if(field.tagName==='SELECT') field.onchange();
    else field.oninput();
    assert.ok(edit,kind);
    const view=api.control(kind,d,null,v=>{result=v;});
    host.replaceChildren(view);
    assert.equal(view.read(),null);
    if(kind==='true_false') view.querySelectorAll('input')[1].click();
    if(kind==='multiple_choice') view.querySelectorAll('input').forEach((el,i)=>{if(i<2)el.click();});
    if(kind==='matching') view.querySelectorAll('select').forEach((el,i)=>{el.value=String(i);el.onchange();});
    if(kind==='fill_blanks'){const el=view.querySelector('input');el.value='skraplanie';el.oninput();}
    if(kind==='slider') view.querySelector('button').click();
    if(kind==='hotspot') {
      view.querySelector('img').getBoundingClientRect=()=>({width:200,height:100,left:15,top:25});
      view.querySelector('.sq-map').dispatchEvent(new w.MouseEvent('click',{clientX:115,clientY:61}));
    }
    if(kind==='ordering'){
      for(const [i,s] of d.items.entries()){
        const rows=[...view.querySelectorAll('.sq-row')], from=rows.find(row=>row.querySelector('span').textContent.endsWith(s));
        from.dispatchEvent(new w.Event('dragstart')); rows[i].dispatchEvent(new w.Event('drop'));
      }
      if(!result) view.querySelector(':scope > button').click();
    }
    assert.equal(api.evaluate(kind,d,result).correct,true,kind);
    const locked=api.control(kind,d,result,null,true);
    assert.equal(locked.querySelectorAll('button:enabled,input:enabled,select:enabled').length,0);
  }
});
test('scored deck practice cards evaluate, show points and keep controls disabled after checking',t=>{
  const w=browser(t);
  for(const kind of scored.quiz){
    const q=quiz.createQuestion(fixture(kind));
    for (const [i,answer] of samples[kind].entries()) {
      let grade;
      const card=w.ChemQuizFlashcards.practiceCard(q,async()=>'',{answer,onCheck:(v,r)=>{grade=r;}});
      card.querySelector('[data-practice-check]').click();
      assert.equal(grade.correct,i===0);
      assert.match(card.textContent,i===0?/2 \/ 2 pkt/:/0 \/ 2 pkt/);
      assert.equal(card.querySelectorAll('.sq-control :is(input,button,select):enabled').length,0);
    }
  }
});

test('clicking tiles connects, reconnects and clears matching pairs in either direction',t=>{
  const w=browser(t), api=w.ChemScored, d=api.create('matching');
  const view=api.control('matching',d,null,()=>{});
  w.document.body.append(view);
  const [left,right]=view.querySelectorAll('.sq-pair-columns>div');
  const warsaw=[...right.children].find(el=>el.textContent.includes('Warszawa'));
  warsaw.click(); left.children[0].click();
  assert.deepEqual([...view.read()],['0','']);
  left.children[1].click(); warsaw.click();
  assert.deepEqual([...view.read()],['','0']);
  assert.equal(view.querySelector('select').value,'');
  warsaw.click(); left.children[1].click();
  assert.deepEqual([...view.read()],['','']);
  let result;
  const editor=api.editor('matching',d,v=>result=v);
  w.document.body.append(editor);
  const panel=editor.querySelector('details'); panel.open=true; panel.ontoggle();
  const [l,r]=panel.querySelectorAll('.sq-pair-columns>div');
  l.children[0].click();r.children[1].click();
  assert.equal(result.pairs[0][1],'Paryż');assert.equal(result.pairs[1][1],'Warszawa');
  assert.equal(editor.querySelectorAll('input')[1].value,'Paryż');
});

test('authors drag and reverse a key, set a target by range, insert blanks and keep existing variants',t=>{
  const w=browser(t), api=w.ChemScored;
  let result;
  const make=kind=>api.editor(kind,api.create(kind),v=>result=v);
  const click=(root,label)=>[...root.querySelectorAll('button')].find(el=>el.textContent===label).click();
  const editor=make('ordering');
  click(editor,'Odwróć kolejność');
  assert.equal(result.items[0],'Trzeci');
  editor.querySelector('.sq-grip').dispatchEvent(new w.Event('dragstart'));
  editor.querySelectorAll('.sq-row')[2].dispatchEvent(new w.Event('drop'));
  assert.deepEqual([...result.items],['Drugi','Pierwszy','Trzeci']);
  click(editor,'↓');
  assert.deepEqual([...result.items],['Pierwszy','Drugi','Trzeci']);
  const range=make('slider').querySelector('[type=range]');
  range.value='23';range.oninput();assert.equal(result.target,23);
  const blanks=make('fill_blanks'), area=blanks.querySelector('textarea');
  area.setSelectionRange(0,0);click(blanks,'Wstaw lukę');
  assert.equal(result.blanks[1][0],'Warszawa');
  click(blanks,'Dodaj wariant');assert.equal(result.blanks[0].length,2);
  click(blanks,'Usuń lukę');assert.equal(result.blanks[0][0],'Warszawa');
  assert.equal(result.template,api.create('fill_blanks').template);
});

test('native exam authoring swaps matching illustrations with the corresponding answer and preserves identifiers when ordering',t=>{
  const w=browser(t);
  w.eval(fs.readFileSync(require.resolve('../public/members/module/studio/answer-fields.js'),'utf8'));
  const d=w.document, main=d.querySelector('main');
  const q={type:'matching',pairs:[
    {pairId:'L1',left:'A',right:'B',rightImages:[{ref:'B.png'}]},
    {pairId:'L2',left:'C',right:'D',rightImages:[{ref:'D.png'}]}
  ]};
  const changes=[];
  main.append(w.ChemAnswerFields.exam(q,v=>changes.push(v)));
  const panel=main.querySelector('.sq-pair-editor');
  panel.open=true;panel.ontoggle();
  const [left,right]=panel.querySelectorAll('.sq-pair-columns>div');
  left.children[0].click();right.children[1].click();
  assert.equal(q.pairs[0].rightImages[0].ref,'D.png');assert.equal(q.pairs[0].pairId,'L1');
  assert.equal(q.pairs[0].right,'D');assert.equal(q.pairs[1].right,'B');
  const order={type:'ordering',items:['a','b','c'].map(itemId=>({itemId,text:itemId})),correctOrder:['a','b','c']};
  main.replaceChildren(w.ChemAnswerFields.exam(order,v=>changes.push(v)));
  main.querySelector('.sq-grip').dispatchEvent(new w.Event('dragstart'));
  main.querySelectorAll('.answer-list-row')[2].dispatchEvent(new w.Event('drop'));
  assert.deepEqual([...order.correctOrder],['b','c','a']);
  [...main.querySelectorAll('button')].find(el=>el.textContent==='Odwróć kolejność').click();
  assert.deepEqual([...order.correctOrder],['a','c','b']);
  assert.deepEqual(changes,[true,true,true]);
});

test('notebook player shows the saved mistake, checks matching from each local source, then locks the cards',async t=>{
  const w=browser(t), d=w.document, turn=()=>new Promise(resolve=>setImmediate(resolve));
  d.body.innerHTML='<main id="player"></main><aside id="book"></aside><dialog id="modal"></dialog>';
  w.scrollTo=()=>{};
  for(const name of ['lesson/lesson-parser','studio/presentation-model','notebook/player']) {
    w.eval(fs.readFileSync(require.resolve('../public/members/module/'+name+'.js'),'utf8'));
  }
  function el(tag,label,cls) {
    const node=d.createElement(tag);node.textContent=label||'';node.className=cls||'';return node;
  }
  const task={type:'matching',points:4,question:'Dopasuj',interaction:scored.create('matching')};
  const items=new Map(), answers=[], messages=[];
  let payload;
  const ui={items,el,M:{categories:{question:'Pytanie'}},indexRow:r=>r,clearImages(){},sourceLink(){},
    muted:v=>el('small',v),line:(...nodes)=>{const div=el('div');div.append(...nodes);return div;},
    btn:(label,fn)=>{const b=el('button',label);b.onclick=()=>fn(b);return b;},cfg:()=>({}),
    api:{post:async()=>payload,push:e=>answers.push(e),toast:v=>messages.push(v),flush:async()=>true}};
  const player=w.NotebookPlayer(ui);
  for(const [kind,data] of [
    ['lesson',{task,html:'<p>Państwa</p>'}],
    ['presentation',{item:{...task,type:'quiz',quizType:'matching'}}],
    ['quiz',{question:quiz.createQuestion({...task,prompt:task.question})}],
    ['quiz',{deck:true,question:quiz.createQuestion({...task,prompt:task.question})}]
  ]){
    const row={id:kind+answers.length,type:'question',ref:{kind},good:0,bad:0};
    items.set(row.id,row);payload={summary:row,data,lastWrong:['1','0']};
    player.open(row);await turn();
    const stage=d.querySelector('.stage');
    assert.match(stage.textContent,/Polska → Paryż/,stage.textContent);
    const [left,right]=stage.querySelectorAll('.sq-pair-columns>div');
    for(const [i,text] of ['Warszawa','Paryż'].entries()) {
      left.children[i].click();
      [...right.children].find(el=>el.textContent.includes(text)).click();
    }
    [...d.querySelectorAll('.nav button')].find(el=>el.textContent==='Sprawdź').click();
    await turn();
    assert.deepEqual(messages,[]);
    assert.equal(answers.at(-1).correct,true);
    assert.deepEqual([...answers.at(-1).answer],['0','1']);
    assert.match(d.querySelector('.stage').textContent,/4 \/ 4 pkt/);
    assert.equal(d.querySelectorAll('.stage .sq-control :is(input,button,select):enabled').length,0);
  }
  assert.equal(answers.length,4);
});
