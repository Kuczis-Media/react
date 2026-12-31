// One scratchpad per open lesson. The renderer replaces the contents of the
// slide, so keep its iframe outside that subtree, including for canvas slides.
(function(root) {
  'use strict';
  const sessions=new WeakMap();
  let sequence=0;
  function createPanel(content) {
    const doc=content.ownerDocument;
    function create(tag,text,cls) {
      const node=doc.createElement(tag);
      if(text) node.textContent=text;
      if(cls) node.className=cls;
      return node;
    }
    const panel=create('section',null,'lesson-scratchpad');
    panel.hidden=true;
    panel.id='lesson-scratchpad-'+(++sequence);
    panel.setAttribute('aria-label','Tablica do obliczeń');
    const bar=create('div',null,'lesson-scratchpad-bar');
    const label=create('strong','Tablica do obliczeń');
    const expand=create('button','Powiększ');
    const close=create('button','Schowaj');
    const link=create('a','Otwórz w nowej karcie ↗');
    link.href='/members/module/whiteboard/';
    link.target='_blank';link.rel='noopener noreferrer';
    expand.type=close.type='button';
    expand.setAttribute('aria-pressed','false');
    bar.append(label,expand,close);
    const foot=create('div',null,'lesson-scratchpad-foot');
    foot.append(create('small','Szkic w tldraw nie jest częścią odpowiedzi. Wynik wpisz w zadaniu.'),link);
    panel.append(bar,foot);
    content.after(panel);
    const session={panel,links:[],step:null,opener:null};
    function size(large) {
      panel.classList.toggle('is-large',large);
      expand.setAttribute('aria-pressed',String(large));
      expand.textContent=large?'Zmniejsz':'Powiększ';
    }
    function toggle(visible,origin) {
      if(visible && !session.frame) {
        const frame=create('iframe');
        frame.title='Tablica tldraw do pisania i rysowania';
        frame.referrerPolicy='no-referrer';
        frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-downloads allow-forms allow-modals');
        frame.allow='clipboard-read; clipboard-write; fullscreen';
        frame.allowFullscreen=true;
        frame.src='https://www.tldraw.com/';
        session.frame=frame;
        panel.insertBefore(frame,foot);
      }
      panel.hidden=!visible;
      if (!visible) size(false);
      for(const entry of session.links) {
        entry.setAttribute('aria-expanded',String(visible));
        entry.querySelector('.lesson-support-action').textContent=visible?'Schowaj tablicę ↑':entry.dataset.boardLabel;
      }
      if(visible) {
        session.opener=origin || session.links[0];
        if(origin) {
          panel.scrollIntoView?.({block:'nearest'});
          expand.focus({preventScroll:true});
        }
      } else if(origin) {
        session.opener?.focus();
      }
    }
    session.toggle=toggle;
    close.onclick=()=>toggle(false,close);
    expand.onclick=()=>{
      size(!panel.classList.contains('is-large'));
      panel.scrollIntoView?.({block:'start'});
    };
    return session;
  }
  function bind(content,{step=0,preview=false}={}) {
    const links=Array.from(content.querySelectorAll('a[data-lesson-board]'));
    let session=sessions.get(content);
    if(!links.length && !session) return;
    if(!session || !session.panel.isConnected) {
      session=createPanel(content);sessions.set(content,session);
    }
    const keep=session.step===step && session.links.length>0;
    session.step=step;session.links=links;
    for(const entry of links) {
      entry.setAttribute('aria-controls',session.panel.id);
      entry.dataset.boardLabel ||= entry.querySelector('.lesson-support-action').textContent;
      entry.onclick=event=>{
        if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button>0) return;
        event.preventDefault();
        session.toggle(session.panel.hidden,entry);
      };
    }
    // A long Studio preview can contain hundreds of steps. Never load a third
    // party frame there until the author explicitly opens the board.
    session.toggle(links.length>0 && (keep ? !session.panel.hidden :
      !preview && links.some(entry=>entry.dataset.lessonBoard==='auto')));
  }
  root.ChemLessonBoard=Object.freeze({bind});
})(window);
