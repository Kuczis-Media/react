/* Shared by the lesson plan and the presentation's slide list. */
(function (root) {
  'use strict';
  const plain = value => String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const fold = value => plain(value).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ł/g, 'l');

  function excerpt(text, offset, length) {
    const line = document.createElement('small');
    line.className = 'study-match';
    const mark = document.createElement('mark');
    const edge = Math.max(0, offset - 30);
    const space = text.indexOf(' ', edge);
    const start = edge && space >= edge && space < offset ? space + 1 : edge;
    const end = offset + length;
    mark.textContent = text.slice(offset, end);
    line.append((start ? '…' : '') + text.slice(start, offset), mark,
      text.slice(end, end + 50) + (text.length > end + 50 ? '…' : ''));
    return line;
  }

  function bindOutline({ kind, list, input, getText, open, onEscape, available, allowed }) {
    const status = document.getElementById(kind + '-search-status');
    const bookmark = document.getElementById(kind + '-bookmark');
    const tools = input.parentElement.querySelector('.study-search-tools');
    const saved = tools.querySelector('[data-saved]');
    const prev = tools.querySelector('[data-prev]');
    const next = tools.querySelector('[data-next]');
    const reset = tools.querySelector('[data-reset]');
    let rows = [], matches = [], ids = new Set(), key = '', current = -1;
    let timer, onlySaved = false, lastQuery = '', picked = -1;

    function updateBookmark() {
      const row = rows[current];
      bookmark.disabled = !row || row.button.disabled;
      const active = Boolean(row && ids.has(row.id));
      const cloud = key && root.ChemNotebook && !root.ChemNotebook.disabled;
      const label = cloud ? (active ? 'Usuń z zeszytu błędów' : 'Zapisz do zeszytu błędów') : active ? 'Usuń zakładkę' : 'Dodaj zakładkę';
      bookmark.setAttribute('aria-pressed', String(active));
      bookmark.setAttribute('aria-label', label);
      bookmark.title = label + (key ? (cloud ? '' : ' na tym urządzeniu') : ' na czas sesji');
      saved.textContent = 'Zakładki (' + ids.size + ')';
      saved.setAttribute('aria-pressed', String(onlySaved));
    }

    function filter() {
      clearTimeout(timer);
      timer = null;
      const query = fold(input.value);
      if (query !== lastQuery) {
        picked = -1;
        list.scrollTop = 0;
      }
      lastQuery = query;
      const number = /^#?\d+$/.test(query) ? Number(query.replace('#', '')) : 0;
      const byNumber = number > 0 && number <= rows.length;
      const active = Boolean(query || onlySaved);
      matches = [];
      list.classList.toggle('is-filtering', active);
      rows.forEach(row => {
        const { item, button, index, label } = row;
        const accessible = !button.disabled && (!active || !allowed || allowed(index));
        let show = !active || (accessible && (!onlySaved || ids.has(row.id)));
        row.snippet?.remove();
        row.snippet = null;
        if (show && query) {
          if (byNumber) show = number === index + 1;
          else if (!row.title.includes(query)) {
            if (row.body === undefined) {
              row.body = plain(getText(row.slide));
              row.normalized = fold(row.body);
            }
            const pos = row.normalized.indexOf(query);
            show = pos >= 0;
            if (show) {
              row.snippet = excerpt(row.body, pos, query.length);
              label.append(row.snippet);
            }
          }
        }
        item.hidden = !show;
        if (show && accessible) matches.push(row);
      });
      status.textContent = !active ? '' : matches.length ? 'Wyniki · ' + matches.length
        : onlySaved && !ids.size ? 'Użyj ikony zakładki w nagłówku materiału.' : 'Brak wyników';
      reset.hidden = !active;
      prev.hidden = next.hidden = !active || matches.length < 2;
    }

    function move(direction) {
      if (timer || fold(input.value) !== lastQuery) filter();
      if (!lastQuery && !onlySaved) return;
      if (!matches.length) return;
      const pos = matches.findIndex(row => row.index === picked);
      const target = pos < 0 ? (direction < 0 ? matches.at(-1) : matches[0])
        : matches[(pos + direction + matches.length) % matches.length];
      picked = target.index;
      const keepFocus = document.activeElement === input;
      target.button.click(); // Keep all validation, answer saving and navigation checks.
      if (keepFocus && current === target.index && input.getClientRects().length) {
        input.focus({ preventScroll: true });
      }
    }

    function clear() {
      onlySaved = false;
      input.value = '';
      picked = -1;
      updateBookmark();
      filter();
    }
    function focus() {
      open();
      input.focus();
      input.select();
    }

    bookmark.addEventListener('click', () => {
      const row = rows[current];
      if (!row || row.button.disabled) return;
      if (ids.has(row.id)) ids.delete(row.id);
      else ids.add(row.id);
      row.button.classList.toggle('has-bookmark', ids.has(row.id));
      if (row.ref && !root.ChemNotebook?.disabled) root.ChemNotebook?.toggle(row.ref,ids.has(row.id));
      if (key) {
        try { localStorage.setItem(key, JSON.stringify([...ids])); }
        catch { key = ''; }
      }
      updateBookmark();
      if (onlySaved) filter();
    });
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(filter, 110);
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Enter') move(event.shiftKey ? -1 : 1);
        else if (input.value || onlySaved) clear();
        else onEscape();
      }
    });
    saved.addEventListener('click', () => {
      onlySaved = !onlySaved;
      picked = -1;
      updateBookmark();
      filter();
    });
    reset.addEventListener('click', () => { clear(); input.focus(); });
    prev.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    document.addEventListener('keydown', event => {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.metaKey ||
        event.ctrlKey || event.altKey || !available() || !rows.length ||
        event.target.closest?.('input, textarea, select, [contenteditable], [role="textbox"], dialog, [role="dialog"]')) return;
      event.preventDefault();
      focus();
    });
    root.addEventListener('pagehide', () => { clearTimeout(timer); timer = null; });

    let unsubscribe;
    return {
      clear, focus,
      load(slides, repository, material, preview) {
        current = -1;
        const user = root.ChemAuth?.getUser?.()?.id;
        key = user && material && !preview
          ? 'chem.bookmarks.v1:' + JSON.stringify([user, kind, repository, material]) : '';
        let restored = new Set();
        if (key) {
          try { restored = new Set(JSON.parse(localStorage.getItem(key) || '[]')); }
          catch { key = ''; }
        }
        ids = new Set();
        const seen = new Map();
        const sourceId=root.NotebookModel && new URLSearchParams(root.location?.search||'').get('material');
        rows = slides.map((slide, index) => {
          const item = list.children[index];
          const button = item.matches('button') ? item : item.querySelector('button');
          const base = slide.slideId || slide.id || String(index);
          const ordinal = seen.get(base) || 0;
          seen.set(base, ordinal + 1);
          const id = JSON.stringify([base, ordinal]);
          if (restored.has(id)) ids.add(id);
          button.classList.toggle('has-bookmark', ids.has(id));
          const ref = !preview && root.NotebookModel?.reference({kind,repo:repository,file:material,step:base,occurrence:ordinal,material:sourceId});
          return { ref, slide, item, index, button, id, label: button.lastElementChild, title: fold(slide.title) };
        });
        unsubscribe?.();
        if (key && root.ChemNotebook && rows.length) {
          const nb = root.ChemNotebook;
          const loaded=rows;
          const syncMarks = () => {
            if (loaded!==rows) return;
            if (nb.disabled) {updateBookmark();return;}
            for (const row of rows) if (row.ref) {
              const k=root.NotebookModel.key(row.ref);
              if(nb.keys.has(k)) ids.add(row.id);
              if(nb.removed.has(k)) ids.delete(row.id);
              row.button.classList.toggle('has-bookmark',ids.has(row.id));
            }
            updateBookmark();
            if (onlySaved) filter();
          };
          unsubscribe=nb.subscribe(syncMarks);
          nb.marks({kind,repo:repository,file:material}).then(syncMarks);
        }
        clear();
      },
      sync(index, accessChanged = false) {
        if (index === current && !accessChanged) return;
        current = index;
        updateBookmark();
        if (lastQuery || onlySaved) filter();
      }
    };
  }
  root.ChemStudySearch = { bindOutline, fold };
})(window);
