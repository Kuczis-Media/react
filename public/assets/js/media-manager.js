(function exposeChemMediaManager(root) {
  'use strict';

  const MAX_BYTES = 4 * 1024 * 1024;
  const PAGE_SIZE = 24;
  const THUMB_CONCURRENCY = 3;
  const ACCEPTED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
  const state = {
    dialog: null, options: null, scope: 'shared', repositoryId: '', ownerRepositoryId: '',
    assets: [], query: '', page: 0, loading: false, busy: false, selected: false, repositoryReady: false, loadError: null, configurationRequired: false,
    session: 0, request: 0, render: 0, searchTimer: null, repositories: [],
    observer: null, thumbnails: new Map(), queue: [], active: 0, closeLightbox: null, thumbnailJob: null, thumbnailRefresh: null
  };
  const create = (tag, className, text) => {
    const node = root.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const button = (label, className, action) => {
    const node = create('button', className, label); node.type = 'button';
    node.addEventListener('click', action); return node;
  };
  const searchText = (value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLocaleLowerCase('pl');
  const assetName = asset => asset.displayName && asset.displayName !== asset.filename ? asset.displayName
    : (asset.filename || '').replace(/-[a-z0-9]{8,}-[a-z0-9]{5}(?=\.[^.]+$)/i, '');
  const imageCount = count => {
    const ending = count === 1 ? 'obraz' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'obrazy' : 'obrazów';
    return `${count} ${ending}`;
  };
  const context = () => ({ scope: state.scope, repositoryId: state.repositoryId,
    materialKind: state.scope === 'local' ? state.options?.materialKind || '' : '',
    materialId: state.scope === 'local' ? state.options?.materialId || '' : '' });
  const current = (session) => state.session === session && state.dialog?.open;
  const sameContext = (input) => JSON.stringify(input) === JSON.stringify(context());
  const localReady = () => Boolean(state.options?.materialKind && state.options?.materialId &&
    (state.repositoryId === state.ownerRepositoryId || (state.options.lessonPicker && state.repositories.some(repo => repo.id === state.ownerRepositoryId))));
  // A lesson may live in a different repository from its shared illustrations.
  // Older installations without an assignment still use their lesson repository.
  function lessonImageRepository(repositories, ownerId, scope) {
    const assigned = repositories.filter(repo => repo.lessonMedia === true);
    if (scope === 'shared' && assigned.length > 1) throw new Error('W ustawieniach wybierz jedną bibliotekę obrazów lekcji.');
    const target = scope === 'shared' && assigned.length ? assigned[0] : repositories.find(repo => repo.id === ownerId);
    if (!target || target.configured === false) throw new Error('Biblioteka obrazów jest niedostępna. Sprawdź ustawienia Bibliotek materiałów.');
    return target;
  }
  const thumbnailPrompts = new Map();
  const usesThumbnailChoice = options => options.scope !== 'local' || ['presentation', 'exam', 'lesson', 'quiz', 'question_bank'].includes(options.materialKind);
  const preferenceKey = options => `chemdisk.media.thumbnails.v1:${JSON.stringify([
    root.ChemAuth?.getUser?.()?.id || '', options.repositoryId || '', options.scope === 'local' ? 'local' : 'shared',
    options.scope === 'local' ? options.materialKind || '' : '', options.scope === 'local' ? options.materialId || '' : ''
  ])}`;
  const materialLabel = kind => ({ exam: 'tego egzaminu', presentation: 'tej prezentacji', lesson: 'tej lekcji', quiz: 'tego quizu', question_bank: 'banku pytań' })[kind] || 'tego materiału';
  // A Git write may outlive the dialog. Keep the lock until the request settles,
  // even when a different lesson or another copy of this picker is opened.
  const pendingThumbnails = new Map();
  const thumbnailWriteKey = (input, asset) => JSON.stringify([preferenceKey(input), asset.reference, asset.sha]);
  function isWriting(asset, input = context()) {
    return pendingThumbnails.size > 0 && pendingThumbnails.has(thumbnailWriteKey(input, asset));
  }
  const raster = asset => asset.mimeType !== 'image/svg+xml' && !/\.svg$/i.test(asset.filename);
  const previewKind = asset => asset.hasThumbnail === true ? 'ready' : asset.hasThumbnail === false ? 'original' : 'unknown';
  const missingThumbnails = () => state.assets.filter(asset => asset.hasThumbnail === false && raster(asset) && !isWriting(asset));
  function thumbnailPreference(options) {
    try { const value = root.localStorage.getItem(preferenceKey(options)); return value === 'yes' ? true : value === 'no' ? false : null; }
    catch { return null; }
  }
  function setThumbnailPreference(options, value) {
    try {
      if (value === null) root.localStorage.removeItem(preferenceKey(options));
      else root.localStorage.setItem(preferenceKey(options), value ? 'yes' : 'no');
    } catch { /* This choice can still apply to the current upload. */ }
    if (state.dialog?.open) syncChrome();
  }
  function chooseThumbnails(options) {
    if (typeof options.createThumbnails === 'boolean') return Promise.resolve(options.createThumbnails);
    if (!usesThumbnailChoice(options)) return Promise.resolve(true);
    const saved = thumbnailPreference(options);
    if (saved !== null) return Promise.resolve(saved);
    const key = preferenceKey(options);
    if (thumbnailPrompts.has(key)) return thumbnailPrompts.get(key);
    const promise = new Promise(resolve => {
      const dialog = create('dialog', 'chem-thumbnail-dialog');
      dialog.setAttribute('aria-labelledby', 'chem-thumbnail-title');
      const title = create('h2', '', 'Tworzyć miniatury zdjęć?'); title.id = 'chem-thumbnail-title';
      const description = create('p', '', 'Miniatury przyspieszają podgląd podczas wczytywania dużych zdjęć. Obraz i jego miniatura są jedną pozycją w bibliotece i usuwają się razem.');
      const label = create('label'); const remember = create('input'); remember.type = 'checkbox'; remember.checked = true;
      label.append(remember, root.document.createTextNode(` Zapamiętaj dla ${options.scope === 'local' ? materialLabel(options.materialKind) : options.lessonLibrary ? 'biblioteki obrazów lekcji' : 'wspólnej biblioteki lekcji i quizów w tym repozytorium'} na tym urządzeniu`));
      let settled = false;
      const finish = value => {
        if (settled) return; settled = true;
        if (value !== null && remember.checked) setThumbnailPreference(options, value);
        dialog.close(); dialog.remove(); resolve(value);
      };
      const actions = create('div', 'chem-thumbnail-actions');
      actions.append(button('Tak, twórz miniatury', 'chem-media-select', () => finish(true)),
        button('Nie, tylko oryginały', '', () => finish(false)), button('Anuluj dodawanie', '', () => finish(null)));
      dialog.append(title, description, label, actions);
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
      dialog.addEventListener('close', () => finish(null));
      // Keep pasted files in the picker from bubbling into an editor underneath it.
      dialog.addEventListener('paste', event => event.stopPropagation());
      root.document.body.append(dialog); dialog.showModal(); actions.querySelector('button').focus();
    }).finally(() => thumbnailPrompts.delete(key));
    thumbnailPrompts.set(key, promise);
    return promise;
  }

  function ensureDialog() {
    if (state.dialog) return state.dialog;
    const dialog = create('dialog', 'chem-media-dialog');
    let dragDepth = 0;
    dialog.setAttribute('aria-labelledby', 'chem-media-title');
    dialog.innerHTML = `
      <div class="chem-media-shell">
        <header class="chem-media-header">
          <div><span>Obrazy w Studio</span><h2 id="chem-media-title">Biblioteka obrazów</h2><p>Dodaj obraz lub wybierz go z biblioteki.</p></div>
          <button class="chem-media-close" type="button" aria-label="Zamknij">×</button>
        </header>
        <div class="chem-media-location">
          <label class="chem-media-repository">Repozytorium<select aria-label="Repozytorium obrazów"></select></label>
          <div class="chem-media-tabs" role="tablist" aria-label="Folder obrazów">
            <button type="button" data-media-scope="local" role="tab">W tym materiale</button>
            <button type="button" data-media-scope="shared" role="tab">Wspólne dla lekcji i quizów</button>
          </div>
        </div>
        <div class="chem-media-toolbar">
          <label class="chem-media-search"><span class="sr-only">Szukaj obrazu</span><input type="search" placeholder="Szukaj obrazu po nazwie…" autocomplete="off"></label>
          <button class="chem-media-refresh" type="button">↻ Odśwież</button>
          <button class="chem-media-generate-missing" type="button" hidden></button>
          <button class="chem-media-stop" type="button" hidden>Zatrzymaj tworzenie miniatur</button>
        </div>
        <section class="chem-media-drop" tabindex="0" aria-label="Dodaj obrazy">
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" multiple hidden>
          <span class="chem-media-drop-icon">＋</span>
          <div><strong>Przeciągnij, wklej Ctrl/Cmd+V albo wybierz pliki</strong><small>PNG, JPG, WebP, GIF lub bezpieczny SVG · maks. 4 MB</small></div>
          <button type="button">Wybierz pliki</button>
          <label class="chem-media-thumbnail-policy" hidden><span>Miniatury nowych zdjęć</span><select aria-label="Tworzenie miniatur"><option value="ask">Zapytaj przy dodawaniu</option><option value="yes">Twórz miniatury</option><option value="no">Tylko oryginały</option></select></label>
        </section>
        <p class="chem-media-status" role="status" aria-live="polite"></p>
        <div class="chem-media-grid" aria-label="Obrazy"></div>
        <footer class="chem-media-footer"><span></span><div class="chem-media-pagination"></div><button type="button" class="chem-media-done">Gotowe</button></footer>
      </div>`;
    root.document.body.append(dialog); state.dialog = dialog;
    const close = () => dialog.close();
    dialog.querySelector('.chem-media-close').addEventListener('click', close);
    dialog.querySelector('.chem-media-done').addEventListener('click', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
    dialog.addEventListener('cancel', (event) => { if (state.closeLightbox) { event.preventDefault(); state.closeLightbox(); } });
    dialog.addEventListener('close', () => {
      if (dialog.open) return; // A queued close event must not invalidate a newly opened picker.
      state.session += 1; state.request += 1; state.loading = false; state.busy = false;
      if (state.thumbnailJob) state.thumbnailJob.cancelled = true;
      state.thumbnailJob = null; state.thumbnailRefresh = null;
      dragDepth = 0; dialog.querySelector('.chem-media-drop').classList.remove('is-dragging');
      state.options = null; root.clearTimeout(state.searchTimer); state.searchTimer = 0; cleanupThumbnails();
    });
    dialog.querySelectorAll('[data-media-scope]').forEach((node) => node.addEventListener('click', () => {
      if (state.options?.lockLocal || state.options?.lessonLibrary || node.disabled || state.scope === node.dataset.mediaScope) return;
      state.scope = node.dataset.mediaScope;
      if (state.options?.lessonPicker) {
        state.repositoryId = state.scope === 'local' ? state.ownerRepositoryId : state.sharedRepositoryId;
        dialog.querySelector('.chem-media-repository select').value = state.repositoryId;
      }
      changeFolder();
    }));
    dialog.querySelector('.chem-media-tabs').addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = Array.from(dialog.querySelectorAll('[data-media-scope]')).filter(node => !node.disabled);
      if (!tabs.length) return;
      event.preventDefault();
      const index = tabs.indexOf(event.target), step = event.key === 'ArrowLeft' ? -1 : 1;
      const tab = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[(index + step + tabs.length) % tabs.length];
      tab.click(); tab.focus();
    });
    dialog.querySelector('.chem-media-repository select').addEventListener('change', (event) => {
      if (state.options?.lockLocal || state.options?.lessonLibrary) { event.target.value = state.repositoryId; return; }
      state.repositoryId = event.target.value;
      if (state.repositoryId !== state.ownerRepositoryId) state.scope = 'shared';
      if (state.options?.lessonPicker && state.scope === 'shared') state.sharedRepositoryId = state.repositoryId;
      changeFolder();
    });
    dialog.querySelector('.chem-media-search input').addEventListener('input', (event) => {
      state.query = event.target.value; state.page = 0;
      root.clearTimeout(state.searchTimer);
      state.searchTimer = root.setTimeout(() => { state.searchTimer = 0; renderAssets(); }, 120);
    });
    dialog.querySelector('.chem-media-refresh').addEventListener('click', () => void retryLoad());
    dialog.querySelector('.chem-media-generate-missing').addEventListener('click', () => {
      if (state.busy || state.loading) return;
      const assets = missingThumbnails();
      if (assets.length && root.confirm(`Utworzyć brakujące miniatury dla ${assets.length} obrazów w tej bibliotece? Oryginały pozostaną bez zmian. Operację możesz zatrzymać.`)) void createAssetThumbnails(assets, true);
    });
    dialog.querySelector('.chem-media-stop').addEventListener('click', () => {
      if (!state.thumbnailJob) return;
      state.thumbnailJob.cancelled = true;
      setStatus('Zatrzymywanie… Kończę rozpoczęty zapis miniatury.'); syncChrome();
    });
    const drop = dialog.querySelector('.chem-media-drop');
    const input = drop.querySelector('input');
    const uploadReady = () => !state.busy && !state.loading && state.repositoryReady;
    drop.querySelector('button').addEventListener('click', () => { if (uploadReady()) input.click(); });
    drop.addEventListener('click', (event) => {
      if (uploadReady() && event.target !== input && !event.target.closest('button, input, label, select')) input.click();
    });
    drop.addEventListener('keydown', (event) => {
      if (event.target === drop && ['Enter', ' '].includes(event.key)) { event.preventDefault(); if (uploadReady()) input.click(); }
    });
    input.addEventListener('change', () => { void uploadFiles(input.files); input.value = ''; });
    drop.querySelector('.chem-media-thumbnail-policy select').addEventListener('change', event => {
      setThumbnailPreference(context(), event.target.value === 'ask' ? null : event.target.value === 'yes');
    });
    const fileDrag = event => Array.from(event.dataTransfer?.types || []).includes('Files')
      || event.dataTransfer?.files?.length || Array.from(event.dataTransfer?.items || []).some(item => item.kind === 'file');
    // Handle the whole modal so a file dropped on an image never reaches the
    // editor below it or navigates the browser. Nested elements share one depth.
    dialog.addEventListener('dragenter', event => {
      if (!fileDrag(event)) return;
      event.preventDefault(); event.stopPropagation(); dragDepth++;
      drop.classList.toggle('is-dragging', uploadReady());
    });
    dialog.addEventListener('dragover', event => {
      if (!fileDrag(event)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = uploadReady() ? 'copy' : 'none';
      drop.classList.toggle('is-dragging', uploadReady());
    });
    dialog.addEventListener('dragleave', event => {
      if (!dragDepth) return;
      event.stopPropagation(); dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) drop.classList.remove('is-dragging');
    });
    dialog.addEventListener('dragend', () => { dragDepth = 0; drop.classList.remove('is-dragging'); });
    dialog.addEventListener('drop', (event) => {
      if (!fileDrag(event)) return;
      event.preventDefault(); event.stopPropagation(); dragDepth = 0; drop.classList.remove('is-dragging');
      void uploadFiles(event.dataTransfer?.files);
    });
    dialog.addEventListener('paste', (event) => {
      const files = imageFiles(event.clipboardData);
      if (!files.length) return;
      event.preventDefault(); event.stopPropagation(); void uploadFiles(files);
    });
    return dialog;
  }

  function setStatus(message, error = false) {
    const node = state.dialog.querySelector('.chem-media-status');
    node.textContent = message; node.classList.toggle('is-error', error);
  }
  function syncChrome() {
    const dialog = state.dialog;
    const locked = Boolean(state.options?.lockLocal);
    const lessonLibrary = Boolean(state.options?.lessonLibrary);
    const lessonPicker = Boolean(state.options?.lessonPicker);
    dialog.classList.toggle('is-material-library', locked);
    dialog.classList.toggle('is-lesson-library', lessonLibrary);
    dialog.querySelector('#chem-media-title').textContent = lessonLibrary || lessonPicker ? 'Obrazy lekcji' : state.options?.title || (state.scope === 'shared' ? 'Obrazy lekcji i quizów' : `Obrazy ${materialLabel(state.options?.materialKind)}`);
    dialog.querySelector('.chem-media-header p').textContent = state.options?.description || (lessonLibrary ? 'Wspólne obrazy lekcji z biblioteki przypisanej w ustawieniach materiałów.' : state.options?.materialKind === 'question_bank'
      ? 'Obrazy banku pytań, dostępne w egzaminach korzystających z tych pytań.'
      : locked
      ? 'Obrazy zapisane razem z tym materiałem. Dodaj plik lub wybierz obraz do wstawienia.'
      : lessonPicker ? 'Wybierz obraz do wstawienia. Możesz też dodać plik, a potem kliknąć „Wybierz”.'
      : state.scope === 'shared' ? 'Wspólna biblioteka dla lekcji i quizów. Obraz i jego miniatura to jedna pozycja.'
        : 'Obrazy zapisane przy tym materiale. Możesz też przejść do wspólnej biblioteki.');
    dialog.querySelector('.chem-media-location').hidden = locked;
    dialog.querySelector('.chem-media-tabs').hidden = !state.options?.materialKind || !state.options?.materialId;
    dialog.querySelector('[data-media-scope="shared"]').textContent = lessonPicker ? 'Wspólna biblioteka' : 'Wspólne dla lekcji i quizów';
    dialog.querySelector('[data-media-scope="local"]').textContent = lessonPicker ? 'Folder tej lekcji' : 'W tym materiale';
    const preference = dialog.querySelector('.chem-media-thumbnail-policy');
    preference.hidden = !usesThumbnailChoice(context());
    preference.querySelector('select').value = ({ true: 'yes', false: 'no' })[thumbnailPreference(context())] || 'ask';
    preference.querySelector('select').disabled = state.busy;
    dialog.querySelectorAll('[data-media-scope]').forEach((node) => {
      node.disabled = state.busy || lessonLibrary || !state.repositoryReady || (node.dataset.mediaScope === 'local' && !localReady())
        || (lessonPicker && node.dataset.mediaScope === 'shared' && !state.sharedRepositoryId);
      node.classList.toggle('is-active', node.dataset.mediaScope === state.scope);
      node.setAttribute('aria-selected', String(node.dataset.mediaScope === state.scope));
      node.tabIndex = node.dataset.mediaScope === state.scope ? 0 : -1;
    });
    dialog.querySelector('.chem-media-repository select').disabled = state.busy || locked || lessonLibrary || !state.repositoryReady;
    const savingName = state.busy && Boolean(dialog.querySelector('.chem-media-name-form'));
    dialog.querySelector('.chem-media-search input').disabled = savingName;
    const query = searchText(state.query.trim()), filteredCount = query ? state.assets.filter(asset => asset.search.includes(query)).length : state.assets.length;
    dialog.querySelectorAll('.chem-media-pagination button').forEach((node, index) => {
      node.disabled = savingName || (index === 0 ? state.page === 0 : (state.page + 1) * PAGE_SIZE >= filteredCount);
    });
    dialog.querySelector('.chem-media-refresh').disabled = state.busy || state.loading;
    const generate = dialog.querySelector('.chem-media-generate-missing'), missing = state.thumbnailJob ? 0 : missingThumbnails().length;
    generate.hidden = state.loading || !missing || !root.ChemContentLibrary?.createMediaThumbnail || Boolean(state.thumbnailJob);
    generate.textContent = `Uzupełnij miniatury (${missing})`;
    generate.title = 'Utwórz brakujące miniatury w całej tej bibliotece, także poza bieżącą stroną i wynikami wyszukiwania';
    generate.disabled = state.busy;
    const stop = dialog.querySelector('.chem-media-stop');
    stop.hidden = !state.thumbnailJob; stop.disabled = Boolean(state.thumbnailJob?.cancelled);
    const uploadDisabled = state.busy || state.loading || !state.repositoryReady;
    dialog.querySelector('.chem-media-drop').setAttribute('aria-disabled', String(uploadDisabled));
    dialog.querySelector('.chem-media-drop button').disabled = uploadDisabled;
    dialog.querySelector('.chem-media-drop input').disabled = uploadDisabled;
    dialog.querySelectorAll('.chem-media-actions button, .chem-media-name-form button').forEach(node => { node.disabled = state.busy; });
    dialog.querySelector('.chem-media-grid').setAttribute('aria-busy', String(state.loading));
    const repo = state.repositories.find((entry) => entry.id === state.repositoryId);
    const directory = ({ presentation: 'presentations', exam: 'exams', lesson: 'lessons', quiz: 'quizzes' })[state.options?.materialKind];
    const folder = state.scope === 'shared' ? 'assets/shared/' : state.options?.materialKind === 'question_bank' ? 'exams/.question-bank/photos/' : `${directory}/${state.options.materialId.replace(/\.md$/i, '')}/photos/`;
    dialog.querySelector('.chem-media-footer > span').textContent = lessonLibrary && !state.repositoryReady
      ? 'Biblioteka lekcji zostanie odczytana z ustawień materiałów.'
      : `${repo?.label || state.repositoryId} · ${lessonLibrary && repo?.root ? `${repo.root}/` : ''}${folder}`;
  }
  function changeFolder() {
    state.page = 0; state.assets = []; state.thumbnailRefresh = null; cleanupThumbnails(); void loadAssets(true);
  }
  function indexedAssets(assets) {
    const unique = new Map(assets.map(asset => [asset.reference, asset]));
    return Array.from(unique.values(), asset => ({ ...asset, search: searchText(`${assetName(asset)} ${asset.filename}`) }))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || assetName(a).localeCompare(assetName(b), 'pl'));
  }
  function retryLoad() {
    if (state.busy || state.loading) return;
    // The pinned library may have been reassigned by another administrator.
    // Re-read that assignment before listing or enabling uploads in its folder.
    return state.options?.lessonLibrary || !state.repositoryReady
      ? open({ ...state.options }, true) : loadAssets(true);
  }
  async function loadAssets(refresh) {
    if (state.busy || !state.dialog.open || !state.repositoryReady) return;
    const session = state.session, request = ++state.request, input = context();
    state.loading = true; state.loadError = null; setStatus('Pobieranie listy obrazów…'); renderAssets();
    try {
      const assets = await root.ChemContentLibrary.listMedia({ ...input, refresh: Boolean(refresh), usage: input.scope === 'local' });
      if (!current(session) || request !== state.request) return;
      state.assets = indexedAssets(assets);
      const unknown = assets.some(asset => raster(asset) && typeof asset.hasThumbnail !== 'boolean');
      setStatus(unknown ? 'Nie udało się sprawdzić wszystkich miniatur. Kliknij „Odśwież”, aby spróbować ponownie.'
        : `${imageCount(state.assets.length)} w tej bibliotece.`, unknown);
    } catch (error) {
      if (!current(session) || request !== state.request) return;
      state.assets = []; state.loadError = error?.message || 'Nie udało się pobrać mediów.'; setStatus(state.loadError, true);
    } finally {
      if (current(session) && request === state.request) {
        state.loading = false;
        if (!flushThumbnailRefresh()) renderAssets();
      }
    }
  }
  function cleanupThumbnails() {
    state.render += 1; state.queue = []; state.observer?.disconnect(); state.observer = null;
    state.closeLightbox?.();
    state.thumbnails.forEach((url) => root.URL.revokeObjectURL(url)); state.thumbnails.clear();
  }
  function formatSize(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
    return `${(value / 1024 / 1024).toFixed(1)} MB`;
  }
  function renderAssets() {
    if (!state.dialog?.open) return;
    state.render += 1; state.queue = []; state.observer?.disconnect(); syncChrome();
    const grid = state.dialog.querySelector('.chem-media-grid');
    const pagination = state.dialog.querySelector('.chem-media-pagination'); pagination.replaceChildren();
    if (state.loading) {
      grid.replaceChildren(...Array.from({ length: 6 }, () => create('div', 'chem-media-card is-skeleton'))); return;
    }
    const query = searchText(state.query.trim());
    const assets = query ? state.assets.filter((asset) => asset.search.includes(query)) : state.assets;
    const pages = Math.max(1, Math.ceil(assets.length / PAGE_SIZE));
    state.page = Math.min(state.page, pages - 1);
    const visible = assets.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    grid.replaceChildren(...visible.map(mediaCard)); grid.scrollTop = 0;
    if (!visible.length) {
      const empty = create('div', 'chem-media-empty');
      empty.classList.toggle('is-error', Boolean(state.loadError));
      empty.append(create('span', '', state.loadError ? '!' : '▧'), create('strong', '', state.loadError ? 'Nie udało się wczytać biblioteki' : query ? 'Brak pasujących obrazów' : 'Ten folder jest pusty'),
        create('small', '', state.loadError || (query ? 'Zmień wyszukiwaną nazwę.' : 'Przeciągnij pierwszy obraz, wklej go lub wybierz plik.')));
      if (state.loadError) empty.append(button('Spróbuj ponownie', 'chem-media-retry', () => void retryLoad()));
      if (state.configurationRequired) {
        const configure = create('a', 'chem-media-retry chem-media-configure', 'Otwórz Biblioteki materiałów');
        configure.href = '/members/module/studio/admin/?tab=content'; empty.append(configure);
      }
      grid.append(empty);
    }
    const previous = button('←', '', () => changePage(-1));
    previous.disabled = state.page === 0; previous.setAttribute('aria-label', 'Poprzednia strona obrazów');
    const next = button('→', '', () => changePage(1));
    next.disabled = state.page >= pages - 1; next.setAttribute('aria-label', 'Następna strona obrazów');
    const count = create('span', '', `${assets.length ? state.page * PAGE_SIZE + 1 : 0}–${Math.min((state.page + 1) * PAGE_SIZE, assets.length)} z ${assets.length}`);
    count.setAttribute('aria-live', 'polite'); pagination.append(previous, count, next);
    observeThumbnails(); flushThumbnailRefresh();
  }
  function changePage(delta) {
    state.page += delta; renderAssets();
    const buttons = Array.from(state.dialog.querySelectorAll('.chem-media-pagination button'));
    (buttons[delta > 0 ? 1 : 0]?.disabled ? buttons.find(node => !node.disabled) : buttons[delta > 0 ? 1 : 0])?.focus({ preventScroll: true });
  }
  function draftUses(asset) {
    return state.scope === 'local' && state.repositoryId === state.ownerRepositoryId
      ? state.options?.draftUsage?.get(asset.reference) || 0 : 0;
  }
  function mediaCard(asset) {
    const card = create('article', 'chem-media-card');
    card.dataset.reference = asset.reference;
    const thumb = button('', 'chem-media-thumb', () => openLightbox(asset));
    thumb.dataset.mediaThumb = '1'; thumb.dataset.reference = asset.reference; thumb.dataset.sha = asset.sha || '';
    thumb.dataset.preview = previewKind(asset);
    thumb.setAttribute('aria-label', `Podgląd: ${assetName(asset)}`);
    const copy = create('div', 'chem-media-card-copy');
    const title = create('strong', '', assetName(asset)); title.title = `${assetName(asset)}\n${asset.filename}`;
    copy.append(title, create('small', '', `${formatSize(asset.size)} · ${(asset.mimeType || '').replace('image/', '').toUpperCase()}`));
    if (raster(asset)) {
      copy.append(create('small', 'chem-media-thumbnail-state', isWriting(asset) ? 'Zapisywanie miniatury…'
        : asset.hasThumbnail ? 'Miniatura gotowa' : asset.hasThumbnail === false ? 'Podgląd z oryginału · bez miniatury' : 'Stan miniatury nieznany'));
    }
    const uses = draftUses(asset);
    if (uses || asset.usageCount > 0) {
      const labels = [];
      if (uses) labels.push(`W szkicu ×${uses}`);
      if (asset.usageCount > 0) labels.push(`W zapisanej wersji ×${asset.usageCount}`);
      copy.append(create('small', 'chem-media-usage', labels.join(' · ')));
    }
    const actions = create('div', 'chem-media-actions');
    if (typeof state.options?.onSelect === 'function') {
      const select = button(state.options.selectLabel || 'Wybierz', 'chem-media-select', () => selectAsset(asset)); select.disabled = state.busy;
      select.setAttribute('aria-label', `${state.options.selectLabel || 'Wybierz obraz'}: ${assetName(asset)}`); actions.append(select);
    }
    const rename = button('Zmień nazwę', 'chem-media-rename', () => editName(asset, copy));
    const remove = button('Usuń', 'chem-media-remove', () => void deleteAsset(asset));
    rename.setAttribute('aria-label', `Zmień nazwę obrazu: ${assetName(asset)}`); remove.setAttribute('aria-label', `Usuń obraz: ${assetName(asset)}`);
    if (asset.hasThumbnail === false && raster(asset) && !isWriting(asset) && root.ChemContentLibrary.createMediaThumbnail) {
      const generate = button('Utwórz miniaturę', 'chem-media-generate', () => void createAssetThumbnails([asset]));
      generate.disabled = state.busy; actions.append(generate);
    }
    rename.disabled = remove.disabled = state.busy; actions.append(rename, remove);
    card.append(thumb, copy, actions); return card;
  }
  function editName(asset, copy) {
    if (state.busy || copy.querySelector('form')) return;
    root.clearTimeout(state.searchTimer); state.searchTimer = 0;
    const form = create('form', 'chem-media-name-form');
    const label = create('label', '', 'Nazwa w bibliotece'); const input = create('input');
    input.value = assetName(asset); input.maxLength = 120; input.required = true; label.append(input);
    const save = button('Zapisz', '', () => {}); save.type = 'submit';
    const finish = () => { renderAssets(); focusAsset(asset.reference, '.chem-media-rename'); };
    const errorText = create('small', 'chem-media-name-error'); errorText.setAttribute('role', 'alert'); errorText.hidden = true;
    form.append(label, create('small', '', 'Odwołania do obrazu pozostaną bez zmian.'), errorText, save,
      button('Anuluj', '', finish));
    input.addEventListener('keydown', event => { if (event.key === 'Escape' && !state.busy) { event.preventDefault(); event.stopPropagation(); finish(); } });
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); if (state.busy || !input.value.trim()) return;
      if (input.value.trim() === assetName(asset)) { finish(); return; }
      const session = state.session, folder = context(); state.busy = true; save.disabled = true; syncChrome();
      input.disabled = true; save.textContent = 'Zapisywanie…'; errorText.hidden = true; input.removeAttribute('aria-invalid');
      let renamed = false;
      try {
        const saved = await root.ChemContentLibrary.renameMedia({ ...folder, reference: asset.reference, expectedSha: asset.sha, displayName: input.value.trim() });
        if (!current(session) || !sameContext(folder)) return;
        state.assets = indexedAssets(state.assets.map((entry) => entry.reference === asset.reference ? { ...entry, displayName: saved.displayName } : entry));
        renamed = true; setStatus('Nazwa obrazu została zmieniona.');
      } catch (error) {
        if (current(session)) {
          errorText.textContent = error?.message || 'Nie udało się zmienić nazwy. Spróbuj ponownie.';
          errorText.hidden = false; input.setAttribute('aria-invalid', 'true'); setStatus(errorText.textContent, true);
        }
      } finally {
        if (current(session)) {
          state.busy = false; input.disabled = false; save.textContent = 'Zapisz';
          if (renamed) finish();
          else { syncChrome(); input.focus({ preventScroll: true }); }
        }
      }
    });
    copy.replaceChildren(form); input.focus(); input.select();
  }
  function focusAsset(reference, selector = '.chem-media-thumb') {
    const card = Array.from(state.dialog.querySelectorAll('.chem-media-card')).find(node => node.dataset.reference === reference);
    (card?.querySelector(selector) || state.dialog.querySelector('.chem-media-search input'))?.focus({ preventScroll: true });
  }
  function selectAsset(asset) {
    if (!state.dialog.open || state.selected || state.busy) return;
    state.selected = true;
    const callback = state.options?.onSelect, selected = { ...asset, ...context() };
    state.dialog.close(); callback?.(selected);
  }
  async function deleteAsset(asset) {
    if (state.busy) return;
    const uses = draftUses(asset);
    const warning = uses ? `Obraz występuje w bieżącym szkicu ${uses}×. Po usunięciu pliku przestanie się wyświetlać${asset.usageCount > 0 ? ' również w zapisanej wersji' : ''}. `
      : asset.usageCount > 0 ? `Obraz jest używany ${asset.usageCount}× w materiale. `
      : state.scope === 'shared' ? 'Obraz może być używany w wielu materiałach. ' : '';
    if (!root.confirm(`${warning}Usunąć „${assetName(asset)}” razem z miniaturą, jeśli istnieje? Poprzednia wersja pozostanie w historii repozytorium.`)) return;
    const session = state.session, folder = context(), onDelete = state.options?.onDelete;
    const visible = Array.from(state.dialog.querySelectorAll('.chem-media-card')).map(node => node.dataset.reference);
    const index = visible.indexOf(asset.reference), nextReference = visible[index + 1] || visible[index - 1];
    let deleted = false;
    state.busy = true; renderAssets(); setStatus('Usuwanie obrazu…');
    try {
      await root.ChemContentLibrary.removeMedia({ ...folder, reference: asset.reference, expectedSha: asset.sha });
      if (!current(session) || !sameContext(folder)) return;
      state.assets = state.assets.filter((entry) => entry.reference !== asset.reference);
      deleted = true; setStatus('Obraz i jego miniatura zostały usunięte.'); onDelete?.(asset);
    } catch (error) { if (current(session)) setStatus(error?.message || 'Nie udało się usunąć obrazu.', true); }
    finally { if (current(session)) { state.busy = false; renderAssets(); focusAsset(deleted ? nextReference : asset.reference, deleted ? '.chem-media-thumb' : '.chem-media-remove'); } }
  }

  async function createAssetThumbnails(assets, bulk = false) {
    if (state.busy || state.loading || !assets.length) return;
    const session = state.session, input = context(), job = { cancelled: false };
    const valid = () => current(session) && sameContext(input);
    const running = () => valid() && !job.cancelled;
    state.busy = true; state.thumbnailJob = job; syncChrome();
    let completed = 0, existing = 0, recovered = 0;
    const failures = new Map();
    const uncertain = [];
    try {
      // Check the whole directory once, without re-reading the lesson body.
      // Only process the revisions the author actually confirmed.
      let latest;
      if (bulk) {
        setStatus('Sprawdzanie miniatur w folderze…');
        const fresh = await root.ChemContentLibrary.listMedia({ ...input, refresh: true });
        if (!valid()) return;
        latest = new Map(fresh.map(asset => [asset.reference, asset]));
      }
      for (const [index, asset] of assets.entries()) {
        if (!running()) break;
        const key = thumbnailWriteKey(input, asset);
        if (pendingThumbnails.has(key)) continue;
        try {
          const currentAsset = latest ? latest.get(asset.reference) : asset;
          if (!currentAsset || currentAsset.sha !== asset.sha || !asset.sha) {
            throw new Error('Zmieniono plik. Odśwież bibliotekę.');
          }
          if (currentAsset.hasThumbnail === true) {
            existing++; markThumbnailSaved(asset); continue;
          }
          if (currentAsset.hasThumbnail !== false) throw new Error('Nie udało się sprawdzić folderu miniatur. Odśwież bibliotekę.');
          setStatus(`Tworzenie miniatury ${index + 1}/${assets.length} · ${assetName(asset)}…`);
          const blob = await root.ChemContentLibrary.readMediaBlob({ ...input, reference: asset.reference }, { revision: asset.sha });
          if (!running()) break;
          const prepared = await prepareThumbnail(blob);
          if (!running()) break;
          if (!prepared.thumbnailBase64) throw new Error(prepared.error || 'Nie udało się utworzyć miniatury.');
          pendingThumbnails.set(key, input);
          let result;
          try {
            result = await root.ChemContentLibrary.createMediaThumbnail({ ...input, reference: asset.reference, expectedSha: asset.sha, thumbnailBase64: prepared.thumbnailBase64 });
          } catch (error) {
            if (error?.status >= 500 || error?.status === 409) uncertain.push(asset);
            throw error;
          } finally {
            pendingThumbnails.delete(key);
            if (!valid()) requestThumbnailRefresh(input);
          }
          if (!valid()) return;
          if (result?.hasThumbnail !== true || result.thumbnailSaved === false
            || (result.reference && result.reference !== asset.reference) || (result.sha && result.sha !== asset.sha)) {
            throw new Error('Brak potwierdzenia zapisu. Odśwież bibliotekę.');
          }
          if (result.created === false) existing++;
          else completed++;
          markThumbnailSaved(asset);
        } catch (error) {
          failures.set(asset, `„${assetName(asset)}” · ${error?.message || 'Nie udało się utworzyć miniatury.'}`);
          if ([401, 403, 429].includes(error?.status)) { job.cancelled = true; break; }
        }
      }
      if (uncertain.length && valid()) {
        setStatus('Sprawdzanie zapisów bez potwierdzenia…');
        // A timeout can occur after a successful commit. Reconcile all ambiguous
        // writes with a single read and never resubmit a mutation automatically.
        const fresh = await root.ChemContentLibrary.listMedia({ ...input, refresh: true }).catch(() => null);
        if (!valid()) return;
        const confirmed = new Map(fresh?.filter(item => item.hasThumbnail === true).map(item => [item.reference, item.sha]));
        for (const asset of uncertain) {
          if (confirmed.get(asset.reference) === asset.sha) { recovered++; failures.delete(asset); markThumbnailSaved(asset); }
        }
      }
      const progress = `Gotowe ${completed + existing + recovered}/${assets.length}.`;
      const summary = (existing ? ` Już istniało ${existing}.` : '') + (recovered ? ` Potwierdzone po odświeżeniu · ${recovered}.` : '');
      const errors = failures.size ? ` Błędy: ${failures.size}. ${failures.values().next().value}` : '';
      if (valid()) setStatus(`${job.cancelled ? 'Zatrzymano. ' : ''}${progress}${summary}${errors}`, Boolean(failures.size));
    } catch (error) {
      if (valid()) setStatus(`Nie udało się sprawdzić miniatur. ${error?.message || 'Odśwież bibliotekę.'}`, true);
    } finally {
      if (valid()) {
        state.busy = false; state.thumbnailJob = null;
        const grid = state.dialog.querySelector('.chem-media-grid'), scroll = grid.scrollTop;
        renderAssets(); grid.scrollTop = scroll;
      }
    }
  }
  function markThumbnailSaved(asset) {
    // The original SHA identifies which derivative was saved. Keep existing
    // cards, focus, scroll and pending thumbnail reads intact during a bulk job.
    asset.hasThumbnail = true;
    const card = Array.from(state.dialog.querySelectorAll('.chem-media-card')).find(node =>
      node.dataset.reference === asset.reference && node.querySelector('[data-media-thumb]')?.dataset.sha === (asset.sha || ''));
    if (card) {
      let label = card.querySelector('.chem-media-thumbnail-state');
      if (!label) { label = create('small', 'chem-media-thumbnail-state'); card.querySelector('.chem-media-card-copy').append(label); }
      label.textContent = 'Miniatura gotowa'; card.querySelector('.chem-media-generate')?.remove();
    }
  }
  function requestThumbnailRefresh(input) {
    if (!state.dialog?.open || !sameContext(input)) return;
    state.thumbnailRefresh = { session: state.session, input };
    flushThumbnailRefresh();
  }
  function flushThumbnailRefresh() {
    const pending = state.thumbnailRefresh;
    if (!pending) return false;
    if (!current(pending.session) || !sameContext(pending.input)) { state.thumbnailRefresh = null; return false; }
    if (state.busy || state.loading || !state.repositoryReady || state.dialog.querySelector('.chem-media-name-form')) return false;
    // Wait for an older list request to settle before forcing another one: the
    // client intentionally deduplicates in-flight reads even with refresh=true.
    state.thumbnailRefresh = null; void loadAssets(true); return true;
  }
  function observeThumbnails() {
    const generation = state.render, input = context(), session = state.session;
    const enqueue = (thumb) => { state.queue.push({ thumb, generation, input, session }); drainThumbnails(); };
    const thumbs = state.dialog.querySelectorAll('[data-media-thumb]');
    if (!root.IntersectionObserver) { thumbs.forEach(enqueue); return; }
    const observer = new root.IntersectionObserver((entries) => {
      if (generation !== state.render) return;
      entries.forEach((entry) => { if (entry.isIntersecting) { observer.unobserve(entry.target); enqueue(entry.target); } });
    }, { root: state.dialog.querySelector('.chem-media-grid'), rootMargin: '80px' });
    state.observer = observer; thumbs.forEach((thumb) => observer.observe(thumb));
  }
  function drainThumbnails() {
    while (state.active < THUMB_CONCURRENCY && state.queue.length) {
      const job = state.queue.shift();
      if (!current(job.session) || job.generation !== state.render || !job.thumb.isConnected) continue;
      state.active += 1;
      void loadThumbnail(job).finally(() => { state.active -= 1; drainThumbnails(); });
    }
  }
  async function smallThumbnail(blob) {
    if (!root.createImageBitmap || blob.type === 'image/svg+xml') return blob;
    let bitmap;
    try {
      bitmap = await root.createImageBitmap(blob);
      const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
      const canvas = root.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve) => canvas.toBlob((value) => resolve(value || blob), 'image/webp', .78));
    } catch { return blob; }
    finally { bitmap?.close(); }
  }
  async function loadThumbnail({ thumb, generation, input, session }) {
    const valid = () => current(session) && generation === state.render && thumb.isConnected;
    const key = `${JSON.stringify(input)}:${thumb.dataset.reference}:${thumb.dataset.sha}:${thumb.dataset.preview}`;
    try {
      let url = state.thumbnails.get(key);
      if (!url) {
        const original = thumb.dataset.preview === 'original';
        const blob = await root.ChemContentLibrary.readMediaBlob({ ...input, reference: thumb.dataset.reference,
          ...(original ? {} : { variant: 'thumbnail' }) }, original ? { revision: thumb.dataset.sha } : {});
        if (!valid()) return;
        const small = thumb.dataset.preview === 'ready' && blob.type === 'image/webp' ? blob : await smallThumbnail(blob);
        if (!valid()) return;
        url = root.URL.createObjectURL(small); state.thumbnails.set(key, url);
        while (state.thumbnails.size > PAGE_SIZE * 3) {
          const oldest = state.thumbnails.keys().next().value;
          root.URL.revokeObjectURL(state.thumbnails.get(oldest)); state.thumbnails.delete(oldest);
        }
      } else { state.thumbnails.delete(key); state.thumbnails.set(key, url); }
      if (!valid()) return;
      const image = create('img'); image.src = url; image.alt = ''; image.decoding = 'async';
      image.onerror = () => { thumb.replaceChildren(); thumb.classList.add('is-error'); };
      thumb.replaceChildren(image);
    } catch { if (valid()) thumb.classList.add('is-error'); }
  }
  async function openLightbox(asset, { bypassCache = false } = {}) {
    state.closeLightbox?.();
    const pendingSearch = Boolean(state.searchTimer); root.clearTimeout(state.searchTimer); state.searchTimer = 0;
    const session = state.session, input = context();
    const lightbox = create('div', 'chem-media-lightbox');
    const backdrop = create('div', 'chem-media-lightbox-backdrop');
    const content = create('div', 'chem-media-lightbox-content');
    content.setAttribute('role', 'dialog'); content.setAttribute('aria-modal', 'true'); content.setAttribute('aria-labelledby', 'chem-media-lightbox-title');
    const wrap = create('div', 'chem-media-lightbox-img-wrap', 'Ładowanie podglądu…');
    const details = create('div', 'chem-media-lightbox-details');
    const title = create('strong', '', assetName(asset)); title.id = 'chem-media-lightbox-title';
    details.append(title, create('small', '', `${formatSize(asset.size)} · ${asset.reference}`));
    const status = create('small', 'chem-media-lightbox-status'); status.setAttribute('role', 'status'); details.append(status);
    const urls = new Set(), previousFocus = root.document.activeElement;
    const shell = state.dialog.querySelector('.chem-media-shell'), wasInert = shell.inert; shell.inert = true;
    let shownUrl = '', fullReady = false, fullFailed = false;
    const valid = () => current(session) && lightbox.isConnected;
    const release = url => { if (urls.delete(url)) root.URL.revokeObjectURL(url); };
    const close = () => {
      lightbox.remove(); urls.forEach(release); state.closeLightbox = null; shell.inert = wasInert;
      if (state.dialog.open) {
        if (pendingSearch) renderAssets();
        if (previousFocus?.isConnected && !pendingSearch) previousFocus.focus({ preventScroll: true });
        else focusAsset(asset.reference);
      }
    };
    state.closeLightbox = close;
    const closeButton = button('×', 'chem-media-lightbox-close', close); closeButton.setAttribute('aria-label', 'Zamknij podgląd');
    const retry = button('Spróbuj ponownie', 'chem-media-lightbox-retry', () => void openLightbox(asset, { bypassCache: true })); retry.hidden = true; details.append(retry);
    backdrop.addEventListener('click', close); content.append(closeButton, wrap, details);
    if (typeof state.options?.onSelect === 'function') details.append(button(state.options.selectLabel || 'Wybierz obraz', 'chem-media-select', () => selectAsset(asset)));
    lightbox.append(backdrop, content); state.dialog.append(lightbox); closeButton.focus();
    lightbox.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(lightbox.querySelectorAll('button')).filter(node => !node.hidden && !node.disabled);
      const first = controls[0], last = controls.at(-1);
      if ((!event.shiftKey && root.document.activeElement === last) || (event.shiftKey && root.document.activeElement === first)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus();
      }
    });
    const showBlob = async (blob, { thumbnail = false } = {}) => {
      if (!valid() || (thumbnail && fullReady)) return;
      const url = root.URL.createObjectURL(blob); urls.add(url);
      const image = create('img'); image.alt = assetName(asset); image.decoding = 'async'; image.src = url;
      try {
        // Keep the small image visible until the original has decoded, avoiding a blank frame.
        if (image.decode) await image.decode();
        if (!valid() || (thumbnail && fullReady)) { release(url); return; }
        if (!thumbnail) fullReady = true;
        release(shownUrl); shownUrl = url; wrap.replaceChildren(image);
        status.textContent = thumbnail ? (fullFailed ? 'Wyświetlono miniaturę. Pełne zdjęcie jest niedostępne.' : 'Podgląd miniatury · wczytywanie pełnego zdjęcia…') : '';
      } catch {
        release(url);
        if (valid() && !thumbnail) {
          fullFailed = true;
          if (!wrap.querySelector('img')) wrap.textContent = 'Nie udało się wyświetlić zdjęcia.';
          status.textContent = 'Pełne zdjęcie jest niedostępne. Możesz ponowić wczytywanie.';
          retry.hidden = false;
        }
      }
    };
    try {
      const cached = !bypassCache && state.thumbnails.get(`${JSON.stringify(input)}:${asset.reference}:${asset.sha || ''}:${previewKind(asset)}`);
      if (cached) {
        const preview = create('img'); preview.src = cached; preview.alt = assetName(asset); wrap.replaceChildren(preview);
        status.textContent = 'Podgląd miniatury · wczytywanie pełnego zdjęcia…';
      }
      // Without a cached card, request a small preview as well. A failed full image
      // must not erase a working thumbnail; a late thumbnail never replaces the full one.
      if (!cached && asset.hasThumbnail !== false) void root.ChemContentLibrary.readMediaBlob({ ...input, reference: asset.reference, variant: 'thumbnail' }, { bypassCache })
        .then(blob => showBlob(blob, { thumbnail: true })).catch(() => {});
      const blob = await root.ChemContentLibrary.readMediaBlob({ ...input, reference: asset.reference }, { bypassCache });
      await showBlob(blob);
    } catch {
      fullFailed = true;
      if (valid()) {
        if (!wrap.querySelector('img')) wrap.textContent = 'Nie udało się wczytać podglądu. Zamknij i spróbuj ponownie.';
        status.textContent = 'Pełne zdjęcie jest niedostępne. Możesz ponowić wczytywanie.';
        retry.hidden = false;
      }
    }
  }

  function safeFilename(file) {
    const dot = file.name.lastIndexOf('.');
    const rawStem = dot > 0 ? file.name.slice(0, dot) : 'obraz';
    // Clipboard images can retain the original name after conversion to PNG.
    const extension = ({
      'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
      'image/gif': 'gif', 'image/svg+xml': 'svg'
    })[file.type] || '';
    const stem = rawStem.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'obraz';
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    return `${stem}-${suffix}.${extension}`;
  }

  function fileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new root.FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'));
      reader.readAsDataURL(file);
    });
  }

  function imageFiles(data) {
    const files = Array.from(data?.files || []).filter((file) => file.type.startsWith('image/'));
    return files.length ? files : Array.from(data?.items || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile()).filter(Boolean);
  }

  async function decodeImage(file) {
    if (root.createImageBitmap) {
      try { return await root.createImageBitmap(file); }
      catch { /* Some formats still decode through an HTML image. */ }
    }
    const image = create('img');
    if (!image.decode) throw new Error('Nie można odczytać obrazu.');
    const url = root.URL.createObjectURL(file);
    try { image.src = url; await image.decode(); return image; }
    finally { root.URL.revokeObjectURL(url); }
  }

  let webpEncoder;
  async function encodeThumbnail(canvas, quality) {
    const native = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality)).catch(() => null);
    if (native?.type === 'image/webp' && native.size) return native;
    // Canvas may silently return PNG for an unsupported MIME type. Keep a
    // single on-demand WebP encoder and the same file format on all devices.
    if (!webpEncoder) {
      webpEncoder = Promise.all([import('/assets/build/webp/webp_enc.js'), import('/assets/build/webp/meta.js')])
        .then(async ([module, meta]) => ({ encoder: await module.default(), options: meta.defaultOptions }))
        .catch(error => { webpEncoder = null; throw error; });
    }
    const { encoder, options } = await webpEncoder;
    const { width, height } = canvas;
    const bytes = encoder.encode(canvas.getContext('2d').getImageData(0, 0, width, height).data,
      width, height, { ...options, quality: Math.round(quality * 100) });
    if (!bytes?.length) throw new Error('Nie można zapisać obrazu WebP.');
    return new root.Blob([bytes], { type: 'image/webp' });
  }

  // The inline editors and the modal share validation, naming and storage.
  async function prepareThumbnail(file, generate = true) {
    if (file.type === 'image/svg+xml') return {};
    let bitmap, timer;
    const dimensions = {};
    try {
      bitmap = await decodeImage(file);
      const width = bitmap.naturalWidth || bitmap.width, height = bitmap.naturalHeight || bitmap.height;
      if (!width || !height) return {};
      Object.assign(dimensions, { width, height });
      if (!generate) return dimensions;
      const canvas = root.document.createElement('canvas');
      const timeout = new Promise((_, reject) => {
        timer = root.setTimeout(() => reject(new Error('Nie udało się przygotować miniatury.')), 15000);
      });
      for (const [limit, quality] of [[480, .76], [360, .68], [240, .6]]) {
        const scale = Math.min(1, limit / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const thumbnail = await Promise.race([encodeThumbnail(canvas, quality), timeout]);
        if (thumbnail.size <= 256 * 1024) return { width, height, thumbnailBase64: await fileBase64(thumbnail) };
      }
      return { ...dimensions, error: 'Miniatura przekracza 256 KiB.' };
    } catch { return { ...dimensions, error: 'Nie udało się przetworzyć obrazu. Spróbuj ponownie po odświeżeniu strony.' }; }
    finally { root.clearTimeout(timer); bitmap?.close?.(); }
  }

  async function uploadImage(file, options = {}) {
    if (!file || !ACCEPTED.has(file.type) || file.size <= 0 || file.size > MAX_BYTES) {
      throw new Error('Wybierz obraz PNG, JPG, WebP, GIF lub SVG o rozmiarze do 4 MB.');
    }
    const filename = safeFilename(file);
    if (options.scope === 'local' && (!options.materialKind || !options.materialId)) throw new Error('Nie wybrano materiału dla obrazu.');
    const scope = options.scope === 'local' ? 'local' : 'shared';
    const createThumbnails = file.type === 'image/svg+xml' ? false : await chooseThumbnails(options);
    if (createThumbnails === null || (options.current && !options.current())) {
      const error = new Error('Dodawanie obrazów anulowano.'); error.code = 'MEDIA_UPLOAD_CANCELLED'; throw error;
    }
    const [contentBase64, prepared] = await Promise.all([fileBase64(file), prepareThumbnail(file, createThumbnails)]);
    if (options.current && !options.current()) { const error = new Error('Zmieniono materiał. Dodawanie obrazu anulowano.'); error.code = 'MEDIA_UPLOAD_CANCELLED'; throw error; }
    const asset = await root.ChemContentLibrary.uploadMedia({
      scope, materialKind: scope === 'local' ? options.materialKind : '',
      materialId: scope === 'local' ? options.materialId : '',
      filename, contentBase64, mimeType: file.type,
      ...(prepared.thumbnailBase64 ? { thumbnailBase64: prepared.thumbnailBase64 } : {}),
      repositoryId: options.repositoryId || ''
    });
    return { ...asset, hasThumbnail: asset.thumbnailSaved === true, width: prepared.width, height: prepared.height, filename: asset.filename || filename, reference: asset.reference || asset.ref || `${scope === 'shared' ? 'assets/shared' : options.materialKind === 'question_bank' ? 'bank-photos' : 'photos'}/${filename}` };
  }

  async function uploadFiles(rawFiles) {
    const files = Array.from(rawFiles || []);
    if (!files.length || !state.dialog?.open || state.busy || state.loading || !state.repositoryReady) return;
    const invalid = files.find((file) => !ACCEPTED.has(file.type) || file.size <= 0 || file.size > MAX_BYTES);
    if (invalid) { setStatus(`„${invalid.name}” ma nieobsługiwany format albo przekracza 4 MB.`, true); return; }
    const session = state.session, input = context(); state.busy = true; syncChrome();
    let added = 0, missed = 0, failure = '', cancelled = false;
    try {
      const createThumbnails = files.some(file => file.type !== 'image/svg+xml') ? await chooseThumbnails({ ...input, lessonLibrary: Boolean(state.options?.lessonLibrary || state.options?.lessonPicker) }) : false;
      if (createThumbnails === null) { cancelled = true; return; }
      for (const file of files) {
        if (!current(session)) break;
        setStatus(`Wysyłanie ${added + 1}/${files.length}: ${file.name}…`);
        const asset = await uploadImage(file, { ...input, createThumbnails, current: () => current(session) && sameContext(input) }); added += 1;
        if (createThumbnails && file.type !== 'image/svg+xml' && !asset.hasThumbnail) missed++;
        if (current(session)) state.assets = indexedAssets([...state.assets, asset]);
        else requestThumbnailRefresh(input);
      }
    } catch (error) { failure = error?.message || 'Nie udało się wysłać obrazu.'; }
    finally {
      if (current(session)) {
        state.busy = false; state.page = 0; state.query = ''; state.dialog.querySelector('.chem-media-search input').value = '';
        const message = cancelled ? 'Dodawanie obrazów anulowano.' : failure ? `Dodano ${added}/${files.length}. ${failure}`
          : `Dodano ${imageCount(added)}.${state.options?.onSelect && !missed ? ' Wybierz obraz, aby wstawić go do materiału.' : ''}`;
        setStatus(message + (missed ? ` Brakujące miniatury · ${missed}. Oryginały są dostępne. Wybierz „Uzupełnij miniatury”.` : ''), Boolean(failure || missed));
        renderAssets();
      }
    }
  }
  async function open(options = {}, refreshRepositories = false) {
    if (options.lessonLibrary) options = { ...options, scope: 'shared', materialKind: '', materialId: '', repositoryId: '', lockLocal: false };
    if (options.lockLocal && (!options.materialKind || !options.materialId)) throw new Error('Zapisz szkic materiału przed otwarciem biblioteki obrazów.');
    const dialog = ensureDialog();
    if (state.thumbnailJob) state.thumbnailJob.cancelled = true;
    state.thumbnailJob = null; state.thumbnailRefresh = null;
    cleanupThumbnails(); root.clearTimeout(state.searchTimer); state.searchTimer = 0;
    const session = ++state.session; state.request += 1;
    state.options = { ...options }; state.selected = false; state.busy = false; state.loading = true; state.loadError = null; state.repositoryReady = false; state.configurationRequired = false;
    state.repositoryId = options.repositoryId || ''; state.ownerRepositoryId = state.repositoryId; state.sharedRepositoryId = '';
    state.scope = options.lockLocal ? 'local' : options.scope === 'shared' ? 'shared' : options.materialKind && options.materialId ? 'local' : 'shared';
    state.query = ''; state.assets = []; state.page = 0; state.repositories = [];
    dialog.querySelector('.chem-media-drop').classList.remove('is-dragging');
    dialog.querySelector('.chem-media-repository select').replaceChildren();
    dialog.querySelector('.chem-media-search input').value = '';
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('.chem-media-search input').focus({ preventScroll: true });
    setStatus('Wczytywanie repozytoriów…'); renderAssets();
    try {
      const repositories = await root.ChemContentLibrary.repositories({ refresh: Boolean(options.lessonLibrary || refreshRepositories) });
      if (!current(session)) return;
      if (options.lessonLibrary) {
        const assigned = repositories.filter(repo => repo.lessonMedia === true);
        const error = assigned.length > 1 ? 'W ustawieniach przypisano więcej niż jedną bibliotekę obrazów lekcji. Wskaż jedną.'
          : !assigned.length ? 'Nie przypisano biblioteki obrazów lekcji. Otwórz Biblioteki materiałów, zaznacz „Biblioteka obrazów lekcji” przy wybranej pozycji i opublikuj konfigurację.'
            : assigned[0].configured === false ? 'Przypisana biblioteka obrazów lekcji nie ma działającego połączenia. Sprawdź jej konfigurację w Bibliotekach materiałów.' : '';
        if (error) { state.configurationRequired = true; throw new Error(error); }
        state.repositories = assigned; state.repositoryId = assigned[0].id;
      } else state.repositories = repositories.filter((repo) => repo.configured !== false);
      if (!state.repositoryId || state.repositoryId === 'default') state.repositoryId = state.repositories.find((repo) => repo.default)?.id || state.repositories[0]?.id || '';
      state.ownerRepositoryId = state.repositoryId;
      if (options.lessonPicker) {
        try {
          state.sharedRepositoryId = lessonImageRepository(repositories, state.ownerRepositoryId, 'shared').id;
        } catch (error) {
          if (state.scope === 'shared') { state.configurationRequired = true; throw error; }
        }
        if (state.scope === 'shared') state.repositoryId = state.sharedRepositoryId;
      }
      if (!state.repositories.some((repo) => repo.id === state.repositoryId)) throw new Error('Wybrane repozytorium jest niedostępne.');
      const select = dialog.querySelector('.chem-media-repository select');
      select.replaceChildren(...state.repositories.map((repo) => { const option = create('option', '', repo.label || repo.id); option.value = repo.id; return option; }));
      select.value = state.repositoryId;
      state.repositoryReady = true;
      // When a write is in flight its completion will force a fresh listing.
      await loadAssets(refreshRepositories || !Array.from(pendingThumbnails.values()).some(sameContext));
    } catch (error) {
      if (current(session)) { state.loading = false; state.loadError = error?.message || 'Nie udało się wczytać repozytoriów.'; renderAssets(); setStatus(state.loadError, true); }
    }
  }
  root.ChemMediaManager = Object.freeze({ open, uploadImage, imageFiles, chooseThumbnails, lessonImageRepository, prepareThumbnail });
})(typeof globalThis !== 'undefined' ? globalThis : window);
