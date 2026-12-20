// The textarea remains the only input. Paint only the visible rows, as text nodes.
(function (root) {
  'use strict';
  function mount(dialog) {
    const get = id => dialog.querySelector('#source-' + id);
    const area = get('textarea'), numbers = get('lines'), ink = get('ink'), expand = get('expand');
    const json = /"(?:[^"\\]|\\.)*"(?=\s*:)|"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi;
    const markdown = /^#{1,3} .*|^:::.*|^---$|^<!--.*-->|^```.*|^[a-z_]+:|\*\*[^*]+\*\*|`[^`]+`/gi;
    let lines, format, pending;
    function paint() {
      pending = null;
      if (!format || !dialog.open) return;
      lines ||= area.value.split('\n');
      const first = Math.max(0, Math.floor(area.scrollTop / 22) - 2);
      const last = Math.min(lines.length, first + Math.ceil(area.clientHeight / 22) + 6);
      const top = 12 + first * 22 - area.scrollTop;
      numbers.style.transform = 'translateY(' + top + 'px)';
      ink.style.transform = 'translate(' + (-area.scrollLeft) + 'px,' + top + 'px)';
      const fragment = document.createDocumentFragment(), labels = [];
      for (let i=first; i<last; i++) {
        const line = lines[i];
        labels.push(i+1);
        let cursor = 0;
        // A minified document stays editable without allocating a node for every token.
        if (line.length <= 4096) for (const match of line.matchAll(format === 'md' ? markdown : json)) {
          fragment.append(line.slice(cursor,match.index));
          const span = document.createElement('span');
          span.textContent = match[0];
          span.className = format === 'md' || /^\s*:/.test(line.slice(match.index+match[0].length)) ? 'ink-key' :
            match[0][0] === '"' ? 'ink-string' : 'ink-value';
          fragment.append(span);
          cursor = match.index + match[0].length;
        }
        fragment.append(line.slice(cursor) + '\n');
      }
      ink.replaceChildren(fragment);
      numbers.textContent = labels.join('\n');
    }
    const schedule = () => { if (!pending && format) pending = root.requestAnimationFrame(paint); };
    const refresh = () => { lines = null; schedule(); };
    area.addEventListener('input', () => { get('dialog-status').textContent = ''; refresh(); });
    area.addEventListener('scroll', schedule, { passive:true });
    if (root.ResizeObserver) new ResizeObserver(schedule).observe(area);
    else root.addEventListener('resize', schedule);
    function size(full) {
      dialog.classList.toggle('is-full',full);
      expand.setAttribute('aria-pressed',String(full));
      expand.textContent = full ? 'Zmniejsz' : 'Pełny ekran';
      schedule();
    }
    expand.addEventListener('click', () => size(!dialog.classList.contains('is-full')));
    dialog.addEventListener('close', () => {
      if (!dialog.open) { lines = null; ink.replaceChildren(); numbers.replaceChildren(); }
    });
    function open(extension, guide, material) {
      format = material && !guide ? extension : '';
      dialog.classList.toggle('has-source', Boolean(format));
      dialog.classList.toggle('has-guide', guide);
      get('steps').hidden = !guide;
      get('steps').open = guide && root.innerWidth > 760 && root.innerHeight > 700;
      get('to-editor').hidden = get('markdown').hidden = !guide;
      get('check').hidden = !format;
      get('check').disabled = false;
      get('copy-button').textContent = guide ? 'Kopiuj instrukcję' : material ? 'Kopiuj kod' : 'Kopiuj';
      get('download').textContent = guide ? 'Pobierz .txt' : 'Pobierz .' + extension;
      get('cancel').textContent = guide ? 'Zamknij' : 'Anuluj';
      area.wrap = format ? 'off' : 'soft';
      size(false);
      if (!dialog.open) dialog.showModal();
      area.scrollTop = area.scrollLeft = 0;
      lines = null;
      paint();
    }
    function error(message) {
      const row = /wiersz (\d+)/i.exec(message);
      if (row && format) {
        const rows = area.value.split('\n'), n = Number(row[1])-1;
        const start = rows.slice(0,n).reduce((a,b)=>a+b.length+1,0);
        area.focus();
        area.setSelectionRange(start,start+(rows[n]?.length || 0));
        area.scrollTop = Math.max(0,n*22 - area.clientHeight/3);
        schedule();
      }
    }
    return { open, error, refresh };
  }
  root.ChemSourceEditor = { mount };
})(window);
