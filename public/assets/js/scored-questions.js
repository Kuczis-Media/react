// Shared by the players, Studio, Netlify validators and server grading.
// The adapters only use these definitions for new types. Native v1 answers stay unchanged.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChemScored = api;
})(globalThis, function () {
  'use strict';
  const labels = Object.freeze({ multiple_choice: 'Wiele odpowiedzi', true_false: 'Prawda / Fałsz',
    ordering: 'Ułóż kolejność', matching: 'Połącz w pary', fill_blanks: 'Uzupełnij luki',
    slider: 'Suwak liczbowy', hotspot: 'Zaznacz na obrazku' });
  const lesson = Object.freeze(Object.keys(labels)), presentation = Object.freeze(lesson.slice(1));
  const quiz = Object.freeze(lesson.slice(2)), exam = Object.freeze(lesson.slice(-2));
  const defaultData = {
    multiple_choice: { options: ['A', 'B', 'C'], correct: ['0','1'] },
    true_false: { correct: '1' },
    ordering: { items: ['Pierwszy', 'Drugi', 'Trzeci'] },
    matching: { pairs: [['Polska', 'Warszawa'], ['Francja', 'Paryż']] },
    fill_blanks: { template: 'Stolicą Polski jest {{}}.', blanks: [['Warszawa']] },
    slider: { min: 0, max: 100, step: 1, target: 50, tolerance: 2 },
    hotspot: { image: '', alt: '', x: 50, y: 50, radius: 5 }
  };
  function create(kind) {
    return lesson.includes(kind) ? JSON.parse(JSON.stringify(defaultData[kind])) : undefined;
  }
  const norm = s => typeof s === 'string' ? s.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pl') : '';
  const text = s => norm(s) && s.length <= 500;
  const list = (a, min = 2) => Array.isArray(a) && a.length >= min && a.length <= 12;
  const unique = a => new Set(a.map(norm)).size === a.length;
  const index = (s, n) => typeof s === 'string' && /^(0|[1-9]\d?)$/.test(s) && Number(s) < n;
  const image = s => s==='/assets/water-molecule.svg' || typeof s === 'string' && s.length <= 120000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
  const pct = x => Number.isFinite(x) && x >= 0 && x <= 100;
  const grid = (v, d) => Math.abs((v - d.min) / d.step - Math.round((v - d.min) / d.step)) <= 1e-7;
  const split = template => String(template || '').split('{{}}');
  function validate(kind, d) {
    if (!d || typeof d !== 'object') return 'Brakuje ustawień pytania.';
    switch (kind) {
      case 'true_false': if (['0','1'].includes(d.correct)) return ''; break;
      case 'multiple_choice':
        if (list(d.options) && d.options.every(text) && unique(d.options) && list(d.correct, 1)
          && unique(d.correct) && d.correct.every(i => index(i,d.options.length))) return '';
        return 'Wpisz różne odpowiedzi i zaznacz poprawne.';
      case 'matching':
        if (list(d.pairs) && d.pairs.every(p => Array.isArray(p) && p.length === 2 && p.every(text))
          && [0,1].every(i => unique(d.pairs.map(p => p[i])))) return '';
        return 'Dodaj od 2 do 12 kompletnych par bez powtórzeń.';
      case 'ordering':
        if (list(d.items) && d.items.every(text) && unique(d.items)) return '';
        return 'Wpisz od 2 do 12 różnych elementów w poprawnej kolejności.';
      case 'fill_blanks':
        if (typeof d.template === 'string' && d.template.length <= 4000 && list(d.blanks,1)
          && split(d.template).length === d.blanks.length + 1 && d.blanks.every(a => list(a,1) && a.every(text))) return '';
        return 'Wstaw od 1 do 12 luk {{}} i wpisz warianty każdej odpowiedzi.';
      case 'slider':
        if ([d.min,d.max,d.step,d.target,d.tolerance].every(Number.isFinite) && d.min < d.max && d.step > 0
          && (d.max-d.min)/d.step <= 1000000 && d.step <= d.max-d.min && d.min + d.step > d.min && grid(d.max,d)
          && d.target >= d.min && d.target <= d.max && d.tolerance >= 0
          && (grid(d.target,d) || Math.abs(d.min + Math.round((d.target-d.min)/d.step)*d.step - d.target) <= d.tolerance)) return '';
        return 'Sprawdź zakres, krok i tolerancję. Wynik musi być osiągalny na suwaku.';
      case 'hotspot':
        if (image(d.image) && pct(d.x) && pct(d.y) && pct(d.radius) && d.radius > 0 && typeof d.alt === 'string' && d.alt.length <= 500) return '';
        return 'Dodaj obraz i zaznacz punkt. Tolerancja musi wynosić od ponad 0 do 100%.';
    }
    return 'Nieprawidłowa konfiguracja pytania.';
  }
  // Whitelist only public fields for an exam in progress.
  function publicData(kind, d) {
    return kind === 'slider' ? { min: d.min, max: d.max, step: d.step } : { image: d.image, alt: d.alt };
  }
  const numeric = v => typeof v === 'string' && v.length <= 48 && /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) && Number.isFinite(Number(v));
  function point(a) {
    const p = typeof a === 'string' ? a.split(',') : [];
    return p.length === 2 && p.every(numeric) && p.map(Number).every(pct) ? p.map(Number) : null;
  }
  function answered(kind, d, a) {
    if (kind === 'slider') return numeric(a) && Number(a) >= d.min && Number(a) <= d.max && grid(Number(a), d);
    if (kind === 'hotspot') return Boolean(point(a));
    if (kind === 'true_false') return ['0','1'].includes(a);
    if (!list(a,1) || !Array.from(a).every(text)) return false;
    if (kind === 'fill_blanks') return a.length === d.blanks.length;
    const size = (kind==='matching' ? d.pairs : kind==='ordering' ? d.items : d.options).length;
    return (kind === 'multiple_choice' || a.length === size) && unique(a) && a.every(s => index(s,size));
  }
  function format(kind,d,a) {
    switch (kind) {
      case 'true_false': return a === '1' ? 'Prawda' : a === '0' ? 'Fałsz' : '';
      case 'slider': return numeric(a) ? a : '';
      case 'hotspot': return point(a)?.map(n => n+'%').join(' × ') || '';
      case 'matching': return d.pairs.map(([l],i) => l+' → '+(d.pairs[a?.[i]]?.[1] || '…')).join(', ');
      case 'ordering': case 'multiple_choice':
        return Array.isArray(a) ? a.map(i => (kind==='ordering'?d.items:d.options)[i]).join(kind === 'ordering' ? ' → ' : ', ') : '';
      default: return Array.isArray(a) ? a.join(' · ') : '';
    }
  }
  function evaluate(kind,d,a) {
    if (validate(kind,d)) return { correct:false, correctAnswers:[] };
    let expected, ok;
    switch (kind) {
      case 'slider':
        expected = d.target+' ± '+d.tolerance;
        ok = () => Math.abs(Number(a)-d.target) <= d.tolerance + Math.min(d.step*1e-7, Number.EPSILON*Math.max(1,Math.abs(d.target),Math.abs(Number(a)))*4);
        break;
      case 'hotspot':
        expected = format(kind,d,d.x+','+d.y)+' (±'+d.radius+'%)';
        ok = () => Math.hypot(point(a)[0]-d.x,point(a)[1]-d.y) <= d.radius;
        break;
      case 'fill_blanks':
        expected = d.blanks.map(b => b.join(' / ')).join(' · ');
        ok = () => d.blanks.every((b,i) => b.some(s => norm(s) === norm(a[i])));
        break;
      default: {
        const key = kind==='ordering' ? d.items.map((_,i)=>String(i)) :
          kind==='matching' ? d.pairs.map((_,i)=>String(i)) : d.correct;
        expected = format(kind,d,key);
        ok = () => kind === 'true_false' ? a === key : a.length === key.length &&
          key.every((v,i) => kind === 'multiple_choice' ? a.includes(v) : v === a[i]);
      }
    }
    return { correct:answered(kind,d,a) && ok(), correctAnswers:[expected] };
  }
  const node = (tag, content, cls) => {
    const el = document.createElement(tag);
    if (content != null) el.textContent = content;
    if (cls) el.className = cls;
    return el;
  };
  function button(label, fn, title = label) {
    const b = node('button',label);
    b.type = 'button'; b.setAttribute('aria-label',title); b.onclick = fn;
    return b;
  }
  function shuffled(items) {
    const ids = items.map((_,i)=>String(i));
    for (let i=ids.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1));
      [ids[i],ids[j]] = [ids[j],ids[i]];
    }
    return ids;
  }
  function picture(d, value, change, disabled) {
    const wrap = node('div',null,'sq-map');
    if (!image(d.image)) { wrap.textContent = 'Dodaj obraz do pytania.'; return wrap; }
    const img = node('img'), pin = node('span','+');
    img.src = d.image; img.alt = d.alt || 'Obraz do zaznaczenia'; img.draggable = false;
    wrap.append(img,pin); wrap.tabIndex = disabled ? -1 : 0;
    wrap.setAttribute('role','group'); wrap.setAttribute('aria-label','Zaznacz punkt kliknięciem lub strzałkami. Enter zaznacza środek.');
    let pos = point(value);
    function draw() {
      pin.hidden = !pos;
      if (!pos) return;
      pin.style.left = pos[0]+'%'; pin.style.top = pos[1]+'%';
      wrap.setAttribute('aria-label','Pozycja '+pos.join('%, ')+'%. Przesuwaj strzałkami.');
    }
    function set(x,y) {
      pos = [x,y].map(n=>Math.max(0,Math.min(100,Math.round(n*100)/100)));
      draw(); change(pos.join(','));
    }
    if (!disabled) {
      wrap.onclick = e => {
        const r = img.getBoundingClientRect();
        if (r.width && r.height) set(100*(e.clientX-r.left)/r.width,100*(e.clientY-r.top)/r.height);
      };
      wrap.onkeydown = e => {
        const delta = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],Enter:[0,0]}[e.key];
        if (!delta) return;
        e.preventDefault(); e.stopPropagation(); const [x,y] = pos || [50,50]; set(x+delta[0],y+delta[1]);
      };
    }
    draw(); return wrap;
  }
  // Both columns can be the starting point. Values are opaque IDs, including on exams.
  function pairBoard(left,right,values,connect,editing=false) {
    const board=node('div',null,'sq-pairs'), hint=node('small'), columns=node('div',null,'sq-pair-columns');
    hint.setAttribute('role','status');
    board.append(hint,columns);
    let active=null;
    const sides=[left,right].map((entries,side)=>{
      const column=node('div'); columns.append(column);
      return entries.map((entry,i)=>{
        const tile=button('',()=>{
          if (active && side!==active.side) {
            const index=side===0?i:active.i, id=right[side===1?i:active.i].id;
            active=null;
            connect(index,!editing && values[index]===id ? '' : id);
          } else active=active?.i===i?null:{side,i};
          board.sync();
        });
        tile.removeAttribute('aria-label');
        tile.append(node('b'),node('span',entry.text || (side?'Odpowiedź ':'Hasło ')+(i+1)));
        column.append(tile);
        return tile;
      });
    });
    board.sync=()=>{
      hint.textContent=active ? 'Teraz wybierz kafelek po drugiej stronie.' : editing
        ? 'Kliknij dwa kafelki, aby zamienić odpowiedzi miejscami.'
        : 'Kliknij hasło i odpowiedź. Ponowne połączenie tej samej pary ją rozłączy.';
      sides.forEach((tiles,side)=>tiles.forEach((tile,i)=>{
        const matches=side===0 ? [i+1] : values.flatMap((id,n)=>id===right[i].id?[n+1]:[]);
        tile.firstChild.textContent=matches.join(', ') || '·';
        tile.classList.toggle('sq-linked',side===0?values[i]!=='' :!!matches.length);
        tile.setAttribute('aria-pressed',String(active?.side===side && active.i===i));
      }));
    };
    board.sync(); return board;
  }
  function pairEditor(read,swap) {
    const panel=node('details',null,'sq-pair-editor'), title=node('summary','Zmień połączenia'), body=node('div');
    panel.append(title,body);
    function refresh() {
      const pairs=read();
      body.replaceChildren(pairBoard(pairs.map(p=>({text:p[0]})),pairs.map((p,id)=>({text:p[1],id})),
        pairs.map((_,i)=>i), (i,j)=>{if(i!==j) swap(i,j);},true));
    }
    panel.ontoggle=()=>{if(panel.open && panel.isConnected) refresh();};
    panel.refresh=()=>{if(panel.open) refresh();};
    return panel;
  }
  // The original exam selects remain the source of truth for autosave and grading.
  function examPairs(host,q) {
    if (!host) return;
    const selects=Array.from(host.parentNode.querySelectorAll('[data-match-left]'));
    if (!selects.length || selects[0].disabled) {host.replaceChildren();return;}
    const values=selects.map(el=>el.value);
    const board=pairBoard(q.left,q.right.map(r=>({text:r.text,id:r.answerId})),values,(i,id)=>{
      if (selects[i].disabled) return;
      selects[i].value=id;
      selects[i].dispatchEvent(new Event('change',{bubbles:true}));
    });
    host.replaceChildren(board);
    host.syncPairs=()=>{selects.forEach((el,i)=>{values[i]=el.value;});board.sync();};
    host.syncPairs();
  }
  function dragRows(rows,move,editing=false) {
    let source=-1;
    Array.from(rows).forEach((row,i)=>{
      const handle=editing?node('span','⠿','sq-grip'):row;
      if(editing) {handle.title='Przeciągnij, aby przenieść';row.prepend(handle);}
      handle.draggable=true;
      handle.ondragstart=e=>{
        if(row.closest('.exam-ordering') && !row.querySelector('button:enabled')) {e.preventDefault();return;}
        source=i; e.dataTransfer?.setData('text/plain',String(i)); e.stopPropagation();
      };
      row.ondragover=e=>{if(source>=0) e.preventDefault();};
      row.ondrop=e=>{
        if(source<0) return;
        e.preventDefault(); e.stopPropagation();
        const from=source; source=-1;
        if(from!==i) move(from,i);
      };
      handle.ondragend=()=>{source=-1;};
    });
  }
  function examOrder(host,change,disabled) {
    if (!host) return;
    if (disabled) {
      for (const row of host.children) {
        row.draggable=false;
        row.ondragstart=row.ondragover=row.ondrop=row.ondragend=null;
      }
      return;
    }
    dragRows(host.children,(from,to)=>{
      if(!host.querySelector('button:enabled')) return;
      const rows=Array.from(host.children);
      rows.splice(to,0,rows.splice(from,1)[0]);
      change(rows.map(row=>row.dataset.itemId),rows);
    });
  }
  function control(kind,d,value,onChange,disabled=false) {
    const root = node('div',null,'sq-control');
    let answer = Array.isArray(value) ? value.slice() : value;
    root.read = () => answer;
    function change(next) {
      if (disabled) return;
      answer = next; onChange?.(next);
    }
    if (kind === 'hotspot') {
      root.append(node('small','Zaznacz punkt na obrazie. Możesz użyć strzałek.'),picture(d,answer,change,disabled));
    } else if (kind === 'slider') {
      const input = node('input'), output = node('output');
      input.type='range'; input.min=d.min; input.max=d.max; input.step=d.step;
      input.value = numeric(answer) ? answer : String(d.min+Math.round((d.max-d.min)/(2*d.step))*d.step);
      input.setAttribute('aria-label','Wartość na suwaku');
      const confirm = button('Wybierz wartość',()=>input.oninput());
      function show() { output.textContent = input.value; confirm.hidden = numeric(answer); }
      input.oninput = () => { change(input.value); show(); };
      show(); root.append(node('small','Zakres '+d.min+' – '+d.max+' · krok '+d.step),input,output,confirm);
    } else if (kind === 'ordering') {
      let ids = answered(kind,d,answer) ? answer.slice() : shuffled(d.items);
      const list = node('div'), confirm = button('Potwierdź kolejność',()=>{ change(ids.slice()); confirm.hidden=true; });
      confirm.hidden=answered(kind,d,answer);
      const move = (from,to) => {
        if (disabled || from<0 || to<0 || to>=ids.length || from===to) return;
        ids.splice(to,0,ids.splice(from,1)[0]); change(ids.slice()); confirm.hidden=true;
        paint(); list.children[to]?.focus();
      };
      function paint() {
        list.replaceChildren();

        ids.forEach((id,i)=>{
          const row = node('div',null,'sq-row'); row.tabIndex=-1;
          row.append(node('span',(i+1)+'. '+d.items[id]));
          if (!disabled) for (const dir of [-1,1]) {
            const b = button(dir<0?'↑':'↓',()=>move(i,i+dir),(dir<0?'Przesuń wyżej ':'Przesuń niżej ')+d.items[id]);
            b.disabled = !ids[i+dir]; row.append(b);
          }
          list.append(row);
        });
        if(!disabled) dragRows(list.children,move);
      }
      paint(); root.append(list,confirm);
      if(!disabled) root.append(button('Odwróć kolejność',()=>{ids.reverse();change(ids.slice());confirm.hidden=true;paint();}));
    } else if (kind === 'matching' || kind === 'fill_blanks') {
      const rows = kind === 'matching' ? d.pairs : d.blanks, ids = shuffled(rows);
      const values = rows.map((_,i)=>answer?.[i] || '');
      if (kind === 'matching') {
        const fields=node(disabled?'div':'details'), selects=[];
        let board;
        if(!disabled) {
          board=pairBoard(rows.map(([text])=>({text})),ids.map(id=>({id,text:rows[id][1]})),values,(i,id)=>{
            selects[i].value=id; selects[i].onchange();
          });
          fields.append(node('summary','Dopasuj z listy'));
          root.append(node('small','Każdej odpowiedzi użyj raz.'),board);
        }
        root.append(fields);
        rows.forEach(([left],i)=>{
          const label = node('label',left), select = node('select');
          select.add(new Option('Wybierz parę…',''));
          for (const j of ids) select.add(new Option(rows[j][1],j));
          select.value = values[i];
          select.onchange=()=>{
            const other = values.indexOf(select.value);
            if (select.value && other>=0 && other!==i) {
              values[other]=''; root.querySelectorAll('select')[other].value='';
            }
            values[i]=select.value; board?.sync(); change(values.slice());
          };
          selects.push(select); label.append(select); fields.append(label);
        });
      } else {
        const line = node('div',null,'sq-cloze');
        split(d.template).forEach((part,i)=>{
          line.append(part);
          if (!rows[i]) return;
          const input=node('input'); input.type='text'; input.maxLength=500; input.value=values[i];
          input.setAttribute('aria-label','Luka '+(i+1)); input.placeholder='Luka '+(i+1);
          input.oninput=()=>{ values[i]=input.value; change(values.slice()); }; line.append(input);
        });
        root.append(line);
      }
    } else {
      const multi = kind === 'multiple_choice';
      (multi ? d.options : ['Fałsz','Prawda']).forEach((s,i)=>{
        const id=String(i), label=node('label',null,'sq-row'), input=node('input');
        input.type=multi?'checkbox':'radio'; input.checked=multi ? Boolean(answer?.includes(id)) : answer===id;
        input.onchange=()=>{
          if (!multi) root.querySelectorAll('input').forEach(el=>{ el.checked=el===input; });
          change(multi ? Array.from(root.querySelectorAll('input')).flatMap((el,n)=>el.checked?[String(n)]:[]) : id);
        };
        label.append(input,node('span',s)); root.append(label);
      });
    }
    if (disabled) root.querySelectorAll('button,input,select').forEach(el=>{el.disabled=true;});
    return root;
  }
  async function encodeImage(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size>12000000) throw Error('Wybierz JPG, PNG lub WebP do 12 MB.');
    const img = new Image(), url = URL.createObjectURL(file);
    try {
      img.src = url; await img.decode();
      const canvas = node('canvas');
      for (let size=1100;size>=320;size-=120) {
        const scale = Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
        canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        const data = canvas.toDataURL('image/webp',0.84);
        if (image(data)) return data;
      }
    } finally { URL.revokeObjectURL(url); }
    throw Error('Wybierz mniejszy obraz.');
  }
  function editor(kind, data, onChange) {
    const defaults=create(kind);
    const d = JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(defaults).map(key=>[key,data?.[key]??defaults[key]]))));
    const root=node('div',null,'sq-editor'), body=node('div'), error=node('small',null,'sq-error');
    error.setAttribute('role','status'); root.append(body,error);
    for (const event of ['input','change','click','keydown','pointerdown']) root.addEventListener(event,e=>e.stopPropagation());
    function save(repaint=false) {
      if (repaint) paint();
      error.textContent=validate(kind,d);
      onChange(JSON.parse(JSON.stringify(d)));
    }
    function field(parent,title,v,set,number=false) {
      const label=node('label',title), input=node('input');
      input.type=number?'number':'text'; input.value=v??''; input.maxLength=500;
      if (number) input.step='any';
      input.oninput=()=>{ set(number ? (input.value===''?null:Number(input.value)) : input.value); save(); };
      label.append(input); parent.append(label); return input;
    }
    function paint() {
      body.replaceChildren();
      if (kind==='true_false') {
        const label=node('label','Poprawna odpowiedź'), select=node('select');
        select.add(new Option('Prawda','1')); select.add(new Option('Fałsz','0')); select.value=d.correct;
        select.onchange=()=>{ d.correct=select.value; save(); }; label.append(select); body.append(label);
      } else if (kind==='slider') {
        const grid=node('div',null,'sq-grid'), range=node('input'), numbers={};
        range.type='range'; range.setAttribute('aria-label','Ustaw prawidłowy wynik');
        body.append(grid,range);
        function updateRange() {
          range.disabled=!(d.max>d.min && d.step>0 && d.min!=null);
          range.min=d.min; range.max=d.max; range.step=d.step; range.value=d.target;
        }
        for (const [k,name] of Object.entries({min:'Od',max:'Do',step:'Krok',target:'Wynik',tolerance:'Tolerancja ±'}))
          numbers[k]=field(grid,name,d[k],v=>{ d[k]=v; updateRange(); },true);
        range.oninput=()=>{d.target=range.valueAsNumber;numbers.target.value=range.value;save();};
        updateRange();
      } else if (kind==='hotspot') {
        const file=node('input'); file.type='file'; file.accept='image/png,image/jpeg,image/webp';
        file.setAttribute('aria-label','Obraz pytania');
        file.onchange=async()=>{
          if (!file.files.length) return;
          file.disabled=true;
          try { d.image=await encodeImage(file.files[0]); save(true); }
          catch { error.textContent='Nie można wczytać obrazu. Wybierz JPG, PNG lub WebP do 12 MB.'; file.disabled=false; }
        };
        body.append(node('small','Wgraj obraz i kliknij poprawny punkt. Współrzędne i tolerancję podaj w % wymiarów obrazu.'),file);
        if(!d.image) body.append(button('Użyj przykładu H₂O',()=>{d.image='/assets/water-molecule.svg';d.alt='Cząsteczka wody';save(true);}));
        field(body,'Opis obrazu',d.alt,v=>{d.alt=v;});
        const grid=node('div',null,'sq-grid'), map=node('div'); body.append(grid,map);
        const draw=()=>map.replaceChildren(picture(d,d.x+','+d.y,s=>{
          [d.x,d.y]=point(s); x.value=d.x; y.value=d.y; save();
        }));
        const x=field(grid,'X (%)',d.x,v=>{d.x=v; draw();},true);
        const y=field(grid,'Y (%)',d.y,v=>{d.y=v; draw();},true);
        field(grid,'Tolerancja (%)',d.radius,v=>{d.radius=v;},true);
        draw();
      } else if (kind==='fill_blanks') {
        const label=node('label','Tekst z lukami {{}}'), area=node('textarea'), keys=node('div');
        area.value=d.template; area.maxLength=4000; label.append(area);
        function update() {
          const n=Math.min(12,split(area.value).length-1);
          // Keep the keys of later blanks when inserting or deleting in the middle.
          const index=split(area.value.slice(0,area.selectionStart)).length-1;
          const previous=d.blanks.length;
          if(n>previous) d.blanks.splice(Math.max(0,index-(n-previous)),0,...Array.from({length:n-previous},()=>['']));
          if(n<previous) d.blanks.splice(Math.min(index,n),previous-n);
          d.template=area.value;
          if (previous!==n) renderKeys();
          save();
        }
        area.oninput=update;
        const insert=button('Wstaw lukę',()=>{
          area.setRangeText('{{}}',area.selectionStart,area.selectionEnd,'end');update();area.focus();
        });
        body.append(label,insert,node('small','Możesz też wkleić kilka wariantów oddzielonych znakiem |.'),keys);
        function renderKeys() {
          keys.replaceChildren();
          insert.disabled=d.blanks.length>=12;
          d.blanks.forEach((variants,i)=>{
            const group=node('div',null,'sq-variants'), fields=variants.slice();
            function commit() {
              d.blanks[i]=fields.flatMap(s=>s.split('|').map(v=>v.trim()));
            }
            fields.forEach((s,j)=>{
              const row=node('div',null,'sq-row');
              field(row,j?'Wariant '+(j+1):'Luka '+(i+1),s,v=>{fields[j]=v;commit();}).maxLength=6012;
              if(fields.length>1) row.append(button('×',()=>{fields.splice(j,1);commit();renderKeys();save();},'Usuń wariant '+(j+1)));
              group.append(row);
            });
            if (variants.length<12) group.append(button('Dodaj wariant',()=>{
              d.blanks[i].push('');renderKeys();save();
              const inputs=keys.children[i].querySelectorAll('input'); inputs[inputs.length-1].focus();
            }));
            group.append(button('Usuń lukę',()=>{
              const start=split(area.value).slice(0,i+1).join('{{}}').length;
              area.setRangeText('',start,start+4,'end');update();
            }));
            keys.append(group);
          });
        }
        renderKeys();
      } else {
        const rows=kind==='ordering'?d.items:kind==='matching'?d.pairs:d.options;
        body.append(node('small',d.items?'Wpisz poprawną kolejność. Uczeń zobaczy wymieszane elementy.':d.pairs?'Wpisz prawidłowe pary.':'Zaznacz wszystkie poprawne odpowiedzi.'));
        const move=(from,to)=>{rows.splice(to,0,rows.splice(from,1)[0]);save(true);};
        const pairs=d.pairs && pairEditor(()=>rows, (i,j)=>{
          [rows[i][1],rows[j][1]]=[rows[j][1],rows[i][1]]; save(true);
        });
        rows.forEach((v,i)=>{
          const row=node('div',null,'sq-row'); body.append(row);
          if (d.options) {
            const c=node('input'); c.type='checkbox'; c.checked=d.correct.includes(String(i));
            c.setAttribute('aria-label','Poprawna odpowiedź '+(i+1));
            c.onchange=()=>{d.correct=c.checked?[...d.correct,String(i)]:d.correct.filter(s=>s!==String(i));save();};
            row.append(c);
          }
          if (d.pairs) v.forEach((s,j)=>field(row,(j?'Para ':'Hasło ')+(i+1),s,t=>{v[j]=t;pairs.refresh();}));
          else field(row,(i+1)+'.',v,t=>{rows[i]=t;});
          if(d.items) for(const offset of [-1,1]) {
            const arrow=button(offset<0?'↑':'↓',()=>move(i,i+offset),(offset<0?'Przenieś wyżej ':'Przenieś niżej ')+(i+1));
            arrow.disabled=i+offset<0 || i+offset>=rows.length; row.append(arrow);
          }
          if (rows.length>2) row.append(button('×',()=>{
            rows.splice(i,1);
            if (d.options) d.correct=d.correct.filter(s=>Number(s)!==i).map(s=>Number(s)>i?String(Number(s)-1):s);
            save(true);
          },'Usuń wiersz '+(i+1)));
        });
        if(pairs) body.append(pairs);
        if(d.items) {
          dragRows(body.querySelectorAll('.sq-row'),move,true);
          body.append(button('Odwróć kolejność',()=>{rows.reverse();save(true);}));
        }
        if (rows.length<12) body.append(button(d.pairs?'Dodaj parę':'Dodaj element',()=>{rows.push(d.pairs?['','']:'');save(true);}));
      }
    }
    paint(); error.textContent=validate(kind,d); return root;
  }
  // Don't rebuild a shuffled control when React commits its own answer.
  function mount(host,q,value,change,disabled) {
    host.sqChange=change;
    const current=host.firstElementChild;
    const key=JSON.stringify([q.questionId,q.type,!!disabled]);
    if (host.sqKey===key && host.sqDefinition===q.interaction && current && JSON.stringify(current.read())===JSON.stringify(value)) return;
    host.replaceChildren(control(q.type,q.interaction,value,v=>host.sqChange(v),disabled));
    host.sqKey=key; host.sqDefinition=q.interaction;
  }
  function display(data,answer) {
    const q=data?.task || data?.item || data?.question;
    if (!q) return JSON.stringify(answer);
    const kind=q.quizType || q.type;
    if (q.interaction && typeof q.interaction==='object') return format(kind,q.interaction,answer);
    const ids=Array.isArray(answer)?answer:[answer];
    if (q.type==='matching' && q.left && q.right) return q.left.map(l=>l.text+' → '+(q.right.find(r=>r.answerId===answer?.[l.pairId])?.text || '…')).join(', ');
    if (q.type==='fill_blanks' && q.blanks) return q.blanks.map(b=>answer?.[b.blankId] || '…').join(' · ');
    const rows=q.options || q.items || [];
    return ids.map(id=>rows.find(o=>typeof o==='object' && [o.optionId,o.id,o.answerId,o.itemId].includes(id))?.text || id).join(' · ');
  }
  return Object.freeze({ pairEditor, examPairs, dragRows, examOrder, mount, display, lesson,presentation,quiz,exam,labels,create,validate,answered,evaluate,format,publicData,control,editor });
});
