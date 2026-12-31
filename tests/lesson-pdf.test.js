'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const parser=require('../public/members/module/lesson/lesson-parser');
const viewer=fs.readFileSync(require.resolve('../public/assets/js/lesson-pdf.js'),'utf8')
  .replace("await import('/assets/build/pdf/pdf.min.mjs')",'window.pdfEngine');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function setup(t,controls=false) {
  const ref='documents/'+'a'.repeat(64)+'.pdf';
  const markup=parser.renderMarkdown(':::pdf\nid: '+ref+'\npdf_mode: local\nowner: test.md\nrepository: glowne\ncontrols: '+controls+'\n:::');
  const {window:w}=new JSDOM('<body>'+markup+'</body>',{url:'https://example.test/members/module/lesson/',runScripts:'outside-only'});
  const d=w.document, stats={destroyed:0,revoked:[],reads:[],renders:[]};
  const page=n=>({
    getViewport:({scale})=>({width:540*scale,height:730*scale}),
    render:({canvas})=>{
      canvas.dataset.n=n;
      stats.renders.push(n);
      return {promise:Promise.resolve(),cancel(){}};
    },
    cleanup(){}
  });
  const file={numPages:3,getPage:async n=>page(n)};
  w.pdfEngine={GlobalWorkerOptions:{},getDocument:()=>({
    promise:Promise.resolve(file),
    destroy:async()=>{stats.destroyed++;},
  })};
  w.ChemContentLibrary={readLessonPdf:async(input,signal)=>{
    stats.reads.push({input,signal});
    return new Blob(['%PDF-1.6'],{type:'application/pdf'});
  }};
  w.URL.createObjectURL=()=> 'blob:local';
  w.URL.revokeObjectURL=value=>stats.revoked.push(value);
  w.eval(viewer);
  t.after(()=>{w.ChemLessonPdf.release(d);w.close();});
  const get=selector=>d.querySelector(selector);
  return {w,d,stats,get,file,page,ref,viewer:w.ChemLessonPdf};
}

test('lesson PDF without toolbar loads once near viewport, handles keys and swipe, and releases resources',async t=>{
  const {w,d,stats,get,ref,viewer}=setup(t);
  let arrive;
  w.IntersectionObserver=class {
    constructor(callback){arrive=()=>callback([{isIntersecting:true}]);}
    observe(){}
    disconnect(){}
  };
  viewer.bind(d);viewer.bind(d);
  assert.equal(stats.reads.length,0);
  arrive();await tick();
  viewer.bind(d);await tick();
  assert.equal(stats.reads.length,1);
  assert.deepEqual({...stats.reads[0].input},{owner:'test.md',repositoryId:'glowne',reference:ref});
  assert.equal(get('.lesson-pdf-toolbar').hidden,true);
  assert.match(get('small').textContent,/palca/);
  const stage=get('.lesson-pdf-stage');
  let escaped=0;
  d.addEventListener('keydown',()=>escaped++);
  const press=key=>stage.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  press('ArrowRight');await tick();
  assert.equal(get('canvas').dataset.n,'2');
  stage.getBoundingClientRect=()=>({left:0,width:400});
  stage.dispatchEvent(new w.MouseEvent('click',{clientX:40}));await tick();
  assert.equal(get('canvas').dataset.n,'1');
  for(const [type,clientX] of [['touchstart',280],['touchend',50]]) {
    const event=new w.Event(type);
    event[type==='touchstart'?'touches':'changedTouches']=[{clientX,clientY:100}];
    stage.dispatchEvent(event);
  }
  stage.click();await tick();
  assert.equal(get('canvas').dataset.n,'2');
  press('End');await tick();press('ArrowRight');await tick();
  assert.equal(get('canvas').dataset.n,'3');
  assert.equal(escaped,0);
  assert.deepEqual(stats.renders,[1,2,1,2,3]);
  viewer.release(d);viewer.release(d);
  assert.equal(stats.reads[0].signal.aborted,true);
  assert.equal(get('canvas'),null);
  assert.deepEqual(stats.revoked,['blob:local']);
  assert.equal(stats.destroyed,1);
});

