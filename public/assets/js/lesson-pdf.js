// Load PDF.js only when a local document becomes visible, or during a Studio upload.
(function(root) {
  'use strict';
  const base='/assets/build/pdf/';
  const active=new WeakMap();
  async function loadEngine() {
    const pdf=await import('/assets/build/pdf/pdf.min.mjs');
    pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
    pdf.GlobalWorkerOptions.rendererSrc=base+'pdf.renderer.min.mjs';
    return pdf;
  }
  function load(pdf,bytes,doc) {
    const origin=root.location.origin;
    return pdf.getDocument({
      data:new Uint8Array(bytes),ownerDocument:doc,enableXfa:false,
      cMapUrl:origin+base+'cmaps/',cMapPacked:true,
      standardFontDataUrl:origin+base+'standard_fonts/',wasmUrl:origin+base+'wasm/',
      iccUrl:origin+base+'iccs/',maxImageSize:32000000
    });
  }
  async function verify(bytes) {
    const pdf=await loadEngine();
    const job=load(pdf,bytes,root.document);
    try {
      const file=await job.promise;
      if(!file.numPages) throw Error();
      await file.getPage(1);
    } catch (error) {
      throw Error(error.name==='PasswordException'?'Wybierz PDF bez hasła.':'Nie można odczytać tego dokumentu PDF.');
    } finally {await job.destroy();}
  }
  function release(host) {
    host?.querySelectorAll?.('[data-lesson-pdf]').forEach(card=>active.get(card)?.());
  }
  function bind(host) {
    host.querySelectorAll('[data-lesson-pdf]').forEach(card=>{
      if(active.has(card)) return;
      const view=card.ownerDocument.defaultView;
      const launch=()=>{
        observer?.disconnect();
        if(card.isConnected && active.get(card)===pending) mount(card);
      };
      const observer=view.IntersectionObserver && new view.IntersectionObserver(rows=>{
        if(rows.some(row=>row.isIntersecting)) launch();
      },{rootMargin:'220px'});
      const pending=()=>{observer?.disconnect();active.delete(card);};
      active.set(card,pending);
      if(observer) observer.observe(card);
      else launch();
    });
  }
  function mount(card) {
    const doc=card.ownerDocument, view=doc.defaultView, options=card.dataset;
    const drive=options.lessonPdf==='drive', controls=options.controls==='true';
    const title=card.querySelector('strong'), status=card.querySelector('[role=status]');
    const create=(tag,text,cls)=>{
      const el=doc.createElement(tag);
      if(text) el.textContent=text;
      if(cls) el.className=cls;
      return el;
    };
    const button=(label,action)=>{
      const b=create('button',label);
      b.type='button'; b.onclick=action;return b;
    };
    const toolbar=create('div',null,'lesson-pdf-toolbar'), stage=create('div',null,'lesson-pdf-stage');
    const cancel=new AbortController();
    let loading,file,render,resize,timeout,page=1,version=0,zoom=1,objectUrl,download;
    const current=()=>card.isConnected && !cancel.signal.aborted;
    function cleanup() {
      active.delete(card);cancel.abort();version++;
      card.onkeydown=null;
      view.clearTimeout(timeout);resize?.disconnect();render?.cancel();
      if(loading) void loading.destroy().catch(()=>{});
      if(objectUrl) root.URL.revokeObjectURL(objectUrl);
      stage.replaceChildren();
    }
    active.set(card,cleanup);
    const fullscreen=button('Pełny ekran',async()=>{
      try {
        if(doc.fullscreenElement===card) await doc.exitFullscreen();
        else await card.requestFullscreen();
      } catch {
        status.hidden=false;status.textContent='Pełny ekran jest niedostępny w tej przeglądarce.';
      }
    });
    const onFullscreen=()=>{fullscreen.textContent=doc.fullscreenElement===card?'Wróć do lekcji':'Pełny ekran';};
    doc.addEventListener('fullscreenchange',onFullscreen);
    cancel.signal.addEventListener('abort',()=>doc.removeEventListener('fullscreenchange',onFullscreen));
    toolbar.append(title);
    if(doc.fullscreenEnabled) toolbar.append(fullscreen);
    card.replaceChildren(toolbar,stage,status);
    toolbar.hidden=!controls;
    card.setAttribute('aria-label',title.textContent);
    function failed(reason) {
      if(!current()) return;
      stage.setAttribute('aria-busy','false');
      status.hidden=false;
      status.replaceChildren(create('span',reason),button('Spróbuj ponownie',()=>{
        cleanup();
        status.textContent='Wczytywanie dokumentu PDF…';
        mount(card);
      }));
      if(download) status.append(download);
    }
    if(drive) {
      const media=root.NextMedGoogleMedia?.drivePdf?.(options.drive);
      if(!media) return failed('Sprawdź adres dokumentu na Dysku Google.');
      const frame=create('iframe');
      frame.title=title.textContent; frame.referrerPolicy='no-referrer';
      frame.setAttribute('allow','fullscreen');frame.allowFullscreen=true;
      if(options.pdfProtection==='1') {
        frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-presentation');
      } else {
        const outside=create('a','Otwórz w Google ↗');
        outside.href=media.href;outside.target='_blank';outside.rel='noopener noreferrer';
        toolbar.append(outside);
      }
      frame.onload=()=>{view.clearTimeout(timeout);status.hidden=true;};
      frame.onerror=()=>failed('Nie udało się otworzyć pliku z Dysku Google. Sprawdź dostęp.');
      timeout=view.setTimeout(()=>failed('Google nie potwierdził wczytania dokumentu. Sprawdź udostępnianie.'),25000);
      frame.src=media.embedUrl;stage.append(frame);return;
    }

    const prev=button('←',()=>go(page-1)), next=button('→',()=>go(page+1));
    prev.setAttribute('aria-label','Poprzednia strona PDF');next.setAttribute('aria-label','Następna strona PDF');
    const count=create('span'),position=create('input');
    position.type='number';position.min=1;position.setAttribute('aria-label','Strona PDF');
    position.onchange=()=>go(position.valueAsNumber);
    const smaller=button('−',()=>scale(-.25)),larger=button('+',()=>scale(.25));
    smaller.setAttribute('aria-label','Pomniejsz PDF');larger.setAttribute('aria-label','Powiększ PDF');
    const nav=create('div',null,'lesson-pdf-nav');
    nav.append(prev,position,count,next,smaller,larger);
    toolbar.insertBefore(nav,title.nextSibling);
    nav.hidden=true;
    const hint=create('small','Zmieniaj strony kliknięciem lewej lub prawej strony kartki, przesunięciem palca albo strzałkami.');
    stage.tabIndex=0;
    stage.setAttribute('role','group');
    stage.setAttribute('aria-label',title.textContent+'. '+hint.textContent);
    function go(requested) {
      if(!file) return;
      const n=Number.isInteger(requested)?Math.max(1,Math.min(file.numPages,requested)):page;
      position.value=String(n);
      if(page===n && stage.firstChild) return;
      page=n;stage.scrollTop=0;stage.scrollLeft=0;void paint();
    }
    function scale(diff) {
      zoom=Math.min(3,Math.max(1,zoom+diff));
      void paint();
    }
    async function paint() {
      if(!file || !current()) return;
      const turn=++version;
      render?.cancel();
      stage.setAttribute('aria-busy','true');
      prev.disabled=page<=1;next.disabled=page>=file.numPages;
      smaller.disabled=zoom===1;larger.disabled=zoom===3;
      status.hidden=false;status.textContent='Wczytywanie strony '+page+'…';
      try {
        const sheet=await file.getPage(page);
        if(!current() || version!==turn) return;
        const unit=sheet.getViewport({scale:1});
        const width=Math.max(1,stage.clientWidth || 800)*zoom;
        const ratio=Math.min(view.devicePixelRatio || 1,2);
        // Keep only the current page and limit the backing store on high-DPI phones.
        const factor=Math.min(width*ratio/unit.width,Math.sqrt(6000000/(unit.width*unit.height)),8192/Math.max(unit.width,unit.height));
        const viewport=sheet.getViewport({scale:factor});
        const canvas=create('canvas');
        canvas.width=Math.max(1,Math.floor(viewport.width));canvas.height=Math.max(1,Math.floor(viewport.height));
        canvas.style.width=zoom*100+'%';
        canvas.setAttribute('role','img');
        canvas.setAttribute('aria-label',title.textContent+' · strona '+page+' z '+file.numPages);
        render=sheet.render({canvas,viewport});
        await render.promise;
        if(!current() || version!==turn) return;
        stage.replaceChildren(canvas);
        stage.setAttribute('aria-busy','false');
        status.textContent='Strona '+page+' z '+file.numPages;status.hidden=true;
        sheet.cleanup();
      } catch(error) {
        if(version===turn && error.name!=='RenderingCancelledException') failed('Nie udało się wyświetlić strony dokumentu.');
      }
    }
    card.onkeydown=event=>{
      if(event.target===position || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const target={ArrowRight:page+1,ArrowLeft:page-1,PageDown:page+1,PageUp:page-1,Home:1,End:file?.numPages}[event.key];
      if(!Number.isInteger(target) || !file) return;
      event.stopPropagation();event.preventDefault();go(target);
    };
    let start,swiped=0;
    stage.addEventListener('touchstart',event=>{
      start=event.touches.length===1 && zoom===1?event.touches[0]:null;
    },{passive:true});
    stage.addEventListener('touchcancel',()=>{start=null;},{passive:true});
    stage.addEventListener('touchend',event=>{
      if(!start) return;
      const end=event.changedTouches[0], dx=end.clientX-start.clientX;
      if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(end.clientY-start.clientY)*1.5) {
        swiped=Date.now();go(page+(dx<0?1:-1));
      }
      start=null;
    },{passive:true});
    stage.onclick=event=>{
      if(zoom!==1 || Date.now()-swiped<450 || !file || !stage.firstChild) return;
      const bounds=stage.getBoundingClientRect();
      go(page+(event.clientX-bounds.left < bounds.width/2?-1:1));
    };
    async function open() {
      try {
        const [pdf,blob]=await Promise.all([loadEngine(),root.ChemContentLibrary.readLessonPdf({
          reference:options.ref,owner:options.owner,repositoryId:options.repository
        },cancel.signal)]);
        if(!current()) return;
        objectUrl=root.URL.createObjectURL(blob);
        download=create('a','Pobierz PDF'); download.download=title.textContent+'.pdf';download.href=objectUrl;
        toolbar.append(download);
        const bytes=await blob.arrayBuffer();
        if(!current()) return;
        loading=load(pdf,bytes,doc);
        file=await loading.promise;
        if(!current()) return;
        count.textContent='/ '+file.numPages;
        position.max=file.numPages;
        nav.hidden=false;
        if(!controls && file.numPages>1) card.append(hint);
        go(1);
        if(view.ResizeObserver) {
          let width=stage.clientWidth;
          resize=new view.ResizeObserver(()=>{
            if(!stage.clientWidth || width===stage.clientWidth) return;
            width=stage.clientWidth;
            view.clearTimeout(timeout);timeout=view.setTimeout(paint,130);
          });
          resize.observe(stage);
        }
      } catch(error) {
        failed(error.name==='PasswordException'?'Ten dokument wymaga hasła.':'Nie udało się wczytać dokumentu. Sprawdź połączenie i dostęp do lekcji.');
      }
    }
    void open();
  }
  root.ChemLessonPdf=Object.freeze({bind,release,verify});
})(window);
