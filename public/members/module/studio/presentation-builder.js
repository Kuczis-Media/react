(function initializePresentationBuilder(root) {
  'use strict';

  const modelApi = root.ChemPresentationStudioModel;
  const library = root.ChemContentLibrary;
  const pagedListApi = root.ChemStudioPagedList;
  if (!modelApi || !library || !pagedListApi) return;

  const byId = (id) => root.document.getElementById(id);
  const elements = {
    workspace: byId('presentation-workspace'),
    title: byId('presentation-title'),
    repository: byId('presentation-repository'),
    search: byId('presentation-search'),
    library: byId('presentation-library'),
    libraryStatus: byId('presentation-library-status'),
    slides: byId('presentation-slide-list'),
    layout: byId('presentation-layout'),
    zoom: byId('presentation-zoom'),
    stageWrap: byId('presentation-stage-wrap'),
    canvas: byId('presentation-canvas'),
    notes: byId('presentation-notes'),
    propertiesTitle: byId('presentation-properties-title'),
    properties: byId('presentation-properties'),
    status: byId('presentation-status')
  };
  if (!elements.workspace) return;

  const DRAFT_KEY = 'chemdisk.studio.presentation.v1';
  const OWNER_KEY = `${DRAFT_KEY}.owner`;
  const state = {
    presentation: null,
    selectedSlideId: '',
    renderedSlideId: '',
    selectedElementId: '',
    selectedElementIds: new Set(),
    repositoryId: '',
    remoteId: '',
    remoteSha: '',
    repositories: [],
    assets: [],
    active: false,
    loaded: false,
    libraryPaging: pagedListApi.createState(),
    undo: [],
    redo: [],
    clipboard: null,
    objectUrls: new Set(),
    inputSnapshot: '',
    dragSnapshot: ''
  };

  const create = (tag, className, text) => {
    const node = root.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function snapshot() { return JSON.stringify(state.presentation); }
  function restore(raw) {
    state.presentation = modelApi.parse(raw);
    if (!state.presentation.slides.some((slide) => slide.slideId === state.selectedSlideId)) {
      state.selectedSlideId = state.presentation.slides[0]?.slideId || '';
    }
    if (!selectedSlide()?.elements.some((element) => element.elementId === state.selectedElementId)) state.selectedElementId = '';
  }
  function saveLocal() {
    try {
      root.localStorage.setItem(DRAFT_KEY, snapshot());
      root.localStorage.setItem(OWNER_KEY, JSON.stringify({ draftId: state.presentation.presentationId, id: state.remoteId, sha: state.remoteSha, repositoryId: state.repositoryId }));
    } catch (_) {}
  }
  function setStatus(message, error) {
    elements.status.textContent = message || '';
    elements.status.classList.toggle('is-error', Boolean(error));
  }

  function setLibraryStatus(message, error = false) {
    if (!elements.libraryStatus) return;
    elements.libraryStatus.textContent = message || '';
    elements.libraryStatus.classList.toggle('is-error', Boolean(error));
  }

  function pushHistory(raw = snapshot()) {
    if (state.undo[state.undo.length - 1] !== raw) state.undo.push(raw);
    state.undo = state.undo.slice(-200);
    state.redo = [];
  }

  function mutate(task, label = 'Niezapisane zmiany') {
    pushHistory();
    task();
    saveLocal();
    setStatus(label);
    render();
  }

  function selectedSlide() {
    return state.presentation?.slides.find((slide) => slide.slideId === state.selectedSlideId)
      || state.presentation?.slides[0]
      || null;
  }
  function selectedElement() {
    return selectedSlide()?.elements.find((element) => element.elementId === state.selectedElementId) || null;
  }

  function loadDraft() {
    let draft = null;
    try { draft = root.localStorage.getItem(DRAFT_KEY); } catch (_) {}
    try { state.presentation = draft ? modelApi.parse(draft) : modelApi.createPresentation(); }
    catch (_) { state.presentation = modelApi.createPresentation(); }
    if (!draft) state.presentation.presentationId = newPresentationId();
    try {
      const owner = JSON.parse(root.localStorage.getItem(OWNER_KEY) || 'null');
      if (owner?.draftId === state.presentation.presentationId && /^[a-z0-9][a-z0-9-]{0,39}$/.test(owner.repositoryId)) {
        state.repositoryId = owner.repositoryId;
        if (owner.id === owner.draftId && typeof owner.sha === 'string') { state.remoteId = owner.id; state.remoteSha = owner.sha; }
      }
    } catch (_) {}
    state.selectedSlideId = state.presentation.slides[0].slideId;
  }

  let libraryRequestId = 0;
  async function loadLibrary(refresh = false) {
    const requestId = ++libraryRequestId;
    if (state.assetRepositoryId !== state.repositoryId) { state.assets = []; elements.library.replaceChildren(); }
    elements.library.inert = true; elements.library.setAttribute('aria-busy', 'true');
    setLibraryStatus('Pobieranie biblioteki prezentacji…');
    try {
      if (!state.repositories.length) {
        const repositories = await library.repositories();
        if (requestId !== libraryRequestId) return;
        state.repositories = repositories;
      }
      if (!state.repositoryId) state.repositoryId = state.repositories.find((entry) => entry.default)?.id || state.repositories[0]?.id || '';
      elements.repository.replaceChildren(...state.repositories.map((entry) => {
        const option = create('option', '', entry.label || entry.repository);
        option.value = entry.id;
        return option;
      }));
      elements.repository.value = state.repositoryId;
      const repositoryId = state.repositoryId;
      const assets = await library.list('presentation', { repositoryId, refresh });
      if (requestId !== libraryRequestId || repositoryId !== state.repositoryId) return;
      state.assets = assets; state.assetRepositoryId = repositoryId; state.loaded = true;
      renderLibrary();
    } catch (error) {
      if (requestId !== libraryRequestId) return;
      state.loaded = false;
      setLibraryStatus(error?.message || 'Nie udało się wczytać prezentacji.', true);
      setStatus(error?.message || 'Nie udało się wczytać prezentacji.', true);
    } finally {
      if (requestId === libraryRequestId) { elements.library.inert = false; elements.library.removeAttribute('aria-busy'); }
    }
  }

  function renderLibrary() {
    const assets = library.search(state.assets, elements.search.value);
    const paged = pagedListApi.page(state.libraryPaging, 'presentation-library', assets);
    elements.library.replaceChildren(...paged.items.map((asset) => {
      const button = create('button', `repository-asset${state.remoteId === asset.filename ? ' is-active' : ''}`);
      button.type = 'button';
      const copy = create('span');
      copy.append(create('strong', '', asset.title || asset.filename), create('small', '', asset.filename));
      button.append(
        create('span', 'repository-asset-kind', 'SLIDE'),
        copy,
        create('span', 'repository-asset-action', 'Otwórz')
      );
      button.addEventListener('click', () => void openAsset(asset));
      return button;
    }));
    if (!assets.length) {
      setLibraryStatus(state.assets.length ? 'Brak prezentacji pasujących do wyszukiwania.' : 'Brak prezentacji w tej bibliotece.');
    } else {
      setLibraryStatus(`${assets.length} pasujących prezentacji.`);
      elements.library.append(pagedListApi.controls(root.document, state.libraryPaging, paged, {
        label: 'prezentacji',
        onMore: renderLibrary
      }));
    }
  }

  const imageBlobCache = new Map();
  let imageGeneration = 0;

  function cleanupUrls() {
    imageGeneration += 1;
    imageBlobCache.forEach(({ url }) => root.URL.revokeObjectURL(url));
    imageBlobCache.clear();
    state.objectUrls.forEach((url) => root.URL.revokeObjectURL(url));
    state.objectUrls.clear();
  }

  function fitStage() {
    if (!state.presentation || elements.workspace.hidden) return;
    const scroll = elements.stageWrap.parentElement, style = root.getComputedStyle(scroll);
    const width = scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = scroll.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width <= 0 || height <= 0) return;
    const size = root.ChemPresentationLayout.fit(width, height, state.presentation.settings.aspectRatio, elements.zoom.value);
    elements.stageWrap.style.width = `${size.width}px`;
    elements.stageWrap.style.height = `${size.height}px`;
  }

  function render() {
    if (!state.presentation) return;
    if (state.renderedSlideId !== state.selectedSlideId) state.selectedElementIds.clear();
    state.renderedSlideId = state.selectedSlideId;
    elements.title.value = state.presentation.metadata.title;
    const slide = selectedSlide();
    if (slide) {
      state.selectedSlideId = slide.slideId;
      elements.layout.value = slide.layout;
      elements.notes.value = slide.notes;
      const ai = byId('presentation-ai-button');
      const scope = modelApi.aiScope(state.presentation.settings, slide);
      ai.classList.toggle('is-enabled', scope !== 'off');
      ai.title = scope === 'off' ? 'Pomoc AI wyłączona na tym slajdzie' : 'Pomoc AI włączona na tym slajdzie';
    }
    fitStage();
    elements.canvas.dataset.aspect = state.presentation.settings.aspectRatio;
    renderSlides();
    renderCanvas();
    renderProperties();
    updateToolbar();
    const index = state.presentation.slides.findIndex(item => item.slideId === state.selectedSlideId);
    if (byId('presentation-slide-position')) byId('presentation-slide-position').textContent = `Slajd ${index + 1} z ${state.presentation.slides.length}`;
    if (byId('presentation-slide-count')) byId('presentation-slide-count').textContent = state.presentation.slides.length;
  }

  function renderFormattedText(container, text) {
    container.textContent = '';
    const parts = String(text || '').split(/(<\/?(?:sub|sup)>|<br\s*\/?>)/i);
    let currentTag = null;
    parts.forEach((part) => {
      if (!part) return;
      const lower = part.toLowerCase();
      if (lower === '<sub>') currentTag = 'sub';
      else if (lower === '</sub>') { if (currentTag === 'sub') currentTag = null; }
      else if (lower === '<sup>') currentTag = 'sup';
      else if (lower === '</sup>') { if (currentTag === 'sup') currentTag = null; }
      else if (lower === '<br>' || lower === '<br/>' || lower === '<br />') {
        container.append(create('br'));
      } else {
        if (currentTag) {
          container.append(create(currentTag, '', part));
        } else {
          container.append(root.document.createTextNode(part));
        }
      }
    });
  }

  function updateToolbar() {
    const undo = elements.workspace.querySelectorAll('[data-presentation-action="undo"]');
    const redo = elements.workspace.querySelectorAll('[data-presentation-action="redo"]');
    undo.forEach((btn) => { btn.disabled = !state.undo.length; });
    redo.forEach((btn) => { btn.disabled = !state.redo.length; });

    const fontSelect = byId('presentation-font-family');
    if (fontSelect && !fontSelect.children.length) {
      fontOptions().forEach(([val, label]) => {
        const opt = create('option', '', label);
        opt.value = val;
        fontSelect.append(opt);
      });
    }

    const element = selectedElement();
    const isText = Boolean(element && (element.type === 'text' || element.type === 'heading'));
    const isShape = Boolean(element && element.type === 'shape');
    elements.workspace.querySelectorAll('[data-presentation-format]').forEach(group => {
      const visible = group.dataset.presentationFormat === 'text' ? isText : group.dataset.presentationFormat === 'shape' ? isShape : Boolean(element);
      group.hidden = !visible;
      if (!visible) { if (group.matches('details')) group.open = false; group.querySelectorAll('details').forEach(menu => { menu.open = false; }); }
    });
    const selectionLabel = byId('presentation-selection-label');
    if (selectionLabel) {
      selectionLabel.hidden = isText || isShape;
      selectionLabel.textContent = element ? ({ image: 'Obraz', quiz: 'Quiz', formula: 'Wzór', table: 'Tabela', icon: 'Ikona', contact: 'Kontakt z prowadzącym', button: 'Przycisk', code: 'Kod', embed: 'Osadzony materiał' }[element.type] || 'Element') : 'Zaznacz element, aby go sformatować';
    }

    if (fontSelect) fontSelect.value = isText ? (element.fontFamily || 'inter') : (state.presentation?.settings?.bodyFont || 'inter');

    const fontSizeInput = byId('presentation-font-size');
    if (fontSizeInput) fontSizeInput.value = isText ? (element.fontSize || 30) : '';

    const colorPicker = byId('presentation-color-picker');
    const colorBar = byId('presentation-text-color-bar');
    if (colorPicker) colorPicker.value = isText ? (element.color || '#17233a') : '#17233a';
    if (colorBar) colorBar.style.background = isText ? (element.color || '#17233a') : '#17233a';

    const fillPicker = byId('presentation-fill-picker');
    const fillBar = byId('presentation-fill-color-bar');
    if (fillPicker) fillPicker.value = isShape ? (element.fill || '#dff4ef') : '#dff4ef';
    if (fillBar) fillBar.style.background = isShape ? (element.fill || '#dff4ef') : '#dff4ef';

    const borderPicker = byId('presentation-border-picker');
    const borderBar = byId('presentation-border-color-bar');
    if (borderPicker) borderPicker.value = isShape ? (element.border || '#0d7a6a') : '#0d7a6a';
    if (borderBar) borderBar.style.background = isShape ? (element.border || '#0d7a6a') : '#0d7a6a';

    const borderWidth = byId('presentation-border-width');
    if (borderWidth) borderWidth.value = String(isShape ? (element.borderWidth || 1) : 1);

    const toggle = (id, active) => {
      const node = byId(id);
      if (node) { node.classList.toggle('is-active', Boolean(active)); node.setAttribute('aria-pressed', String(Boolean(active))); }
    };
    toggle('presentation-btn-bold', isText && element.bold);
    toggle('presentation-btn-italic', isText && element.italic);
    toggle('presentation-btn-underline', isText && element.underline);
    toggle('presentation-btn-strikethrough', isText && element.strikethrough);
    toggle('presentation-btn-align-left', isText && (!element.align || element.align === 'left'));
    toggle('presentation-btn-align-center', isText && element.align === 'center');
    toggle('presentation-btn-align-right', isText && element.align === 'right');
    toggle('presentation-btn-align-justify', isText && element.align === 'justify');

    const hasMulti = Boolean(state.selectedElementIds && state.selectedElementIds.size > 1);
    const hasGrouped = Boolean(selectedSlide()?.elements.some((item) => (item.elementId === state.selectedElementId || state.selectedElementIds?.has(item.elementId)) && item.groupId));
    const btnGroup = byId('presentation-btn-group');
    if (btnGroup) btnGroup.disabled = !hasMulti;
    const btnUngroup = byId('presentation-btn-ungroup');
    if (btnUngroup) btnUngroup.disabled = !hasGrouped;
  }

  function renderSlides() {
    if (root.NextMedUI?.render('studio-presentation-slides', elements.slides, {
      slides: state.presentation.slides, selected: state.selectedSlideId,
      presentationId: state.presentation.presentationId, repositoryId: state.repositoryId, aspectRatio: state.presentation.settings.aspectRatio,
      onMove(sourceId, target) {
        const from = state.presentation.slides.findIndex((entry) => entry.slideId === sourceId);
        if (from < 0 || from === target || target < 0 || target >= state.presentation.slides.length) return;
        mutate(() => { const [moved] = state.presentation.slides.splice(from, 1); state.presentation.slides.splice(target, 0, moved); });
      },
      onAction(action, id) {
        const index = state.presentation.slides.findIndex((slide) => slide.slideId === id);
        if (index < 0) return;
        const slide = state.presentation.slides[index];
        if (action === 'select') { state.selectedSlideId = id; state.selectedElementId = ''; render(); return; }
        if (action === 'delete' && (state.presentation.slides.length < 2 || !root.confirm(`Usunąć slajd „${slide.title}”?`))) return;
        mutate(() => {
          if (action === 'up' || action === 'down') {
            const target = index + (action === 'up' ? -1 : 1);
            if (target < 0 || target >= state.presentation.slides.length) return;
            state.presentation.slides.splice(index, 1); state.presentation.slides.splice(target, 0, slide);
          } else if (action === 'duplicate') {
            const copy = modelApi.duplicateSlide(slide);
            state.presentation.slides.splice(index + 1, 0, copy); state.selectedSlideId = copy.slideId; state.selectedElementId = '';
          } else if (action === 'delete') {
            state.presentation.slides.splice(index, 1);
            state.selectedSlideId = state.presentation.slides[Math.min(index, state.presentation.slides.length - 1)].slideId;
            state.selectedElementId = '';
          }
        });
      }
    })) return;
    const rows = state.presentation.slides.map((slide, index) => {
      const row = create('article', `presentation-slide-row${slide.slideId === state.selectedSlideId ? ' is-selected' : ''}`);
      row.draggable = true;
      row.dataset.slideId = slide.slideId;
      row.dataset.slideIndex = String(index);
      const number = create('span', 'presentation-slide-number', index + 1);
      const thumb = create('button', 'presentation-slide-thumb');
      thumb.type = 'button';
      thumb.style.position = 'relative';
      thumb.style.background = slide.backgroundType === 'gradient'
        ? `linear-gradient(${slide.gradientAngle ?? 135}deg, ${slide.gradientFrom || '#ffffff'}, ${slide.gradientTo || '#cbd5e1'})`
        : slide.background;

      const previewBox = create('div', 'presentation-slide-thumb-elements');
      (slide.elements || []).slice(0, 12).forEach((el) => {
        const item = create('div', `presentation-thumb-el presentation-thumb-el-${el.type}`);
        item.style.position = 'absolute';
        item.style.left = `${el.x}%`;
        item.style.top = `${el.y}%`;
        item.style.width = `${Math.max(4, el.width)}%`;
        item.style.height = `${Math.max(4, el.height)}%`;
        if (el.type === 'shape') {
          item.style.background = el.fill || '#cbd5e1';
          item.style.border = `1px solid ${el.border || 'transparent'}`;
        } else if (el.type === 'text' || el.type === 'heading') {
          item.style.background = el.color ? `color-mix(in srgb, ${el.color} 50%, transparent)` : '#94a3b8';
          item.style.borderRadius = '1px';
        } else if (el.type === 'image') {
          item.style.background = '#93c5fd';
          item.style.borderRadius = '1px';
        } else if (el.type === 'table') {
          item.style.background = '#e2e8f0';
          item.style.border = '1px dashed #94a3b8';
        }
        previewBox.append(item);
      });
      thumb.append(previewBox);
      thumb.setAttribute('aria-label', `Slajd ${index + 1}: ${slide.title}`);
      if (slide.slideId === state.selectedSlideId) thumb.setAttribute('aria-current', 'step');

      thumb.addEventListener('click', () => {
        state.selectedSlideId = slide.slideId;
        state.selectedElementId = '';
        render();
      });
      const actions = create('div', 'presentation-slide-actions');
      const up = create('button', '', '↑'); up.type = 'button'; up.title = 'Przesuń wyżej'; up.disabled = index === 0;
      up.addEventListener('click', () => mutate(() => { const [moved] = state.presentation.slides.splice(index, 1); state.presentation.slides.splice(index - 1, 0, moved); }));
      const down = create('button', '', '↓'); down.type = 'button'; down.title = 'Przesuń niżej'; down.disabled = index === state.presentation.slides.length - 1;
      down.addEventListener('click', () => mutate(() => { const [moved] = state.presentation.slides.splice(index, 1); state.presentation.slides.splice(index + 1, 0, moved); }));
      const duplicate = create('button', '', '⧉'); duplicate.type = 'button'; duplicate.title = 'Duplikuj (Ctrl+D)';
      duplicate.addEventListener('click', () => mutate(() => {
        const copy = modelApi.duplicateSlide(slide);
        state.presentation.slides.splice(index + 1, 0, copy);
        state.selectedSlideId = copy.slideId;
        state.selectedElementId = '';
      }));
      const remove = create('button', 'is-danger', '×'); remove.type = 'button'; remove.title = 'Usuń';
      remove.disabled = state.presentation.slides.length < 2;
      remove.addEventListener('click', () => {
        if (!root.confirm(`Usunąć slajd „${slide.title}”?`)) return;
        mutate(() => {
          state.presentation.slides.splice(index, 1);
          state.selectedSlideId = state.presentation.slides[Math.min(index, state.presentation.slides.length - 1)].slideId;
          state.selectedElementId = '';
        });
      });
      actions.append(up, down, duplicate, remove);
      row.append(number, thumb, create('span', 'presentation-slide-caption', slide.title), actions);

      row.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData('text/presentation-slide', slide.slideId);
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', () => {
        elements.slides.querySelectorAll('.presentation-slide-row').forEach((r) => {
          r.classList.remove('is-dragging', 'is-drop-above', 'is-drop-below');
        });
      });
      row.addEventListener('dragover', (event) => {
        event.preventDefault();
        const rect = row.getBoundingClientRect();
        const isAbove = event.clientY < rect.top + rect.height / 2;
        row.classList.toggle('is-drop-above', isAbove);
        row.classList.toggle('is-drop-below', !isAbove);
      });
      row.addEventListener('dragleave', () => {
        row.classList.remove('is-drop-above', 'is-drop-below');
      });
      row.addEventListener('drop', (event) => {
        event.preventDefault();
        const isAbove = row.classList.contains('is-drop-above');
        row.classList.remove('is-drop-above', 'is-drop-below');
        const sourceId = event.dataTransfer.getData('text/presentation-slide');
        const from = state.presentation.slides.findIndex((entry) => entry.slideId === sourceId);
        if (from < 0) return;
        let to = index;
        if (!isAbove && from < index) to = index;
        else if (isAbove && from > index) to = index;
        else if (!isAbove) to = Math.min(state.presentation.slides.length - 1, index);
        if (from === to) return;
        mutate(() => {
          const [moved] = state.presentation.slides.splice(from, 1);
          state.presentation.slides.splice(to, 0, moved);
        });
      });

      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        openSlideContextMenu(event.clientX, event.clientY, slide, index);
      });

      return row;
    });
    elements.slides.replaceChildren(...rows);
  }

  let slideThumbnailTimer = 0;
  function scheduleSlideThumbnails() {
    root.clearTimeout(slideThumbnailTimer);
    slideThumbnailTimer = root.setTimeout(() => { slideThumbnailTimer = 0; renderSlides(); }, 120);
  }

  function openSlideContextMenu(x, y, slide, index) {
    root.document.querySelector('.presentation-context-menu')?.remove();
    const menu = create('div', 'presentation-context-menu');
    menu.style.position = 'fixed';
    menu.style.left = `${Math.min(root.innerWidth - 190, Math.max(10, x))}px`;
    menu.style.top = `${Math.min(root.innerHeight - 220, Math.max(10, y))}px`;
    menu.style.zIndex = '9999';

    const addItem = (label, fn, isDanger) => {
      const btn = create('button', isDanger ? 'is-danger' : '', label);
      btn.type = 'button';
      btn.addEventListener('click', () => { menu.remove(); fn(); });
      menu.append(btn);
    };

    addItem('＋ Nowy slajd', () => {
      mutate(() => {
        const fresh = modelApi.createSlide({ layout: 'title-content', title: `Slajd ${state.presentation.slides.length + 1}` });
        state.presentation.slides.splice(index + 1, 0, fresh);
        state.selectedSlideId = fresh.slideId;
        state.selectedElementId = '';
      });
    });

    addItem('⧉ Powiel slajd (Ctrl+D)', () => {
      mutate(() => {
        const copy = modelApi.duplicateSlide(slide);
        state.presentation.slides.splice(index + 1, 0, copy);
        state.selectedSlideId = copy.slideId;
        state.selectedElementId = '';
      });
    });

    addItem('🎨 Zmień tło…', () => {
      state.selectedSlideId = slide.slideId;
      render();
      openImageManager('background');
    });

    if (state.presentation.slides.length > 1) {
      addItem('🗑 Usuń slajd', () => {
        if (!root.confirm(`Usunąć slajd „${slide.title}”?`)) return;
        mutate(() => {
          state.presentation.slides.splice(index, 1);
          state.selectedSlideId = state.presentation.slides[Math.min(index, state.presentation.slides.length - 1)].slideId;
          state.selectedElementId = '';
        });
      }, true);
    }

    root.document.body.append(menu);
    const close = (e) => {
      if (!menu.contains(e.target)) {
        menu.remove();
        root.document.removeEventListener('pointerdown', close);
      }
    };
    setTimeout(() => root.document.addEventListener('pointerdown', close), 10);
  }

  function openElementContextMenu(x, y, element) {
    root.document.querySelector('.presentation-context-menu')?.remove();
    const menu = create('div', 'presentation-context-menu');
    menu.style.position = 'fixed';
    menu.style.left = `${Math.min(root.innerWidth - 210, Math.max(10, x))}px`;
    menu.style.top = `${Math.min(root.innerHeight - 270, Math.max(10, y))}px`;
    menu.style.zIndex = '9999';

    const addItem = (label, fn, isDanger) => {
      const btn = create('button', isDanger ? 'is-danger' : '', label);
      btn.type = 'button';
      btn.addEventListener('click', () => { menu.remove(); fn(); });
      menu.append(btn);
    };

    const hasMulti = Boolean(state.selectedElementIds && state.selectedElementIds.size > 1);
    const hasGroup = Boolean(element.groupId || selectedSlide()?.elements.some((item) => state.selectedElementIds?.has(item.elementId) && item.groupId));

    if (hasMulti) addItem('⧉ Grupuj (Ctrl+G)', () => propertyAction('group-elements'));
    if (hasGroup) addItem('⧈ Rozgrupuj (Ctrl+Shift+G)', () => propertyAction('ungroup-elements'));
    addItem('⤒ Na sam wierzch (Ctrl+Shift+])', () => propertyAction('layer-front'));
    addItem('↑ Przesuń wyżej (Ctrl+])', () => propertyAction('layer-up'));
    addItem('↓ Przesuń niżej (Ctrl+[)', () => propertyAction('layer-down'));
    addItem('⤓ Na sam spód (Ctrl+Shift+[)', () => propertyAction('layer-back'));
    addItem('❐ Powiel (Ctrl+D)', () => propertyAction('duplicate-element'));
    addItem('🗑 Usuń element (Del)', () => propertyAction('delete-element'), true);

    root.document.body.append(menu);
    const close = (e) => {
      if (!menu.contains(e.target)) {
        menu.remove();
        root.document.removeEventListener('pointerdown', close);
      }
    };
    setTimeout(() => root.document.addEventListener('pointerdown', close), 10);
  }

  function startInlineTextEdit(element, node) {
    if (element.locked) return;
    const content = node.querySelector('.presentation-text-run');
    if (!content) return;
    state.isInlineEditing = true;
    state.inlineEditingElementId = element.elementId;
    state.selectedElementId = element.elementId;
    state.selectedElementIds = new Set([element.elementId]);
    node.classList.add('is-inline-editing');
    node.querySelectorAll('.presentation-resize-handle').forEach((h) => { h.style.display = 'none'; });
    content.contentEditable = 'true';
    content.focus();

    const sel = root.getSelection?.();
    if (sel && root.document.createRange) {
      const range = root.document.createRange();
      range.selectNodeContents(content);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    const startContent = element.content || '';
    const startSnap = snapshot();

    const onInput = () => {
      element.content = root.ChemPresentationLayout.editableText(content);
      const propText = elements.properties?.querySelector('[data-presentation-field="content"]');
      if (propText) propText.value = element.content;
      setStatus('Edycja tekstu inline…');
    };

    const onKeyDown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        content.blur();
      }
    };

    const onBlur = () => {
      content.removeEventListener('input', onInput);
      content.removeEventListener('keydown', onKeyDown);
      content.removeEventListener('blur', onBlur);
      content.contentEditable = 'false';
      node.classList.remove('is-inline-editing');
      state.isInlineEditing = false;
      state.inlineEditingElementId = '';
      if (element.content !== startContent) {
        pushHistory(startSnap);
        saveLocal();
        scheduleSlideThumbnails();
        setStatus('Zaktualizowano tekst.');
      }
      renderProperties();
      renderFormattedText(content, element.content);
      syncCanvasSelection();
    };

    content.addEventListener('input', onInput);
    content.addEventListener('keydown', onKeyDown);
    content.addEventListener('blur', onBlur, { once: true });
  }

  function renderCanvas() {
    const slide = selectedSlide();
    if (!slide) return;
    elements.canvas.style.backgroundImage = 'none';
    elements.canvas.style.background = slide.backgroundType === 'gradient'
      ? `linear-gradient(${slide.gradientAngle ?? 135}deg, ${slide.gradientFrom || '#ffffff'}, ${slide.gradientTo || '#cbd5e1'})`
      : slide.background;
    elements.canvas.replaceChildren(...slide.elements.slice().sort((a, b) => a.z - b.z).map(renderElement));
    const pending = state.pendingImage;
    if (pending?.presentation === state.presentation && pending.slide === slide && pending.repositoryId === state.repositoryId) {
      const preview = create('div', 'presentation-upload-preview');
      preview.setAttribute('role', 'status');
      const image = create('img'); image.src = pending.url; image.alt = '';
      preview.append(image, create('span', '', 'Zapisywanie obrazu…'));
      elements.canvas.append(preview);
    }
    if (slide.backgroundRef && slide.backgroundType === 'image') void loadBackground(slide);
  }

  function renderElement(element) {
    const isSelected = element.elementId === state.selectedElementId || Boolean(state.selectedElementIds?.has(element.elementId));
    const node = create('div', `presentation-element is-${element.type}${isSelected ? ' is-selected' : ''}${element.locked ? ' is-locked' : ''}`);
    node.dataset.elementId = element.elementId;
    if (element.groupId) node.dataset.groupId = element.groupId;
    applyGeometry(node, element);
    if (element.animationType && element.animationType !== 'none') {
      const badge = create('span', 'presentation-anim-badge', String(element.animationOrder || 1));
      badge.title = `Krok odkrywania: ${element.animationOrder || 1} (${element.animationType})`;
      node.append(badge);
    }
    if (element.type === 'text' || element.type === 'heading') {
      node.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        startInlineTextEdit(element, node);
      });
      const content = create('div', 'presentation-text-content');
      const textRun = create('div', 'presentation-text-run');
      renderFormattedText(textRun, element.content || 'Kliknij, aby wpisać tekst');
      content.append(textRun);
      Object.assign(content.style, {
        fontFamily: fontStack(element.fontFamily), fontSize: window.ChemPresentationLayout.length(element.fontSize), color: element.color,
        fontWeight: String(element.fontWeight || (element.bold ? 800 : 400)), fontStyle: element.italic ? 'italic' : 'normal',
        textDecoration: [element.underline ? 'underline' : '', element.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
        textAlign: element.align || 'left',
        justifyContent: element.verticalAlign === 'center' ? 'center' : element.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start',
        lineHeight: String(element.lineHeight || 1.15), letterSpacing: window.ChemPresentationLayout.length(element.letterSpacing || 0)
      });
      node.append(content);
    } else if (element.type === 'shape') {
      const shape = create('div', `presentation-shape is-${element.shape}`);
      Object.assign(shape.style, {
        background: element.fill,
        borderColor: element.border,
        borderWidth: window.ChemPresentationLayout.length(element.borderWidth ?? 1),
        opacity: String(element.opacity ?? 1),
        color: element.border
      });
      node.append(shape);
    } else if (element.type === 'formula') {
      const formula = create('div', 'presentation-formula');
      window.ChemPresentationLayout.renderFormula(formula, element);
      node.append(formula);
    } else if (element.type === 'image') {
      node.classList.toggle('is-cropping', element.cropMode === true);
      const cacheKey = `${element.repositoryId || state.repositoryId}:${state.presentation.presentationId}:${element.ref}`;
      const cached = imageBlobCache.get(cacheKey);
      if (!element.ref) {
        const slot = create('button', 'source-image-slot');
        slot.type = 'button';
        slot.append(create('strong', '', 'Dodaj obraz'), create('small', '', element.alt));
        slot.addEventListener('pointerdown', event => event.stopPropagation());
        slot.addEventListener('click', event => {
          event.stopPropagation();
          state.selectedElementId = element.elementId;
          state.selectedElementIds = new Set([element.elementId]);
          void openImageManager('replace');
        });
        node.append(slot);
      } else if (cached?.url) {
        const image = create('img');
        image.draggable = false;
        image.src = cached.url;
        image.alt = element.alt || '';
        image.style.objectFit = element.fit;
        image.style.objectPosition = `${element.focalX}% ${element.focalY}%`;
        image.style.borderRadius = window.ChemPresentationLayout.length(element.borderRadius);
        image.style.opacity = String(element.opacity ?? 1);
        node.append(image);
        if (!cached.complete) void loadElementImage(node, element);
      } else {
        const placeholder = create('div', 'presentation-image-placeholder', 'Wczytywanie obrazu…');
        node.append(placeholder);
        void loadElementImage(node, element);
      }
    } else if (element.type === 'icon') {
      const icon = create('div', 'presentation-icon', element.symbol);
      Object.assign(icon.style, { color: element.color, background: element.background, fontSize: window.ChemPresentationLayout.length(element.fontSize), borderRadius: window.ChemPresentationLayout.length(element.borderRadius) });
      node.append(icon);
    } else if (element.type === 'table') {
      const table = create('table', 'presentation-table');
      table.style.fontSize = window.ChemPresentationLayout.length(element.fontSize);
      const head = create('thead'); const headRow = create('tr');
      element.headers.forEach((cell) => { const th = create('th', '', cell); th.style.background = element.headerColor; headRow.append(th); });
      head.append(headRow); const body = create('tbody');
      element.rows.forEach((row, rowIndex) => { const tr = create('tr'); row.forEach((cell) => { const td = create('td', '', cell); if (rowIndex % 2) td.style.background = element.accentColor; tr.append(td); }); body.append(tr); });
      table.append(head, body); node.append(table);
    } else if (element.type === 'button' || element.type === 'contact') {
      const link = create('div', 'presentation-button-element', element.label);
      Object.assign(link.style, { color: element.color, background: element.background, borderRadius: window.ChemPresentationLayout.length(element.borderRadius) });
      node.append(link);
    } else if (element.type === 'code') {
      const code = create('pre', 'presentation-code'); code.textContent = element.code || 'Wpisz kod…';
      Object.assign(code.style, { color: element.color, background: element.background, fontSize: window.ChemPresentationLayout.length(element.fontSize) }); node.append(code);
    } else if (element.type === 'embed') {
      const embed = create('div', 'presentation-embed-placeholder');
      embed.append(create('span', '', '▣'), create('strong', '', element.title), create('small', '', element.url || 'Wpisz dozwolony URL osadzenia'));
      node.append(embed);
    } else if (element.type === 'quiz') {
      node.append(renderQuizEditor(element));
    }
    if (element.elementId === state.selectedElementId && !element.locked) {
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((handle) => {
        const resize = create('span', `presentation-resize-handle is-${handle}`);
        resize.dataset.resizeHandle = handle;
        node.append(resize);
      });
    }
    return node;
  }

  const QUIZ_TYPES = [['single_choice', 'Jedna odpowiedź'], ['multiple_choice', 'Wiele odpowiedzi'], ['short_text', 'Krótka odpowiedź'], ['open_answer', 'Pytanie otwarte'], ...(root.ChemScored?.presentation || []).map(k=>[k,root.ChemScored.labels[k]])];

  function renderQuizEditor(element) {
    const wrap = create('div', 'presentation-builder-quiz');
    Object.assign(wrap.style, { background: element.background || '#ffffff', color: element.color || '#17233a',
      border: `${root.ChemPresentationLayout.length(2)} solid ${element.borderColor || '#d9e2ec'}`,
      borderRadius: root.ChemPresentationLayout.length(element.borderRadius || 14), padding: root.ChemPresentationLayout.length(18),
      gap: root.ChemPresentationLayout.length(12) });
    const toolbar = create('div', 'presentation-quiz-inline-toolbar');
    wrap.addEventListener('focusin', () => {
      if (state.selectedElementId !== element.elementId) {
        state.selectedElementId = element.elementId; state.selectedElementIds = new Set([element.elementId]);
        syncCanvasSelection(); renderProperties(); updateToolbar();
      }
    });
    const drag = create('button', 'presentation-quiz-drag', '⠿ Przesuń'); drag.type = 'button'; drag.dataset.quizDrag = '1';
    drag.title = 'Przeciągnij quiz. Shift: jedna oś, Alt: bez przyciągania, Esc: anuluj.';
    const type = select(element.quizType || 'single_choice', 'quizType', QUIZ_TYPES);
    type.removeAttribute('data-presentation-field'); type.setAttribute('aria-label', 'Typ pytania');
    type.addEventListener('change', () => {
      mutate(() => setQuizType(element, type.value));
      canvasElement(element.elementId)?.querySelector('.presentation-quiz-inline-toolbar select')?.focus({ preventScroll: true });
    });
    type.disabled = element.locked; toolbar.append(drag, type); wrap.append(toolbar);
    const editable = (value, label, update, propertyPath, limit) => {
      const field = create('div', 'presentation-quiz-inline-text', value);
      field.contentEditable = element.locked ? 'false' : 'true'; field.dataset.quizEdit = '1'; field.dataset.placeholder = label;
      field.setAttribute('contenteditable', element.locked ? 'false' : 'true');
      field.tabIndex = element.locked ? -1 : 0;
      field.setAttribute('role', 'textbox'); field.setAttribute('aria-label', label); field.setAttribute('aria-multiline', 'true');
      let before = '';
      field.addEventListener('focus', () => { before = snapshot(); });
      field.addEventListener('input', () => {
        const raw = root.ChemPresentationLayout.editableText(field).replace(/<\/?(?:sub|sup)>/g, '');
        const text = raw.slice(0, limit);
        if (raw.length > limit) { field.textContent = text; const range = root.document.createRange(); range.selectNodeContents(field); range.collapse(false); const selection = root.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
        update(text); saveLocal(); scheduleSlideThumbnails(); setStatus('Niezapisane zmiany');
        const inspector = elements.properties.querySelector(`[data-presentation-field="${propertyPath}"]`);
        if (propertyPath==='acceptedAnswers') elements.properties.querySelector('.presentation-answer-variants')?.setFirst(text);
        else if (inspector) inspector.value=text;
      });
      field.addEventListener('blur', () => { if (before && before !== snapshot()) pushHistory(before); before = ''; });
      field.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); field.blur(); } });
      field.addEventListener('paste', event => {
        event.preventDefault(); const text = (event.clipboardData?.getData('text/plain') || '').slice(0, limit);
        const selection = root.getSelection(), range = selection?.rangeCount ? selection.getRangeAt(0) : null;
        if (range && field.contains(range.commonAncestorContainer)) { range.deleteContents(); const node = root.document.createTextNode(text); range.insertNode(node); range.setStartAfter(node); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); }
        else field.textContent += text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return field;
    };
    const question = editable(element.question, 'Kliknij i wpisz pytanie', value => { element.question = value; }, 'question', 1000);
    question.classList.add('presentation-quiz-q-preview'); question.style.fontSize = `max(16px, ${root.ChemPresentationLayout.length(element.fontSize || 18)})`; wrap.append(question);
    const choice = ['single_choice', 'multiple_choice'].includes(element.quizType || 'single_choice');
    if (choice) {
      const options = create('div', 'presentation-quiz-opts-preview');
      element.options.forEach((option, index) => {
        const row = create('div', `presentation-quiz-opt-preview${option.correct ? ' is-correct' : ''}`);
        const correct = create('input'); correct.type = element.quizType === 'multiple_choice' ? 'checkbox' : 'radio';
        correct.name = `key-${element.elementId}`; correct.checked = option.correct; correct.disabled = element.locked;
        correct.setAttribute('aria-label', `Odpowiedź ${String.fromCharCode(65 + index)} jest poprawna`);
        correct.addEventListener('change', () => mutate(() => {
          if (element.quizType === 'multiple_choice') option.correct = correct.checked;
          else element.options.forEach(item => { item.correct = item === option; });
        }));
        const text = editable(option.text, `Odpowiedź ${String.fromCharCode(65 + index)}`, value => { option.text = value; }, `quizOpt${index}`, 300);
        const remove = create('button', 'presentation-quiz-inline-remove', '×'); remove.type = 'button'; remove.title = `Usuń odpowiedź ${String.fromCharCode(65 + index)}`;
        remove.setAttribute('aria-label', remove.title); remove.disabled = element.locked || element.options.length <= 2;
        remove.addEventListener('click', () => propertyAction(`quiz-remove-${index}`)); row.append(correct, text, remove); options.append(row);
      });
      const add = create('button', 'presentation-quiz-inline-add', '＋ Dodaj odpowiedź'); add.type = 'button'; add.disabled = element.locked || element.options.length >= 6;
      add.addEventListener('click', () => {
        propertyAction('quiz-add');
        const fields = canvasElement(element.elementId)?.querySelectorAll('.presentation-quiz-opt-preview [contenteditable="true"]') || [];
        const field = fields[fields.length - 1];
        if (field) { field.focus({ preventScroll: true }); const range = root.document.createRange(); range.selectNodeContents(field); const selection = root.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
      }); wrap.append(options, add);
    } else if (root.ChemScored?.presentation.includes(element.quizType)) {
      const configure=create('button','presentation-quiz-inline-add','Edytuj odpowiedź');
      configure.type='button'; configure.disabled=element.locked;
      configure.onclick=()=>{
        if(state.selectedElementId!==element.elementId) {
          state.selectedElementId=element.elementId; state.selectedElementIds=new Set([element.elementId]);
          syncCanvasSelection();renderProperties();updateToolbar();
        }
        const form=elements.properties.querySelector('.sq-editor');
        form?.scrollIntoView?.({block:'nearest'});
        form?.querySelector('input,select,textarea')?.focus({preventScroll:true});
      };
      wrap.append(configure,root.ChemScored.control(element.quizType,element.interaction,null,null,true));
    } else if (element.quizType === 'short_text') {
      const label = create('small', 'presentation-quiz-inline-key', 'Poprawna krótka odpowiedź — klucz');
      const key = editable(element.acceptedAnswers?.[0] || '', 'Kliknij i wpisz poprawną odpowiedź', value => { element.acceptedAnswers = [value, ...(element.acceptedAnswers || []).slice(1)]; }, 'acceptedAnswers', 300);
      key.classList.add('presentation-quiz-key-preview'); wrap.append(label, key);
    } else wrap.append(create('div', 'presentation-quiz-open-preview', 'Tutaj uczeń wpisze dłuższą odpowiedź. Pytanie do samodzielnej pracy.'));
    return wrap;
  }

  function setQuizType(element, type) {
    if (element.quizType !== type) {
      if (root.ChemScored?.presentation.includes(type)) element.interaction=root.ChemScored.create(type);
      else delete element.interaction;
      element.points=type==='open_answer' ? 0 : element.points || 1;
    }
    element.quizType = QUIZ_TYPES.some(([value]) => value === type) ? type : 'single_choice';
    if (element.quizType === 'single_choice') {
      const correct = element.options.find(option => option.correct) || element.options[0];
      element.options.forEach(option => { option.correct = option === correct; });
    }
    if (!Array.isArray(element.acceptedAnswers)) element.acceptedAnswers = [];
  }

  function renderQuizProperties(element) {
    const config = create('div', 'presentation-quiz-properties');
    function changeKey(apply) {
      if(element!==selectedElement()) return;
      const field=root.document.activeElement;
      if (!field?.matches('input,textarea') || field!==lastEdited) pushHistory();
      lastEdited=field;
      apply(); saveLocal(); renderCanvas(); scheduleSlideThumbnails(); updateToolbar(); setStatus('Niezapisane zmiany');
    }
    let lastEdited=null;
    config.addEventListener('focusout',()=>{lastEdited=null;});
    config.append(create('p', 'presentation-quiz-hint', 'Kliknij treść pytania na slajdzie. Poniżej ustaw odpowiedzi i punktację.'),
      field('Rodzaj odpowiedzi', select(element.quizType || 'single_choice', 'quizType', QUIZ_TYPES)), field('Pytanie', textarea(element.question, 'question', { maxLength: 1000 })));
    if (element.quizType!=='open_answer') config.append(field('Punkty',input(element.points || 1,'points',{type:'number',min:1,max:10000,step:1})));
    if (root.ChemScored?.presentation.includes(element.quizType)) {
      const type=element.quizType;
      config.append(root.ChemScored.editor(type,element.interaction,data=>{
        if(element.quizType===type) changeKey(()=>{element.interaction=data;});
      }));
    } else if (['single_choice', 'multiple_choice'].includes(element.quizType || 'single_choice')) {
      element.options.forEach((option, index) => {
        const row = create('div', 'presentation-quiz-answer-field');
        row.append(field(`Odpowiedź ${String.fromCharCode(65 + index)}`, textarea(option.text, `quizOpt${index}`, { rows: 2, maxLength: 300 })));
        if (element.quizType === 'multiple_choice') row.append(field('Poprawna odpowiedź', check(option.correct, `quizKey${index}`)));
        const remove = button('Usuń', `quiz-remove-${index}`, true); remove.disabled = element.options.length <= 2;
        remove.setAttribute('aria-label', `Usuń odpowiedź ${String.fromCharCode(65 + index)}`); row.append(remove); config.append(row);
      });
      const add = button('＋ Dodaj odpowiedź', 'quiz-add'); add.disabled = element.options.length >= 6; config.append(add);
      if (element.quizType !== 'multiple_choice') config.append(field('Poprawna odpowiedź', select(String(Math.max(0, element.options.findIndex(option => option.correct))), 'quizCorrectIndex', element.options.map((option, index) => [String(index), `Odpowiedź ${String.fromCharCode(65 + index)}`]))));
    } else if (element.quizType === 'short_text') {
      const variants=root.ChemAnswerFields.textList(element.acceptedAnswers.length?element.acceptedAnswers:[''],
        values=>changeKey(()=>{element.acceptedAnswers=values;}),{maximum:20,maxLength:300});
      variants.classList.add('presentation-answer-variants');
      for(const event of ['change','input','keydown']) variants.addEventListener(event,e=>e.stopPropagation());
      config.append(variants,field('Pomijaj wielkość liter',check(element.caseInsensitive!==false,'caseInsensitive')));
    } else config.append(create('p', 'presentation-quiz-hint', 'Pytanie otwarte do samodzielnej pracy. Uczeń wpisuje i zatwierdza odpowiedź, a potem widzi omówienie. Brak automatycznej oceny.'));
    config.append(field(element.quizType === 'open_answer' ? 'Omówienie / przykładowa odpowiedź' : 'Wyjaśnienie po odpowiedzi', textarea(element.explanation, 'explanation', { maxLength: 1000 })),
      field(element.quizType === 'open_answer' ? 'Wymagaj wpisania i zatwierdzenia odpowiedzi' : 'Wymagaj poprawnej odpowiedzi przed przejściem dalej', check(element.blockNextUntilCorrect, 'blockNextUntilCorrect')));
    const style = create('details', 'presentation-quiz-style'); style.append(create('summary', '', 'Wygląd i ustawienia'));
    style.append(field('Identyfikator elementu', input(element.elementId, 'elementId', { readOnly: true })));
    style.append(field('Rozmiar pytania', input(element.fontSize, 'fontSize', { type: 'number', min: 12, max: 48 })),
      field('Kolor tekstu', input(element.color, 'color', { type: 'color' })), field('Tło', input(element.background, 'background', { type: 'color' })),
      field('Ramka', input(element.borderColor, 'borderColor', { type: 'color' })), field('Zaokrąglenie', input(element.borderRadius, 'borderRadius', { type: 'range', min: 0, max: 40 })));
    if (['short_text', 'open_answer'].includes(element.quizType)) style.append(field('Podpowiedź w polu ucznia', input(element.placeholder || 'Wpisz odpowiedź…', 'placeholder', { maxLength: 180 })));
    config.append(style); return config;
  }

  function applyGeometry(node, element) {
    Object.assign(node.style, {
      left: `${element.x}%`, top: `${element.y}%`, width: `${element.width}%`, height: `${element.height}%`,
      transform: `rotate(${element.rotation}deg)`, zIndex: String(element.z)
    });
    if (element.fontSize) node.style.setProperty('--elem-fs', String(element.fontSize));
  }

  function canvasElement(id) {
    return [...elements.canvas.children].find(node => node.dataset.elementId === id) || null;
  }

  function syncCanvasSelection() {
    for (const node of elements.canvas.querySelectorAll('[data-element-id]')) {
      const element = selectedSlide()?.elements.find(item => item.elementId === node.dataset.elementId);
      const selected = element && (element.elementId === state.selectedElementId || state.selectedElementIds?.has(element.elementId));
      node.classList.toggle('is-selected', Boolean(selected));
      const handles = node.querySelectorAll('.presentation-resize-handle');
      if (!element || element.locked || element.elementId !== state.selectedElementId) handles.forEach(handle => handle.remove());
      else if (handles.length && !node.classList.contains('is-inline-editing')) handles.forEach(handle => { handle.style.display = ''; });
      else if (!handles.length) for (const direction of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
        const handle = create('span', `presentation-resize-handle is-${direction}`); handle.dataset.resizeHandle = direction; node.append(handle);
      }
    }
  }

  function fontStack(font) {
    return ({
      roboto: 'Roboto, Arial, sans-serif', 'open-sans': '"Open Sans", Arial, sans-serif', montserrat: 'Montserrat, Arial, sans-serif',
      poppins: 'Poppins, Arial, sans-serif', lato: 'Lato, Arial, sans-serif', nunito: 'Nunito, Arial, sans-serif',
      lora: 'Lora, Georgia, serif', merriweather: 'Merriweather, Georgia, serif', playfair: '"Playfair Display", Georgia, serif',
      georgia: 'Georgia, serif', times: '"Times New Roman", serif', 'jetbrains-mono': '"JetBrains Mono", ui-monospace, monospace',
      'source-code-pro': '"Source Code Pro", ui-monospace, monospace', mono: 'ui-monospace, monospace', arial: 'Arial, sans-serif', verdana: 'Verdana, sans-serif'
    })[font] || 'Inter, system-ui, sans-serif';
  }

  async function loadCachedImage(input, cacheKey, generation, show) {
    const current = imageBlobCache.get(cacheKey);
    if (current?.complete) { show(current.url); return; }
    const display = (blob, { thumbnail = false } = {}) => {
      if (generation !== imageGeneration) return;
      let cached = imageBlobCache.get(cacheKey);
      if (!cached?.complete || !thumbnail) {
        if (cached?.blob !== blob) {
          if (cached?.url) root.URL.revokeObjectURL(cached.url);
          cached = { url: root.URL.createObjectURL(blob), blob, complete: !thumbnail };
          imageBlobCache.set(cacheKey, cached);
        }
      }
      if (cached?.url) show(cached.url);
    };
    if (library.readMediaProgressively) await library.readMediaProgressively(input, display);
    else display(await library.readMediaBlob(input));
  }

  const imageRenderVersions = new WeakMap();
  async function displayElementImage(node, element, reference, url, generation) {
    const version = (imageRenderVersions.get(node) || 0) + 1; imageRenderVersions.set(node, version);
    const current = node.querySelector('img');
    try {
      const candidate = create('img'); candidate.src = url;
      if (current?.getAttribute('src') !== url && typeof candidate.decode === 'function') await candidate.decode();
      if (!node.isConnected || element.ref !== reference || generation !== imageGeneration || imageRenderVersions.get(node) !== version) return;
      const image = current || candidate;
      image.draggable = false; image.alt = element.alt || ''; image.decoding = 'async';
      if (image.getAttribute('src') !== url) image.src = url;
      image.style.objectFit = element.fit; image.style.objectPosition = `${element.focalX}% ${element.focalY}%`;
      image.style.borderRadius = root.ChemPresentationLayout.length(element.borderRadius); image.style.opacity = String(element.opacity ?? 1);
      if (!current) { node.querySelector('.presentation-image-placeholder')?.remove(); node.prepend(image); }
    } catch (_) {
      if (!current && node.isConnected && imageRenderVersions.get(node) === version) {
        const placeholder = node.querySelector('.presentation-image-placeholder'); if (placeholder) placeholder.textContent = 'Nie udało się wczytać obrazu';
      }
    }
  }

  async function loadElementImage(node, element) {
    const generation = imageGeneration, reference = element.ref;
    // Renderers construct detached nodes; cached callbacks may fire immediately.
    await Promise.resolve();
    if (!node.isConnected || generation !== imageGeneration) return;
    const cacheKey = `${element.repositoryId || state.repositoryId}:${state.presentation.presentationId}:${reference}`;
    try {
      const shared = reference.startsWith('assets/shared/');
      await loadCachedImage({ scope: shared ? 'shared' : 'local', materialKind: shared ? '' : 'presentation',
        materialId: shared ? '' : state.presentation.presentationId, reference,
        repositoryId: element.repositoryId || state.repositoryId }, cacheKey, generation, url => {
        if (!node.isConnected || element.ref !== reference) return;
        void displayElementImage(node, element, reference, url, generation);
      });
    } catch (_) { if (node.isConnected) node.querySelector('.presentation-image-placeholder')?.replaceChildren(document.createTextNode('Nie udało się wczytać obrazu')); }
  }

  async function loadBackground(slide) {
    const generation = imageGeneration, reference = slide.backgroundRef;
    const cacheKey = `bg:${slide.backgroundRepositoryId || state.repositoryId}:${state.presentation.presentationId}:${reference}`;
    try {
      const shared = reference.startsWith('assets/shared/');
      await loadCachedImage({ scope: shared ? 'shared' : 'local', materialKind: shared ? '' : 'presentation',
        materialId: shared ? '' : state.presentation.presentationId, reference,
        repositoryId: slide.backgroundRepositoryId || state.repositoryId }, cacheKey, generation, url => {
        if (selectedSlide() !== slide || slide.backgroundType !== 'image' || slide.backgroundRef !== reference) return;
        elements.canvas.style.backgroundImage = `url(${url})`;
        elements.canvas.style.backgroundSize = 'cover'; elements.canvas.style.backgroundPosition = 'center';
      });
    } catch (_) {}
  }

  function field(label, control, help = '') {
    const wrapper = create('label', 'presentation-field');
    wrapper.append(create('span', '', label), control);
    if (help) wrapper.append(create('small', '', help));
    return wrapper;
  }
  function input(value, path, options = {}) {
    const node = create('input'); node.value = value ?? ''; node.dataset.presentationField = path;
    Object.entries(options).forEach(([key, val]) => { if (key in node) node[key] = val; else node.setAttribute(key, val); });
    return node;
  }
  function textarea(value, path, options = {}) { const node = create('textarea'); node.value = value ?? ''; node.rows = options.rows || 4; if (options.maxLength) node.maxLength = options.maxLength; node.dataset.presentationField = path; return node; }
  function select(value, path, entries) {
    const node = create('select'); node.dataset.presentationField = path;
    entries.forEach(([entryValue, label]) => { const option = create('option', '', label); option.value = entryValue; node.append(option); });
    node.value = value; return node;
  }
  function button(label, action, danger = false) { const node = create('button', danger ? 'is-danger' : '', label); node.type = 'button'; node.dataset.presentationPropertyAction = action; return node; }

  function fontOptions() {
    return [
      ['inter', 'Inter'], ['roboto', 'Roboto'], ['open-sans', 'Open Sans'], ['montserrat', 'Montserrat'], ['poppins', 'Poppins'], ['lato', 'Lato'], ['nunito', 'Nunito'],
      ['arial', 'Arial'], ['verdana', 'Verdana'], ['lora', 'Lora'], ['merriweather', 'Merriweather'], ['playfair', 'Playfair Display'], ['georgia', 'Georgia'], ['times', 'Times New Roman'],
      ['jetbrains-mono', 'JetBrains Mono'], ['source-code-pro', 'Source Code Pro'], ['mono', 'Monospace']
    ];
  }

  function check(value, path) {
    const node = input('', path, { type: 'checkbox' }); node.checked = Boolean(value); return node;
  }

  function actionRow(entries) {
    const row = create('div', 'presentation-action-grid');
    entries.forEach(([label, action]) => row.append(button(label, action)));
    return row;
  }

  const MODERN_BACKGROUND_PRESETS = [
    // --- CIEMNE (Dark & Modern) ---
    { id: 'bio-emerald', name: 'Szmaragd Bio-Lab', category: 'dark', type: 'gradient', from: '#05231c', to: '#0d5e52', angle: 135, bg: '#05231c', textTone: 'light', textColor: '#f0fdf9', description: 'Głęboka zieleń laboratoryjna, idealna dla chemii.' },
    { id: 'nordic-slate', name: 'Nordic Slate', category: 'dark', type: 'gradient', from: '#090d16', to: '#1e293b', angle: 145, bg: '#090d16', textTone: 'light', textColor: '#f8fafc', description: 'Elegancki, minimalistyczny ciemny grafit klasy premium.' },
    { id: 'cyber-indigo', name: 'Cyber Indigo', category: 'dark', type: 'gradient', from: '#0b1120', to: '#2e1065', angle: 135, bg: '#0b1120', textTone: 'light', textColor: '#faf5ff', description: 'Nowoczesny technologiczny fiolet z głębokim indigo.' },
    { id: 'ocean-depths', name: 'Głębia Oceanu', category: 'dark', type: 'gradient', from: '#03192e', to: '#0c4a6e', angle: 150, bg: '#03192e', textTone: 'light', textColor: '#f0f9ff', description: 'Chłodny, profesjonalny błękit naukowo-medyczny.' },
    { id: 'midnight-plum', name: 'Midnight Plum', category: 'dark', type: 'gradient', from: '#160924', to: '#3b0764', angle: 140, bg: '#160924', textTone: 'light', textColor: '#fdf4ff', description: 'Luksusowa śliwka i głęboka purpura.' },
    { id: 'amber-glow', name: 'Amber Glow', category: 'dark', type: 'gradient', from: '#1c100e', to: '#451a14', angle: 135, bg: '#1c100e', textTone: 'light', textColor: '#fff7ed', description: 'Ciepły bursztyn z subtelną burgundową poświatą.' },
    { id: 'pure-carbon', name: 'Węgiel i Czerń', category: 'dark', type: 'gradient', from: '#05070a', to: '#141824', angle: 145, bg: '#05070a', textTone: 'light', textColor: '#f8fafc', description: 'Maksymalny kontrast, głęboka matowa czerń.' },

    // --- JASNE (Clean & Pastel) ---
    { id: 'mint-clean', name: 'Świeża Mięta', category: 'light', type: 'gradient', from: '#ecfdf5', to: '#d1fae5', angle: 135, bg: '#ecfdf5', textTone: 'dark', textColor: '#064e3b', description: 'Świeży, krystaliczny pastelowy odcień mięty.' },
    { id: 'ice-blue', name: 'Błękitna Mgiełka', category: 'light', type: 'gradient', from: '#f0f9ff', to: '#e0f2fe', angle: 140, bg: '#f0f9ff', textTone: 'dark', textColor: '#0c4a6e', description: 'Krystaliczny, czysty błękit laboratoryjny.' },
    { id: 'soft-lavender', name: 'Pastelowa Lawenda', category: 'light', type: 'gradient', from: '#faf5ff', to: '#f3e8ff', angle: 135, bg: '#faf5ff', textTone: 'dark', textColor: '#4c1d95', description: 'Nowoczesny, delikatny fiolet w stylu Gamma.' },
    { id: 'nordic-frost', name: 'Nordic Frost', category: 'light', type: 'gradient', from: '#ffffff', to: '#f1f5f9', angle: 145, bg: '#ffffff', textTone: 'dark', textColor: '#0f172a', description: 'Minimalistyczny, jasny off-white o świetnej czytelności.' },
    { id: 'warm-sand', name: 'Ciepły Piaskowy', category: 'light', type: 'gradient', from: '#fffbeb', to: '#fef3c7', angle: 135, bg: '#fffbeb', textTone: 'dark', textColor: '#78350f', description: 'Ciepły, naturalny papierowy pergamin.' },
    { id: 'rose-quartz', name: 'Różany Kwarc', category: 'light', type: 'gradient', from: '#fff1f2', to: '#ffe4e6', angle: 135, bg: '#fff1f2', textTone: 'dark', textColor: '#881337', description: 'Subtelny pudrowy róż o nowoczesnym wyrazie.' },
    { id: 'aurora-pearl', name: 'Perłowa Zorza', category: 'light', type: 'gradient', from: '#f0fdfa', to: '#fdf4ff', angle: 125, bg: '#f0fdfa', textTone: 'dark', textColor: '#134e4a', description: 'Wielotonowy delikatny gradient z pastelową poświatą.' },

    // --- JEDNOLITE (Modern Solids) ---
    { id: 'solid-slate', name: 'Czysty Grafit', category: 'solid', type: 'solid', bg: '#0f172a', textTone: 'light', textColor: '#f8fafc', description: 'Jednolity, głęboki grafit techniczny.' },
    { id: 'solid-emerald', name: 'Głęboki Szmaragd', category: 'solid', type: 'solid', bg: '#062b24', textTone: 'light', textColor: '#f0fdf9', description: 'Jednolita zieleń butelkowa / ciemny szmaragd.' },
    { id: 'solid-white', name: 'Kredowa Biel', category: 'solid', type: 'solid', bg: '#ffffff', textTone: 'dark', textColor: '#17233a', description: 'Klasyczna, czysta biel studyjna.' },
    { id: 'solid-eucalyptus', name: 'Jasny Eukaliptus', category: 'solid', type: 'solid', bg: '#eaf5f2', textTone: 'dark', textColor: '#0d5e53', description: 'Jasny, stonowany odcień medyczny.' },
    { id: 'solid-paper', name: 'Ciepły Alabaster', category: 'solid', type: 'solid', bg: '#f8fafc', textTone: 'dark', textColor: '#17233a', description: 'Nowoczesny szary off-white.' }
  ];

  function isDarkColor(hex) {
    if (!hex || typeof hex !== 'string') return false;
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return false;
    const r = parseInt(clean.substring(0, 2), 16) || 0;
    const g = parseInt(clean.substring(2, 4), 16) || 0;
    const b = parseInt(clean.substring(4, 6), 16) || 0;
    return ((r * 299 + g * 587 + b * 114) / 1000) < 128;
  }

  function applyBackgroundPreset(preset, allSlides = false) {
    mutate(() => {
      const slidesToUpdate = allSlides ? state.presentation.slides : [selectedSlide()].filter(Boolean);
      slidesToUpdate.forEach((slide) => {
        slide.backgroundType = preset.type;
        slide.background = preset.bg;
        slide.gradientFrom = preset.from || preset.bg;
        slide.gradientTo = preset.to || preset.bg;
        slide.gradientAngle = preset.angle || 135;
        slide.backgroundRef = '';

        const isDarkPreset = preset.textTone === 'light';
        (slide.elements || []).filter((el) => el.type === 'text' || el.type === 'heading').forEach((el) => {
          const currentColor = String(el.color || '').toLowerCase();
          const darkColors = new Set(['#17233a', '#111111', '#000000', '#0f172a', '#1e293b', '#0d5e53', '#064e3b', '#78350f', '#881337']);
          const lightColors = new Set(['#ffffff', '#f8fafc', '#f4f7fb', '#faf5ff', '#f0fdf9', '#e0e7ff', '#d1fae5']);
          if (isDarkPreset && (darkColors.has(currentColor) || !el.color)) {
            el.color = preset.textColor || '#f8fafc';
          } else if (!isDarkPreset && (lightColors.has(currentColor) || currentColor === '#ffffff')) {
            el.color = preset.textColor || '#17233a';
          }
        });
      });
    });
    saveLocal();
    renderCanvas();
    renderSlides();
    renderProperties();
    setStatus(allSlides ? `Zastosowano motyw „${preset.name}” do wszystkich slajdów.` : `Zastosowano motyw tła: ${preset.name}`);
  }

  function renderThemePresetPicker(slide) {
    const section = create('div', 'presentation-theme-presets-section');
    const header = create('div', 'presentation-theme-presets-header');
    header.append(
      create('span', 'presentation-theme-presets-title', 'Palety tła'),
      create('small', 'presentation-theme-presets-hint', 'Wybierz kolory slajdu.')
    );
    section.append(header);

    const activeCat = state.presetCategory || 'all';
    const tabs = create('div', 'presentation-preset-tabs');
    const tabDefs = [
      ['all', 'Wszystkie'],
      ['dark', '🌙 Ciemne'],
      ['light', '☀️ Jasne'],
      ['solid', '◼ Jednolite']
    ];
    tabDefs.forEach(([cat, label]) => {
      const btn = create('button', 'presentation-preset-tab' + (activeCat === cat ? ' is-active' : ''), label);
      btn.type = 'button';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        state.presetCategory = cat;
        renderProperties();
      });
      tabs.append(btn);
    });
    section.append(tabs);

    const filtered = MODERN_BACKGROUND_PRESETS.filter((p) => activeCat === 'all' || p.category === activeCat);
    const grid = create('div', 'presentation-theme-presets-grid');

    let currentActivePreset = null;
    filtered.forEach((preset) => {
      const isGradientMatch = preset.type === 'gradient' &&
        slide.backgroundType === 'gradient' &&
        slide.gradientFrom?.toLowerCase() === preset.from?.toLowerCase() &&
        slide.gradientTo?.toLowerCase() === preset.to?.toLowerCase();
      const isSolidMatch = preset.type === 'solid' &&
        (slide.backgroundType === 'solid' || !slide.backgroundType) &&
        slide.background?.toLowerCase() === preset.bg?.toLowerCase();
      const isActive = isGradientMatch || isSolidMatch;
      if (isActive) currentActivePreset = preset;

      const card = create('button', 'presentation-preset-card' + (isActive ? ' is-active' : ''));
      card.type = 'button';
      card.title = `${preset.name} — ${preset.description}`;

      const preview = create('div', 'presentation-preset-preview');
      preview.style.background = preset.type === 'gradient'
        ? `linear-gradient(${preset.angle}deg, ${preset.from}, ${preset.to})`
        : preset.bg;

      const mockHead = create('div', 'mock-line is-head');
      mockHead.style.background = preset.textColor;
      const mockBody = create('div', 'mock-line is-body');
      mockBody.style.background = preset.textColor;
      preview.append(mockHead, mockBody);

      const nameEl = create('span', 'presentation-preset-name', preset.name);
      const toneBadge = create('span', 'presentation-preset-tone', preset.textTone === 'light' ? 'Ciemne' : 'Jasne');
      card.append(preview, nameEl, toneBadge);

      card.addEventListener('click', (e) => {
        e.preventDefault();
        applyBackgroundPreset(preset, false);
      });

      grid.append(card);
    });
    section.append(grid);

    const actions = create('div', 'presentation-preset-actions');
    const applyAllBtn = create('button', '', '✨ Zastosuj motyw do wszystkich slajdów');
    applyAllBtn.type = 'button';
    applyAllBtn.title = 'Ustawia ten sam nowoczesny styl tła na wszystkich slajdach prezentacji';
    applyAllBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const presetToApply = currentActivePreset || filtered[0] || MODERN_BACKGROUND_PRESETS[0];
      applyBackgroundPreset(presetToApply, true);
    });

    const harmonizeBtn = create('button', '', '◑ Dopasuj kontrast napisów');
    harmonizeBtn.type = 'button';
    harmonizeBtn.title = 'Dostosowuje kolory napisów na tym slajdzie do jasności tła';
    harmonizeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      mutate(() => {
        const isDarkBg = slide.backgroundType === 'gradient'
          ? isDarkColor(slide.gradientFrom || '#ffffff')
          : isDarkColor(slide.background || '#ffffff');
        (slide.elements || []).filter((el) => el.type === 'text' || el.type === 'heading').forEach((el) => {
          el.color = isDarkBg ? '#f8fafc' : '#17233a';
        });
      });
      saveLocal();
      renderCanvas();
      renderSlides();
      renderProperties();
      setStatus('Dopasowano kontrast tekstów do tła slajdu.');
    });

    actions.append(applyAllBtn, harmonizeBtn);
    section.append(actions);

    return section;
  }

  const propertySections = new Map();
  function propertySection(title, key, ...children) {
    const section = create('details', 'presentation-property-section'); section.dataset.propertySection = key;
    section.open = propertySections.get(key) === true;
    section.append(create('summary', '', title), ...children);
    section.addEventListener('toggle', () => { if (section.isConnected) propertySections.set(key, section.open); });
    return section;
  }

  function renderProperties() {
    const slide = selectedSlide();
    const element = selectedElement();
    const form = create('div', 'presentation-properties-form');
    if (element) {
      const labels = { text: 'Pole tekstowe', heading: 'Nagłówek', image: 'Obraz', shape: 'Kształt / linia', formula: 'Wzór', icon: 'Ikona', table: 'Tabela', contact: 'Kontakt z prowadzącym', button: 'Przycisk', code: 'Blok kodu', embed: 'Bezpieczny embed', quiz: 'Interaktywny quiz' };
      elements.propertiesTitle.textContent = labels[element.type] || 'Element';
      if (element.type === 'text' || element.type === 'heading') form.append(
        field('Treść', textarea(element.content, 'content')),
        field('Krój pisma', select(element.fontFamily, 'fontFamily', fontOptions())),
        field('Rozmiar', input(element.fontSize, 'fontSize', { type: 'number', min: 8, max: 160 })),
        field('Kolor', input(element.color, 'color', { type: 'color' })),
        propertySection('Więcej ustawień tekstu', 'typography',
        field('Grubość', select(String(element.fontWeight || 400), 'fontWeight', [['100', '100 — cienka'], ['300', '300 — lekka'], ['400', '400 — normalna'], ['500', '500 — średnia'], ['600', '600 — półgruba'], ['700', '700 — gruba'], ['800', '800 — bardzo gruba'], ['900', '900 — czarna']])),
        field('Interlinia', input(element.lineHeight, 'lineHeight', { type: 'number', min: .8, max: 3, step: .05 })),
        field('Odstępy liter', input(element.letterSpacing, 'letterSpacing', { type: 'number', min: -5, max: 20, step: .1 })),
        field('Wyrównanie', select(element.align, 'align', [['left', 'Do lewej'], ['center', 'Środek'], ['right', 'Do prawej'], ['justify', 'Wyjustuj']])),
        field('Pogrubienie', check(element.bold, 'bold')),
        field('Kursywa', check(element.italic, 'italic')),
        field('Podkreślenie', check(element.underline, 'underline')),
        field('Przekreślenie', check(element.strikethrough, 'strikethrough')))
      );
      if (element.type === 'image') form.append(
        field('Plik', input(element.ref, 'ref', { readOnly: true })),
        field('ALT', input(element.alt, 'alt')),
        field('Dopasowanie', select(element.fit, 'fit', [['contain', 'Pokaż cały'], ['cover', 'Wypełnij / przytnij']])),
        field('Zachowaj proporcje', check(element.aspectLocked, 'aspectLocked')),
        field('Kadrowanie obrazu', check(element.cropMode, 'cropMode'), 'Przeciągnij wewnątrz obrazu, aby ustawić widoczny fragment.'),
        field('Punkt kadrowania X', input(element.focalX, 'focalX', { type: 'range', min: 0, max: 100 })),
        field('Punkt kadrowania Y', input(element.focalY, 'focalY', { type: 'range', min: 0, max: 100 })),
        field('Zaokrąglenie', input(element.borderRadius, 'borderRadius', { type: 'range', min: 0, max: 80 })),
        field('Przezroczystość', input(element.opacity, 'opacity', { type: 'range', min: 0, max: 1, step: .05 })),
        button('Zmień obraz', 'replace-image')
      );
      if (element.type === 'shape') form.append(
        field('Kształt', select(element.shape, 'shape', [['rectangle', 'Prostokąt'], ['rounded', 'Zaokrąglony'], ['circle', 'Koło'], ['line', 'Linia'], ['arrow', 'Strzałka']])),
        field('Wypełnienie', input(element.fill, 'fill', { type: 'color' })),
        field('Obramowanie / linia', input(element.border, 'border', { type: 'color' })),
        field('Grubość obramowania', input(element.borderWidth || 1, 'borderWidth', { type: 'number', min: 0, max: 24 }))
      );
      if (element.type === 'formula') form.append(
        field('Zapis', textarea(element.expression, 'expression')),
        field('Tryb', select(element.mode, 'mode', [['chemistry', 'Chemia'], ['math', 'Matematyka']])),
        field('Rozmiar', input(element.fontSize, 'fontSize', { type: 'number', min: 12, max: 140 }))
      );
      if (element.type === 'icon') form.append(
        field('Symbol / ikona', input(element.symbol, 'symbol', { maxLength: 12 })),
        field('Kolor ikony', input(element.color, 'color', { type: 'color' })),
        field('Tło', input(element.background, 'background', { type: 'color' })),
        field('Rozmiar', input(element.fontSize, 'fontSize', { type: 'number', min: 12, max: 180 }))
      );
      if (element.type === 'table') form.append(
        field('Nagłówki — rozdziel |', input(element.headers.join(' | '), 'tableHeaders')),
        field('Wiersze — jeden w linii', textarea(element.rows.map((row) => row.join(' | ')).join('\n'), 'tableRows')),
        field('Kolor nagłówka', input(element.headerColor, 'headerColor', { type: 'color' })),
        field('Kolor naprzemienny', input(element.accentColor, 'accentColor', { type: 'color' })),
        field('Rozmiar tekstu', input(element.fontSize, 'fontSize', { type: 'number', min: 8, max: 48 }))
      );
      if (element.type === 'button' || element.type === 'contact') form.append(
        field('Etykieta', input(element.label, 'label')),
        element.type === 'contact'
          ? create('small', '', 'Pytanie trafi do wspólnej skrzynki w Studio wraz z linkiem do slajdu.')
          : field('Adres HTTPS lub wewnętrzny', input(element.href, 'href', { placeholder: '/members/ albo https://…' })),
        field('Kolor tekstu', input(element.color, 'color', { type: 'color' })),
        field('Tło', input(element.background, 'background', { type: 'color' }))
      );
      if (element.type === 'contact') form.append(root.ChemContactLimits.editor(element, 'presentation'));
      if (element.type === 'code') form.append(
        field('Język', input(element.language, 'language', { maxLength: 24 })),
        field('Kod', textarea(element.code, 'code')),
        field('Kolor tekstu', input(element.color, 'color', { type: 'color' })),
        field('Tło', input(element.background, 'background', { type: 'color' })),
        field('Rozmiar', input(element.fontSize, 'fontSize', { type: 'number', min: 8, max: 48 }))
      );
      if (element.type === 'embed') form.append(
        field('Tytuł', input(element.title, 'title')),
        field('Dozwolony URL iframe', input(element.url, 'url', { placeholder: 'https://www.youtube-nocookie.com/embed/…' }), 'YouTube embed, Dokumenty Google albo podgląd pliku Google Drive.')
      );
      if (element.type === 'quiz') form.append(renderQuizProperties(element));
      const controls = propertySection('Pozycja, animacja i warstwy', 'geometry');
      controls.classList.add('presentation-element-advanced');
      controls.append(
        field('Animacja wejścia', select(element.animationType || 'none', 'animationType', [
          ['none', 'Brak animacji'],
          ['fade-in', 'Zanikanie (Fade in)'],
          ['slide-up', 'Wjazd od dołu (Slide up)'],
          ['zoom-in', 'Przybliżenie (Zoom in)']
        ])),
        ...(element.animationType && element.animationType !== 'none' ? [
          field('Kolejność odkrywania (krok)', input(element.animationOrder || 1, 'animationOrder', { type: 'number', min: 1, max: 99 }))
        ] : []),
        field('Pozycja X', input(element.x, 'x', { type: 'number', min: 0, max: 100 })),
        field('Pozycja Y', input(element.y, 'y', { type: 'number', min: 0, max: 100 })),
        field('Szerokość', input(element.width, 'width', { type: 'number', min: 2, max: 100 })),
        field('Wysokość', input(element.height, 'height', { type: 'number', min: 2, max: 100 })),
        field('Obrót', input(element.rotation, 'rotation', { type: 'number', min: -180, max: 180 })),
        actionRow([['←', 'align-left'], ['↔', 'align-center'], ['→', 'align-right'], ['↑', 'align-top'], ['↕', 'align-middle'], ['↓', 'align-bottom']]),
        button(element.locked ? 'Odblokuj element' : 'Zablokuj element', 'toggle-lock'),
        ...(state.selectedElementIds && state.selectedElementIds.size > 1 ? [button('Grupuj zaznaczone (Ctrl+G)', 'group-elements')] : []),
        ...((element.groupId || slide.elements.some((i) => state.selectedElementIds?.has(i.elementId) && i.groupId)) ? [button('Rozgrupuj (Ctrl+Shift+G)', 'ungroup-elements')] : []),
        button('Przenieś wyżej', 'layer-up'),
        button('Przenieś niżej', 'layer-down'),
        button('Na sam wierzch', 'layer-front'),
        button('Na sam spód', 'layer-back'),
        button('Duplikuj', 'duplicate-element'),
        button('Usuń element', 'delete-element', true)
      );
      const layersSection = create('div', 'presentation-layers-inspector');
      const layersHeading = create('strong', '', 'Warstwy slajdu');
      layersSection.append(layersHeading);
      const layersList = create('div', 'presentation-layers-list');
      slide.elements.slice().sort((a, b) => b.z - a.z).forEach((item) => {
        const itemRow = create('button', `presentation-layer-row${item.elementId === state.selectedElementId || state.selectedElementIds?.has(item.elementId) ? ' is-active' : ''}`);
        itemRow.type = 'button'; itemRow.setAttribute('aria-pressed', String(itemRow.classList.contains('is-active')));
        const name = String(item.content || item.alt || item.label || item.question || labels[item.type] || 'Element').replace(/\s+/g, ' ').slice(0, 65);
        const nameSpan = create('span', '', name);
        itemRow.title = `${labels[item.type] || 'Element'}${item.groupId ? ' · grupa' : ''}`;
        itemRow.append(nameSpan);
        itemRow.addEventListener('click', (e) => {
          e.stopPropagation();
          if (item.groupId) {
            const grouped = slide.elements.filter((g) => g.groupId === item.groupId);
            state.selectedElementIds = new Set(grouped.map((g) => g.elementId));
          } else {
            state.selectedElementIds = new Set([item.elementId]);
          }
          state.selectedElementId = item.elementId;
          renderProperties();
          syncCanvasSelection(); updateToolbar();
        });
        layersList.append(itemRow);
      });
      layersSection.append(layersList);
      controls.append(layersSection);
      controls.append(field('Identyfikator elementu', input(element.elementId, 'elementId', { readOnly: true })));
      form.append(controls);
    } else {
      elements.propertiesTitle.textContent = 'Slajd i prezentacja';
      const settings = propertySection('Ustawienia prezentacji', 'presentation',
        field('Identyfikator prezentacji', input(state.presentation.presentationId, 'presentation.presentationId'), 'Krótka, unikalna nazwa używana w linku do prezentacji.'),
        field('Opis', textarea(state.presentation.metadata.description, 'presentation.metadata.description')),
        field('Tagi', input(state.presentation.metadata.tags.join(', '), 'presentation.metadata.tags')),
        field('Proporcje', select(state.presentation.settings.aspectRatio, 'presentation.settings.aspectRatio', [['16:9', '16:9 — panoramiczne'], ['4:3', '4:3 — klasyczne']])),
        field('Motyw', select(state.presentation.settings.theme, 'presentation.settings.theme', [['light', 'Jasny'], ['dark', 'Ciemny'], ['chemistry', 'Chemiczny'], ['minimal', 'Minimalny']])),
        field('Czcionka nagłówków', select(state.presentation.settings.headingFont, 'presentation.settings.headingFont', fontOptions())),
        field('Czcionka treści', select(state.presentation.settings.bodyFont, 'presentation.settings.bodyFont', fontOptions())),
        field('Pokaż numer slajdu', check(state.presentation.settings.showSlideNumbers, 'presentation.settings.showSlideNumbers')),
        field('Zezwól na pełny ekran', check(state.presentation.settings.allowFullscreen, 'presentation.settings.allowFullscreen')),
        field('Liczenie postępu', select(state.presentation.progress.mode, 'presentation.progress.mode', [['highest', 'Najwyższy slajd'], ['visited', 'Odwiedzone slajdy'], ['all_required', 'Wszystkie wymagane']]))
      );
      form.append(
        field('Nazwa slajdu', input(slide.title, 'title')),
        field('Rodzaj tła', select(slide.backgroundType, 'backgroundType', [['solid', 'Jednolity kolor'], ['gradient', 'Gradient'], ['image', 'Obraz'], ['theme', 'Z motywu']])),
        field('Kolor tła', input(slide.background, 'background', { type: 'color' })),
        ...(slide.backgroundType === 'gradient' ? [
          field('Gradient — początek', input(slide.gradientFrom, 'gradientFrom', { type: 'color' })),
          field('Gradient — koniec', input(slide.gradientTo, 'gradientTo', { type: 'color' })),
          field('Kąt gradientu', input(slide.gradientAngle, 'gradientAngle', { type: 'range', min: 0, max: 360 }))
        ] : []),
        button('Ustaw obraz tła', 'background-image'),
        ...(slide.backgroundRef ? [button('Usuń obraz tła', 'clear-background')] : []),
        propertySection('Gotowe tła', 'background-presets', renderThemePresetPicker(slide)),
        propertySection('Opcje slajdu', 'slide', field('Wymagany w postępie', (() => { const check = input('', 'required', { type: 'checkbox' }); check.checked = slide.required; return check; })()),
          button('Zastosuj tło do wszystkich slajdów', 'background-all'), field('Identyfikator slajdu', input(slide.slideId, 'slideId', { readOnly: true }))),
        settings
      );
    }
    elements.properties.replaceChildren(form);
  }

  function updateField(target) {
    const path = target.dataset.presentationField;
    if (!path) return;
    const raw = target.type === 'checkbox' ? target.checked : target.value;
    const element = selectedElement();
    const slide = selectedSlide();
    if (path.startsWith('presentation.')) {
      const clean = path.slice(13);
      if (clean === 'presentationId') state.presentation.presentationId = String(raw).trim().toLowerCase();
      else if (clean === 'metadata.description') state.presentation.metadata.description = raw;
      else if (clean === 'metadata.tags') state.presentation.metadata.tags = String(raw).split(',').map((tag) => tag.trim()).filter(Boolean);
      else if (clean === 'settings.aspectRatio') state.presentation.settings.aspectRatio = raw;
      else if (clean === 'settings.theme') applyTheme(raw);
      else if (clean === 'settings.headingFont') state.presentation.settings.headingFont = raw;
      else if (clean === 'settings.bodyFont') state.presentation.settings.bodyFont = raw;
      else if (clean === 'settings.showSlideNumbers') state.presentation.settings.showSlideNumbers = Boolean(raw);
      else if (clean === 'settings.allowFullscreen') state.presentation.settings.allowFullscreen = Boolean(raw);
      else if (clean === 'progress.mode') state.presentation.progress.mode = raw;
    } else if (element) {
      const numeric = new Set(['contactDaily', 'contactWeekly', 'contactMonthly', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'focalX', 'focalY', 'borderRadius', 'opacity', 'borderWidth', 'x', 'y', 'width', 'height', 'rotation', 'animationOrder']);
      if (path === 'quizType') { setQuizType(element, raw); renderProperties(); }
      else if (path === 'points') element.points=Math.min(10000,Math.max(1,Math.round(Number(raw)||1)));
      else if (path.startsWith('quizKey')) { const option = element.options[Number(path.slice(7))]; if (option) option.correct = Boolean(raw); }
      else if (path === 'tableHeaders') element.headers = String(raw).split('|').map((item) => item.trim()).filter(Boolean).slice(0, 8);
      else if (path === 'tableRows') element.rows = String(raw).split('\n').filter((line) => line.trim()).map((line) => line.split('|').map((item) => item.trim()).slice(0, 8)).slice(0, 20);
      else if (path.startsWith('quizOpt')) {
        const optIdx = parseInt(path.replace('quizOpt', ''), 10);
        if (element.options && element.options[optIdx]) {
          element.options[optIdx].text = String(raw);
        }
      } else if (path === 'quizCorrectIndex') {
        const correctIdx = parseInt(raw, 10);
        if (element.options) {
          element.options.forEach((opt, i) => { opt.correct = (i === correctIdx); });
        }
      } else element[path] = numeric.has(path) ? Number(raw) : raw;
      if (path === 'cropMode' && raw) element.fit = 'cover';
      if (path === 'animationType') {
        if (raw !== 'none' && !element.animationOrder) element.animationOrder = 1;
        renderProperties();
      }
    } else if (slide && path !== 'slideId') {
      slide[path] = path === 'gradientAngle' ? Number(raw) : raw;
      if (path === 'backgroundType' && raw !== 'image') slide.backgroundRef = raw === 'theme' ? '' : slide.backgroundRef;
    }
    saveLocal();
    renderCanvas();
    scheduleSlideThumbnails();
    setStatus('Niezapisane zmiany');
  }

  function applyTheme(theme) {
    state.presentation.settings.theme = theme;
    const preset = {
      light: ['#ffffff', '#17233a', 'inter', 'inter'], dark: ['#101927', '#f4f7fb', 'montserrat', 'inter'],
      chemistry: ['#eaf7f3', '#0d5e53', 'poppins', 'nunito'], minimal: ['#ffffff', '#111111', 'playfair', 'lato']
    }[theme] || ['#ffffff', '#17233a', 'inter', 'inter'];
    state.presentation.settings.headingFont = preset[2]; state.presentation.settings.bodyFont = preset[3];
    state.presentation.slides.forEach((slide) => {
      slide.backgroundType = 'theme'; slide.background = preset[0]; slide.backgroundRef = '';
      slide.elements.filter((item) => item.type === 'text' || item.type === 'heading').forEach((item) => {
        item.color = preset[1]; item.fontFamily = item.type === 'heading' ? preset[2] : preset[3];
      });
    });
  }

  function addElement(type) {
    const slide = selectedSlide();
    if (!slide) return;
    if (type === 'image') { openImageManager('element'); return; }
    mutate(() => {
      if (type === 'line') {
        const lineEl = modelApi.createElement('shape', {
          shape: 'line', x: 20, y: 50, width: 60, height: 2,
          border: '#0d7a6a', borderWidth: 2, fill: 'transparent'
        });
        lineEl.z = Math.max(0, ...slide.elements.map((item) => item.z)) + 1;
        slide.elements.push(lineEl); state.selectedElementId = lineEl.elementId;
        return;
      }
      if (type === 'arrow') {
        const arrowEl = modelApi.createElement('shape', {
          shape: 'arrow', x: 20, y: 50, width: 60, height: 4,
          border: '#0d7a6a', borderWidth: 2, fill: 'transparent'
        });
        arrowEl.z = Math.max(0, ...slide.elements.map((item) => item.z)) + 1;
        slide.elements.push(arrowEl); state.selectedElementId = arrowEl.elementId;
        return;
      }
      if (type === 'circle') {
        const circleEl = modelApi.createElement('shape', {
          shape: 'circle', x: 35, y: 25, width: 30, height: 45,
          fill: '#dff4ef', border: '#0d7a6a', borderWidth: 1
        });
        circleEl.z = Math.max(0, ...slide.elements.map((item) => item.z)) + 1;
        slide.elements.push(circleEl); state.selectedElementId = circleEl.elementId;
        return;
      }
      const seeds = {
        text: { x: 15, y: 18, width: 70, height: 20, content: 'Nowe pole tekstowe', fontSize: 30 },
        heading: { x: 10, y: 10, width: 80, height: 18, content: 'Nowy nagłówek', fontSize: 44 },
        shape: { x: 25, y: 25, width: 50, height: 35 }, formula: { x: 20, y: 32, width: 60, height: 22, expression: 'H2O' },
        icon: { x: 40, y: 30, width: 20, height: 30 }, table: { x: 10, y: 20, width: 80, height: 60 },
        contact: { x: 28, y: 76, width: 44, height: 13 },
        button: { x: 35, y: 40, width: 30, height: 13 }, code: { x: 12, y: 18, width: 76, height: 64, code: 'H2O + CO2' },
        embed: { x: 10, y: 12, width: 80, height: 72 },
        quiz: { x: 12, y: 15, width: 76, height: 62, question: 'Wybierz poprawną odpowiedź:', blockNextUntilCorrect: false }
      };
      const element = modelApi.createElement(type, seeds[type] || {});
      element.z = Math.max(0, ...slide.elements.map((item) => item.z)) + 1;
      slide.elements.push(element); state.selectedElementId = element.elementId;
    });
  }

  async function openImageManager(target) {
    const presentation = state.presentation, slide = selectedSlide(), element = selectedElement();
    const owner = await ensurePresentationMedia();
    if (!owner || !presentation.slides.includes(slide)) return;
    void root.ChemMediaManager?.open({
      ...owner, lockLocal: true, title: 'Obrazy tej prezentacji',
      onSelect(asset) {
        if (!owner.current() || !presentation.slides.includes(slide)) return;
        mutate(() => {
          if (target === 'background') { slide.backgroundRef = asset.reference; slide.backgroundRepositoryId = asset.repositoryId; slide.backgroundType = 'image'; }
          else if (target === 'replace') {
            if (element?.type === 'image' && slide.elements.includes(element)) { element.ref = asset.reference; element.repositoryId = asset.repositoryId; }
          } else {
            const image = imageElement(asset);
            image.z = Math.max(0, ...slide.elements.map((item) => item.z)) + 1;
            slide.elements.push(image); state.selectedElementId = image.elementId;
          }
        }, 'Obraz dodano. Zapisz szkic, aby zachować zmianę.');
      }
    });
  }

  function imageElement(asset) {
    const aspect = asset.width && asset.height ? asset.width / asset.height : 16 / 9;
    const stageAspect = state.presentation.settings.aspectRatio === '4:3' ? 4 / 3 : 16 / 9;
    const height = Math.min(70, 70 * stageAspect / aspect), width = Math.min(70, height * aspect / stageAspect);
    return modelApi.createElement('image', { x: (100 - width) / 2, y: (100 - height) / 2, width, height,
      ref: asset.reference, repositoryId: asset.repositoryId,
      alt: (asset.displayName || asset.filename || 'Obraz').replace(/\.[^.]+$/, '') });
  }

  async function insertImageFiles(files, dropPosition = null) {
    if (!files.length || state.pastingImage) return;
    const accepted = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
    if (files.some(file => !accepted.has(file.type) || !file.size || file.size > 4 * 1024 * 1024)) {
      setStatus('Wybierz obraz PNG, JPG, WebP, GIF lub SVG o rozmiarze do 4 MB.', true); return;
    }
    const slot = !dropPosition && selectedElement()?.type === 'image' && !selectedElement().ref ? selectedElement() : null;
    state.pastingImage = true;
    const presentation = state.presentation, slide = selectedSlide();
    const clearPreview = () => {
      if (state.pendingImage?.url) root.URL.revokeObjectURL(state.pendingImage.url);
      state.pendingImage = null;
    };
    const showPreview = file => {
      clearPreview();
      state.pendingImage = { presentation, slide, repositoryId: state.repositoryId, url: root.URL.createObjectURL(file) };
      renderCanvas();
    };
    showPreview(files[0]);
    try {
      const owner = await ensurePresentationMedia();
      if (!owner) return;
      const createThumbnails = files.some(file => file.type !== 'image/svg+xml') ? await root.ChemMediaManager.chooseThumbnails?.(owner) : false;
      if (createThumbnails === null) { setStatus('Dodawanie obrazów anulowano.'); return; }
      for (const [index, file] of files.slice(0, 12).entries()) {
        if (!owner.current() || !presentation.slides.includes(slide)) break;
        if (index) showPreview(file);
        setStatus(`Dodawanie obrazu ${index + 1}/${Math.min(files.length, 12)} do tej prezentacji…`);
        const asset = await root.ChemMediaManager.uploadImage(file, { ...owner, createThumbnails });
        if (!owner.current() || !presentation.slides.includes(slide)) break;
        // Keep an immediate local preview, without saving blob/data URLs in the document.
        const key = `${asset.repositoryId || owner.repositoryId}:${owner.materialId}:${asset.reference}`;
        imageBlobCache.set(key, { url: root.URL.createObjectURL(file), complete: true });
        clearPreview();
        mutate(() => {
          if (!index && slot && !slot.ref && slide.elements.includes(slot)) {
            slot.ref = asset.reference;
            slot.repositoryId = asset.repositoryId || owner.repositoryId;
            return;
          }
          const image = imageElement(asset);
          if (dropPosition) {
            image.x = Math.max(0, Math.min(100 - image.width, dropPosition.x - image.width / 2 + index * 2));
            image.y = Math.max(0, Math.min(100 - image.height, dropPosition.y - image.height / 2 + index * 2));
          }
          image.z = Math.max(0, ...slide.elements.map(item => item.z)) + 1;
          slide.elements.push(image);
          if (selectedSlide() === slide) state.selectedElementId = image.elementId;
        }, 'Obraz dodano do slajdu i biblioteki tej prezentacji. Zapisz szkic, aby zachować układ.');
      }
    } catch (error) { if (state.presentation === presentation) setStatus(error?.message || 'Nie udało się dodać obrazu. Spróbuj ponownie.', error?.code !== 'MEDIA_UPLOAD_CANCELLED'); }
    finally { clearPreview(); state.pastingImage = false; if (state.presentation === presentation) renderCanvas(); }
  }

  const SUB_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋' };
  const REV_SUB_MAP = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-' };
  const SUP_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻' };
  const REV_SUP_MAP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };

  function transformSubscript(text) {
    if (!text) return '';
    const chars = [...text];
    const allSub = chars.some((c) => REV_SUB_MAP[c]) && chars.every((c) => REV_SUB_MAP[c] || !SUB_MAP[c]);
    return chars.map((c) => allSub ? (REV_SUB_MAP[c] || c) : (SUB_MAP[c] || c)).join('');
  }

  function transformSuperscript(text) {
    if (!text) return '';
    const chars = [...text];
    const allSup = chars.some((c) => REV_SUP_MAP[c]) && chars.every((c) => REV_SUP_MAP[c] || !SUP_MAP[c]);
    return chars.map((c) => allSup ? (REV_SUP_MAP[c] || c) : (SUP_MAP[c] || c)).join('');
  }

  function transformAutoChem(text) {
    if (!text) return '';
    let res = text.replace(/([A-Z][a-z]?|\))([0-9]+)/g, (match, sym, num) => sym + [...num].map((d) => SUB_MAP[d] || d).join(''));
    res = res.replace(/([A-Za-z0-9₀-₉\)]\s*)([0-9]*[+-])/g, (match, pfx, chg) => pfx + [...chg].map((c) => SUP_MAP[c] || c).join(''));
    return res;
  }

  function applyChemicalTextAction(action) {
    const active = root.document.activeElement;
    const isInput = active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT');
    const element = selectedElement();

    if (isInput) {
      const start = active.selectionStart ?? 0;
      const end = active.selectionEnd ?? 0;
      const val = active.value;
      let nextVal = val;
      let nextStart = start;
      let nextEnd = end;

      if (start !== end) {
        const slice = val.slice(start, end);
        const transformed = action === 'subscript' ? transformSubscript(slice) : action === 'superscript' ? transformSuperscript(slice) : transformAutoChem(slice);
        nextVal = val.slice(0, start) + transformed + val.slice(end);
        nextEnd = start + transformed.length;
      } else if (action === 'chemical-formula-auto') {
        nextVal = transformAutoChem(val);
      } else if (start > 0) {
        const char = val[start - 1];
        const transformed = action === 'subscript' ? transformSubscript(char) : transformSuperscript(char);
        nextVal = val.slice(0, start - 1) + transformed + val.slice(start);
      }
      active.value = nextVal;
      active.setSelectionRange(nextStart, nextEnd);
      active.dispatchEvent(new Event('input', { bubbles: true }));
      active.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    if (!element || (element.type !== 'text' && element.type !== 'heading')) return;
    mutate(() => {
      const raw = element.content || '';
      if (action === 'subscript') element.content = transformSubscript(raw);
      else if (action === 'superscript') element.content = transformSuperscript(raw);
      else if (action === 'chemical-formula-auto') element.content = transformAutoChem(raw);
    });
  }

  function propertyAction(action) {
    const slide = selectedSlide(); const element = selectedElement();
    if (action === 'replace-image') return openImageManager('replace');
    if (action === 'background-image') return openImageManager('background');
    if (action === 'subscript' || action === 'superscript' || action === 'chemical-formula-auto') {
      applyChemicalTextAction(action);
      return;
    }
    mutate(() => {
      if (action === 'quiz-add' && element?.type === 'quiz' && element.options.length < 6) {
        let index = 1; while (element.options.some(option => option.id === `opt-${index}`)) index++;
        element.options.push({ id: `opt-${index}`, text: `Odpowiedź ${String.fromCharCode(65 + element.options.length)}`, correct: false });
      }
      else if (action.startsWith('quiz-remove-') && element?.type === 'quiz' && element.options.length > 2) {
        const index = Number(action.slice('quiz-remove-'.length));
        if (Number.isInteger(index) && index >= 0 && index < element.options.length) {
          const [removed] = element.options.splice(index, 1);
          if (removed.correct && !element.options.some(option => option.correct)) element.options[0].correct = true;
        }
      }
      else if (action === 'clear-background') { slide.backgroundRef = ''; slide.backgroundType = 'solid'; }
      else if (action === 'background-all') {
        state.presentation.slides.forEach((entry) => {
          entry.backgroundType = slide.backgroundType; entry.background = slide.background; entry.gradientFrom = slide.gradientFrom;
          entry.gradientTo = slide.gradientTo; entry.gradientAngle = slide.gradientAngle; entry.backgroundRef = slide.backgroundRef; entry.backgroundRepositoryId = slide.backgroundRepositoryId;
        });
      }
      else if (action === 'toggle-lock' && element) element.locked = !element.locked;
      else if (action === 'toggle-bold' && element) {
        element.bold = !element.bold;
        element.fontWeight = element.bold ? 700 : 400;
      }
      else if (action === 'toggle-italic' && element) element.italic = !element.italic;
      else if (action === 'toggle-underline' && element) element.underline = !element.underline;
      else if (action === 'toggle-strikethrough' && element) element.strikethrough = !element.strikethrough;
      else if (action === 'font-size-plus' && element) element.fontSize = Math.min(160, (element.fontSize || 24) + 2);
      else if (action === 'font-size-minus' && element) element.fontSize = Math.max(8, (element.fontSize || 24) - 2);
      else if (action === 'text-align-left' && element) element.align = 'left';
      else if (action === 'text-align-center' && element) element.align = 'center';
      else if (action === 'text-align-right' && element) element.align = 'right';
      else if (action === 'text-align-justify' && element) element.align = 'justify';
      else if (action === 'group-elements') {
        if (state.selectedElementIds && state.selectedElementIds.size > 1) {
          const gid = 'grp-' + Math.random().toString(36).slice(2, 9);
          slide.elements.forEach((item) => {
            if (state.selectedElementIds.has(item.elementId)) item.groupId = gid;
          });
          setStatus('Zgrupowano elementy (Ctrl+G).');
        }
      }
      else if (action === 'ungroup-elements') {
        const targets = slide.elements.filter((item) => item.elementId === state.selectedElementId || state.selectedElementIds?.has(item.elementId));
        const groupIds = new Set(targets.map((item) => item.groupId).filter(Boolean));
        if (groupIds.size) {
          slide.elements.forEach((item) => {
            if (groupIds.has(item.groupId)) item.groupId = '';
          });
          setStatus('Rozgrupowano elementy (Ctrl+Shift+G).');
        }
      }
      else if (action === 'layer-up') {
        const targets = (state.selectedElementIds?.size > 1)
          ? slide.elements.filter((item) => state.selectedElementIds.has(item.elementId))
          : (element ? [element] : []);
        targets.forEach((item) => { item.z = Math.min(999, item.z + 1); });
      }
      else if (action === 'layer-down') {
        const targets = (state.selectedElementIds?.size > 1)
          ? slide.elements.filter((item) => state.selectedElementIds.has(item.elementId))
          : (element ? [element] : []);
        targets.forEach((item) => { item.z = Math.max(0, item.z - 1); });
      }
      else if (action === 'layer-front') {
        const targets = (state.selectedElementIds?.size > 1)
          ? slide.elements.filter((item) => state.selectedElementIds.has(item.elementId))
          : (element ? [element] : []);
        const maxZ = Math.max(0, ...slide.elements.map((item) => item.z));
        targets.sort((a, b) => a.z - b.z).forEach((item, idx) => {
          item.z = maxZ + 1 + idx;
        });
      }
      else if (action === 'layer-back') {
        const targets = (state.selectedElementIds?.size > 1)
          ? slide.elements.filter((item) => state.selectedElementIds.has(item.elementId))
          : (element ? [element] : []);
        const nonTargets = slide.elements.filter((item) => !targets.includes(item));
        nonTargets.forEach((item) => { item.z = Math.min(999, item.z + targets.length); });
        targets.sort((a, b) => a.z - b.z).forEach((item, idx) => {
          item.z = idx;
        });
      }
      else if (action === 'align-left' && element) element.x = 0;
      else if (action === 'align-center' && element) element.x = (100 - element.width) / 2;
      else if (action === 'align-right' && element) element.x = 100 - element.width;
      else if (action === 'align-top' && element) element.y = 0;
      else if (action === 'align-middle' && element) element.y = (100 - element.height) / 2;
      else if (action === 'align-bottom' && element) element.y = 100 - element.height;
      else if (action === 'align-slide-center' && element) element.x = (100 - element.width) / 2;
      else if (action === 'align-slide-middle' && element) element.y = (100 - element.height) / 2;
      else if (action === 'delete-element' && (element || state.selectedElementIds?.size)) {
        const toDelete = state.selectedElementIds?.size ? state.selectedElementIds : new Set(element ? [element.elementId] : []);
        slide.elements = slide.elements.filter((item) => !toDelete.has(item.elementId));
        state.selectedElementId = '';
        state.selectedElementIds?.clear();
      }
      else if (action === 'duplicate-element' && (element || state.selectedElementIds?.size)) {
        const toDuplicate = (state.selectedElementIds?.size > 1)
          ? slide.elements.filter((item) => state.selectedElementIds.has(item.elementId))
          : (element ? [element] : []);
        const nextIds = new Set();
        const groupMap = new Map();
        toDuplicate.forEach((item) => {
          const seed = clone(item); delete seed.elementId;
          if (seed.groupId) {
            if (!groupMap.has(seed.groupId)) groupMap.set(seed.groupId, 'grp-' + Math.random().toString(36).slice(2, 9));
            seed.groupId = groupMap.get(seed.groupId);
          }
          const copy = modelApi.createElement(seed); copy.x = Math.min(96, copy.x + 3); copy.y = Math.min(96, copy.y + 3); copy.z += 1;
          slide.elements.push(copy); nextIds.add(copy.elementId);
        });
        state.selectedElementIds = nextIds;
        state.selectedElementId = Array.from(nextIds)[0] || '';
      }
    });
  }

  function newPresentation() {
    if (!root.confirm('Utworzyć nową prezentację? Bieżący szkic na tym urządzeniu zostanie zastąpiony. Zapisz go najpierw, jeśli chcesz zachować zmiany.')) return;
    state.openRequest = (state.openRequest || 0) + 1; cleanupUrls();
    clearSlideSearch();
    state.presentation = modelApi.createPresentation({ presentationId: newPresentationId() }); state.selectedSlideId = state.presentation.slides[0].slideId; state.selectedElementId = '';
    state.remoteId = ''; state.remoteSha = ''; state.undo = []; state.redo = []; saveLocal(); render(); setStatus('Nowa prezentacja jest gotowa.');
  }

  function newPresentationId() { return `prezentacja-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

  async function save(publish) {
    if (state.savePromise) { await state.savePromise; return false; }
    if (publish && state.pastingImage) { setStatus('Poczekaj na zakończenie dodawania obrazów.'); return false; }
    const owner = state.presentation, id = owner.presentationId, repositoryId = state.repositoryId;
    const current = () => state.presentation === owner && owner.presentationId === id && state.repositoryId === repositoryId;
    const draft = clone(owner);
    if (publish) draft.metadata.status = 'published';
    else if (!state.remoteSha) draft.metadata.status = 'draft';
    if (publish && draft.slides.some(slide => slide.backgroundType === 'image' && !slide.backgroundRef)) {
      setStatus('Wybierz brakujący obraz tła lub zmień rodzaj tła przed publikacją.', true);
      return false;
    }
    const validation = modelApi.validate(draft);
    if (!validation.valid) { setStatus(validation.errors[0].message, true); return false; }
    setStatus(publish ? 'Publikowanie prezentacji…' : 'Zapisywanie szkicu…');
    const pending = library.save('presentation', {
      filename: id, content: modelApi.serialize(draft),
      expectedSha: state.remoteId === id ? state.remoteSha : '', repositoryId
    });
    state.savePromise = pending;
    try {
      const result = await pending;
      if (!current()) return false;
      state.remoteId = id; state.remoteSha = result.sha; owner.metadata.status = draft.metadata.status; saveLocal();
      setStatus(publish ? 'Prezentacja opublikowana. Uczniowie mogą ją otworzyć.' : 'Szkic prezentacji zapisano.');
      await loadLibrary(true);
      root.document.dispatchEvent(new CustomEvent('chemdisk-content-changed', {
        detail: { kind: 'presentation', repositoryId }
      }));
      return true;
    } catch (error) { if (current()) setStatus(error?.message || 'Nie udało się zapisać prezentacji.', true); return false; }
    finally { if (state.savePromise === pending) state.savePromise = null; }
  }

  async function ensurePresentationMedia() {
    const owner = state.presentation, id = owner.presentationId, repositoryId = state.repositoryId;
    const current = () => state.presentation === owner && owner.presentationId === id && state.repositoryId === repositoryId;
    if (state.savePromise) { try { await state.savePromise; } catch { return null; } }
    if (!current()) return null;
    if (!state.remoteSha || state.remoteId !== id) {
      setStatus('Tworzenie szkicu i biblioteki obrazów tej prezentacji…');
      if (!await save(false) || !current()) return null;
    }
    return { scope: 'local', materialKind: 'presentation', materialId: id, repositoryId, current };
  }

  async function openAsset(asset) {
    const request = state.openRequest = (state.openRequest || 0) + 1;
    setStatus(`Wczytywanie ${asset.title || asset.filename}…`);
    const result = await library.readPresentation(asset.filename, { repositoryId: asset.repositoryId });
    if (request !== state.openRequest) return;
    cleanupUrls();
    state.presentation = modelApi.parse(result.content, asset.filename);
    clearSlideSearch();
    state.repositoryId = asset.repositoryId || result.repositoryId || state.repositoryId;
    state.remoteId = asset.filename; state.remoteSha = result.sha || asset.sha;
    state.selectedSlideId = state.presentation.slides[0].slideId; state.selectedElementId = ''; state.undo = []; state.redo = [];
    const savedLibrary = elements.library.closest('details');
    if (savedLibrary) savedLibrary.open = false;
    saveLocal(); render(); setStatus('Prezentację otwarto do edycji.');
  }

  function preview(print = false) {
    const validation = modelApi.validate(state.presentation);
    if (!validation.valid) { setStatus(validation.errors[0].message, true); return; }
    try {
      const token = root.ChemPresentationPreview.write(root.localStorage, {
        userId: root.ChemAuth.getUser()?.id, repositoryId: state.repositoryId,
        definition: validation.presentation
      });
      const url = new URL(library.presentationUrl(state.presentation.presentationId, state.repositoryId), root.location.origin);
      url.searchParams.set('preview', '1');
      url.searchParams.set('draft', token);
      if (print) url.searchParams.set('print', '1');
      root.open(url.toString(), '_blank', 'noopener');
      setStatus('Otwarto podgląd bieżących zmian. Zapisz szkic lub opublikuj, aby zachować je w bibliotece.');
    } catch (_) { setStatus('Nie udało się otworzyć lokalnego podglądu. Sprawdź dostępną pamięć przeglądarki.', true); }
  }

  function undo() {
    if (!state.undo.length) return;
    state.redo.push(snapshot()); restore(state.undo.pop()); saveLocal(); render(); setStatus('Cofnięto zmianę.');
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(snapshot()); restore(state.redo.pop()); saveLocal(); render(); setStatus('Ponowiono zmianę.');
  }

  let canvasGesture = false;
  function pointerDown(event) {
    if (canvasGesture) return;
    let node = event.target.closest('[data-element-id]');
    const handle = event.target.dataset.resizeHandle || '';
    const active = root.document.activeElement;
    if (active && active !== event.target && active.matches('input,textarea,select,[contenteditable="true"]') && !active.contains(event.target) && !node?.contains(active)) {
      const id = node?.dataset.elementId;
      active.blur();
      if (id) node = canvasElement(id);
    }

    if (!node || !elements.canvas.contains(node)) {
      if (event.button !== 0 || (event.target !== elements.canvas && !elements.canvas.contains(event.target))) return;
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
        state.selectedElementId = '';
        state.selectedElementIds?.clear();
        renderProperties();
        syncCanvasSelection();
      }
      const rect = elements.canvas.getBoundingClientRect();
      canvasGesture = true;
      const startX = (event.clientX - rect.left) / rect.width * 100;
      const startY = (event.clientY - rect.top) / rect.height * 100;
      const marquee = create('div', 'presentation-marquee-box');
      Object.assign(marquee.style, { left: `${startX}%`, top: `${startY}%`, width: '0%', height: '0%' });
      elements.canvas.append(marquee);

      const moveMarquee = (moveEvent) => {
        const curX = Math.max(0, Math.min(100, (moveEvent.clientX - rect.left) / rect.width * 100));
        const curY = Math.max(0, Math.min(100, (moveEvent.clientY - rect.top) / rect.height * 100));
        const minX = Math.min(startX, curX);
        const maxX = Math.max(startX, curX);
        const minY = Math.min(startY, curY);
        const maxY = Math.max(startY, curY);
        Object.assign(marquee.style, {
          left: `${minX}%`, top: `${minY}%`,
          width: `${maxX - minX}%`, height: `${maxY - minY}%`
        });
        const slide = selectedSlide();
        if (!slide) return;
        const selectedInBox = new Set();
        slide.elements.forEach((item) => {
          const overlaps = !(item.x > maxX || item.x + item.width < minX || item.y > maxY || item.y + item.height < minY);
          if (overlaps) selectedInBox.add(item.elementId);
        });
        state.selectedElementIds = selectedInBox;
        state.selectedElementId = Array.from(selectedInBox)[0] || '';
        elements.canvas.querySelectorAll('[data-element-id]').forEach((elNode) => {
          elNode.classList.toggle('is-selected', selectedInBox.has(elNode.dataset.elementId));
        });
      };

      const upMarquee = () => {
        root.removeEventListener('pointermove', moveMarquee);
        root.removeEventListener('pointerup', upMarquee);
        root.removeEventListener('pointercancel', upMarquee);
        root.removeEventListener('blur', upMarquee);
        canvasGesture = false;
        marquee.remove();
        renderProperties();
        syncCanvasSelection();
      };
      root.addEventListener('pointermove', moveMarquee);
      root.addEventListener('pointerup', upMarquee, { once: true });
      root.addEventListener('pointercancel', upMarquee, { once: true });
      root.addEventListener('blur', upMarquee, { once: true });
      event.preventDefault();
      return;
    }

    const element = selectedSlide().elements.find((item) => item.elementId === node.dataset.elementId);
    if (!element) return;

    if (state.isInlineEditing && state.inlineEditingElementId === element.elementId) return;

    const isMultiKey = Boolean(event.shiftKey || event.ctrlKey || event.metaKey);
    const groupMembers = element.groupId
      ? selectedSlide().elements.filter((item) => item.groupId === element.groupId)
      : [element];

    if (isMultiKey) {
      const allSelected = groupMembers.every((item) => state.selectedElementIds?.has(item.elementId));
      state.selectedElementIds = state.selectedElementIds || new Set();
      if (allSelected && !event.shiftKey) {
        groupMembers.forEach((item) => state.selectedElementIds.delete(item.elementId));
        state.selectedElementId = Array.from(state.selectedElementIds)[0] || '';
      } else {
        groupMembers.forEach((item) => state.selectedElementIds.add(item.elementId));
        state.selectedElementId = element.elementId;
      }
    } else {
      if (element.groupId) {
        state.selectedElementIds = new Set(groupMembers.map((item) => item.elementId));
        state.selectedElementId = element.elementId;
      } else if (!state.selectedElementIds?.has(element.elementId)) {
        state.selectedElementIds = new Set([element.elementId]);
        state.selectedElementId = element.elementId;
      } else {
        state.selectedElementId = element.elementId;
      }
    }
    renderProperties();
    syncCanvasSelection();
    updateToolbar();

    if (event.target.closest('input,textarea,select,[contenteditable="true"],button:not([data-quiz-drag])')) return;
    if (!state.selectedElementIds?.has(element.elementId)) return;

    if (element.locked || event.button !== 0) return;
    const cropDrag = element.type === 'image' && element.cropMode && !handle && event.target.matches('img');
    const rect = elements.canvas.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY, geometry: clone(element) };

    const selectedItems = selectedSlide().elements.filter((item) => state.selectedElementIds?.has(item.elementId));
    const startGeometries = new Map(selectedItems.map((item) => [item.elementId, clone(item)]));

    state.dragSnapshot = snapshot();
    canvasGesture = true;

    const ensureGuide = (className) => {
      let g = elements.canvas.querySelector(`.${className}`);
      if (!g) {
        g = create('div', `presentation-smart-guide ${className}`);
        elements.canvas.append(g);
      }
      return g;
    };
    const clearGuides = () => {
      elements.canvas.querySelectorAll('.presentation-smart-guide').forEach((g) => g.remove());
      elements.canvas.classList.remove('has-guide-x', 'has-guide-y');
    };

    let moved = false;
    const applyMove = (moveEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 3) return;
      moved = true;
      let dx = (moveEvent.clientX - start.x) / rect.width * 100;
      let dy = (moveEvent.clientY - start.y) / rect.height * 100;
      if (moveEvent.shiftKey && !handle && !cropDrag) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }

      if (cropDrag) {
        element.focalX = Math.max(0, Math.min(100, start.geometry.focalX - dx * 1.4));
        element.focalY = Math.max(0, Math.min(100, start.geometry.focalY - dy * 1.4));
        const image = canvasElement(element.elementId)?.querySelector('img');
        if (image) image.style.objectPosition = `${element.focalX}% ${element.focalY}%`;
      } else if (!handle) {
        let nextX = Math.max(0, Math.min(100 - element.width, start.geometry.x + dx));
        let nextY = Math.max(0, Math.min(100 - element.height, start.geometry.y + dy));

        const SNAP_THRESHOLD = 1.2;
        let snapXGuide = null;
        let snapYGuide = null;

        const centeredX = !moveEvent.altKey && !(moveEvent.shiftKey && dx === 0) && Math.abs(nextX + element.width / 2 - 50) < 1;
        const centeredY = !moveEvent.altKey && !(moveEvent.shiftKey && dy === 0) && Math.abs(nextY + element.height / 2 - 50) < 1;
        if (centeredX) nextX = (100 - element.width) / 2;
        if (centeredY) nextY = (100 - element.height) / 2;
        elements.canvas.classList.toggle('has-guide-x', centeredX);
        elements.canvas.classList.toggle('has-guide-y', centeredY);

        const others = moveEvent.altKey ? [] : selectedSlide().elements.filter((item) => !state.selectedElementIds?.has(item.elementId));
        for (const other of others) {
          if (snapXGuide === null && !(moveEvent.shiftKey && dx === 0)) {
            if (Math.abs(nextX - other.x) < SNAP_THRESHOLD) { nextX = other.x; snapXGuide = other.x; }
            else if (Math.abs((nextX + element.width / 2) - (other.x + other.width / 2)) < SNAP_THRESHOLD) {
              nextX = other.x + other.width / 2 - element.width / 2;
              snapXGuide = other.x + other.width / 2;
            } else if (Math.abs((nextX + element.width) - (other.x + other.width)) < SNAP_THRESHOLD) {
              nextX = other.x + other.width - element.width;
              snapXGuide = other.x + other.width;
            }
          }
          if (snapYGuide === null && !(moveEvent.shiftKey && dy === 0)) {
            if (Math.abs(nextY - other.y) < SNAP_THRESHOLD) { nextY = other.y; snapYGuide = other.y; }
            else if (Math.abs((nextY + element.height / 2) - (other.y + other.height / 2)) < SNAP_THRESHOLD) {
              nextY = other.y + other.height / 2 - element.height / 2;
              snapYGuide = other.y + other.height / 2;
            } else if (Math.abs((nextY + element.height) - (other.y + other.height)) < SNAP_THRESHOLD) {
              nextY = other.y + other.height - element.height;
              snapYGuide = other.y + other.height;
            }
          }
        }

        const bounds = [...startGeometries.values()];
        const deltaX = Math.max(-Math.min(...bounds.map(item => item.x)), Math.min(100 - Math.max(...bounds.map(item => item.x + item.width)), nextX - start.geometry.x));
        const deltaY = Math.max(-Math.min(...bounds.map(item => item.y)), Math.min(100 - Math.max(...bounds.map(item => item.y + item.height)), nextY - start.geometry.y));
        element.x = start.geometry.x + deltaX;
        element.y = start.geometry.y + deltaY;

        if (snapXGuide !== null && !centeredX) {
          const gX = ensureGuide('is-vertical');
          gX.style.left = `${snapXGuide}%`;
        } else {
          elements.canvas.querySelector('.presentation-smart-guide.is-vertical')?.remove();
        }
        if (snapYGuide !== null && !centeredY) {
          const gY = ensureGuide('is-horizontal');
          gY.style.top = `${snapYGuide}%`;
        } else {
          elements.canvas.querySelector('.presentation-smart-guide.is-horizontal')?.remove();
        }

        const actualDx = element.x - start.geometry.x;
        const actualDy = element.y - start.geometry.y;
        selectedItems.forEach((item) => {
          if (item !== element) {
            const orig = startGeometries.get(item.elementId);
            if (orig) {
              item.x = Math.max(0, Math.min(100 - item.width, orig.x + actualDx));
              item.y = Math.max(0, Math.min(100 - item.height, orig.y + actualDy));
              const itemNode = canvasElement(item.elementId);
              if (itemNode) applyGeometry(itemNode, item);
            }
          }
        });
      } else resizeGeometry(element, start.geometry, handle, dx, dy);
      const current = canvasElement(element.elementId);
      if (current && !cropDrag) applyGeometry(current, element);
    };
    let frame = 0, pendingMove = null, finished = false;
    const move = event => {
      if (event.pointerId !== undefined && event.pointerId !== pointerId) return;
      pendingMove = { clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey, altKey: event.altKey };
      if (!frame) frame = root.requestAnimationFrame(() => { frame = 0; if (pendingMove) { applyMove(pendingMove); pendingMove = null; } });
    };
    const finish = cancelled => {
      if (finished) return; finished = true;
      canvasGesture = false;
      root.cancelAnimationFrame(frame);
      if (!cancelled && pendingMove) applyMove(pendingMove);
      pendingMove = null;
      root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', cancel); root.removeEventListener('blur', cancel); root.removeEventListener('keydown', onEscape, true);
      node.removeEventListener('lostpointercapture', cancel);
      if (node.hasPointerCapture?.(pointerId)) node.releasePointerCapture(pointerId);
      clearGuides();
      const before = state.dragSnapshot; state.dragSnapshot = '';
      if (cancelled) { restore(before); render(); }
      else if (before !== snapshot()) {
        pushHistory(before); saveLocal(); renderProperties(); updateToolbar(); scheduleSlideThumbnails(); setStatus('Niezapisane zmiany');
      }
    };
    const pointerId = event.pointerId;
    const up = event => { if (event.pointerId === undefined || event.pointerId === pointerId) finish(false); };
    const cancel = event => { if (event.pointerId === undefined || event.pointerId === pointerId) finish(true); };
    const onEscape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(true); } };
    root.addEventListener('pointermove', move); root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', cancel); root.addEventListener('blur', cancel, { once: true }); root.addEventListener('keydown', onEscape, true);
    node.addEventListener('lostpointercapture', cancel, { once: true });
    if (pointerId !== undefined) { try { node.setPointerCapture?.(pointerId); } catch (_) {} }
    event.preventDefault();
  }

  function resizeGeometry(element, original, handle, dx, dy) {
    const min = 2;
    if (original.aspectLocked && /^(?:nw|ne|se|sw)$/.test(handle)) {
      const ratio = original.width / original.height;
      let width = handle.includes('e') ? original.width + dx : original.width - dx;
      let height = handle.includes('s') ? original.height + dy : original.height - dy;
      if (Math.abs(dx / Math.max(original.width, 1)) >= Math.abs(dy / Math.max(original.height, 1))) height = width / ratio;
      else width = height * ratio;
      const maxWidth = handle.includes('e') ? 100 - original.x : original.x + original.width;
      const maxHeight = handle.includes('s') ? 100 - original.y : original.y + original.height;
      width = Math.max(min, Math.min(maxWidth, width)); height = width / ratio;
      if (height > maxHeight) { height = maxHeight; width = height * ratio; }
      element.width = width; element.height = Math.max(min, height);
      element.x = handle.includes('w') ? original.x + original.width - element.width : original.x;
      element.y = handle.includes('n') ? original.y + original.height - element.height : original.y;
      return;
    }
    if (handle.includes('e')) element.width = Math.max(min, Math.min(100 - original.x, original.width + dx));
    if (handle.includes('s')) element.height = Math.max(min, Math.min(100 - original.y, original.height + dy));
    if (handle.includes('w')) { const nextX = Math.max(0, Math.min(original.x + original.width - min, original.x + dx)); element.width = original.width + original.x - nextX; element.x = nextX; }
    if (handle.includes('n')) { const nextY = Math.max(0, Math.min(original.y + original.height - min, original.y + dy)); element.height = original.height + original.y - nextY; element.y = nextY; }
  }

  function bindAiSettings() {
    const dialog = byId('presentation-ai-settings'), form = byId('presentation-ai-form');
    const trigger = byId('presentation-ai-button'), fields = form.elements;
    const preview = byId('presentation-ai-preview'), status = byId('presentation-ai-status');
    let slide, presentation, timer;
    function values() {
      const settings = { aiHelpEnabled: fields.enabled.checked, aiScope: fields.scope.value, aiContext: fields.context.value.trim() };
      const local = { aiScope: fields.slideScope.value, aiContext: fields.slideContext.value.trim() };
      return { settings, local };
    }
    function refresh() {
      clearTimeout(timer);
      if (!slide || !dialog.open) return;
      const { settings, local } = values();
      const slides = presentation.slides.slice(), index = slides.indexOf(slide);
      if (index < 0) return;
      slides[index] = { ...slide, ...local };
      const context = modelApi.aiContext({ ...presentation, slides, settings }, index);
      fields.slideContext.disabled = local.aiScope === 'off';
      const warning = context?.tooLong || context?.empty;
      status.classList.toggle('is-error', Boolean(warning));
      status.textContent = !context ? 'Na tym slajdzie pomoc AI jest wyłączona.'
        : context.empty ? 'Uzupełnij kontekst autora. Bez niego uczeń nie będzie mógł zadać pytania.'
        : context.tooLong ? 'Bieżący slajd przekracza limit 80 000 znaków. Skróć treść lub wybierz sam kontekst autora.'
        : context.omitted ? 'Pominięte slajdy z powodu limitu długości — ' + context.omitted + '. Dołączono najbliższe slajdy.'
        : 'Kontekst zajmuje ' + context.text.length.toLocaleString('pl') + ' z 80 000 znaków.';
      const content = preview.querySelector('pre');
      content.textContent = '';
      if (preview.open && context && !warning) {
        const data = JSON.parse(context.text);
        content.textContent = [data.authorContext, data.slideContext, data.presentation, data.description,
          ...(data.slides || []).map(item => item.number + '. ' + item.title + '\n' + item.text)].filter(Boolean).join('\n\n');
      }
      preview.hidden = !context || Boolean(warning);
      return context;
    }
    trigger.addEventListener('click', () => {
      slide = selectedSlide(); presentation = state.presentation;
      if (!slide) return;
      fields.enabled.checked = presentation.settings.aiHelpEnabled === true;
      fields.scope.value = presentation.settings.aiScope || 'slide';
      fields.context.value = presentation.settings.aiContext || '';
      fields.slideScope.value = slide.aiScope || 'inherit';
      fields.slideContext.value = slide.aiContext || '';
      byId('presentation-ai-slide-label').textContent = modelApi.slideLabel(slide, presentation.slides.indexOf(slide));
      preview.open = false;
      dialog.showModal();
      form.querySelector('.presentation-ai-fields').scrollTop = 0;
      refresh();
    });
    form.addEventListener('input', event => {
      clearTimeout(timer);
      if (event.target.tagName === 'TEXTAREA') timer = setTimeout(refresh, 180);
      else refresh();
    });
    preview.addEventListener('toggle', refresh);
    form.querySelectorAll('[data-ai-dismiss]').forEach(button => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('close', () => { if (dialog.open) return; clearTimeout(timer); slide = presentation = null; });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (presentation !== state.presentation || selectedSlide() !== slide) { dialog.close(); return; }
      const { settings, local } = values();
      const context = refresh();
      if (context?.tooLong) { fields.slideScope.focus(); return; }
      if (context?.empty) {
        fields.slideContext.focus(); return;
      }
      if (settings.aiHelpEnabled && !settings.aiContext && presentation.slides.some(item => {
        const current = item === slide ? local : item;
        return modelApi.aiScope(settings, current) === 'author' && !current.aiContext;
      })) {
        status.textContent = 'Dodaj wspólny kontekst autora dla slajdów bez własnych wskazówek.';
        fields.context.focus(); return;
      }
      mutate(() => { Object.assign(presentation.settings, settings); Object.assign(slide, local); },
        'Zastosowano ustawienia AI. Zapisz szkic lub opublikuj zmiany.');
      dialog.close();
    });
  }

  function clearSlideSearch() {
    byId('presentation-slide-find').value = '';
    byId('presentation-slide-result').textContent = '';
  }
  function bindSlideSearch() {
    const toggle = byId('presentation-slides-toggle');
    toggle.addEventListener('click', () => {
      const expand = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(expand));
      toggle.textContent = expand ? 'Zwiń' : 'Pokaż slajdy';
    });
    const input = byId('presentation-slide-find');
    const result = byId('presentation-slide-result');
    let previous = '', index = -1;
    function find(next) {
      const query = modelApi.normalizeSearch(input.value);
      if (!query) { result.textContent = ''; previous = ''; return; }
      if (query !== previous || !next) index = -1;
      previous = query;
      const matches = state.presentation.slides.filter((slide, i) => modelApi.matchesSlide(query, slide, i));
      if (next && matches.length) {
        index = (index + 1) % matches.length;
        state.selectedSlideId = matches[index].slideId;
        state.selectedElementId = ''; state.selectedElementIds.clear();
        render();
        elements.slides.querySelector('.is-selected')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
      result.textContent = !matches.length ? 'Brak wyników' : (index >= 0 ? (index + 1) + ' z ' : 'Wyniki · ') + matches.length;
    }
    let timer;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => find(false), 130); });
    input.addEventListener('focus', () => { previous = ''; });
    const advance = () => { clearTimeout(timer); find(true); };
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); advance(); } });
    byId('presentation-slide-find-next').addEventListener('click', advance);
  }

  function bind() {
    bindAiSettings();
    bindSlideSearch();
    function placeMenu(menu) {
      const popup = menu.querySelector('.presentation-menu-items');
      if (!popup || !menu.open) return;
      const anchor = menu.getBoundingClientRect(), stage = menu.closest('.presentation-stage-panel')?.getBoundingClientRect();
      const left = Math.max(8, stage?.left || 0), right = Math.min(root.innerWidth - 8, stage?.right || root.innerWidth);
      const width = Math.min(208, Math.max(100, right - left - 8));
      popup.style.width = `${width}px`;
      popup.style.left = `${Math.max(left, Math.min(anchor.left, right - width)) - anchor.left}px`;
      popup.style.right = 'auto';
      const below = Math.min(root.innerHeight - 12, stage?.bottom || root.innerHeight) - anchor.bottom - 8;
      const above = anchor.top - Math.max(12, stage?.top || 0) - 8;
      const upwards = below < 180 && above > below;
      popup.style.top = upwards ? 'auto' : 'calc(100% + 6px)';
      popup.style.bottom = upwards ? 'calc(100% + 6px)' : 'auto';
      popup.style.maxHeight = `${Math.max(100, Math.min(360, upwards ? above : below))}px`;
    }
    elements.workspace.querySelectorAll('button[title]').forEach(node => { if (!node.getAttribute('aria-label')) node.setAttribute('aria-label', node.title); });
    elements.workspace.querySelectorAll('.presentation-tool-menu').forEach(menu => {
      menu.addEventListener('toggle', () => {
        if (menu.open) { elements.workspace.querySelectorAll('.presentation-tool-menu[open]').forEach(other => { if (other !== menu) other.open = false; }); placeMenu(menu); }
      });
    });
    root.addEventListener('resize', () => elements.workspace.querySelectorAll('.presentation-tool-menu[open]').forEach(placeMenu));
    root.document.addEventListener('click', event => {
      elements.workspace.querySelectorAll('.presentation-tool-menu[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
    });
    root.document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const menu = elements.workspace.querySelector('.presentation-tool-menu[open]');
      if (menu) { menu.open = false; menu.querySelector('summary').focus(); event.preventDefault(); event.stopImmediatePropagation(); }
    });
    byId('presentation-library-refresh')?.addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try { await loadLibrary(true); } finally { button.disabled = false; }
    });
    elements.workspace.addEventListener('click', (event) => {
      const menu = event.target.closest('.presentation-tool-menu');
      if (menu && event.target.closest('button')) menu.open = false;
      const add = event.target.closest('[data-presentation-add]'); if (add) return addElement(add.dataset.presentationAdd);
      const property = event.target.closest('[data-presentation-property-action]'); if (property) return propertyAction(property.dataset.presentationPropertyAction);
      const actionButton = event.target.closest('[data-presentation-action]');
      const action = actionButton?.dataset.presentationAction;
      if (!action) return;
      if (action === 'new') newPresentation(); else if (action === 'undo') undo(); else if (action === 'redo') redo();
      else if (action === 'focus') {
        const expanded = elements.workspace.classList.toggle('is-stage-expanded');
        actionButton.setAttribute('aria-pressed', String(expanded));
        actionButton.textContent = expanded ? 'Pokaż panele' : 'Większy slajd';
        elements.zoom.value = 'fit'; fitStage();
      }
      else if (action === 'images') void openImageManager('insert');
      else if (action === 'preview') preview(); else if (action === 'save') void save(false); else if (action === 'publish') void save(true);
      else if (action === 'export-pdf') { preview(true); }
      else if (action === 'add-slide') mutate(() => { const slide = modelApi.createSlide({ layout: 'title-content', title: `Slajd ${state.presentation.slides.length + 1}` }); state.presentation.slides.push(slide); state.selectedSlideId = slide.slideId; state.selectedElementId = ''; });
    });
    elements.title.addEventListener('focus', () => { state.inputSnapshot = snapshot(); });
    elements.title.addEventListener('input', () => { state.presentation.metadata.title = elements.title.value; saveLocal(); setStatus('Niezapisane zmiany'); });
    elements.title.addEventListener('change', () => { if (state.inputSnapshot !== snapshot()) pushHistory(state.inputSnapshot); state.inputSnapshot = ''; renderSlides(); });
    elements.properties.addEventListener('focusin', (event) => { if (event.target.dataset.presentationField) state.inputSnapshot = snapshot(); });
    elements.properties.addEventListener('input', (event) => updateField(event.target));
    elements.properties.addEventListener('change', (event) => { updateField(event.target); if (state.inputSnapshot !== snapshot()) pushHistory(state.inputSnapshot); state.inputSnapshot = ''; renderProperties(); updateToolbar(); });
    const formatToolbar = byId('presentation-format-toolbar');
    if (formatToolbar) {
      formatToolbar.addEventListener('focusin', (event) => { if (event.target.dataset.presentationField) state.inputSnapshot = snapshot(); });
      formatToolbar.addEventListener('input', (event) => { updateField(event.target); updateToolbar(); });
      formatToolbar.addEventListener('change', (event) => {
        updateField(event.target);
        if (state.inputSnapshot !== snapshot()) pushHistory(state.inputSnapshot);
        state.inputSnapshot = '';
        renderProperties();
        updateToolbar();
      });
    }
    elements.notes.addEventListener('focus', () => { state.inputSnapshot = snapshot(); });
    elements.notes.addEventListener('input', () => { selectedSlide().notes = elements.notes.value; saveLocal(); setStatus('Niezapisane notatki.'); });
    elements.notes.addEventListener('change', () => { if (state.inputSnapshot !== snapshot()) pushHistory(state.inputSnapshot); state.inputSnapshot = ''; });
    elements.layout.addEventListener('change', () => {
      const slide = selectedSlide(); const layout = elements.layout.value;
      const replace = !slide.elements.length || root.confirm('Zastosować układ i zastąpić obecne elementy slajdu?');
      if (!replace) { elements.layout.value = slide.layout; return; }
      mutate(() => { const fresh = modelApi.createSlide({ layout, title: slide.title, slideId: slide.slideId, notes: slide.notes, required: slide.required, backgroundType: slide.backgroundType, background: slide.background, gradientFrom: slide.gradientFrom, gradientTo: slide.gradientTo, gradientAngle: slide.gradientAngle, backgroundRef: slide.backgroundRef, backgroundRepositoryId: slide.backgroundRepositoryId }); slide.layout = fresh.layout; slide.elements = fresh.elements; state.selectedElementId = fresh.elements.find(item => item.type === 'quiz')?.elementId || ''; state.selectedElementIds = new Set(state.selectedElementId ? [state.selectedElementId] : []); });
    });
    elements.zoom.addEventListener('change', fitStage);
    if (root.ResizeObserver) new root.ResizeObserver(fitStage).observe(elements.stageWrap.parentElement);
    root.addEventListener('resize', fitStage);
    elements.repository.addEventListener('change', async () => {
      state.openRequest = (state.openRequest || 0) + 1; cleanupUrls();
      state.repositoryId = elements.repository.value; state.remoteId = ''; state.remoteSha = '';
      state.assets = [];
      pagedListApi.reset(state.libraryPaging);
      await loadLibrary();
    });
    elements.search.addEventListener('input', () => {
      pagedListApi.reset(state.libraryPaging);
      renderLibrary();
    });
    elements.canvas.addEventListener('pointerdown', pointerDown);
    elements.canvas.addEventListener('dragstart', event => { if (event.target.closest('[data-element-id]')) event.preventDefault(); });
    elements.canvas.addEventListener('contextmenu', (event) => {
      const node = event.target.closest('[data-element-id]');
      if (!node) return;
      event.preventDefault();
      const element = selectedSlide()?.elements.find((item) => item.elementId === node.dataset.elementId);
      if (!element) return;
      if (!state.selectedElementIds?.has(element.elementId)) {
        if (element.groupId) {
          const grouped = selectedSlide().elements.filter((item) => item.groupId === element.groupId);
          state.selectedElementIds = new Set(grouped.map((item) => item.elementId));
        } else {
          state.selectedElementIds = new Set([element.elementId]);
        }
        state.selectedElementId = element.elementId;
        renderProperties();
        syncCanvasSelection(); updateToolbar();
      }
      openElementContextMenu(event.clientX, event.clientY, element);
    });
    const acceptsClipboard = event => state.active && !elements.workspace.hidden && !event.defaultPrevented
      && !root.document.querySelector('dialog[open]') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)
      && !event.target.isContentEditable && !event.target.closest?.('[contenteditable="true"]');
    root.document.addEventListener('copy', event => {
      if (!acceptsClipboard(event) || !selectedElement()) return;
      const content = JSON.stringify(selectedElement());
      event.clipboardData?.setData('application/x-chemdisk-element', content);
      event.clipboardData?.setData('text/plain', selectedElement().content || 'Element prezentacji');
      event.preventDefault();
    });
    root.document.addEventListener('paste', event => {
      if (!acceptsClipboard(event)) return;
      const files = root.ChemMediaManager?.imageFiles?.(event.clipboardData) || Array.from(event.clipboardData?.items || [])
        .filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
      if (files.length) { event.preventDefault(); void insertImageFiles(files); return; }
      const raw = event.clipboardData?.getData?.('application/x-chemdisk-element');
      if (!raw) return;
      try {
        const seed = JSON.parse(raw); delete seed.elementId;
        const copy = modelApi.createElement(seed); copy.x = Math.min(96, copy.x + 3); copy.y = Math.min(96, copy.y + 3);
        event.preventDefault(); mutate(() => { selectedSlide().elements.push(copy); state.selectedElementId = copy.elementId; });
      } catch { /* Ordinary clipboard text is handled by the browser. */ }
    });
    elements.canvas.addEventListener('dragover', event => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }
    });
    elements.canvas.addEventListener('drop', event => {
      const files = Array.from(event.dataTransfer?.files || []).filter(file => file.type.startsWith('image/'));
      if (files.length) {
        event.preventDefault(); event.stopPropagation();
        const rect = elements.canvas.getBoundingClientRect();
        const position = rect.width > 0 && rect.height > 0 ? { x: (event.clientX - rect.left) / rect.width * 100, y: (event.clientY - rect.top) / rect.height * 100 } : null;
        void insertImageFiles(files, position);
      }
    });
    root.document.addEventListener('keydown', (event) => {
      if (!state.active || elements.workspace.hidden || root.document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable || event.target.closest?.('[contenteditable="true"]')) return;
      const meta = event.ctrlKey || event.metaKey;
      if (meta && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      else if (meta && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
      else if (meta && event.key.toLowerCase() === 'p') { event.preventDefault(); preview(true); }
      else if (meta && event.key.toLowerCase() === 'g') { event.preventDefault(); event.shiftKey ? propertyAction('ungroup-elements') : propertyAction('group-elements'); }
      else if (meta && event.key === ']') { event.preventDefault(); (event.shiftKey || event.altKey) ? propertyAction('layer-front') : propertyAction('layer-up'); }
      else if (meta && event.key === '[') { event.preventDefault(); (event.shiftKey || event.altKey) ? propertyAction('layer-back') : propertyAction('layer-down'); }
      else if (meta && event.key.toLowerCase() === 'b' && selectedElement()) { event.preventDefault(); propertyAction('toggle-bold'); }
      else if (meta && event.key.toLowerCase() === 'i' && selectedElement()) { event.preventDefault(); propertyAction('toggle-italic'); }
      else if (meta && event.key.toLowerCase() === 'u' && selectedElement()) { event.preventDefault(); propertyAction('toggle-underline'); }
      else if (meta && event.key.toLowerCase() === 'c' && selectedElement()) { state.clipboard = clone(selectedElement()); }
      else if (meta && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        const element = selectedElement();
        if (element || (state.selectedElementIds && state.selectedElementIds.size > 0)) {
          propertyAction('duplicate-element');
        } else {
          const slide = selectedSlide();
          if (slide) {
            const index = state.presentation.slides.findIndex((s) => s.slideId === slide.slideId);
            mutate(() => {
              const copy = modelApi.duplicateSlide(slide);
              state.presentation.slides.splice(index + 1, 0, copy);
              state.selectedSlideId = copy.slideId;
              state.selectedElementId = '';
            }, 'Powielono slajd (Ctrl+D).');
          }
        }
      }
      else if (['Delete', 'Backspace'].includes(event.key) && (selectedElement() || state.selectedElementIds?.size)) { event.preventDefault(); propertyAction('delete-element'); }
    });
  }

  async function activate() {
    state.active = true;
    if (!state.presentation) loadDraft();
    render();
    if (!state.loaded) { state.loaded = true; await loadLibrary(); }
  }

  function assetDeleted(asset) {
    if (state.remoteId === asset.filename && state.repositoryId === asset.repositoryId) { state.remoteId = ''; state.remoteSha = ''; setStatus('Prezentację usunięto z biblioteki. Szkic na tym urządzeniu pozostał w Studio.'); }
  }

  bind();
  function applySource(presentation) {
    if (state.savePromise || state.pastingImage) throw new Error('Poczekaj na zakończenie zapisu lub dodawania obrazu.');
    state.openRequest = (state.openRequest || 0) + 1;
    cleanupUrls();
    clearSlideSearch();
    mutate(() => {
      state.presentation = presentation;
      state.selectedSlideId = presentation.slides[0].slideId;
      state.selectedElementId = '';
      state.selectedElementIds.clear();
    }, 'Zastosowano kod prezentacji.');
  }

  root.ChemPresentationBuilder = Object.freeze({ sourceOwner: () => state.repositoryId, currentModel: () => state.presentation, applySource, activate, assetDeleted, openAsset });
})(typeof globalThis !== 'undefined' ? globalThis : window);