test('lesson PDF with toolbar retries after network error and ignores late page renders',async t=>{
  const {w,d,stats,get,file,page,viewer}=setup(t,true);
  const read=w.ChemContentLibrary.readLessonPdf;
  w.ChemContentLibrary.readLessonPdf=async()=>{throw Error('offline');};
  viewer.bind(d);await tick();
  assert.match(get('[role=status]').textContent,/Spróbuj ponownie/);
  w.ChemContentLibrary.readLessonPdf=read;
  get('[role=status] button').click();await tick();
  assert.equal(get('.lesson-pdf-toolbar').hidden,false);
  assert.equal(get('.lesson-pdf-toolbar a').href,'blob:local');
  assert.equal(get('[aria-label="Poprzednia strona PDF"]').disabled,true);
  let finishSecond;
  file.getPage=async n=>n===2 ? new Promise(resolve=>{finishSecond=()=>resolve(page(n));}) : page(n);
  get('[aria-label="Następna strona PDF"]').click();
  const number=get('[aria-label="Strona PDF"]');
  number.value='99';number.dispatchEvent(new w.Event('change'));await tick();
  finishSecond();await tick();
  assert.equal(number.value,'3');
  assert.equal(get('[aria-label="Następna strona PDF"]').disabled,true);
  assert.deepEqual(stats.renders,[1,3]);
  get('[aria-label="Powiększ PDF"]').click();await tick();
  assert.equal(get('canvas').style.width,'125%');
  assert.equal(get('canvas').dataset.n,'3');
});

test('lesson PDF verifies page one before upload and rejects a password-protected document',async t=>{
  const {w,stats,file,viewer}=setup(t);
  await viewer.verify(new Uint8Array([1]));
  file.getPage=async()=>{throw Object.assign(Error(),{name:'PasswordException'});};
  await assert.rejects(viewer.verify(new Uint8Array([1])),/bez hasła/);
  assert.equal(stats.destroyed,2);
});

test('lesson PDF passes through the actual library and media functions with author and student permissions',async t=>{
  const library=require('../netlify/functions/content-library');
  const media=require('../netlify/functions/content-media');
  const env={GIT_PROVIDER:'gitea',GITEA_BASE_URL:'https://git.example.test',GITEA_API_URL:'',
    GITEA_OWNER:'school',GITEA_REPO:'course',GITEA_TOKEN:'test-token',GITEA_CONTENT_ROOT:'',GITEA_CONTENT_REPOSITORIES:''};
  const previous=global.fetch;
  const {window:w}=new JSDOM('',{url:'https://course.example.test/members/',runScripts:'outside-only'});
  t.after(()=>{global.fetch=previous;w.close();});
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
    process.env[key]=value;
  }
  let roles=['admin'],stored,gitCalls=0;
  const context={clientContext:{user:{id:'teacher'},identity:{url:w.location.origin+'/.netlify/identity'}}};
  global.fetch=async (url,options)=>{
    if(String(url)===context.clientContext.identity.url+'/user')return Response.json({id:'teacher',app_metadata:{roles}});
    assert.match(String(url),/^https:\/\/git\.example\.test\/api\/v1\/repos\/school\/course\/contents\/lessons\/redoks\/documents\/[a-f0-9]{64}\.pdf/);
    gitCalls++;
    if(options.method==='POST') stored=JSON.parse(options.body).content;
    return Response.json({content:stored,encoding:'base64',sha:'e'.repeat(40)});
  };
  w.ChemAuth={getAccessToken:async()=>'session'};
  w.fetch=async (url,options)=>{
    assert.equal(url.origin,w.location.origin);
    const handler=url.pathname.endsWith('/content-media')?media:library;
    const event={httpMethod:options.method,body:options.body,queryStringParameters:Object.fromEntries(url.searchParams),
      headers:{...Object.fromEntries(new Headers(options.headers)),host:w.location.host,origin:w.location.origin,'x-forwarded-proto':'https'}};
    const result=await handler.handler(event,context);
    return new Response(result.isBase64Encoded?Buffer.from(result.body,'base64'):result.body,{headers:result.headers,status:result.statusCode});
  };
  w.eval(fs.readFileSync(require.resolve('../public/assets/js/content-library.js'),'utf8'));
  const client=w.ChemContentLibrary;
  const bytes=Buffer.from('%PDF-1.6\n'+('12345678'.repeat(137000))+'\n%%EOF\n');
  const upload={owner:'redoks.md',repositoryId:'default',contentBase64:bytes.toString('base64')};
  const saved=await client.uploadLessonPdf(upload);
  assert.equal(stored,upload.contentBase64);
  assert.equal(saved.owner,'redoks.md');
  roles=['active'];
  await assert.rejects(client.uploadLessonPdf(upload),{code:'ADMIN_REQUIRED'});
  const blob=await client.readLessonPdf(saved);
  assert.equal(blob.type,'application/pdf');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),bytes);
  roles=[];
  await assert.rejects(client.readLessonPdf(saved),{code:'ACCESS_REQUIRED'});
  assert.equal(gitCalls,2);
});
