'use strict';
const model = require('../public/assets/js/notebook-model');
const scheduler = require('../public/assets/js/study-scheduler');
const nav = require('../public/assets/js/lesson-navigation');
const progress = require('./progress-common');
const storage = require('./progress-storage');
const repository = require('./content-repository');
const lesson = require('../public/members/module/lesson/lesson-parser');
const slides = require('./presentation-common');
const slideModel = require('../public/members/module/studio/presentation-model');
const quiz = require('./quiz-common');
const exam = require('./exam-common');
const examStore = require('./exam-storage');

function fail(code='NOT_AVAILABLE',status=404) { throw Object.assign(new Error(code),{code,status}); }
const clean = (s,n=180) => String(s||'').replace(/\s+/g,' ').trim().slice(0,n);
const unescape = s => String(s||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function attr(tag,name) { return unescape(tag.match(new RegExp('data-'+name+'="([^"]*)"'))?.[1]); }
function lessonImages(html) {
  return [...html.matchAll(/<figure [^>]+data-lesson-media-ref=[^>]+>/g)].map(([tag])=>({
    ref:attr(tag,'lesson-media-ref'), repositoryId:attr(tag,'lesson-media-repository'),
    owner:attr(tag,'lesson-media-owner'), alt:attr(tag,'lesson-media-alt')
  }));
}
function safeImage(image) {
  if (!image?.ref) return null;
  return {ref:image.ref,alt:clean(image.alt),repositoryId:image.repositoryId||'',owner:image.owner||''};
}
function catalogKey(kind,repo,file) { return [kind,repo||'default',file].join('/'); }
// Match the fallback material key used by public/assets/js/progress.js.
function runtimeId(kind,repo,file){
  let hash=2166136261;
  for(const char of kind+':'+repo+':'+file)hash=Math.imul(hash^char.charCodeAt(0),16777619);
  return kind+'-'+(hash>>>0).toString(36);
}
async function accessContext(ctx) {
  if (ctx.catalogReady) return ctx.catalogReady;
  return ctx.catalogReady = (async()=>{
    const [catalog,stored]=await Promise.all([storage.readCatalog(ctx.store),storage.readUser(ctx.store,ctx.auth.userId)]);
    const user=progress.activeUserDocument(stored.document,catalog);
    const access=progress.sequenceAccessMap(catalog,progress.aggregateUser(user,catalog),user.preferences);
    const nodes=new Map(catalog.nodes.map(n=>[n.id,n])), related=new Map();
    const defaultId = repository.publicConfigurations().find(r=>r.default)?.id || 'default';
    for (const n of catalog.nodes) {
      const file = n.settings.contentFile || n.settings.quizId || n.settings.examId;
      if (!file) continue;
      const key=catalogKey(n.type,n.settings.repositoryId && n.settings.repositoryId!=='default'?n.settings.repositoryId:defaultId,file);
      if (!related.has(key)) related.set(key,[]);
      related.get(key).push(n);
    }
    const blocked=new Set(user.preferences.lockedStepIds);
    const check = (r,courseId='',gate) => {
      const repo = r.repo==='default'?defaultId:r.repo;
      const links=related.get(catalogKey(r.kind,repo,r.file))||[];
      const ids=new Set([...links.map(n=>n.id),r.material,courseId,r.kind+':'+repo+':'+r.file].filter(Boolean));
      if(!ctx.admin&&gate?.catalogued&&!links.length)fail('LOCKED',403);
      if (!ctx.admin && blocked.has(r.step)) fail('LOCKED',403);
      let course='',section='';
      const ancestors = new Set();
      for (let id of ids) {
        while (id && !ancestors.has(id)) {
          ancestors.add(id);
          if (!ctx.admin && (blocked.has(id) || access[id]?.allowed===false || catalog.invalidatedAt[id]&&!nodes.has(id))) fail('LOCKED',403);
          const n=nodes.get(id);
          if (!n) break;
          if (!n.parentId || n.type==='course') course=n.title;
          else if (['section','department'].includes(n.type)) section=n.title;
          id=n.parentId;
        }
      }
      if (!ctx.admin && ctx.config.courses.length && !ctx.config.courses.some(id=>ancestors.has(id) && (links.length && links.some(n=>{
        let current=n; while(current) { if (current.id===id) return true; current=nodes.get(current.parentId); } return false;
      }) || courseId===id))) fail('LOCKED',403);
      const info={links,course:course||courseId||'',section,repo};
      if(gate)checkPosition(r,info,gate);
      return info;
    };
    function checkPosition(r,info,gate){
      if(ctx.admin||!gate.index||!['lesson','presentation'].includes(r.kind))return;
      const manifest=nav.materialId(info.repo,r.file);
      const related=info.links.find(n=>n.id===r.material)||info.links[0]||
        (r.kind==='lesson'?catalog.lessonManifests[manifest]:null);
      const fallback=r.kind==='lesson'?manifest:runtimeId('presentation',info.repo,r.file);
      const record=user.records[related?.id]||user.records[fallback]||user.records[runtimeId(r.kind,r.repo,r.file)];
      const details=record?.details||{};
      if(record?.status==='completed'||nav.stepOverride(r.step,user.preferences)==='allow')return;
      if(r.kind==='presentation'){
        if(gate.requiresVisit && !(details.visitedSlides||[]).includes(r.step) && details.lastSlideId!==r.step) fail('LOCKED',403);
        return;
      }
      if(!nav.policy(related?.settings?.steps?.length?related.settings.navigation:gate.navigation,user.preferences).sequential)return;
      if((details.completedStepIds||[]).includes(r.step)||details.currentStepId===r.step||details.highestReachedStepId===r.step)return;
      const indexOf=id=>gate.slides?.findIndex(s=>s.id===id)??-1;
      const highest=gate.slides?Math.max(indexOf(details.highestReachedStepId),indexOf(details.currentStepId)):
        Math.max(Number(details.highestReachedStepIndex)||0,Number(record?.lastPosition?.stepIndex)||0);
      if(gate.index>highest)fail('LOCKED',403);
    }
    return {user,check,checkPosition,catalog};
  })();
}
async function definition(ctx,r) {
  const key=catalogKey(r.kind,r.repo,r.file);
  if (!ctx.cache.has(key)) ctx.cache.set(key,(async()=>{
    if (r.kind==='generated') {
      const entry=await storage.readEntry(ctx.store,ctx.prefix+'generated/'+r.file);
      if (!entry || !ctx.config.generation || entry.value.origins.some(origin=>!['lesson','presentation','quiz'].includes(origin.kind))) fail();
      for (const [i,origin] of entry.value.origins.entries()) {
        const original=await source(ctx,origin,entry.value.gates?.[i]);
        if(!original.summary.ai)fail();
      }
      return entry.value.definition;
    }
    const asset=await repository.readAsset(r.kind,r.file,{repositoryId:r.repo});
    ctx.cache.set('file/'+key,asset.sha);
    if (r.kind==='lesson') return lesson.parseLesson(asset.content,r.file);
    const raw=JSON.parse(asset.content);
    if (r.kind==='exam') {
      if (raw.examId!==r.file || (raw.status||raw.metadata?.status)!=='published') fail();
      const def=exam.normalizeDefinition(raw,r.file);
      const window=exam.availabilityState(def,ctx.auth.userId);
      if (!window.available && window.reason!=='EXAM_CLOSED') fail();
      return def;
    }
    if (raw.metadata?.status!=='published') fail();
    if (r.kind==='presentation') {
      if (raw.presentationId!==r.file) fail();
      return slides.normalizeDefinition(raw,r.file);
    }
    if (!quiz.validateDefinition(raw,r.file).valid || raw.mode==='deck' && !raw.metadata.active) fail();
    return raw;
  })());
  return ctx.cache.get(key);
}
async function examItem(ctx,r,def) {
  const key='attempt/'+r.repo+'/'+r.file+'/'+r.part;
  if (!ctx.cache.has(key)) ctx.cache.set(key,examStore.readAttempt(examStore.getExamStore(),r.repo,r.file,ctx.auth.userId,r.part));
  const attempt=(await ctx.cache.get(key))?.value;
  if (!attempt || attempt.userId!==ctx.auth.userId || attempt.attemptId!==r.part || !['submitted','timed_out','graded','finished','completed'].includes(attempt.status) || attempt.resetAt || attempt.preview || !attempt.result || !attempt.definitionSnapshot) fail();
  const allow = definition => exam.resultForStudent(attempt,definition).questions?.find(q=>q.questionId===r.step);
  const a=allow(attempt.definitionSnapshot), b=allow(def);
  if (!a || !b || !Array.isArray(a.correctAnswerDisplay) || !Array.isArray(b.correctAnswerDisplay)) fail();
  const original=attempt.questions.find(q=>q.questionId===r.step);
  if (!original || original.type==='open_answer' || !def.questions.some(q=>q.questionId===r.step)) fail();
  return {original,question:exam.safeQuestion(original),scoring:attempt.definitionSnapshot.scoring,explanation:a.explanation && b.explanation || ''};
}
async function source(ctx,input,previousGate) {
  const r=model.reference(input);
  if (!r) fail('INVALID_REFERENCE',400);
  const {check,checkPosition}=await accessContext(ctx);
  const def=await definition(ctx,r);
  const info=r.kind==='generated'?{}:check(r,def.metadata?.courseId,{catalogued:previousGate?.catalogued});
  const gate={catalogued:!!info.links?.length};
  let title='',text='',type='question',index=0,images=[],tags=def.metadata?.tags||[],extra={}, data, ai=false;
  const sourceName=def.title || def.metadata?.title || def.metadata?.name||r.file;
  if (r.kind==='lesson') {
    index=model.indexOf(def.slides,r);
    const slide=def.slides[index];
    if (!slide) fail();
    Object.assign(gate,{index,navigation:def.navigation});
    checkPosition(r,info,{...gate,slides:def.slides});
    const open=[...slide.html.matchAll(/<section class="lesson-student-answer" [^>]*>/g)].find(([tag])=>attr(tag,'question-id')===r.part);
    if (r.part && !open && !(r.part==='task' && slide.task)) fail();
    const task = open ? {type:'open',question:attr(open[0],'question')} : slide.task;
    // The parser emits nested sections for the teacher's answer review.
    const visibleHtml=slide.html.replace(/<section class="lesson-answer-review"[\s\S]*?<section class="lesson-answer-ai-result"[^>]*><\/section><\/section>/g,'');
    const html=visibleHtml.replace(/<section class="lesson-support-card lesson-ai-help"[^>]*>[\s\S]*?<\/section>/g,'');
    const topic=unescape(html.replace(/<[^>]*>/g,' '));
    type=task?'question':'slide';
    title=task?.question || slide.title;
    text=[topic,task?.label,task?.text,...(task?.options||[])].join(' ');
    images=lessonImages(visibleHtml);
    data={task,html,images,layout:slide.layout,background:slide.background,color:slide.backgroundColor,heading:slide.title};
    const help=slide.html.match(/<section class="lesson-support-card lesson-ai-help" [^>]+>/)?.[0]||'';
    ai=!!help;
    let author=attr(help,'ai-author-context');
    try{author=JSON.parse(author);}catch{}
    extra={slide,images,task,topic,help,author,includeSlide:attr(help,'ai-include-slide')==='true',
      includeTask:attr(help,'ai-include-task')==='true',prompt:attr(help,'ai-prompt'),repository:attr(help,'ai-repository'),point:attr(help,'ai-point')};
  } else if (r.kind==='presentation') {
    index=model.indexOf(def.slides,r);
    const slide=def.slides[index];
    if (!slide) fail();
    gate.index=index;
    gate.requiresVisit=def.slides.slice(0,index).some(s=>s.elements.some(el=>el.type==='quiz'&&el.blockNextUntilCorrect));
    checkPosition(r,info,gate);
    const item=r.part ? slide.elements.find(el=>el.type==='quiz' && el.elementId===r.part) : null;
    if (r.part && !item) fail();
    const publicSlide=slides.safeStudentDefinition(def,r.file).slides[index];
    data={slide:publicSlide,aspect:def.settings.aspectRatio,item:item||null};
    type=item?'question':'slide';
    title=item?.question || slide.title || 'Slajd '+(index+1);
    text=slideModel.slideText(slide);
    images=slide.elements.filter(el=>el.type==='image').map(el=>({ref:el.ref||el.imageRef,alt:el.alt,repositoryId:el.repositoryId}));
    if (slide.backgroundRef) images.push({ref:slide.backgroundRef,repositoryId:slide.backgroundRepositoryId});
    ai=slideModel.aiScope(def.settings,slide)!=='off';
    extra={slide,item,images};
  } else if (r.kind==='exam') {
    extra=await examItem(ctx,r,def);
    index=def.questions.findIndex(q=>q.questionId===r.step);
    title='Zadanie '+(index+1); text=''; data={question:extra.question};
  } else {
    const questions=scheduler.cards(def.questions);
    index=questions.findIndex(q=>q.studyKey===r.step+(r.part?'/'+r.part:''));
    const question=questions[index];
    if (!question) fail();
    const q=quiz.publicDefinition({questions:[question]}).questions[0];
    if (def.settings.showFeedback===false) delete q.explanation;
    type=['flashcard','image_occlusion'].includes(q.type)?'card':'question';
    title=q.front?.text || q.prompt || 'Fiszka';
    text=[q.front?.text,q.back?.text,q.prompt,...q.options.map(o=>o.text)].join(' ');
    images=[...(q.front?.images||[]),q.image,...q.options.map(o=>o.image)].filter(i=>i?.ref);
    if (q.type==='image_occlusion') images=[];
    tags=[...tags,...(q.tags||[])];
    data={question:q,showFeedback:def.settings.showFeedback,deck:def.mode==='deck'};
    ai=q.aiHelpEnabled===true;
    extra={question};
  }
  let revision=ctx.cache.get('file/'+catalogKey(r.kind,r.repo,r.file))||'';
  if (!ctx.skipRevision && ['presentation','quiz','lesson'].includes(r.kind)) {
    const list='tree/'+r.kind+'/'+r.repo;
    if (!ctx.cache.has(list)) ctx.cache.set(list,repository.listAssets(r.kind,{repositoryId:r.repo,verifyNested:false})
      .then(items=>new Map(items.map(item=>[item.filename,item.sha]))).catch(()=>new Map()));
    revision=(await ctx.cache.get(list)).get(r.file)||'';
  }
  const summary={revision,title:clean(title,250),text:clean(text,650),source:clean(sourceName),tags:[...new Set(tags)].slice(0,30),
    points:data.question?.points??data.task?.points??data.item?.points??1,requiresAi:data.question?.gradingMode==='ai',
    course:clean(info.course),section:clean(info.section),courseId:def.metadata?.courseId||'',type,number:index+1,
    ai,gradable:type==='question' && data.task?.type!=='open' && data.item?.quizType!=='open_answer' && (data.question?.type!=='open'||(data.question.gradingMode==='ai'&&data.question.points>0)),image:safeImage(images[0])};
  return {ref:r,repo:info.repo,def,summary,data,extra,gate};
}
module.exports={accessContext,source,fail,clean};
