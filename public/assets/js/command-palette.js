/**
 * command-palette.js – Global Command Palette (Ctrl+K / Cmd+K)
 * Prompt 8.2: Globalna, natychmiastowa wyszukiwarka materiałów, pojęć, wzorów i akcji.
 */
(function (root) {
  'use strict';

  const QUICK_ITEMS = [
    { title: 'Szukaj w materiałach kursu', category: 'Kurs', icon: '⌕', action: 'search' },
    { title: 'Egzaminy w kursie', category: 'Kurs', icon: 'E', action: 'exam' },
    { title: 'Asystenci AI w kursie', category: 'Kurs', icon: '✦', action: 'script' },
    { title: 'Fiszki i powtórki', category: 'Nauka', icon: '▤', url: '/members/module/flashcards/' },
    { title: 'Kalkulator stechiometryczny', category: 'Narzędzia', icon: '±', url: '/members/module/kalkulator/' },
    { title: 'Cząsteczki 3D (ATONOM)', category: 'Narzędzia', icon: '⚛', url: '/members/module/atonom/' },
    { title: 'Tablica wektorowa', category: 'Narzędzia', icon: '✎', url: '/members/module/whiteboard/' },
    { title: 'Przełącz motyw', category: 'Ustawienia', icon: '◐', action: 'toggle-theme' },
    { title: 'Wiadomości i kontakt z prowadzącymi', category: 'Pomoc', icon: '✉', url: '/members/module/contact/' }
  ];

  let previousFocus;
  let modal = null;
  let input = null;
  let resultsContainer = null;
  let activeIndex = 0;
  let currentResults = [];

  function initCommandPalette() {
    if (document.getElementById('command-palette-modal')) return;

    modal = document.createElement('div');
    modal.id = 'command-palette-modal';
    modal.className = 'command-palette-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Skróty i wyszukiwanie w kursie');
    modal.hidden = true;

    modal.innerHTML = `
      <div class="command-palette-backdrop"></div>
      <div class="command-palette-dialog">
        <div class="command-palette-header">
          <span class="command-palette-icon" aria-hidden="true">⌕</span>
          <input type="text" class="command-palette-input" id="command-palette-input" role="combobox" aria-controls="command-palette-results" aria-expanded="true" aria-label="Wyszukaj w kursie lub wybierz skrót" placeholder="Szukaj w kursie lub wybierz skrót…" autocomplete="off" spellcheck="false" />
          <kbd class="command-palette-esc">ESC</kbd>
        </div>
        <div class="command-palette-results" id="command-palette-results" role="listbox"></div>
        <div class="command-palette-footer">
          <span><kbd>↑</kbd> <kbd>↓</kbd> Wybierz</span>
          <span><kbd>↵</kbd> Otwórz</span>
          <span><kbd>esc</kbd> Zamknij</span>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    input = modal.querySelector('#command-palette-input');
    resultsContainer = modal.querySelector('#command-palette-results');
    const backdrop = modal.querySelector('.command-palette-backdrop');

    backdrop.addEventListener('click', closePalette);

    input.addEventListener('input', () => {
      search(input.value.trim());
    });

    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        moveSelection(e.shiftKey ? -1 : 1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveSelection(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeCurrent();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      }
    });

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        togglePalette();
      }
    });
    document.getElementById('course-shortcuts')?.addEventListener('click', openPalette);
  }

  function openPalette() {
    if (!modal) initCommandPalette();
    previousFocus = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('command-palette-open');
    input.value = '';
    search('');
    input.focus();
  }

  function closePalette() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('command-palette-open');
    previousFocus?.focus?.({ preventScroll: true });
  }

  function togglePalette() {
    if (modal && !modal.hidden) {
      closePalette();
    } else {
      openPalette();
    }
  }

  function search(query) {
    const q = query.toLowerCase();
    const shortcuts = QUICK_ITEMS.filter(item => !['exam', 'script'].includes(item.action)
      || document.querySelector('#material-types [data-material-type="' + item.action + '"]'));
    if (!q) {
      currentResults = shortcuts;
    } else {
      currentResults = shortcuts.filter((item) =>
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    }
    if (q) currentResults.unshift({ title: 'Szukaj w kursie „' + query + '”', category: 'Materiały', icon: '⌕', action: 'search' });
    else if (document.querySelector('#dashboard-bento .bento-btn[href]')) {
      currentResults.unshift({ title: 'Przejdź do ostatniego materiału', category: 'Kurs', icon: '→', action: 'resume' });
    }
    activeIndex = 0;
    renderResults();
  }

  function renderResults() {
    resultsContainer.replaceChildren();
    if (!currentResults.length) {
      input.removeAttribute('aria-activedescendant');
      const empty = document.createElement('div');
      empty.className = 'command-palette-empty';
      empty.textContent = 'Brak wyników wyszukiwania. Spróbuj innego hasła.';
      resultsContainer.appendChild(empty);
      return;
    }

    input.setAttribute('aria-activedescendant', 'command-item-' + activeIndex);
    currentResults.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = `command-palette-item ${index === activeIndex ? 'is-active' : ''}`;
      row.id = 'command-item-' + index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(index === activeIndex));

      const icon = document.createElement('span');
      icon.className = 'command-item-icon';
      icon.textContent = item.icon || '✦';

      const copy = document.createElement('div');
      copy.className = 'command-item-copy';

      const title = document.createElement('span');
      title.className = 'command-item-title';
      title.textContent = item.title;

      const cat = document.createElement('span');
      cat.className = 'command-item-category';
      cat.textContent = item.category;

      copy.append(title, cat);
      row.append(icon, copy);

      row.addEventListener('click', () => {
        activeIndex = index;
        executeCurrent();
      });

      row.addEventListener('mouseenter', () => {
        activeIndex = index;
        updateActiveVisual();
      });

      resultsContainer.appendChild(row);
    });
  }

  function moveSelection(delta) {
    if (!currentResults.length) return;
    activeIndex = (activeIndex + delta + currentResults.length) % currentResults.length;
    updateActiveVisual();
  }

  function updateActiveVisual() {
    input.setAttribute('aria-activedescendant', 'command-item-' + activeIndex);
    const items = resultsContainer.querySelectorAll('.command-palette-item');
    items.forEach((item, idx) => {
      const active = idx === activeIndex;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
      if (active) item.scrollIntoView({ block: 'nearest' });
    });
  }

  function executeCurrent() {
    const item = currentResults[activeIndex];
    if (!item) return;
    closePalette();
    if (item.action === 'search') {
      const field = document.getElementById('resource-search');
      document.getElementById('material-clear')?.click();
      field.value = input.value.trim();
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.focus();
    } else if (item.action === 'exam' || item.action === 'script') {
      document.getElementById('material-clear')?.click();
      document.querySelector('#material-types [data-material-type="' + item.action + '"]')?.click();
    } else if (item.action === 'resume') {
      document.querySelector('#dashboard-bento .bento-btn[href]')?.click();
    } else if (item.action === 'toggle-theme') {
      const themeToggle = document.getElementById('theme-toggle');
      if (themeToggle) themeToggle.click();
    } else if (item.url) {
      window.location.assign(item.url);
    }
  }

  document.addEventListener('DOMContentLoaded', initCommandPalette);
  if (document.readyState !== 'loading') initCommandPalette();

  root.NextMedCommandPalette = { open: openPalette, close: closePalette, toggle: togglePalette };
})(window);

