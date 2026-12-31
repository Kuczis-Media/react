(function initializeExamBuilder() {
  'use strict';

  const modelApi = window.ChemExamStudioModel;
  const library = window.ChemContentLibrary;
  const pagedListApi = window.ChemStudioPagedList;
  const DRAFT_KEY = 'chemdisk.studio.exam.v1';
  const OWNER_KEY = `${DRAFT_KEY}.owner`;
  const BANK_KEY = 'chemdisk.studio.question-bank.v1';
  const TYPE_LABELS = {
    single_choice: 'Jedna odpowiedź',
    multiple_choice: 'Wiele odpowiedzi',
    true_false: 'Prawda / fałsz',
    short_text: 'Krótka odpowiedź',
    number: 'Liczba', slider: 'Suwak liczbowy', hotspot: 'Zaznacz na obrazku',
    matching: 'Dopasowywanie',
    ordering: 'Ustalanie kolejności',
    fill_blanks: 'Uzupełnianie luk',
    open_answer: 'Pytanie otwarte'
  };
  const TAB_LABELS = {
    information: 'Informacje', questions: 'Pytania', bank: 'Bank pytań', display: 'Wyświetlanie',
    navigation: 'Nawigacja', time: 'Czas', randomization: 'Losowanie', scoring: 'Punktacja',
    attempts: 'Próby', access: 'Dostęp', security: 'Bezpieczeństwo', results: 'Wyniki', review: 'Sprawdzanie', reports: 'Raporty'
  };
  const AUTHORING_STEPS = ['information', 'questions', 'time', 'scoring', 'attempts', 'access', 'results'];
  const byId = (id) => document.getElementById(id);
  const elements = {};
  const state = {
    initialized: false,
    loaded: false,
    activationPromise: null,
    tab: 'information',
    exam: null,
    bank: null,
    selectedQuestionId: '',
    selectedBankQuestionId: '',
    repositories: [],
    repositoryId: '',
    assets: [],
    remoteSha: '',
    remoteExamId: '',
    savedDefinition: '',
    bankSha: '',
    savedBank: '',
    conflict: null,
    bankDirty: false,
    saving: false,
    report: null,
    reportLoading: false,
    aiGrading: false,
    attemptReport: null,
    reviewQueue: null,
    reviewLoading: false,
    reviewQuery: '',
    reviewFilter: 'pending',
    reviewUser: null,
    attemptLoading: false,
    attemptRequest: 0,
    gradeDrafts: new Map(),
    gradingBusy: false,
    users: [],
    usersPage: 0,
    usersHasMore: true,
    usersTotal: null,
    usersLoading: false,
    usersLoadAllRequested: false,
    usersPromise: null,
    usersError: '',
    userQuery: '',
    userSearchTimer: 0,
    libraryPaging: pagedListApi?.createState(),
    mediaUploading: false,
    mediaTarget: 'question',
    mediaObjectUrls: [],
    questionPaging: pagedListApi?.createState(12),
    questionQuery: '',
    bankQuery: '',
    questionCatalogOpen: true,
    questionSettingsOpen: false
  };

  function create(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function readDraft(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; }
    catch { return fallback; }
  }

  function saveDrafts() {
    if (!state.exam || !state.bank) return;
    const dirty = hasUnsavedExamChanges();
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(state.exam));
      localStorage.setItem(OWNER_KEY, JSON.stringify({ draftId: state.exam.examId, id: state.remoteExamId, sha: state.remoteSha, repositoryId: state.repositoryId, dirty, bankDirty: state.bankDirty, bankSha: state.bankSha }));
      localStorage.setItem(BANK_KEY, JSON.stringify(state.bank));
    } catch (_) {
      elements.status.classList.add('is-error');
      elements.status.textContent = 'Brakuje miejsca na lokalny szkic. Pobierz kopię przed zamknięciem karty.';
    }
    if (elements.badge) updateSaveBadge(dirty);
  }

  function definitionSignature(exam = state.exam) {
    return JSON.stringify(modelApi.createExam(exam));
  }

  function hasUnsavedExamChanges() {
    return Boolean(state.exam && definitionSignature() !== state.savedDefinition);
  }

  function examNotice(title, message, type = 'success') {
    elements.status.classList.toggle('is-error', type === 'error');
    elements.status.textContent = message;
    document.dispatchEvent(new CustomEvent('studio-exam-notice', { detail: { title, message, type } }));
  }

  function updateSaveBadge(examDirty = hasUnsavedExamChanges()) {
    const dirty = examDirty || state.bankDirty;
    elements.badge.textContent = state.saving ? 'Zapisywanie…' : dirty
      ? 'Niezapisane zmiany'
      : state.remoteSha ? state.exam.status === 'published' ? 'Opublikowany' : 'Zapisany szkic' : 'Szkic na tym urządzeniu';
    elements.badge.dataset.status = dirty ? 'modified' : state.exam.status;
  }

  function field(label, control, hint) {
    const wrapper = create('label', 'exam-field');
    wrapper.append(create('span', '', label), control);
    if (hint) wrapper.append(create('small', '', hint));
    return wrapper;
  }

  function input(path, value, options = {}) {
    const control = document.createElement('input');
    control.type = options.type || 'text';
    control.value = value == null ? '' : String(value);
    control.dataset.examPath = path;
    if (options.placeholder) control.placeholder = options.placeholder;
    if (options.min != null) control.min = String(options.min);
    if (options.max != null) control.max = String(options.max);
    if (options.step != null) control.step = String(options.step);
    if (options.maxLength) control.maxLength = options.maxLength;
    return control;
  }

  function checkbox(path, checked, label) {
    const wrapper = create('label', 'exam-toggle');
    const control = document.createElement('input');
    control.type = 'checkbox';
    control.checked = Boolean(checked);
    control.dataset.examPath = path;
    wrapper.append(control, create('span', '', label));
    return wrapper;
  }

  function textarea(path, value, options = {}) {
    const control = document.createElement('textarea');
    control.value = value == null ? '' : String(value);
    control.dataset.examPath = path;
    control.rows = options.rows || 5;
    if (options.placeholder) control.placeholder = options.placeholder;
    if (options.maxLength) control.maxLength = options.maxLength;
    return control;
  }

  function select(path, value, options) {
    const control = document.createElement('select');
    control.dataset.examPath = path;
    options.forEach((option) => {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      control.append(node);
    });
    control.value = value;
    return control;
  }

  function row(...children) {
    const wrapper = create('div', 'exam-field-row');
    wrapper.append(...children);
    return wrapper;
  }

  function section(title, description) {
    const node = create('section', 'exam-form-section');
    const header = create('header');
    header.append(create('h3', '', title));
    if (description) header.append(create('p', '', description));
    node.append(header);
    return node;
  }

  function initialize() {
    if (state.initialized || !modelApi || !library || !pagedListApi || !byId('exam-workspace')) return;
    state.initialized = true;
    Object.assign(elements, {
      workspace: byId('exam-workspace'), repository: byId('exam-repository-select'), search: byId('exam-library-search'),
      library: byId('exam-library'), libraryStatus: byId('exam-library-status'), tabs: byId('exam-tab-list'), editor: byId('exam-editor'),
      editorTitle: byId('exam-editor-title'), badge: byId('exam-status-badge'), validation: byId('exam-validation'),
      summary: byId('exam-summary'), status: byId('exam-builder-status'), newExam: byId('exam-new-button'),
      preview: byId('exam-preview-button'), remove: byId('exam-delete-button'), saveDraft: byId('exam-save-draft-button'),
      publish: byId('exam-publish-button')
    });
    if (window.matchMedia?.('(max-width: 1000px)').matches) {
      elements.library.closest('details').open = false;
      state.questionCatalogOpen = false;
    }
    const draft = readDraft(DRAFT_KEY, null);
    state.exam = modelApi.createExam(draft || { examId: newExamId() });
    const owner = readDraft(OWNER_KEY, null);
    if (owner?.draftId === state.exam.examId && /^[a-z0-9][a-z0-9-]{0,39}$/.test(owner.repositoryId)) {
      state.repositoryId = owner.repositoryId;
      if (owner.id === owner.draftId && typeof owner.sha === 'string') { state.remoteExamId = owner.id; state.remoteSha = owner.sha; }
      if (owner.dirty === false) state.savedDefinition = definitionSignature();
      state.bankDirty = owner.bankDirty === true;
      state.bankSha = typeof owner.bankSha === 'string' ? owner.bankSha : '';
    }
    // Older Studio versions also flushed a pristine placeholder on leaving other tools.
    if (!draft || (owner?.draftId === state.exam.examId && owner.repositoryId === '' && !owner.id && owner.dirty === false)) {
      state.savedDefinition = definitionSignature();
    }
    state.bank = modelApi.createQuestionBank(readDraft(BANK_KEY, null));
    state.selectedQuestionId = state.exam.questions[0]?.questionId || '';
    bind();
    render();
  }

  function bind() {
    byId('exam-conflict').addEventListener('close', event => {
      if (!event.currentTarget.open) closeComparison();
    });
    byId('exam-compare-versions').addEventListener('click', () => void compareVersions(state.conflict));
    byId('exam-conflict-close').addEventListener('click', closeComparison);
    byId('exam-conflict-cancel').addEventListener('click', closeComparison);
    byId('exam-conflict-download').addEventListener('click', downloadConflictCopy);
    byId('exam-conflict-apply').addEventListener('click', applyComparison);
    byId('exam-library-refresh')?.addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try { await loadAssets(true); } finally { button.disabled = false; }
    });
    byId('exam-images-button')?.addEventListener('click', () => void openExamMediaManager(elements.editor.querySelector('[data-exam-media-scope]')));
    const sectionSelect = byId('exam-section-select');
    if (sectionSelect) {
      for (const button of elements.tabs.querySelectorAll('[data-exam-tab]')) {
        const option = document.createElement('option');
        option.value = button.dataset.examTab; option.textContent = button.textContent;
        sectionSelect.append(option);
      }
      sectionSelect.addEventListener('change', () => elements.tabs.querySelector(`[data-exam-tab="${sectionSelect.value}"]`)?.click());
    }
    for (const [id, offset] of [['exam-step-back', -1], ['exam-step-next', 1]]) {
      byId(id)?.addEventListener('click', () => {
        const next = AUTHORING_STEPS[AUTHORING_STEPS.indexOf(state.tab) + offset];
        if (next) elements.tabs.querySelector(`[data-exam-tab="${next}"]`)?.click();
        elements.editorTitle.focus({ preventScroll: true });
        elements.editorTitle.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
    elements.tabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-exam-tab]');
      if (!button) return;
      state.tab = button.dataset.examTab;
      render();
      if (state.tab === 'reports' && !state.report) void loadReport();
      if (state.tab === 'review' && !state.reviewQueue) void loadReviewQueue();
      if (state.tab === 'access') void loadIdentityUsers(false);
    });
    elements.editor.addEventListener('input', handleInput);
    elements.editor.addEventListener('change', handleInput);
    elements.editor.addEventListener('change', handleMediaControl);
    elements.editor.addEventListener('click', handleAction);
    elements.editor.addEventListener('dragover', handleMediaDragOver);
    elements.editor.addEventListener('dragleave', handleMediaDragLeave);
    elements.editor.addEventListener('drop', handleMediaDrop);
    elements.editor.addEventListener('paste', handleMediaPaste);
    elements.editor.addEventListener('keydown', handleEditorKeydown);
    elements.repository.addEventListener('change', async () => {
      if (state.bankDirty && !window.confirm('Zmiana biblioteki odrzuci niezapisane zmiany banku pytań. Kontynuować?')) { elements.repository.value = state.repositoryId; return; }
      resetQuestionLists();
      state.bankDirty = false;
      state.openRequest = (state.openRequest || 0) + 1;
      state.repositoryId = elements.repository.value;
      clearReviewSelection();
      state.remoteSha = '';
      state.remoteExamId = '';
      state.bankSha = state.savedBank = '';
      state.bank = modelApi.createQuestionBank();
      clearConflict();
      pagedListApi.reset(state.libraryPaging);
      await loadAssets(true);
    });
    elements.search.addEventListener('input', () => {
      pagedListApi.reset(state.libraryPaging);
      renderLibrary();
    });
    elements.library.addEventListener('click', (event) => {
      const button = event.target.closest('[data-exam-asset]');
      if (button) void loadExam(button.dataset.examAsset);
    });
    elements.newExam.addEventListener('click', newExam);
    elements.saveDraft.addEventListener('click', () => saveExam('draft'));
    elements.publish.addEventListener('click', () => saveExam('published'));
    elements.preview.addEventListener('click', previewExam);
    elements.remove.addEventListener('click', deleteExam);
    window.addEventListener('pagehide', saveDrafts);
    window.addEventListener('beforeunload', (event) => {
      if (!state.gradeDrafts.size && !hasUnsavedExamChanges() && !state.bankDirty && !state.mediaUploading) return;
      event.preventDefault(); event.returnValue = '';
    });
  }

  async function activate() {
    initialize();
    if (state.loaded) return true;
    if (state.activationPromise) return state.activationPromise;
    state.activationPromise = (async () => {
      elements.status.textContent = 'Pobieranie egzaminów i banku pytań…';
      try {
        state.repositories = await library.repositories();
        const preferred = state.repositories.find((repository) => repository.default) || state.repositories[0];
        state.repositoryId = state.repositoryId || preferred?.id || '';
        renderRepositorySelector();
        await loadAssets(false);
        state.loaded = true;
        return true;
      } catch (error) {
        elements.libraryStatus.textContent = error.message || 'Nie udało się pobrać biblioteki egzaminów.';
        elements.libraryStatus.classList.add('is-error');
        elements.status.textContent = error.message || 'Nie udało się pobrać biblioteki egzaminów.';
        elements.status.classList.add('is-error');
        return false;
      } finally {
        state.activationPromise = null;
      }
    })();
    return state.activationPromise;
  }

  function renderRepositorySelector() {
    elements.repository.replaceChildren(...state.repositories.map((repository) => {
      const option = document.createElement('option');
      option.value = repository.id;
      option.textContent = repository.label || repository.repository;
      return option;
    }));
    elements.repository.value = state.repositoryId;
    elements.repository.disabled = state.repositories.length < 2;
  }

  let libraryRequestId = 0;
  async function loadAssets(force, options = {}) {
    const requestId = ++libraryRequestId, repositoryId = state.repositoryId;
    elements.library.inert = true; elements.library.setAttribute('aria-busy', 'true');
    elements.status.className = 'exam-builder-status';
    elements.status.textContent = 'Pobieranie biblioteki egzaminów…';
    elements.libraryStatus.classList.remove('is-error');
    elements.libraryStatus.textContent = 'Pobieranie biblioteki egzaminów…';
    try {
      const assets = await library.list('exam', { repositoryId, refresh: force });
      if (requestId !== libraryRequestId || repositoryId !== state.repositoryId) return;
      state.assets = assets; renderLibrary();
      if (!options.keepBank && !state.bankDirty) {
        try {
          const bank = await library.readQuestionBank({ repositoryId, refresh: true });
          if (requestId !== libraryRequestId || repositoryId !== state.repositoryId) return;
          if (!state.bankDirty) {
            state.bank = modelApi.createQuestionBank(JSON.parse(bank.content));
            state.bankSha = bank.sha || '';
            state.savedBank = JSON.stringify(state.bank);
          }
        } catch (error) {
          if (requestId !== libraryRequestId || repositoryId !== state.repositoryId) return;
          if (!state.bankDirty) {
            if (error.status !== 404) throw error;
            // An absent bank must not resurrect and write an old, clean local copy.
            state.bank = modelApi.createQuestionBank();
            state.bankSha = state.savedBank = '';
          }
        }
      }
      elements.status.textContent = `${state.assets.length} egzaminów · ${state.bank.questions.length} pytań w banku.`;
      renderLibrary();
      render();
    } catch (error) {
      if (requestId !== libraryRequestId || repositoryId !== state.repositoryId) return;
      elements.libraryStatus.textContent = error.message || 'Nie udało się pobrać egzaminów.';
      elements.libraryStatus.classList.add('is-error');
      elements.status.textContent = error.message || 'Nie udało się pobrać egzaminów.';
      elements.status.classList.add('is-error');
    } finally {
      if (requestId === libraryRequestId) { elements.library.inert = false; elements.library.removeAttribute('aria-busy'); }
    }
  }

  function renderLibrary() {
    const query = String(elements.search.value || '').trim().toLocaleLowerCase('pl');
    const assets = state.assets.filter((asset) => !query || `${asset.title} ${asset.filename} ${asset.tags?.join(' ')}`.toLocaleLowerCase('pl').includes(query));
    const paged = pagedListApi.page(state.libraryPaging, 'exam-library', assets);
    elements.library.replaceChildren(...paged.items.map((asset) => {
      const button = create('button', 'repository-asset');
      button.type = 'button';
      button.dataset.examAsset = asset.filename;
      button.classList.toggle('is-active', asset.filename === state.exam.examId && Boolean(state.remoteSha));
      const copy = create('span');
      copy.append(create('strong', '', asset.title || asset.filename), create('small', '', asset.filename));
      button.append(
        create('span', 'repository-asset-kind', 'EXAM'),
        copy,
        create('span', 'repository-asset-action', 'Otwórz')
      );
      return button;
    }));
    if (!assets.length) {
      elements.libraryStatus.textContent = query ? 'Brak egzaminów pasujących do wyszukiwania.' : 'Brak egzaminów w tej bibliotece.';
    } else {
      elements.libraryStatus.textContent = `${assets.length} pasujących egzaminów.`;
      elements.library.append(pagedListApi.controls(document, state.libraryPaging, paged, {
        label: 'egzaminów',
        onMore: renderLibrary
      }));
    }
  }

  async function loadExam(examId, options = {}) {
    if (state.saving) return;
    if (options.confirm !== false && !window.confirm('Otworzyć zapisany egzamin i zastąpić bieżący szkic na tym urządzeniu? Zapisz szkic najpierw, jeśli chcesz zachować zmiany.')) return;
    const request = state.openRequest = (state.openRequest || 0) + 1, repositoryId = state.repositoryId;
    elements.status.textContent = `Pobieranie ${examId}…`;
    try {
      const before = JSON.stringify(state.exam);
      const result = await library.readExam(examId, { repositoryId, refresh: true });
      if (request !== state.openRequest || state.repositoryId !== repositoryId) return;
      if (before !== JSON.stringify(state.exam)) {
        examNotice('Zachowano bieżący szkic', 'Podczas pobierania wprowadzono zmiany. Zapisz szkic przed otwarciem kolejnego egzaminu.', 'warning');
        return;
      }
      const next = modelApi.createExam(JSON.parse(result.content));
      if (next.examId !== examId) throw new Error('ID w pliku nie zgadza się z folderem egzaminu.');
      if (!state.conflict?.bank) clearConflict();
      state.exam = next;
      resetQuestionLists();
      clearReviewSelection();
      state.remoteSha = result.sha || '';
      state.remoteExamId = state.exam.examId;
      state.savedDefinition = definitionSignature();
      state.selectedQuestionId = state.exam.questions[0]?.questionId || '';
      state.tab = 'information';
      state.report = null;
      state.attemptReport = null;
      saveDrafts();
      render();
      renderLibrary();
      elements.status.textContent = `Wczytano ${examId}.`;
    } catch (error) {
      if (request !== state.openRequest || state.repositoryId !== repositoryId) return;
      elements.status.textContent = error.message || 'Nie udało się wczytać egzaminu.';
      if (options.propagate) throw error;
    }
  }

  async function openAsset(asset) {
    if (!asset?.filename) return;
    if (state.saving) throw new Error('Poczekaj na zakończenie zapisu egzaminu.');
    if (!await activate()) throw new Error('Nie udało się wczytać biblioteki egzaminów.');
    if (hasUnsavedExamChanges() && !window.confirm('Otwarcie pliku zastąpi niezapisany szkic egzaminu. Czy na pewno chcesz kontynuować?')) return;
    const repositoryId = asset.repositoryId || state.repositoryId;
    if (repositoryId && repositoryId !== state.repositoryId) {
      if (!state.repositories.some((repository) => repository.id === repositoryId)) {
        throw new Error('Repozytorium tego egzaminu nie jest już dostępne.');
      }
      if (state.bankDirty) throw new Error('Zapisz zmiany banku pytań przed otwarciem egzaminu z innej biblioteki.');
      state.repositoryId = repositoryId;
      resetQuestionLists();
      state.remoteSha = '';
      state.remoteExamId = '';
      state.bankSha = state.savedBank = '';
      state.bank = modelApi.createQuestionBank();
      clearConflict();
      renderRepositorySelector();
      await loadAssets(false);
    }
    await loadExam(asset.filename, { confirm: false, propagate: true });
  }

  function newExam() {
    if (!window.confirm('Utworzyć nowy egzamin? Bieżący szkic na tym urządzeniu zostanie zastąpiony. Zapisz go najpierw, jeśli chcesz zachować zmiany.')) return;
    state.openRequest = (state.openRequest || 0) + 1;
    if (!state.conflict?.bank) clearConflict();
    state.exam = modelApi.createExam({ examId: newExamId() });
    resetQuestionLists();
    state.savedDefinition = definitionSignature();
    clearReviewSelection();
    state.remoteSha = '';
    state.remoteExamId = '';
    state.selectedQuestionId = state.exam.questions[0]?.questionId || '';
    state.report = null;
    state.attemptReport = null;
    state.tab = 'information';
    saveDrafts();
    render();
    renderLibrary();
  }

  function newExamId() { return `egzamin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

  function render() {
    if (!state.exam || !elements.editor) return;
    const previousSettings = elements.editor.querySelector('.exam-question-settings');
    if (previousSettings) state.questionSettingsOpen = previousSettings.open;
    elements.editor.closest('.exam-workspace')?.classList.toggle('is-reviewing', state.tab === 'review');
    // Keep save/error messages reachable when review hides the definition summary.
    const statusHost = elements.editor.parentElement;
    if (statusHost && elements.status.parentElement !== statusHost) statusHost.append(elements.status);
    elements.editor.before(elements.validation);
    byId('exam-editor-eyebrow').textContent = state.tab === 'review' ? 'Odpowiedzi uczestników' : 'Definicja egzaminu';
    state.mediaObjectUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    elements.tabs.querySelectorAll('[data-exam-tab]').forEach((button) => {
      const active = button.dataset.examTab === state.tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-current', active ? 'page' : 'false');
      if (active && button.closest('details')) button.closest('details').open = true;
    });
    elements.editorTitle.textContent = TAB_LABELS[state.tab] || 'Edytor egzaminów';
    if (byId('exam-section-select')) byId('exam-section-select').value = state.tab;
    const step = AUTHORING_STEPS.indexOf(state.tab);
    const footer = byId('exam-step-label')?.parentElement;
    if (footer) {
      footer.hidden = step < 0;
      byId('exam-step-label').textContent = `Krok ${step + 1} z ${AUTHORING_STEPS.length}`;
      byId('exam-step-back').disabled = step <= 0;
      byId('exam-step-next').hidden = step === AUTHORING_STEPS.length - 1;
      byId('exam-step-next').textContent = `Dalej: ${TAB_LABELS[AUTHORING_STEPS[step + 1]] || ''} →`;
    }
    updateSaveBadge();
    byId('exam-images-button').querySelector('span').textContent = state.tab === 'bank' ? 'Obrazy banku pytań' : 'Obrazy egzaminu';
    window.NextMedUI?.releaseWithin(elements.editor);
    elements.editor.replaceChildren();
    const renderer = {
      information: renderInformation, questions: renderQuestions, bank: renderBank, display: renderDisplay,
      navigation: renderNavigation, time: renderTime, randomization: renderRandomization, scoring: renderScoring,
      attempts: renderAttempts, access: renderAccess, security: renderSecurity, results: renderResults, review: renderReview, reports: renderReports
    }[state.tab] || renderInformation;
    renderer();
    renderSummary();
    elements.remove.disabled = !state.remoteSha || state.remoteExamId !== state.exam.examId || state.saving;
    elements.saveDraft.disabled = state.saving;
    elements.publish.disabled = state.saving;
    elements.newExam.disabled = state.saving;
    elements.repository.disabled = state.saving || state.repositories.length < 2;
    const id = elements.editor.querySelector('[data-exam-path="examId"]');
    if (id) id.disabled = state.saving;
  }

  function questionMediaTargets(question) {
    const targets = [{ value: 'question', label: 'Treść pytania' }];
    (question.options || []).forEach((option, index) => targets.push({
      value: `answer:${option.answerId}`,
      label: `Odpowiedź ${index + 1}: ${option.text || option.answerId}`
    }));
    (question.pairs || []).forEach((pair, index) => {
      targets.push({ value: `pair-left:${pair.pairId}`, label: `Dopasowanie ${index + 1} — lewa strona` });
      targets.push({ value: `pair-right:${pair.pairId}`, label: `Dopasowanie ${index + 1} — prawa strona` });
    });
    (question.items || []).forEach((item, index) => targets.push({
      value: `item:${item.itemId}`,
      label: `Kolejność ${index + 1}: ${item.text || item.itemId}`
    }));
    return targets;
  }

  function imagesForTarget(question, target) {
    if (!question) return [];
    if (target === 'question') return question.images;
    const separator = target.indexOf(':');
    const type = separator < 0 ? '' : target.slice(0, separator);
    const id = separator < 0 ? '' : target.slice(separator + 1);
    if (type === 'answer') return question.options?.find((option) => option.answerId === id)?.images || null;
    if (type === 'item') return question.items?.find((item) => item.itemId === id)?.images || null;
    const pair = question.pairs?.find((item) => item.pairId === id);
    if (type === 'pair-left') return pair?.leftImages || null;
    if (type === 'pair-right') return pair?.rightImages || null;
    return null;
  }

  function mediaPanel(scope, question = null, questionScope = 'exam') {
    const panel = create('div', 'exam-media-panel');
    panel.dataset.examMediaScope = scope;
    panel.dataset.questionScope = questionScope;
    if (question) panel.dataset.questionId = question.questionId;
    const targets = scope === 'cover'
      ? [{ value: 'cover', label: 'Okładka egzaminu' }]
      : questionMediaTargets(question);
    if (!targets.some((target) => target.value === state.mediaTarget)) state.mediaTarget = targets[0].value;
    const heading = create('div', 'exam-media-heading');
    const headingCopy = create('div');
    headingCopy.append(
      create('strong', '', scope === 'cover' ? 'Obraz okładki' : 'Obrazy pytania i odpowiedzi'),
      create('small', '', 'PNG, JPG, WEBP, GIF lub bezpieczny SVG · maksymalnie 4 MB')
    );
    const libraryButton = create('button', 'mini-button', questionScope === 'bank' ? 'Obrazy banku pytań' : 'Obrazy tego egzaminu');
    libraryButton.type = 'button';
    libraryButton.dataset.examAction = 'open-media-manager';
    heading.append(headingCopy, libraryButton);
    if (targets.length > 1) {
      const target = document.createElement('select');
      target.dataset.examMediaTarget = '1';
      targets.forEach((entry) => {
        const option = document.createElement('option');
        option.value = entry.value; option.textContent = entry.label; target.append(option);
      });
      target.value = state.mediaTarget;
      heading.append(target);
    }
    const inputNode = document.createElement('input');
    inputNode.type = 'file';
    inputNode.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    inputNode.hidden = true;
    inputNode.dataset.examMediaInput = '1';
    inputNode.multiple = scope !== 'cover';
    const dropzone = create('div', 'exam-media-dropzone');
    dropzone.tabIndex = 0;
    dropzone.setAttribute('role', 'button');
    dropzone.dataset.examAction = 'choose-media';
    dropzone.append(
      create('span', 'exam-media-drop-icon', '⇧'),
      create('strong', '', state.mediaUploading ? 'Wysyłanie obrazu…' : 'Przeciągnij obraz tutaj'),
      create('small', '', 'albo kliknij i wybierz plik · możesz też wkleić przez Ctrl/Cmd+V')
    );
    dropzone.setAttribute('aria-disabled', String(state.mediaUploading));
    const list = create('div', 'exam-media-list');
    const entries = scope === 'cover'
      ? (state.exam.metadata.cover ? [{ target: 'cover', label: 'Okładka', image: state.exam.metadata.cover }] : [])
      : targets.flatMap((target) => (imagesForTarget(question, target.value) || []).map((image,index) => ({ ...target, target: target.value, image, index })));
    entries.forEach((entry) => {
      const item = create('div', 'exam-media-item');
      const preview = document.createElement('img');
      preview.alt = ''; preview.hidden = true;
      preview.setAttribute('aria-hidden', 'true');
      if (entry.image.ref && (state.remoteSha || entry.image.ref.startsWith('assets/shared/') || entry.image.ref.startsWith('bank-photos/'))) void loadMediaThumbnail(preview, entry.image.ref, entry.image.repositoryId);
      const copy = create('div', 'exam-media-copy');
      copy.append(create('small', '', entry.label), create('code', '', entry.image.ref));
      const alt = document.createElement('input');
      alt.type = 'text'; alt.value = entry.image.alt || ''; alt.placeholder = 'Opis ilustracji (ALT)'; alt.maxLength = 300;
      alt.setAttribute('aria-label', `Opis ilustracji: ${entry.label}`);
      alt.dataset.examMediaAlt = '1'; alt.dataset.mediaTarget = entry.target; alt.dataset.mediaRef = entry.image.ref;
      if (!entry.image.ref) {
        const slot = create('button', 'source-image-slot');
        slot.type = 'button';
        slot.append(create('strong', '', 'Dodaj obraz'), create('small', '', entry.image.alt));
        slot.addEventListener('click', () => {
          state.mediaTarget = entry.target;
          const control = panel.querySelector('[data-exam-media-target]');
          if (control) control.value = entry.target;
          void openExamMediaManager(panel, entry.image);
        });
        copy.append(slot);
      }
      copy.append(alt);
      const remove = create('button', 'mini-button is-danger', scope === 'cover' ? 'Usuń okładkę' : 'Usuń z pytania');
      remove.type = 'button'; remove.dataset.examAction = 'remove-media-reference';
      remove.dataset.mediaTarget = entry.target; remove.dataset.mediaRef = entry.image.ref;
      if (entry.index !== undefined) alt.dataset.mediaIndex = remove.dataset.mediaIndex = String(entry.index);
      item.append(preview, copy, remove); list.append(item);
    });
    if (!entries.length) list.append(create('p', 'exam-media-empty', 'Nie dodano jeszcze obrazu.'));
    panel.append(heading, inputNode, dropzone, list, create('p', 'exam-media-note', 'AI korzysta z opisów ALT, dlatego opisz istotną treść ilustracji. Usunięcie obrazu z pytania nie usuwa pliku z biblioteki.'));
    return panel;
  }

  async function ensureExamMedia() {
    if (state.mediaOwnerPromise) return state.mediaOwnerPromise;
    if (state.saving) { elements.status.textContent = 'Trwa zapis egzaminu. Otwórz obrazy po zakończeniu zapisu.'; return null; }
    const exam = state.exam, id = exam.examId, repositoryId = state.repositoryId;
    const current = () => state.exam === exam && exam.examId === id && state.repositoryId === repositoryId;
    const owner = { scope: 'local', materialKind: 'exam', materialId: id, repositoryId, current };
    if (state.remoteSha && state.remoteExamId === id) return owner;
    state.mediaOwnerPromise = (async () => {
      elements.status.className = 'exam-builder-status';
      elements.status.textContent = 'Tworzenie szkicu i biblioteki obrazów tego egzaminu…';
      try {
        const content = modelApi.serializeExam({ ...exam, status: 'draft' });
        const saved = await library.save('exam', { filename: id, content, expectedSha: '', repositoryId });
        if (!current()) return null;
        state.remoteSha = saved.sha || ''; state.remoteExamId = id; exam.status = 'draft';
        state.savedDefinition = definitionSignature(JSON.parse(content));
        saveDrafts();
        elements.status.textContent = 'Biblioteka obrazów tego egzaminu jest gotowa.';
        document.dispatchEvent(new CustomEvent('chemdisk-content-changed', { detail: { kind: 'exam', repositoryId } }));
        return owner;
      } catch (error) {
        if (current() && isConflict(error)) await handleConflict(false);
        else if (current()) { elements.status.classList.add('is-error'); elements.status.textContent = error.message || 'Nie udało się utworzyć szkicu. Spróbuj ponownie.'; }
        return null;
      } finally { state.mediaOwnerPromise = null; }
    })();
    return state.mediaOwnerPromise;
  }

  function mediaDestination(panel, slot) {
    if (!panel) return null;
    const question = mediaQuestion(panel);
    const target = panel.dataset.examMediaScope === 'cover' ? 'cover'
      : panel.querySelector('[data-exam-media-target]')?.value || state.mediaTarget || 'question';
    const exam = state.exam, bank = state.bank, repositoryId = state.repositoryId;
    const bankTarget = panel.dataset.questionScope === 'bank';
    const questionId = question?.questionId;
    const collection = bankTarget ? bank.questions : exam.questions;
    return asset => {
      if ((bankTarget ? state.bank !== bank : state.exam !== exam) || state.repositoryId !== repositoryId) return false;
      const image = { ref: asset.reference || asset.ref, repositoryId: asset.repositoryId || repositoryId,
        alt: String(asset.displayName || asset.filename || 'Ilustracja').replace(/\.[^.]+$/, '').replace(/-[a-z0-9]{8,}-[a-z0-9]{5}$/i, '')
          .replace(/[-_]+/g, ' ').trim().slice(0, 300) || 'Ilustracja' };
      if (target === 'cover') {
        if (exam.metadata.cover?.ref === '' && exam.metadata.cover.alt) image.alt = exam.metadata.cover.alt;
        exam.metadata.cover = image;
      }
      else {
        // Changing a question's type replaces its object while keeping its ID.
        // Resolve that replacement when a slow upload or picker completes.
        const destinationQuestion = collection.includes(question) ? question : collection.find(item => item.questionId === questionId);
        const images = destinationQuestion && imagesForTarget(destinationQuestion, target);
        if (!images) throw new Error(`Obraz jest w bibliotece obrazów ${bankTarget ? 'banku pytań' : 'tego egzaminu'}, ale wybrane pytanie lub odpowiedź już nie istnieje. Wybierz obraz ponownie przy właściwym pytaniu.`);
        if (!images.some(entry => entry.ref === image.ref && (entry.repositoryId || repositoryId) === image.repositoryId)) {
          const empty = slot || images.find(entry => !entry.ref);
          if (empty) {
            if (!images.includes(empty) || empty.ref) return false;
            Object.assign(empty, { ref: image.ref, repositoryId: image.repositoryId });
            if (bankTarget) state.bankDirty = true;
            return true;
          }
          const limit = target === 'question' ? 12 : 4;
          if (images.length >= limit) throw new Error(`W tym miejscu można dodać maksymalnie ${limit === 12 ? '12 obrazów' : '4 obrazy'}. Usuń jeden z nich przed dodaniem kolejnego.`);
          images.push(image);
        }
        if (state.bank.questions.includes(destinationQuestion)) state.bankDirty = true;
      }
      return true;
    };
  }

  async function ensureBankMedia() {
    if (state.mediaOwnerPromise) return state.mediaOwnerPromise;
    if (state.saving) { elements.status.textContent = 'Trwa zapis. Otwórz obrazy po jego zakończeniu.'; return null; }
    const bank = state.bank, repositoryId = state.repositoryId;
    const current = () => state.bank === bank && state.repositoryId === repositoryId;
    const owner = { scope: 'local', materialKind: 'question_bank', materialId: 'question-bank.json', repositoryId, current };
    if (state.bankSha) return owner;
    state.mediaOwnerPromise = (async () => {
      elements.status.className = 'exam-builder-status';
      elements.status.textContent = 'Tworzenie banku pytań i jego biblioteki obrazów…';
      try {
        // A new question may still be incomplete when its first image is added.
        // Create only the bank container; save the authored questions explicitly.
        const content = modelApi.serializeQuestionBank(modelApi.createQuestionBank());
        const saved = await library.save('question_bank', { filename: owner.materialId, content, expectedSha: '', repositoryId });
        if (!current()) return null;
        state.bankSha = saved.sha || '';
        state.savedBank = JSON.stringify(JSON.parse(content));
        state.bankDirty = bank.questions.length > 0;
        saveDrafts();
        return owner;
      } catch (error) {
        if (current() && isConflict(error)) await handleConflict(true);
        else if (current()) { elements.status.classList.add('is-error'); elements.status.textContent = error.message || 'Nie udało się przygotować biblioteki obrazów banku.'; }
        return null;
      } finally { state.mediaOwnerPromise = null; }
    })();
    return state.mediaOwnerPromise;
  }

  async function ensureMediaOwnerForPanel(panel) {
    const bank = panel?.dataset.questionScope === 'bank' || (!panel && state.tab === 'bank');
    const owner = await (bank ? ensureBankMedia() : ensureExamMedia());
    return owner?.materialKind === (bank ? 'question_bank' : 'exam') ? owner : null;
  }

  function examImageUsage(owner) {
    const counts = new Map();
    const bank = owner.materialKind === 'question_bank';
    const count = image => {
      if (!image?.ref?.startsWith(bank ? 'bank-photos/' : 'photos/')) return;
      if (image.repositoryId && image.repositoryId !== owner.repositoryId) return;
      counts.set(image.ref, (counts.get(image.ref) || 0) + 1);
    };
    if (!bank) count(state.exam.metadata.cover);
    const questions = bank ? [...state.bank.questions, ...state.exam.questions] : state.exam.questions;
    for (const question of questions) {
      question.images?.forEach(count);
      question.options?.forEach(option => option.images?.forEach(count));
      question.items?.forEach(item => item.images?.forEach(count));
      question.pairs?.forEach(pair => {
        pair.leftImages?.forEach(count);
        pair.rightImages?.forEach(count);
      });
    }
    return counts;
  }

  async function openExamMediaManager(panel, slot) {
    if (!window.ChemMediaManager?.open) return;
    const destination = mediaDestination(panel, slot);
    const target = panel?.querySelector('[data-exam-media-target]');
    const cover = panel?.dataset.examMediaScope === 'cover';
    const targetLabel = cover ? 'Okładka egzaminu' : target?.selectedOptions[0]?.textContent || 'Treść pytania';
    const owner = await ensureMediaOwnerForPanel(panel);
    if (!owner || !owner.current()) return;
    void window.ChemMediaManager.open({
      ...owner, lockLocal: true, title: owner.materialKind === 'question_bank' ? 'Obrazy banku pytań' : 'Obrazy tego egzaminu',
      draftUsage: examImageUsage(owner),
      ...(destination ? {
        description: `Miejsce wstawienia · ${targetLabel.slice(0, 100)}`,
        selectLabel: cover ? 'Ustaw jako okładkę' : target?.value?.startsWith('answer:') ? 'Dodaj do odpowiedzi' : 'Dodaj do pytania',
        onSelect(asset) {
          try {
            if (!owner.current() || !destination(asset)) return;
            saveDrafts(); render();
            examNotice(cover ? 'Ustawiono okładkę' : 'Dodano obraz', 'Zapisz szkic lub opublikuj zmiany, aby zachować przypisanie.');
          } catch (error) { examNotice('Nie przypisano obrazu', error.message, 'error'); }
        }
      } : {})
    });
  }

  async function loadMediaThumbnail(image, ref, mediaRepositoryId) {
    const examId = state.exam.examId, repositoryId = mediaRepositoryId || state.repositoryId;
    try {
      let blob;
      if (window.ChemContentLibrary?.readMediaBlob) {
        const shared = String(ref || '').startsWith('assets/shared/');
        const bank = String(ref || '').startsWith('bank-photos/');
        const request = {
          scope: shared ? 'shared' : 'local',
          materialKind: shared ? '' : bank ? 'question_bank' : 'exam',
          materialId: shared ? '' : bank ? 'question-bank.json' : examId,
          reference: ref, repositoryId
        };
        try { blob = await window.ChemContentLibrary.readMediaBlob({ ...request, variant: 'thumbnail' }); }
        catch { if (!image.isConnected) return; blob = await window.ChemContentLibrary.readMediaBlob(request); }
      } else {
        const token = await window.ChemAuth.getAccessToken();
        const url = new URL('/.netlify/functions/exam', window.location.origin);
        url.search = new URLSearchParams({ action: 'image', repo: repositoryId, exam: examId, ref, preview: '1' });
        const response = await fetch(url, { credentials: 'same-origin', cache: 'default', headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return;
        blob = await response.blob();
      }
      const objectUrl = URL.createObjectURL(blob);
      if (!image.isConnected) { URL.revokeObjectURL(objectUrl); return; }
      state.mediaObjectUrls.push(objectUrl);
      image.dataset.examPreviewUrl = objectUrl;
      image.src = objectUrl; image.hidden = false;
    } catch (_) { if (image.isConnected) image.parentElement?.setAttribute('data-preview-error', 'true'); }
  }

  function releaseMediaPreviews(panel) {
    panel?.querySelectorAll('[data-exam-preview-url]').forEach(image => {
      const url = image.dataset.examPreviewUrl;
      const index = state.mediaObjectUrls.indexOf(url);
      if (index >= 0) state.mediaObjectUrls.splice(index, 1);
      URL.revokeObjectURL(url);
      delete image.dataset.examPreviewUrl;
    });
  }

  function refreshMediaPanel(panel) {
    if (panel && !panel.isConnected) panel = Array.from(elements.editor.querySelectorAll('[data-exam-media-scope]')).find(candidate =>
      candidate.dataset.examMediaScope === panel.dataset.examMediaScope && candidate.dataset.questionScope === panel.dataset.questionScope && candidate.dataset.questionId === panel.dataset.questionId);
    if (!panel?.isConnected) return;
    const question = mediaQuestion(panel);
    if (panel.dataset.examMediaScope === 'question' && !question) return;
    releaseMediaPreviews(panel);
    panel.replaceWith(mediaPanel(panel.dataset.examMediaScope, question, panel.dataset.questionScope));
  }

  function renderInformation() {
    const main = section('Definicja egzaminu', 'Identyfikator tworzy stały adres egzaminu. Nie zmieniaj go po udostępnieniu uczestnikom.');
    main.append(
      row(
        field('ID egzaminu', input('examId', state.exam.examId, { placeholder: 'np. alkohole-proba-1', maxLength: 80 }), 'Małe litery, cyfry i myślniki.'),
        field('Nazwa', input('metadata.name', state.exam.metadata.name, { maxLength: 180 }))
      ),
      field('Opis', textarea('metadata.description', state.exam.metadata.description, { rows: 4 })),
      field('Instrukcja dla ucznia', textarea('metadata.instruction', state.exam.metadata.instruction, { rows: 7 })),
      row(
        field('Próg zaliczenia (%)', input('metadata.passThreshold', state.exam.metadata.passThreshold, { type: 'number', min: 0, max: 100, step: .1 })),
        field('Kategorie', input('metadata.categories', state.exam.metadata.categories.join(', '), { placeholder: 'organiczna, powtórka' }))
      ),
      field('Tagi', input('metadata.tags', state.exam.metadata.tags.join(', '), { placeholder: 'matura, dział 3' }))
    );
    const messages = section('Komunikaty', 'Widoczne przed startem i po bezpiecznym zapisaniu wyniku.');
    messages.append(
      field('Przed rozpoczęciem', textarea('metadata.beforeStartMessage', state.exam.metadata.beforeStartMessage, { rows: 4 })),
      field('Po zakończeniu', textarea('metadata.afterFinishMessage', state.exam.metadata.afterFinishMessage, { rows: 4 })),
      mediaPanel('cover'),
      field('ALT okładki', input('metadata.cover.alt', state.exam.metadata.cover?.alt || '', { placeholder: 'Opis okładki' }))
    );
    elements.editor.append(main, messages);
  }

  function renderQuestions() {
    const header = section('Dodaj pytanie');
    header.classList.add('exam-add-question');
    const actions = create('div', 'exam-inline-actions');
    const add = create('button', 'button button-primary', '＋ Pytanie ABCD');
    add.type = 'button'; add.dataset.examAction = 'add-question';
    const quickTypes = [['multiple_choice', '＋ Wiele odpowiedzi'], ['open_answer', '＋ Pytanie otwarte']].map(([type, label]) => {
      const button = create('button', 'button button-soft', label); button.type = 'button';
      button.dataset.examAddType = type; button.addEventListener('click', () => addTypedQuestion(type)); return button;
    });

    const templateSelect = document.createElement('select');
    templateSelect.className = 'exam-quick-template-select';
    templateSelect.setAttribute('aria-label', 'Dodaj pytanie innego rodzaju');
    const defaultOpt = document.createElement('option');
    defaultOpt.value = ''; defaultOpt.textContent = 'Inny rodzaj pytania…';
    templateSelect.append(defaultOpt);
    Object.entries(TYPE_LABELS).forEach(([val, lbl]) => {
      const opt = document.createElement('option');
      opt.value = val; opt.textContent = lbl;
      templateSelect.append(opt);
    });
    templateSelect.addEventListener('change', () => {
      if (templateSelect.value) {
        addTypedQuestion(templateSelect.value);
        templateSelect.value = '';
      }
    });

    const bankBtn = create('button', 'button button-soft', '＋ Dodaj z banku pytań');
    bankBtn.type = 'button';
    bankBtn.title = 'Wybierz pytania z banku do tego egzaminu';
    bankBtn.dataset.openQuestionBank = '1';
    bankBtn.addEventListener('click', () => {
      state.tab = 'bank';
      render();
      const first = elements.editor.querySelector('[data-bank-list] .exam-question-select')
        || elements.editor.querySelector('[data-exam-action="add-bank-question"]');
      first?.focus({ preventScroll: true });
      first?.scrollIntoView?.({ block: 'center' });
    });

    actions.append(add, ...quickTypes, templateSelect, bankBtn);
    header.append(actions);
    const catalog = create('details', 'exam-question-catalog'); catalog.open = state.questionCatalogOpen || !state.exam.questions.length;
    const selected = state.exam.questions.find((question) => question.questionId === state.selectedQuestionId);
    const selectedIndex = state.exam.questions.indexOf(selected);
    const catalogSummary = create('summary');
    catalogSummary.append(create('strong', '', `Lista pytań (${state.exam.questions.length + state.exam.questionRefs.length})`), create('span', '', selectedIndex >= 0 ? `Edytujesz pytanie ${selectedIndex + 1}` : 'Wybierz pytanie do edycji'));
    catalog.append(catalogSummary);
    catalog.addEventListener('toggle', () => { if (catalog.isConnected) state.questionCatalogOpen = catalog.open; });
    const search = input('', state.questionQuery, { type: 'search', placeholder: 'Znajdź pytanie po treści lub tagu…' });
    search.removeAttribute('data-exam-path'); search.dataset.questionSearch = '1'; search.setAttribute('aria-label', 'Szukaj pytania w egzaminie');
    catalog.append(search);
    const list = create('div', 'exam-question-list exam-filmstrip');
    list.dataset.questionList = '1';
    catalog.append(list); header.append(catalog); elements.editor.append(header);
    renderQuestionList(list);
    if (selected) elements.editor.append(renderQuestionEditor(selected, 'exam'));
  }

  function renderQuestionList(list, bank = false) {
    window.NextMedUI?.releaseWithin(list); list.replaceChildren();
    const query = (bank ? state.bankQuery : state.questionQuery).trim().toLocaleLowerCase('pl-PL');
    const byId = !bank && state.exam.questionRefs.length ? new Map(state.bank.questions.map(question => [question.questionId, question])) : null;
    const source = bank ? state.bank.questions.map((question) => ({ question }))
      : [...state.exam.questions.map((question) => ({ question })), ...state.exam.questionRefs.map((questionId) => ({
        question: byId.get(questionId) || { questionId, type: 'single_choice', prompt: 'Brak pytania w banku' }, reference: true
      }))];
    const filtered = source.map((entry, index) => ({ ...entry, index })).filter(({ question }) => !query || [question.prompt, question.template, question.questionId, ...(question.tags || []), ...(question.categories || [])].join(' ').toLocaleLowerCase('pl-PL').includes(query));
    const key = bank ? 'bank-questions' : 'exam-questions';
    const page = pagedListApi?.page(state.questionPaging, key, filtered) || { items: filtered, total: filtered.length };
    const cards = create('div', 'exam-question-page');
    const reactList = window.NextMedUI?.render('studio-exam-list', cards, {
      questions: page.items, bank, references: state.exam.questionRefs,
      selected: [bank ? state.selectedBankQuestionId : state.selectedQuestionId || state.selectedBankQuestionId], labels: TYPE_LABELS
    });
    if (!reactList) {
      page.items.forEach(({ question, reference, index }) => cards.append(bank ? bankCard(question, index) : questionCard(question, index, reference)));
    }
    list.append(cards);
    if (!page.total) list.append(create('p', 'answer-help', query ? 'Brak pytań pasujących do wyszukiwania.' : 'Dodaj pierwsze pytanie, aby rozpocząć.'));
    if (pagedListApi && page.total > state.questionPaging.pageSize) list.append(pagedListApi.controls(document, state.questionPaging, page, { label: 'pytań', onMore: () => renderQuestionList(list, bank) }));
  }

  function questionCard(question, index, bankReference) {
    const card = create('article', 'exam-question-card');
    card.dataset.questionId = question.questionId;
    card.dataset.questionIndex = String(index);
    const bank = state.tab === 'bank';
    card.classList.toggle('is-selected', question.questionId === (bank ? state.selectedBankQuestionId : state.selectedQuestionId || state.selectedBankQuestionId));
    if (!bank && !bankReference) {
      card.setAttribute('draggable', 'true');
      card.addEventListener('dragstart', handleQuestionDragStart);
      card.addEventListener('dragover', handleQuestionDragOver);
      card.addEventListener('dragleave', handleQuestionDragLeave);
      card.addEventListener('drop', handleQuestionDrop);
      card.addEventListener('dragend', handleQuestionDragEnd);
    }
    const copy = create('button', 'exam-question-select');
    copy.type = 'button';
    copy.dataset.examAction = bankReference ? 'select-bank-reference' : 'select-question';
    copy.dataset.questionId = question.questionId;

    let timeLabel = 'Bez limitu';
    if (question.timeLimitSeconds) timeLabel = `${question.timeLimitSeconds}s`;
    else if (state.exam?.timing?.mode === 'question') timeLabel = `${state.exam.timing.questionLimitSeconds || 60}s`;
    else if (state.exam?.timing?.mode === 'exam') timeLabel = 'Egzamin';

    copy.append(
      create('small', '', `${index + 1}. ${TYPE_LABELS[question.type] || question.type}${bankReference ? ' · bank' : ''} · ${question.points != null ? question.points : 1} pkt · ⏱ ${timeLabel}`),
      create('strong', '', question.prompt || question.template || question.questionId)
    );
    const actions = create('span', 'exam-question-actions');
    if (!bankReference) {
      for (const [action, label] of [['duplicate-question', 'Duplikuj'], ['delete-question', 'Usuń']]) {
        const button = create('button', action.includes('delete') ? 'mini-button is-danger' : 'mini-button', label);
        button.type = 'button'; button.dataset.examAction = action; button.dataset.questionId = question.questionId;
        if (action === 'duplicate-question') button.title = 'Powiel pytanie (Ctrl+D)';
        actions.append(button);
      }
    } else {
      const button = create('button', 'mini-button is-danger', 'Usuń z egzaminu');
      button.type = 'button'; button.dataset.examAction = 'remove-bank-reference'; button.dataset.questionId = question.questionId;
      actions.append(button);
    }
    card.append(copy, actions);
    return card;
  }

  function renderQuestionEditor(question, scope) {
    const collection = scope === 'bank' ? state.bank.questions : state.exam.questions;
    const index = collection.indexOf(question);
    const label = scope === 'bank' ? 'Pytanie banku' : state.exam.questionRefs.length ? 'Pytanie własne' : 'Pytanie';
    const editor = section(`${label} ${index + 1} z ${collection.length}`, 'Wpisz polecenie i odpowiedzi. Zaznacz poprawne warianty.');
    editor.classList.add('exam-question-editor');
    editor.dataset.questionScope = scope;
    editor.dataset.questionId = question.questionId;
    const heading = editor.querySelector('header'); heading.classList.add('exam-current-question-heading');
    heading.querySelector('h3').tabIndex = -1;
    const questionNavigation = create('nav', 'exam-question-navigation'); questionNavigation.setAttribute('aria-label', 'Przejdź do edycji pytania');
    for (const [offset, label] of [[-1, '← Poprzednie'], [1, 'Następne →']]) {
      const button = create('button', 'mini-button', label); button.type = 'button';
      button.disabled = !collection[index + offset]; button.setAttribute('aria-label', offset < 0 ? 'Edytuj poprzednie pytanie' : 'Edytuj następne pytanie');
      button.dataset.examAction = scope === 'bank' ? 'select-bank-question' : 'select-question';
      button.dataset.questionId = collection[index + offset]?.questionId || '';
      questionNavigation.append(button);
    }
    heading.append(questionNavigation);
    if (scope === 'bank') {
      heading.querySelector('p').textContent = 'Edycja treści zmienia pytanie we wszystkich egzaminach, które z niego korzystają.';
      const link = create('div', 'exam-bank-link');
      editor.append(link);
      renderBankLink(link, question.questionId);
    }

    const layout = create('div', 'exam-question-layout');
    const canvasArea = create('div', 'exam-question-canvas-area');
    const inspectorArea = create('div', 'exam-question-inspector-area');

    // Canvas top bar
    const topBar = create('div', 'exam-canvas-top-bar');
    const typeField = field('Rodzaj odpowiedzi', select('@type', question.type, Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))));

    const dupBtn = create('button', 'mini-button', 'Powiel (Ctrl+D)');
    dupBtn.type = 'button';
    dupBtn.dataset.examAction = scope === 'bank' ? 'duplicate-bank-question' : 'duplicate-question';
    dupBtn.dataset.questionId = question.questionId;

    topBar.append(typeField, dupBtn);
    canvasArea.append(topBar);

    // WYSIWYG Prompt Editor
    canvasArea.append(
      window.ChemAssessmentEditor.create(question.prompt, question.promptFormat, (prompt, format) => {
        question.prompt = prompt; question.promptFormat = format;
        if (scope === 'bank') state.bankDirty = true;
        saveDrafts(); renderSummary(); elements.badge.textContent = 'Niezapisane zmiany';
      }, { compact: true })
    );

    // Source text / passage for split screen
    const sourceDetails = create('details', 'exam-source-details');
    if (question.sourceText) sourceDetails.open = true;
    const sourceSummary = create('summary', '', 'Tekst źródłowy / wprowadzenie do zadania');
    const sourceTextarea = textarea('@sourceText', question.sourceText || '', { rows: 3, maxLength: 20_000, placeholder: 'Wpisz tekst wprowadzający do zadania lub opis doświadczenia (np. Do zadań 12-14: W probówkach I i II przeprowadzono...)' });
    sourceTextarea.setAttribute('aria-label', 'Tekst źródłowy / wprowadzenie CKE');
    sourceDetails.append(sourceSummary, field('', sourceTextarea, 'Uczeń zobaczy ten tekst obok pytania. Na telefonie tekst pojawi się nad zadaniem. Tekst jest też częścią kontekstu oceny AI.'));
    canvasArea.append(sourceDetails);

    // Answers Fields (Large Cards with 1-click Checkmark)
    canvasArea.append(...questionTypeFields(question, scope));

    const mediaDetails = create('details', 'exam-question-media-details');
    const imageCount = questionMediaTargets(question).reduce((count, target) => count + (imagesForTarget(question, target.value)?.length || 0), 0);
    mediaDetails.open = imageCount > 0;
    mediaDetails.append(create('summary', '', `Obrazy do pytania i odpowiedzi${imageCount ? ` (${imageCount})` : ''}`), mediaPanel('question', question, scope));
    canvasArea.append(mediaDetails);

    // Explanation
    const explanation = create('details', 'exam-explanation-details'); explanation.open = Boolean(question.explanation);
    explanation.append(create('summary', '', 'Wyjaśnienie po sprawdzeniu'), field('Omówienie odpowiedzi', textarea('@explanation', question.explanation, { rows: 3, maxLength: 10000 }), 'Uczestnik zobaczy je zgodnie z ustawieniami wyników.'));
    canvasArea.append(explanation);

    // --- Right Inspector Area ---
    inspectorArea.append(create('h4', 'exam-inspector-heading', 'Punktacja i ustawienia'));
    const extraSettings = create('details', 'exam-question-settings');
    extraSettings.open = state.questionSettingsOpen;
    extraSettings.append(create('summary', '', 'Czas, tagi i układ pytania'));

    // 1. Time limit presets
    const timeBox = create('div', 'exam-inspector-box');
    timeBox.append(create('strong', '', 'Czas na to pytanie'));
    const timePills = create('div', 'exam-preset-pills');
    const currentTime = question.timeLimitSeconds ?? null;
    [
      { label: 'Domyślny z egzaminu', sec: null },
      { label: '10s', sec: 10 },
      { label: '20s', sec: 20 },
      { label: '30s', sec: 30 },
      { label: '60s', sec: 60 },
      { label: '90s', sec: 90 },
      { label: '120s', sec: 120 },
      { label: '240s', sec: 240 },
      { label: 'Bez limitu', sec: 0 }
    ].forEach((preset) => {
      const pill = create('button', 'exam-preset-pill', preset.label);
      pill.type = 'button';
      pill.classList.toggle('is-active', currentTime === preset.sec);
      pill.dataset.timePreset = String(preset.sec);
      pill.setAttribute('aria-pressed', String(currentTime === preset.sec));
      pill.addEventListener('click', () => {
        question.timeLimitSeconds = preset.sec;
        if (scope === 'bank') state.bankDirty = true;
        saveDrafts(); renderSummary(); elements.badge.textContent = 'Niezapisane zmiany';
        render();
      });
      timePills.append(pill);
    });
    const customTime = input('@timeLimitSeconds', currentTime, { type: 'number', min: 0, max: 86400, step: 1, placeholder: `Domyślnie: ${state.exam.timing.questionLimitSeconds} s` });
    timeBox.append(timePills, field('Własny limit (sekundy)', customTime, `Puste pole: ustawienie egzaminu (${state.exam.timing.questionLimitSeconds} s). Wartość 0: bez limitu.`));
    if (state.exam.timing.mode !== 'question') {
      timeBox.append(create('small', 'answer-help', 'Zegar pytań jest teraz wyłączony. Ten limit zacznie działać po wybraniu czasu na pytanie.'));
      const timingButton = create('button', 'mini-button', 'Przejdź do ustawień czasu'); timingButton.type = 'button';
      timingButton.addEventListener('click', () => { state.tab = 'time'; render(); elements.editorTitle.focus(); }); timeBox.append(timingButton);
    }
    extraSettings.append(timeBox);

    // 2. Points presets & inputs
    const pointsBox = create('div', 'exam-inspector-box');
    pointsBox.append(create('strong', '', 'Punktacja'));
    const pointsPills = create('div', 'exam-preset-pills');
    [
      { label: '1 pkt', pts: 1 },
      { label: '2 pkt', pts: 2 },
      { label: '3 pkt', pts: 3 },
      { label: '0 pkt', pts: 0 },
      { label: '5 pkt', pts: 5 }
    ].forEach((preset) => {
      const pill = create('button', 'exam-preset-pill', preset.label);
      pill.type = 'button';
      pill.classList.toggle('is-active', Number(question.points) === preset.pts);
      pill.addEventListener('click', () => {
        question.points = preset.pts;
        if (scope === 'bank') state.bankDirty = true;
        saveDrafts(); renderSummary(); elements.badge.textContent = 'Niezapisane zmiany';
        render();
      });
      pointsPills.append(pill);
    });
    pointsBox.append(
      pointsPills,
      row(
        field('Punkty', input('@points', question.points, { type: 'number', min: 0, max: 10000, step: .1 })),
        field('Punkty ujemne', input('@negativePoints', question.negativePoints, { type: 'number', min: 0, max: 10000, step: .1 }))
      )
    );
    inspectorArea.append(pointsBox);

    // Optional classification and layout
    extraSettings.append(
      row(
        field('Kategorie', input('@categories', question.categories.join(', '))),
        field('Tagi', input('@tags', question.tags.join(', ')))
      )
    );

    // 4. Split-Screen layout toggle
    const splitBox = create('div', 'exam-inspector-box');
    splitBox.append(create('strong', '', 'Układ pytania'));
    const splitLabel = create('label', 'checkbox-line');
    const splitInput = document.createElement('input');
    splitInput.type = 'checkbox';
    splitInput.dataset.examPath = '@splitScreen';
    splitInput.checked = Boolean(question.splitScreen);
    splitInput.addEventListener('change', () => {
      question.splitScreen = splitInput.checked;
      if (scope === 'bank') state.bankDirty = true;
      saveDrafts(); renderSummary(); elements.badge.textContent = 'Niezapisane zmiany';
    });
    splitLabel.append(splitInput, document.createTextNode(' Pokaż materiały obok odpowiedzi'));
    splitBox.append(splitLabel);
    extraSettings.append(splitBox);

    // 5. Advanced question ID
    const advanced = create('details', 'answer-advanced');
    advanced.append(create('summary', '', 'Zaawansowane: identyfikator pytania'), field('ID pytania', input('@questionId', question.questionId, { maxLength: 128 }), 'Nie zmieniaj po rozpoczęciu egzaminu przez uczniów.'));
    extraSettings.append(advanced);
    inspectorArea.append(extraSettings);

    layout.append(canvasArea, inspectorArea);
    editor.append(layout);
    return editor;
  }

  function questionTypeFields(question, scope) {
    const changed = (structural) => {
      if (scope === 'bank') state.bankDirty = true;
      saveDrafts(); renderSummary(); elements.badge.textContent = 'Niezapisane zmiany';
      if (structural) {
        const editor = elements.editor.querySelector('.exam-question-editor');
        const panel = editor?.querySelector('[data-exam-media-scope="question"]');
        if (panel) { releaseMediaPreviews(panel); panel.replaceWith(mediaPanel('question', question, scope)); }
      }
    };
    if (window.ChemScored?.exam.includes(question.type)) return [
      window.ChemScored.editor(question.type, question.interaction, data => { question.interaction = data; changed(); })
    ];
    if (Array.isArray(question.options) || ['matching', 'ordering', 'fill_blanks'].includes(question.type)) {
      return [window.ChemAnswerFields.exam(question, changed, { onMedia(target) {
        state.mediaTarget = target;
        const editor = elements.editor.querySelector('.exam-question-editor');
        const panel = editor?.querySelector('[data-exam-media-scope="question"]');
        if (panel) {
          const replacement = mediaPanel('question', question, scope); releaseMediaPreviews(panel); panel.replaceWith(replacement);
          void openExamMediaManager(replacement);
        }
      } })];
    }
    if (question.type === 'short_text') return [
      window.ChemAnswerFields.textList(question.acceptedAnswers, (values) => { question.acceptedAnswers = values; changed(); }),
      checkbox('@caseInsensitive', question.caseInsensitive, 'Ignoruj wielkość liter')
    ];
    if (question.type === 'number') return [row(
      field('Poprawna liczba', input('@correctNumber', question.correctNumber, { type: 'number', step: 'any' })),
      field('Tolerancja ±', input('@tolerance', question.tolerance, { type: 'number', min: 0, step: 'any' }))
    )];
    return [
      field('Sposób oceniania', select('@gradingMode', question.gradingMode, [
        { value: 'ai', label: 'Autor uruchamia ocenę AI w raporcie' },
        { value: 'manual', label: 'Sprawdzający przyznaje punkty w raporcie' },
        { value: 'ungraded', label: 'Bez punktów — nie licz do wyniku' }
      ]), question.gradingMode === 'manual'
        ? 'Wynik pozostanie oczekujący, aż administrator przyzna punkty.'
        : question.gradingMode === 'ungraded'
          ? 'Odpowiedź będzie zapisana, ale pytanie zostanie wyłączone z sumy punktów.'
          : 'AI nie uruchamia się przy oddaniu egzaminu. Autor może później ocenić oczekujące odpowiedzi jednym przyciskiem w raporcie.'),
      create('p', 'exam-open-answer-note', 'Uczeń wpisuje własną odpowiedź (do 8000 znaków). Cała zapisana odpowiedź trafia do oceny wraz z poleceniem, wprowadzeniem, kluczem, kryteriami i opisami obrazów. Klucz i kryteria są widoczne tylko dla sprawdzającego.'),
      field('Klucz odpowiedzi i punktacja cząstkowa', textarea('@answerKey', question.answerKey, { rows: 5, maxLength: 10000, placeholder: 'Opisz poprawną odpowiedź oraz za co przyznać poszczególne punkty…' }), 'Wymagany w trybie AI. Opisz poprawną odpowiedź i elementy, które powinny otrzymać część punktów.'),
      field('Dodatkowe kryteria dla AI', textarea('@aiInstruction', question.aiInstruction, { rows: 4, maxLength: 2000 }), 'Opcjonalna rubryka lub reguły przyznawania punktów.'),
      checkbox('@multiline', question.multiline, 'Odpowiedź wielowierszowa')
    ];
  }

  function renderBankLink(link, id) {
    const included = state.exam.questionRefs.includes(id);
    const status = create('span', '', included ? 'Dodano do egzaminu' : state.exam.metadata.name || state.exam.examId);
    status.setAttribute('role', 'status');
    const button = create('button', 'button button-primary', included ? 'Pokaż w egzaminie' : 'Dodaj do egzaminu');
    button.type = 'button'; button.dataset.questionId = id;
    button.dataset.examAction = included ? 'show-bank-reference' : 'use-bank-question';
    link.replaceChildren(status, button);
  }

  function addBankReference(id, trigger) {
    if (!state.bank.questions.some(question => question.questionId === id) || state.exam.questionRefs.includes(id)) return;
    if (state.exam.questions.some(question => question.questionId === id)) {
      examNotice('Nie dodano pytania', 'Pytanie własne ma już ten identyfikator. Użyj opcji „Duplikuj” w banku i dodaj kopię.', 'error');
      return;
    }
    if (state.exam.questionRefs.length >= 500) {
      examNotice('Nie dodano pytania', 'W tym egzaminie jest już 500 pytań z banku.', 'error');
      return;
    }
    state.exam.questionRefs.push(id);
    state.questionCatalogOpen = true;
    saveDrafts();
    renderSummary();
    // Keep the search, page, editor and image previews in place when adding several questions.
    const list = elements.editor.querySelector('[data-bank-list]');
    const scroll = list.querySelector('.exam-question-page').scrollTop;
    const fromEditor = trigger.closest('.exam-bank-link');
    renderQuestionList(list, true);
    list.querySelector('.exam-question-page').scrollTop = scroll;
    const editor = elements.editor.querySelector('.exam-question-editor');
    if (editor?.dataset.questionId === id) renderBankLink(editor.querySelector('.exam-bank-link'), id);
    elements.editor.querySelector('.exam-bank-count').textContent = bankCount();
    const next = Array.from((fromEditor || list).querySelectorAll('[data-exam-action="show-bank-reference"]'))
      .find(button => button.dataset.questionId === id);
    next?.focus({ preventScroll: true });
    examNotice('Dodano pytanie do egzaminu', 'Zapisz szkic lub opublikuj egzamin, aby zachować zmianę.');
  }

  function showBankReference(id) {
    const position = state.exam.questionRefs.indexOf(id);
    if (position < 0) return;
    state.tab = 'questions';
    state.selectedBankQuestionId = id;
    state.selectedQuestionId = '';
    state.questionQuery = '';
    state.questionCatalogOpen = true;
    const size = state.questionPaging.pageSize;
    state.questionPaging.limits['exam-questions'] = (Math.floor((state.exam.questions.length + position) / size) + 1) * size;
    render();
    const card = elements.editor.querySelector('.exam-question-card.is-selected .exam-question-select');
    card?.focus({ preventScroll: true });
    card?.scrollIntoView?.({ block: 'center' });
  }

  function bankCount() {
    return `Pytania z banku w egzaminie · ${state.exam.questionRefs.length}`;
  }

  function renderBank() {
    const main = section('Wspólny bank pytań', 'Wybierz „Dodaj do egzaminu” przy pytaniu. Kliknij treść, aby ją edytować.');
    const destination = create('div', 'exam-bank-destination');
    destination.append(create('strong', '', state.exam.metadata.name || state.exam.examId), create('span', 'exam-bank-count', bankCount()));
    main.append(destination);
    const tools = create('div', 'exam-inline-actions');
    const add = create('button', 'button button-primary', '＋ Nowe pytanie w banku');
    add.type = 'button'; add.dataset.examAction = 'add-bank-question';
    const search = input('', state.bankQuery, { type: 'search', placeholder: 'Filtruj po treści, tagu lub kategorii…' });
    search.removeAttribute('data-exam-path'); search.dataset.bankSearch = '1';
    search.setAttribute('aria-label', 'Szukaj w banku pytań');
    tools.append(add, search);
    main.append(tools);
    const list = create('div', 'exam-question-list');
    list.dataset.bankList = '1';
    renderQuestionList(list, true);
    main.append(list);
    elements.editor.append(main);
    const selected = state.bank.questions.find((question) => question.questionId === state.selectedBankQuestionId);
    if (selected) elements.editor.append(renderQuestionEditor(selected, 'bank'));
  }

  function bankCard(question, index) {
    const card = questionCard(question, index, false);
    const actions = card.querySelector('.exam-question-actions');
    actions.replaceChildren();
    const included = state.exam.questionRefs.includes(question.questionId);
    for (const [action, label, danger] of [
      [included ? 'show-bank-reference' : 'use-bank-question', included ? 'Pokaż w egzaminie' : 'Dodaj do egzaminu', false],
      ['duplicate-bank-question', 'Duplikuj', false],
      ['delete-bank-question', 'Usuń z banku', true]
    ]) {
      const button = create('button', `mini-button${danger ? ' is-danger' : ''}`, label);
      button.type = 'button'; button.dataset.examAction = action; button.dataset.questionId = question.questionId;
      actions.append(button);
    }
    card.querySelector('[data-exam-action]').dataset.examAction = 'select-bank-question';
    return card;
  }

  function renderDisplay() {
    const main = section('Wyświetlanie pytań', 'Układ nie wpływa na klucz odpowiedzi ani punktację.');
    main.append(
      field('Tryb', select('display.mode', state.exam.display.mode, [
        { value: 'one', label: 'Jedno pytanie na ekran' },
        { value: 'page', label: 'X pytań na ekran' },
        { value: 'all', label: 'Wszystkie pytania' }
      ])),
      field('Pytań na ekran', input('display.questionsPerPage', state.exam.display.questionsPerPage, { type: 'number', min: 1, max: 100 }), 'Używane tylko w trybie X pytań.')
    );
    elements.editor.append(main);
  }

  function renderNavigation() {
    const main = section('Nawigacja', 'Każde ograniczenie jest ponownie sprawdzane po stronie serwera.');
    main.append(
      checkbox('navigation.allowBack', state.exam.navigation.allowBack, 'Pozwól cofać się do wcześniejszych pytań'),
      checkbox('navigation.allowFreeNavigation', state.exam.navigation.allowFreeNavigation, 'Pozwól przechodzić dowolnie przez navigator'),
      checkbox('navigation.allowSkip', state.exam.navigation.allowSkip, 'Pozwól pomijać pytania'),
      checkbox('navigation.requireAnswerBeforeNext', state.exam.navigation.requireAnswerBeforeNext, 'Wymagaj odpowiedzi przed przejściem dalej'),
      checkbox('navigation.allowFlagging', state.exam.navigation.allowFlagging, 'Pozwól oznaczyć pytanie do późniejszego sprawdzenia')
    );
    elements.editor.append(main);
  }

  function renderTime() {
    const main = section('Czas', 'Serwer zapisuje startedAt i expiresAt. Zegar przeglądarki ma wyłącznie funkcję informacyjną.');
    main.append(
      field('Limit', select('timing.mode', state.exam.timing.mode, [
        { value: 'none', label: 'Bez limitu' }, { value: 'exam', label: 'Limit całego egzaminu' }, { value: 'question', label: 'Limit każdego pytania' }
      ])),
      row(
        field('Limit egzaminu (sekundy)', input('timing.limitSeconds', state.exam.timing.limitSeconds, { type: 'number', min: 1 })),
        field('Limit pytania (sekundy)', input('timing.questionLimitSeconds', state.exam.timing.questionLimitSeconds, { type: 'number', min: 1 }))
      ),
      field('Wyświetlanie czasu', select('timing.display', state.exam.timing.display, [
        { value: 'countdown', label: 'Odliczanie' }, { value: 'countup', label: 'Czas od startu' }, { value: 'hidden', label: 'Ukryty' }
      ]))
    );
    elements.editor.append(main);
  }

  function renderRandomization() {
    const main = section('Losowanie', 'Dokładny zestaw pytań i kolejność odpowiedzi są utrwalane przy tworzeniu próby.');
    main.append(
      checkbox('randomization.questionOrder', state.exam.randomization.questionOrder, 'Losuj kolejność pytań'),
      checkbox('randomization.answerOrder', state.exam.randomization.answerOrder, 'Losuj kolejność odpowiedzi'),
      field('Liczba pytań z całej puli', input('randomization.totalQuestions', state.exam.randomization.totalQuestions ?? '', { type: 'number', min: 1, max: 500 }), 'Puste pole oznacza wszystkie pytania.'),
      field('Limity kategorii', textarea('randomization.categoryQuotas', state.exam.randomization.categoryQuotas.map((quota) => `${quota.category}: ${quota.count}`).join('\n'), { rows: 6, placeholder: 'organiczna: 5\nnieorganiczna: 5' }))
    );
    elements.editor.append(main);
  }

  function renderScoring() {
    const main = section('Punktacja', 'Klient nie otrzymuje ukrytych reguł ani odpowiedzi. Wynik oblicza Function po zakończeniu.');
    main.append(
      checkbox('scoring.equalPoints', state.exam.scoring.equalPoints, 'Jednakowe punkty dla wszystkich pytań'),
      field('Domyślne punkty', input('scoring.defaultPoints', state.exam.scoring.defaultPoints, { type: 'number', min: 0, step: .1 })),
      checkbox('scoring.partialPoints', state.exam.scoring.partialPoints, 'Przyznawaj punkty częściowe'),
      checkbox('scoring.negativePointsEnabled', state.exam.scoring.negativePointsEnabled, 'Włącz punkty ujemne'),
      field('Domyślna kara', input('scoring.defaultNegativePoints', state.exam.scoring.defaultNegativePoints, { type: 'number', min: 0, step: .1 })),
      field('Punktacja pytań wielokrotnego wyboru', select('scoring.multipleChoiceStrategy', state.exam.scoring.multipleChoiceStrategy, [
        { value: 'all_or_nothing', label: 'Wszystko albo nic' },
        { value: 'per_option', label: 'Za każdą prawidłową decyzję' },
        { value: 'correct_minus_incorrect', label: 'Poprawne minus błędne zaznaczenia' }
      ]))
    );
    elements.editor.append(main);
  }

  function renderAttempts() {
    const main = section('Próby', 'Ustal, ile razy uczestnik może podejść do egzaminu i jak długo musi odczekać przed kolejną próbą.');
    main.append(
      field('Liczba prób', select('attempts.mode', state.exam.attempts.mode, [
        { value: 'one', label: 'Jedna próba' }, { value: 'limited', label: 'Określona liczba' }, { value: 'unlimited', label: 'Bez limitu' }
      ])),
      row(
        field('Maksymalna liczba', input('attempts.maxAttempts', state.exam.attempts.maxAttempts, { type: 'number', min: 1, max: 1000 })),
        field('Przerwa między próbami (sekundy)', input('attempts.cooldownSeconds', state.exam.attempts.cooldownSeconds, { type: 'number', min: 0 }))
      ),
      field('Wynik wielu prób', select('attempts.resultStrategy', state.exam.attempts.resultStrategy, [
        { value: 'best', label: 'Najlepszy' }, { value: 'first', label: 'Pierwszy' }, { value: 'last', label: 'Ostatni' }, { value: 'average', label: 'Średnia' }
      ]))
    );
    elements.editor.append(main);
  }

  function renderAccess() {
    const main = section('Dostępność', 'Dostęp jest weryfikowany przy każdym rozpoczęciu i wznowieniu próby. Użytkownik nadal musi mieć aktywny dostęp do kursu.');
    main.append(
      availabilityScheduleEditor(),
      field('Odbiorcy egzaminu', select('availability.audienceMode', state.exam.availability.audienceMode, [
        { value: 'all', label: 'Wszyscy użytkownicy z dostępem do kursu' },
        { value: 'selected', label: 'Tylko wybrane osoby' }
      ]), state.exam.availability.audienceMode === 'all'
        ? 'Egzamin będzie dostępny wszystkim uprawnionym osobom w ustawionym oknie czasu.'
        : 'Dostęp otrzymają wyłącznie zaznaczone konta.')
    );
    if (state.exam.availability.audienceMode === 'selected') main.append(audiencePicker());
    elements.editor.append(main);
    updateAvailabilityFeedback();
  }

  function availabilityScheduleEditor() {
    const config = state.exam.availability;
    const card = create('div', 'exam-schedule-card');
    card.append(field('Kiedy można rozpocząć lub wznowić egzamin?', select('availability.mode', config.mode, [
      { value: 'always', label: 'Bez ograniczenia dat' }, { value: 'from', label: 'Od wybranego terminu' },
      { value: 'until', label: 'Do wybranego terminu' }, { value: 'range', label: 'W określonym przedziale czasu' }
    ])));
    if (config.mode !== 'always') {
      const zones = new Map([['Europe/Warsaw', 'Europe/Warsaw — Polska'], ['UTC', 'UTC — czas uniwersalny'],
        ['Europe/London', 'Europe/London'], ['Europe/Berlin', 'Europe/Berlin'], ['America/New_York', 'America/New_York']]);
      const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (deviceZone && !zones.has(deviceZone)) zones.set(deviceZone, `${deviceZone} — strefa urządzenia`);
      if (!zones.has(config.timeZone)) zones.set(config.timeZone, config.timeZone || 'Wybierz strefę');
      card.append(field('Strefa czasowa podanych godzin', select('availability.timeZone', config.timeZone,
        [...zones].map(([value, label]) => ({ value, label }))), 'Zmiana strefy zmienia wyświetlanie godzin. Zapisane terminy pozostają tymi samymi momentami.'));
      const dates = create('div', 'exam-field-row exam-schedule-dates');
      for (const key of ['from', 'until']) {
        if (!(config.mode === 'range' || config.mode === key)) continue;
        const group = create('div', 'exam-schedule-date'); group.dataset.scheduleDate = key;
        const date = input(`availability.${key}`, dateTimeLocal(config[key]), { type: 'datetime-local', step: 'any', min: '0001-01-01T00:00', max: '9999-12-31T23:59:59' });
        date.required = true; date.setAttribute('aria-describedby', `exam-schedule-${key}-error`);
        const error = create('small', 'exam-schedule-error'); error.id = `exam-schedule-${key}-error`;
        const occurrence = create('select'); occurrence.dataset.scheduleOccurrence = key;
        occurrence.setAttribute('aria-label', `${key === 'from' ? 'Otwarcie' : 'Zamknięcie'} — wybierz wystąpienie powtórzonej godziny`);
        occurrence.addEventListener('change', () => {
          if (!Number.isFinite(modelApi.instantTimestamp(occurrence.value))) return;
          state.exam.availability[key] = occurrence.value;
          saveDrafts(); renderSummary(); updateAvailabilityFeedback();
        });
        const confirm = create('button', 'mini-button', 'Potwierdź godzinę w tej strefie'); confirm.type = 'button'; confirm.dataset.scheduleConfirm = key;
        confirm.addEventListener('click', () => { updateAvailabilityPath(`availability.${key}`, date.value); saveDrafts(); renderSummary(); });
        group.append(field(key === 'from' ? 'Otwarcie egzaminu' : 'Zamknięcie egzaminu', date), error, occurrence, confirm);
        dates.append(group);
      }
      card.append(dates);
      const quick = create('div', 'exam-schedule-quick'); quick.setAttribute('role', 'group'); quick.setAttribute('aria-label', 'Szybkie ustawienie końca dostępności');
      quick.append(create('small', '', 'Ustaw zamknięcie po otwarciu (lub od teraz, jeśli otwarcie jest puste):'));
      for (const [hours, label] of [[1, '1 godzinie'], [24, '24 godzinach'], [168, '7 dniach']]) {
        const shortcut = create('button', 'mini-button', label); shortcut.type = 'button'; shortcut.dataset.scheduleHours = String(hours);
        shortcut.addEventListener('click', () => {
          const currentStart = ['from', 'range'].includes(state.exam.availability.mode) ? modelApi.instantTimestamp(state.exam.availability.from) : NaN;
          const start = Number.isFinite(currentStart) ? currentStart : Math.ceil(Date.now() / 60_000) * 60_000;
          state.exam.availability.from = new Date(start).toISOString();
          state.exam.availability.until = new Date(start + hours * 3_600_000).toISOString();
          state.exam.availability.mode = 'range';
          saveDrafts(); render();
        });
        quick.append(shortcut);
      }
      card.append(quick, create('p', 'exam-schedule-note', 'Okno dostępności określa możliwość wejścia do egzaminu. Czas na rozwiązywanie ustawiasz osobno w zakładce „Czas”.'));
    }
    const summary = create('p', 'exam-schedule-summary'); summary.setAttribute('role', 'status'); summary.setAttribute('aria-live', 'polite');
    card.append(summary);
    return card;
  }

  function updateAvailabilityFeedback() {
    const card = elements.editor.querySelector('.exam-schedule-card');
    if (!card) return;
    const config = state.exam.availability, validation = modelApi.validateAvailabilitySchedule(config);
    const invalidStart = ['from', 'range'].includes(config.mode) && config.from && !Number.isFinite(modelApi.instantTimestamp(config.from));
    card.querySelectorAll('[data-schedule-hours]').forEach(button => { button.disabled = Boolean(state.saving || invalidStart || !modelApi.validTimeZone(config.timeZone)); });
    for (const key of ['from', 'until']) {
      const group = card.querySelector(`[data-schedule-date="${key}"]`);
      if (!group) continue;
      const input = group.querySelector('input'), error = group.querySelector('.exam-schedule-error');
      const occurrence = group.querySelector('[data-schedule-occurrence]'), confirm = group.querySelector('[data-schedule-confirm]');
      const conversion = modelApi.localDateTimeToInstant(input.value, config.timeZone, config[key]);
      const issue = validation.errors.find(entry => entry.path === `availability.${key}`);
      let message = issue?.message || '';
      if (input.value && conversion.code === 'NONEXISTENT_LOCAL_TIME') message = 'Ta godzina nie istnieje w wybranej strefie z powodu zmiany czasu. Wybierz wcześniejszą lub późniejszą godzinę.';
      if (conversion.code === 'AMBIGUOUS_LOCAL_TIME') message = 'Ta godzina występuje dwa razy przy zmianie czasu. Wybierz właściwe wystąpienie poniżej.';
      error.textContent = message; error.hidden = !message;
      if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      occurrence.hidden = conversion.candidates.length < 2;
      if (!occurrence.hidden) {
        occurrence.replaceChildren();
        const placeholder = create('option', '', 'Wybierz wystąpienie godziny'); placeholder.value = ''; occurrence.append(placeholder);
        conversion.candidates.forEach((value, index) => {
          const offset = (Date.parse(`${input.value}Z`) - Date.parse(value)) / 3_600_000;
          const offsetMinutes = Math.round(Math.abs(offset) * 60);
          const offsetLabel = `${offset >= 0 ? '+' : '-'}${String(Math.floor(offsetMinutes / 60)).padStart(2, '0')}:${String(offsetMinutes % 60).padStart(2, '0')}`;
          const option = create('option', '', `${index === 0 ? 'Pierwsze' : 'Drugie'} — UTC${offsetLabel}`);
          option.value = value; occurrence.append(option);
        });
        occurrence.value = Number.isFinite(modelApi.instantTimestamp(config[key])) ? new Date(config[key]).toISOString() : '';
      }
      confirm.hidden = !config[key] || Number.isFinite(modelApi.instantTimestamp(config[key])) || !conversion.ok;
    }
    const summary = card.querySelector('.exam-schedule-summary');
    summary.classList.toggle('is-error', !validation.valid);
    const zoneError = validation.errors.find(error => error.path === 'availability.timeZone');
    if (zoneError) { summary.textContent = zoneError.message; return; }
    if (!validation.valid) { summary.textContent = 'Uzupełnij lub popraw oznaczone terminy przed publikacją.'; return; }
    const format = value => new Intl.DateTimeFormat('pl-PL', { timeZone: config.timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
    summary.textContent = config.mode === 'always' ? 'Egzamin nie ma ograniczenia dat. Nadal obowiązują dostęp do kursu i wybrana grupa odbiorców.'
      : config.mode === 'from' ? `Dostęp od ${format(config.from)} (${config.timeZone}).`
        : config.mode === 'until' ? `Dostęp do ${format(config.until)} (${config.timeZone}). O tej godzinie wejście zostanie zamknięte.`
          : `Dostęp od ${format(config.from)} do ${format(config.until)} (${config.timeZone}).`;
  }

  function updateAvailabilityPath(path, raw) {
    const key = path.split('.')[1];
    if (key === 'mode' || key === 'timeZone') {
      state.exam.availability[key] = raw;
      render();
      return;
    }
    const previous = state.exam.availability[key];
    const result = raw ? modelApi.localDateTimeToInstant(raw, state.exam.availability.timeZone, previous) : null;
    state.exam.availability[key] = result?.ok ? result.iso : raw || null;
    updateAvailabilityFeedback();
  }

  function audiencePicker() {
    const wrapper = create('div', 'exam-audience-picker');
    const selected = create('div', 'exam-audience-selected');
    if (!state.exam.availability.userIds.length) {
      selected.append(create('p', 'exam-audience-empty', 'Nie wybrano jeszcze żadnej osoby.'));
    } else {
      state.exam.availability.userIds.forEach((userId) => {
        const user = state.users.find((candidate) => candidate.id === userId);
        const chip = create('span', 'exam-audience-chip');
        const copy = create('span');
        copy.append(create('strong', '', userLabel(user, userId)), create('small', '', user?.email || userId));
        const remove = create('button', '', '×');
        remove.type = 'button'; remove.title = `Usuń ${userLabel(user, userId)}`;
        remove.setAttribute('aria-label', remove.title);
        remove.dataset.examAction = 'remove-audience-user'; remove.dataset.userId = userId;
        chip.append(copy, remove); selected.append(chip);
      });
    }
    const search = document.createElement('input');
    search.type = 'search'; search.placeholder = 'Szukaj po imieniu, nazwisku, e-mailu lub ID…';
    search.autocomplete = 'off'; search.value = state.userQuery; search.dataset.audienceSearch = '1';
    const searchField = field('Znajdź użytkownika', search, 'Wyszukaj uczestnika platformy i zaznacz osoby, które mają otrzymać dostęp do egzaminu.');
    const status = create('p', 'exam-audience-status'); status.dataset.audienceStatus = '1';
    status.textContent = audienceStatus();
    const results = create('div', 'exam-audience-results'); results.dataset.audienceResults = '1';
    renderAudienceResults(results);
    wrapper.append(create('strong', 'exam-audience-heading', `Wybrane osoby (${state.exam.availability.userIds.length})`), selected, searchField, status, results);
    if (state.usersHasMore && !state.usersLoading) {
      const all = create('button', 'button button-soft', 'Wczytaj całą listę użytkowników');
      all.type = 'button'; all.dataset.examAction = 'load-audience-users'; wrapper.append(all);
    }
    return wrapper;
  }

  function renderAudienceResults(host) {
    if (!host) return;
    const query = state.userQuery.trim().toLocaleLowerCase('pl');
    const selected = new Set(state.exam.availability.userIds);
    const matches = state.users.filter((user) => {
      if (selected.has(user.id)) return false;
      const haystack = `${user.fullName || ''} ${user.firstName || ''} ${user.lastName || ''} ${user.email || ''} ${user.id}`.toLocaleLowerCase('pl');
      return !query || haystack.includes(query);
    }).slice(0, 50);
    host.replaceChildren(...matches.map((user) => {
      const button = create('button', 'exam-audience-user');
      button.type = 'button'; button.dataset.examAction = 'add-audience-user'; button.dataset.userId = user.id;
      const copy = create('span');
      copy.append(create('strong', '', userLabel(user, user.id)), create('small', '', `${user.email || 'Brak e-maila'} · ${user.id}`));
      const role = create('span', 'exam-audience-role', userAccessLabel(user));
      button.append(copy, role); return button;
    }));
    if (!matches.length) {
      host.append(create('p', 'exam-audience-empty', state.usersLoading
        ? 'Wczytuję użytkowników…'
        : query ? 'Brak pasujących, niewybranych użytkowników.' : 'Brak kolejnych użytkowników do wybrania.'));
    }
  }

  function userLabel(user, fallback) {
    return user?.fullName || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || fallback;
  }

  function userAccessLabel(user) {
    const roles = Array.isArray(user?.roles) ? user.roles : [];
    if (roles.includes('admin')) return 'Administrator';
    if (roles.includes('active') || user?.timedAccess?.active) return 'Dostęp aktywny';
    return 'Brak aktywnego dostępu';
  }

  function audienceStatus() {
    if (state.usersError) return state.usersError;
    if (state.usersLoading) return `Wczytuję konta… obecnie ${state.users.length}.`;
    if (!state.users.length) return 'Lista użytkowników nie została jeszcze pobrana.';
    const total = state.usersTotal == null ? '' : ` z ${state.usersTotal}`;
    return state.usersHasMore
      ? `Wczytano ${state.users.length}${total}. Wpisz frazę, aby automatycznie przeszukać całą listę.`
      : `Przeszukiwana jest pełna lista ${state.users.length} kont.`;
  }

  function renderSecurity() {
    const main = section('Opuszczenie egzaminu', 'Zdarzenia karty są pomocnicze i nie są przedstawiane jako pełny proctoring.');
    main.append(field('Zasada opuszczenia', select('security.leavePolicy', state.exam.security.leavePolicy, [
      { value: 'allow_resume', label: 'Pozwól wrócić' },
      { value: 'end_attempt', label: 'Zakończ próbę po zgłoszeniu opuszczenia' },
      { value: 'warn', label: 'Ostrzeż i loguj' },
      { value: 'log', label: 'Tylko loguj zdarzenie' }
    ])));
    const note = create('div', 'exam-security-note');
    note.append(create('strong', '', 'Granica techniczna'), create('p', '', 'Przeglądarka nie gwarantuje wykrycia zamknięcia karty. Serwer zawsze zachowuje stan próby i wymusza własny timer.'));
    main.append(note);
    elements.editor.append(main);
  }

  function renderResults() {
    const main = section('Odpowiedzi i wynik', 'Klucz odpowiedzi jest zwracany przez serwer wyłącznie zgodnie z wybranym trybem. Aktywna próba nie otrzymuje klucza do niezatwierdzonych pytań.');
    main.append(field('Kiedy uczeń może zobaczyć prawidłową odpowiedź?', select('resultVisibility.feedbackMode', state.exam.resultVisibility.feedbackMode, [
      { value: 'immediate', label: 'Od razu po zatwierdzeniu odpowiedzi' },
      { value: 'after_submit', label: 'Dopiero po zakończeniu całego testu' },
      { value: 'never', label: 'Nigdy — pełny wynik tylko dla administratora' }
    ]), state.exam.resultVisibility.feedbackMode === 'immediate'
      ? 'Uczeń zatwierdza pytanie osobnym przyciskiem. Po ujawnieniu odpowiedzi nie może już jej zmienić.'
      : state.exam.resultVisibility.feedbackMode === 'after_submit'
        ? 'Prawidłowe odpowiedzi pojawią się dopiero po bezpiecznym zakończeniu próby.'
        : 'Uczeń otrzyma tylko potwierdzenie zapisania próby. Wynik pozostanie w raporcie administratora.'));
    if (state.exam.resultVisibility.feedbackMode === 'never') {
      const note = create('div', 'exam-security-note');
      if (state.exam.resultVisibility.studentResultVisible) {
        note.append(create('strong', '', 'Ustawienie zgodności starszego egzaminu'), create('p', '', 'Prawidłowe odpowiedzi są ukryte, ale starsza konfiguracja nadal pozwala pokazać część podsumowania. Wyłącz poniższy przełącznik, aby pełny wynik widział tylko administrator.'));
        main.append(note, checkbox('resultVisibility.studentResultVisible', true, 'Pokaż uczniowi podsumowanie bez prawidłowych odpowiedzi'));
      } else {
        note.append(create('strong', '', 'Tryb poufny'), create('p', '', 'Uczeń nie zobaczy procentu, punktów, zaliczenia, prawidłowych odpowiedzi ani wyjaśnień. Administrator nadal ma pełny raport i klucz odpowiedzi.'));
        main.append(note);
      }
      elements.editor.append(main); return;
    }
    const labels = {
      scorePercent: 'Procent wyniku', points: 'Punkty', passFail: 'Zaliczono / nie zaliczono', ownAnswers: 'Własne odpowiedzi',
      explanations: state.exam.resultVisibility.feedbackMode === 'immediate' ? 'Wyjaśnienie od razu po zatwierdzeniu' : 'Wyjaśnienia po zakończeniu', time: 'Czas próby'
    };
    Object.entries(labels).forEach(([key, label]) => main.append(checkbox(`resultVisibility.${key}`, state.exam.resultVisibility[key], label)));
    elements.editor.append(main);
  }

  function reviewScope() { return `${state.repositoryId}:${state.exam.examId}`; }
  function clearReviewSelection() {
    state.attemptRequest++;
    state.attemptLoading = false;
    state.attemptReport = null;
    state.reviewUser = null;
    state.reviewQueue = null;
    state.report = null;
  }
  function gradeDraftKey(attempt) { return `${attempt.repositoryId || state.repositoryId}:${attempt.examId || state.exam.examId}:${attempt.userId}:${attempt.attemptId}`; }
  function renderReview() {
    const main = section('Sprawdzanie egzaminu', 'Wybierz ucznia, następnie jego próbę. Punkty i komentarze zapisujesz samodzielnie; AI działa wyłącznie na Twoje polecenie.');
    elements.editor.append(main);
    if (!state.remoteSha || state.remoteExamId !== state.exam.examId) {
      main.append(create('p', 'exam-report-empty', 'Najpierw zapisz egzamin lub otwórz go z biblioteki.')); return;
    }
    if (state.reviewQueue?.scope !== reviewScope()) state.reviewQueue = null;
    const toolbar = create('div', 'exam-review-toolbar');
    const search = create('input'); search.type = 'search'; search.placeholder = 'Imię, nazwisko lub e-mail'; search.value = state.reviewQuery; search.dataset.reviewSearch = '1';
    const filter = create('select'); filter.dataset.reviewFilter = '1';
    for (const [value, label] of [['pending', 'Do sprawdzenia'], ['all', 'Wszyscy'], ['graded', 'Ocenione']]) {
      const option = create('option', '', label); option.value = value; filter.append(option);
    }
    filter.value = state.reviewFilter;
    const refresh = create('button', 'button button-soft', 'Odśwież listę'); refresh.type = 'button'; refresh.dataset.examAction = 'refresh-review'; refresh.disabled = state.reviewLoading;
    toolbar.append(field('Szukaj we wczytanej liście', search), field('Pokaż', filter), refresh); main.append(toolbar);
    main.append(create('p', 'exam-review-hint', 'Lista jest wczytywana partiami. Nie widzisz ucznia? Wczytaj kolejną część. Wybór osoby udostępni wszystkie jej próby w tym egzaminie.'));
    const columns = create('div', 'exam-review-columns');
    const roster = create('aside', 'exam-review-roster'); roster.dataset.reviewRoster = '1'; roster.setAttribute('aria-label', 'Uczniowie do sprawdzenia');
    const detail = create('div', 'exam-review-detail');
    columns.append(roster, detail); main.append(columns); renderReviewRoster();
    if (state.reviewUser?.scope === reviewScope()) {
      const selector = create('select'); selector.dataset.reviewAttempt = '1'; selector.disabled = state.attemptLoading || state.gradingBusy || state.aiGrading;
      for (const attempt of state.reviewUser.attempts) {
        const option = create('option', '', `Próba ${attempt.number} · ${new Date(attempt.startedAt).toLocaleString('pl-PL')} · ${attempt.gradingStatus === 'pending_review' ? 'do sprawdzenia' : attempt.status === 'active' ? 'w trakcie' : 'zakończona'}`);
        option.value = attempt.attemptId; selector.append(option);
      }
      selector.value = state.attemptReport?.userId === state.reviewUser.userId ? state.attemptReport.attemptId : '';
      detail.append(field('Próba wybranego ucznia', selector));
    }
    if (state.attemptLoading) detail.append(create('p', 'exam-report-empty', 'Wczytuję odpowiedzi ucznia…'));
    else if (state.attemptReport && state.reviewUser?.scope === reviewScope() && state.attemptReport.userId === state.reviewUser.userId) detail.append(attemptReportView(state.attemptReport));
    else detail.append(create('p', 'exam-report-empty', 'Wybierz ucznia z listy, aby otworzyć odpowiedzi i przyznać punkty.'));
  }

  function renderReviewRoster() {
    const host = elements.editor.querySelector('[data-review-roster]'); if (!host) return;
    const normalize = (value) => String(value || '').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
    const groups = new Map();
    for (const attempt of state.reviewQueue?.attempts || []) {
      const pending = attempt.gradingStatus === 'pending_review';
      if (state.reviewFilter === 'pending' && !pending) continue;
      if (state.reviewFilter === 'graded' && (pending || !['submitted', 'timed_out'].includes(attempt.status) || attempt.gradingStatus === 'not_scored')) continue;
      if (!normalize(`${attempt.profile?.name || ''} ${attempt.profile?.email || ''} ${attempt.userId}`).includes(normalize(state.reviewQuery).trim())) continue;
      const user = groups.get(attempt.userId) || { userId: attempt.userId, profile: attempt.profile, count: 0, pending: 0 };
      user.count++; if (pending) user.pending++; groups.set(user.userId, user);
    }
    const props = { users: [...groups.values()], selected: state.reviewUser?.userId, busy: state.gradingBusy || state.aiGrading, loading: state.reviewLoading, more: Boolean(state.reviewQueue?.cursor),
      onOpen: (id) => void openReviewUser(id), onMore: () => void loadReviewQueue(true) };
    if (window.NextMedUI?.render('studio-exam-review-roster', host, props)) return;
    host.replaceChildren();
    for (const user of props.users) {
      const button = create('button', 'exam-review-user', `${user.profile?.name || user.profile?.email || user.userId} · do sprawdzenia: ${user.pending}`);
      button.type = 'button'; button.disabled = props.busy; button.onclick = () => props.onOpen(user.userId); host.append(button);
    }
    if (!props.users.length) host.append(create('p', '', props.loading ? 'Wczytywanie…' : 'Brak pasujących prób w tej części listy.'));
    if (props.more) { const more = create('button', 'button button-soft', 'Wczytaj kolejnych'); more.type = 'button'; more.disabled = props.loading; more.onclick = props.onMore; host.append(more); }
  }

  async function loadReviewQueue(more = false) {
    if (!state.remoteSha || state.reviewLoading) return;
    const scope = reviewScope(); const cursor = more ? state.reviewQueue?.cursor : '';
    if (more && !cursor) return;
    state.reviewLoading = true; if (state.tab === 'review') render();
    try {
      const result = await adminRequest({ view: 'review', repo: state.repositoryId, exam: state.exam.examId, ...(cursor ? { cursor } : {}) });
      if (scope !== reviewScope()) return;
      const all = new Map((more ? state.reviewQueue?.attempts || [] : []).map((item) => [item.attemptId, item]));
      result.attempts.forEach((item) => all.set(item.attemptId, item));
      state.reviewQueue = { scope, attempts: [...all.values()], cursor: result.cursor };
    } catch (error) { if (scope === reviewScope()) elements.status.textContent = error.message || 'Nie udało się wczytać kolejki.'; }
    finally {
      state.reviewLoading = false;
      if (state.tab === 'review') {
        render();
        if (scope !== reviewScope()) void loadReviewQueue();
      }
    }
  }

  async function openReviewUser(userId) {
    if (state.gradingBusy || state.aiGrading) return;
    const request = ++state.attemptRequest; const scope = reviewScope();
    state.attemptLoading = true; state.attemptReport = null; state.reviewUser = null; render();
    try {
      const payload = await adminRequest({ view: 'user', repo: state.repositoryId, exam: state.exam.examId, userId });
      if (request !== state.attemptRequest || scope !== reviewScope()) return;
      const attempts = (payload.user.attempts || []).filter((attempt) => attempt.status !== 'reset').sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
      state.reviewUser = { scope, userId, attempts };
      const selected = attempts.find((attempt) => attempt.gradingStatus === 'pending_review') || attempts[0];
      if (selected) await openAttemptReport(userId, selected.attemptId);
      else { state.attemptLoading = false; render(); }
    } catch (error) {
      if (request !== state.attemptRequest || scope !== reviewScope()) return;
      state.attemptLoading = false; elements.status.textContent = error.message || 'Nie udało się wczytać prób ucznia.'; render();
    }
  }

  function renderReports() {
    const main = section('Raport egzaminu', 'Sprawdź wyniki i odpowiedzi uczestników. Otwórz szczegóły próby, aby ocenić pytania otwarte.');
    const refresh = create('button', 'button button-soft', state.reportLoading ? 'Pobieranie…' : '↻ Odśwież raport');
    refresh.type = 'button'; refresh.dataset.examAction = 'refresh-report'; refresh.disabled = state.reportLoading || !state.remoteSha;
    main.append(refresh);
    if (!state.remoteSha) main.append(create('p', 'exam-report-empty', 'Najpierw zapisz egzamin lub otwórz go z biblioteki.'));
    else if (!state.report) main.append(create('p', 'exam-report-empty', state.reportLoading ? 'Pobieram próby i analizę pytań…' : 'Kliknij „Odśwież raport”.'));
    else main.append(reportView(state.report));
    elements.editor.append(main);
  }

  function reportView(report) {
    const wrapper = create('div', 'exam-report-view');
    if (report.metricsScope === 'page') wrapper.append(create('p', 'exam-report-empty', 'Statystyki i analiza dotyczą tej części raportu. Kolejne próby znajdziesz poniżej.'));
    const metrics = create('div', 'exam-report-metrics');
    const values = [
      ['Uczestnicy', report.metrics.participants], ['Próby', report.metrics.attempts], ['Średnia', `${report.metrics.average}%`],
      ['Do sprawdzenia', report.metrics.pendingReview || 0],
      ['Mediana', `${report.metrics.median}%`], ['Min / max', `${report.metrics.minimum}% / ${report.metrics.maximum}%`],
      ['Zdawalność', `${report.metrics.passRate}%`], ['Średni czas', formatDuration(report.metrics.averageTimeSeconds)]
    ];
    values.forEach(([label, value]) => {
      const card = create('article'); card.append(create('small', '', label), create('strong', '', value)); metrics.append(card);
    });
    const attempts = create('div', 'exam-report-table');
    attempts.append(create('h4', '', 'Próby uczestników'));
    report.attempts.slice(0, 100).forEach((attempt) => {
      const line = create('button'); line.type = 'button'; line.dataset.examAction = 'open-attempt-report'; line.dataset.attemptId = attempt.attemptId; line.dataset.userId = attempt.userId;
      const outcome = attempt.status === 'active' ? 'w trakcie'
        : attempt.gradingStatus === 'pending_review' ? 'oczekuje na ocenę'
        : attempt.gradingStatus === 'not_scored' ? 'bez punktacji'
        : attempt.passed == null ? 'brak statusu' : attempt.passed ? 'zaliczona' : 'niezaliczona';
      const score = attempt.scorePercent == null ? 'wynik —' : `${attempt.scorePercent}%`;
      line.append(create('span', '', attempt.profile?.name || attempt.profile?.email || attempt.userId), create('span', '', `Próba ${attempt.number} · ${score} · ${outcome}`));
      attempts.append(line);
    });
    const paging = create('div', 'react-list-more');
    for (const [action, label, visible] of [['first-report', 'Od początku', report.requestCursor], ['next-report', 'Następna część', report.cursor]]) {
      if (!visible) continue;
      const button = create('button', 'button button-soft', label);
      button.type = 'button'; button.dataset.examAction = action; button.disabled = state.reportLoading;
      paging.append(button);
    }
    attempts.append(paging);
    const distribution = create('section', 'exam-score-distribution');
    distribution.append(create('h4', '', 'Rozkład wyników'));
    const maximumBucket = Math.max(1, ...Object.values(report.metrics.distribution || {}).map(Number));
    Object.entries(report.metrics.distribution || {}).forEach(([label, count]) => {
      const line = create('div');
      const track = create('span', 'exam-score-track');
      const bar = create('i'); bar.style.width = `${Math.max(3, Number(count) / maximumBucket * 100)}%`; track.append(bar);
      line.append(create('small', '', `${label}%`), track, create('strong', '', count)); distribution.append(line);
    });
    const analysis = create('div', 'exam-question-analysis');
    for (const [title, questions] of [
      ['Najtrudniejsze pytania', report.questionAnalysis?.hardest || []],
      ['Najłatwiejsze pytania', report.questionAnalysis?.easiest || []]
    ]) {
      const group = create('section'); group.append(create('h4', '', title));
      questions.slice(0, 6).forEach((question) => {
        const item = create('div');
        item.append(
          create('span', '', question.prompt || question.questionId),
          create('strong', '', `${question.correctPercent}% poprawnych · ${question.answerCount} odpowiedzi`)
        );
        if (question.commonDistractor) item.title = `Najczęstsza błędna odpowiedź: ${question.commonDistractor.answer}`;
        group.append(item);
      });
      analysis.append(group);
    }
    wrapper.append(metrics, distribution, attempts, analysis);
    if (state.attemptReport) wrapper.append(attemptReportView(state.attemptReport));
    return wrapper;
  }

  function attemptReportView(attempt) {
    const report = create('section', 'exam-attempt-report');
    const finished = ['submitted', 'timed_out'].includes(attempt.status);
    const heading = create('header');
    const copy = create('div');
    copy.append(
      create('small', '', 'Raport szczegółowy próby'),
      create('h3', '', `${attempt.profile?.name || attempt.profile?.email || attempt.userId} · próba ${attempt.number}`),
      create('p', '', attempt.status === 'active'
        ? `W trakcie · odpowiedzi ${Object.keys(attempt.answers || {}).length}/${attempt.questions?.length || 0}`
        : attempt.result?.gradingStatus === 'pending_review'
          ? `Oczekuje na ocenę · ${attempt.result.pendingQuestionIds?.length || 0} pytań · ${formatDuration(attempt.durationSeconds)}`
          : `${attempt.result?.scorePercent ?? '—'}% · ${attempt.result?.passed == null ? 'brak statusu' : attempt.result.passed ? 'zaliczona' : 'niezaliczona'} · ${formatDuration(attempt.durationSeconds)}`)
    );
    const reset = create('button', 'button button-danger', 'Resetuj próbę');
    reset.type = 'button'; reset.dataset.examAction = 'reset-attempt'; reset.dataset.userId = attempt.userId; reset.dataset.attemptId = attempt.attemptId;
    reset.disabled = state.gradingBusy || state.aiGrading;
    heading.append(copy, reset); report.append(heading);
    const signalTypes = new Set(['cursor_leave', 'copy', 'paste', 'context_menu']);
    const signals = (attempt.events || []).filter((entry) => signalTypes.has(entry.type));
    const signalBox = document.createElement('details');
    signalBox.className = `exam-attempt-alerts${signals.length ? ' has-alerts' : ''}`;
    const signalSummary = document.createElement('summary');
    signalSummary.append(
      create('span', '', signals.length ? `Sygnały wymagające uwagi — ${signals.length}` : 'Sygnały wymagające uwagi — brak'),
      create('strong', '', signals.length ? 'Sprawdź' : 'OK')
    );
    signalBox.append(
      signalSummary,
      create('p', 'exam-attempt-alert-note', 'Są to pomocnicze sygnały z przeglądarki, a nie dowód niesamodzielnej pracy. Wyjście kursorem może oznaczać także użycie paska przeglądarki.')
    );
    signals.forEach((entry) => signalBox.append(attemptEventRow(entry, true)));
    report.append(signalBox);
    (attempt.questions || []).forEach((question, index) => {
      const graded = attempt.result?.questionResults?.find((entry) => entry.questionId === question.questionId);
      const details = document.createElement('details'); details.className = 'exam-attempt-question';
      details.open = state.tab === 'review' && question.type === 'open_answer';
      const summary = document.createElement('summary');
      const prompt = create('span');
      window.ChemAssessmentText.render(prompt, `${index + 1}. ${question.prompt || question.template}`, question.promptFormat);
      prompt.style.fontSize = 'inherit';
      summary.append(
        prompt,
        create('strong', '', `${graded?.points ?? '—'}/${graded?.maxPoints ?? question.points} pkt`)
      );
      const answer = create('div', 'assessment-answer-grid');
      answer.append(
        answerCard('Odpowiedź ucznia', question.answerDisplay, false),
        answerCard('Klucz odpowiedzi', question.correctAnswerDisplay, true)
      );
      details.append(summary, answer);
      if (question.aiInstruction) details.append(answerCard('Kryteria oceniania autora', [question.aiInstruction], true));
      if (graded?.feedback) details.append(answerCard('Informacja zwrotna', [graded.feedback], false));
      if (finished && question.type === 'open_answer' && question.gradingMode !== 'ungraded' && Number(question.points) > 0) {
        const grading = create('div', 'exam-manual-grade');
        const draft = state.gradeDrafts.get(gradeDraftKey(attempt))?.[question.questionId];
        const points = input('', draft?.points ?? graded?.points ?? '', { type: 'number', min: 0, max: graded?.maxPoints ?? question.points, step: .1 });
        points.removeAttribute('data-exam-path');
        points.dataset.examGradePoints = question.questionId;
        const feedback = textarea('', draft?.feedback ?? graded?.feedback ?? '', { rows: 3, maxLength: 2000, placeholder: 'Krótka informacja zwrotna dla ucznia' });
        points.disabled = feedback.disabled = state.gradingBusy || state.aiGrading;
        feedback.removeAttribute('data-exam-path');
        feedback.dataset.examGradeFeedback = question.questionId;
        grading.append(
          field(`Przyznane punkty (maks. ${graded?.maxPoints ?? question.points})`, points),
          field('Komentarz sprawdzającego', feedback)
        );
        details.append(grading);
      }
      if (question.explanation) details.append(create('p', '', question.explanation));
      report.append(details);
    });
    const ordinaryEvents = (attempt.events || []).filter((entry) => !signalTypes.has(entry.type));
    const events = document.createElement('details'); events.className = 'exam-attempt-events';
    const eventSummary = document.createElement('summary'); eventSummary.textContent = `Pozostałe zdarzenia próby (${ordinaryEvents.length})`;
    events.append(eventSummary);
    ordinaryEvents.forEach((entry) => events.append(attemptEventRow(entry, false)));
    report.append(events);
    const pendingAi = finished && (attempt.questions || []).some((question) => {
      const graded = attempt.result?.questionResults?.find((entry) => entry.questionId === question.questionId);
      return question.type === 'open_answer' && question.gradingMode === 'ai'
        && Number(question.points) > 0 && graded?.reviewStatus !== 'graded';
    });
    if (pendingAi) {
      const aiGrade = create('button', 'button button-soft', '✦ Sprawdź oczekujące odpowiedzi za pomocą AI');
      aiGrade.type = 'button'; aiGrade.dataset.examAction = 'ai-grade-attempt';
      aiGrade.disabled = state.aiGrading || state.gradingBusy;
      report.append(aiGrade);
    }
    if (finished && (attempt.questions || []).some((question) => question.type === 'open_answer' && question.gradingMode !== 'ungraded' && Number(question.points) > 0)) {
      const saveGrades = create('button', 'button button-primary', 'Zapisz punkty za pytania otwarte');
      saveGrades.type = 'button'; saveGrades.dataset.examAction = 'grade-attempt';
      saveGrades.disabled = state.gradingBusy || state.aiGrading;
      report.append(saveGrades);
    }
    return report;
  }

  function attemptEventRow(entry, alert) {
    const labels = {
      start: 'Rozpoczęcie próby', resume: 'Wznowienie próby', refresh: 'Odświeżenie strony',
      leave: 'Opuszczenie strony', timeout: 'Upłynięcie czasu', submit: 'Zakończenie próby',
      visibility_hidden: 'Ukrycie karty', visibility_visible: 'Powrót do karty',
      window_blur: 'Okno straciło aktywność', window_focus: 'Powrót do okna',
      fullscreen_enter: 'Włączenie pełnego ekranu', fullscreen_exit: 'Wyłączenie pełnego ekranu',
      connection_offline: 'Utrata połączenia', connection_online: 'Przywrócenie połączenia',
      cursor_leave: 'Kursor opuścił obszar strony', copy: 'Kopiowanie', paste: 'Wklejanie',
      context_menu: 'Otwarcie menu prawego przycisku', save_answer: 'Zapis odpowiedzi',
      change_question: 'Zmiana pytania', confirm_answer: 'Zatwierdzenie odpowiedzi'
    };
    const question = entry.index != null && Number.isSafeInteger(Number(entry.index)) && Number(entry.index) >= 0
      ? ` · pytanie ${Number(entry.index) + 1}` : '';
    return create(
      'p',
      alert ? 'exam-attempt-alert-row' : '',
      `${new Date(entry.occurredAt || entry.timestamp).toLocaleString('pl-PL')} · ${labels[entry.type] || entry.type}${question}`
    );
  }

  function answerCard(title, values, key) {
    const card = create('section', `assessment-answer-card${key ? ' is-key' : ''}`);
    card.append(create('h4', '', title));
    const entries = Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.trim()) : [];
    if (!entries.length) card.append(create('p', 'assessment-answer-empty', key ? 'Nie podano klucza.' : 'Brak odpowiedzi.'));
    else for (const value of entries) {
      const content = create('p'); window.ChemAssessmentText.render(content, value); content.style.fontSize = 'inherit'; card.append(content);
    }
    return card;
  }

  function renderSummary() {
    const validation = modelApi.validateExam(state.exam);
    elements.validation.className = `exam-validation${validation.valid ? ' is-valid' : ' is-error'}`;
    elements.validation.textContent = validation.valid ? 'Definicja jest gotowa do zapisu.' : validation.errors[0].message;
    const inlineQuestions = state.exam.questions.length;
    const refs = state.exam.questionRefs.length;
    const maxPoints = state.exam.questions.reduce((sum, question) => sum + (
      question.type === 'open_answer' && question.gradingMode === 'ungraded'
        ? 0
        : state.exam.scoring.equalPoints ? state.exam.scoring.defaultPoints : question.points
    ), 0);
    elements.summary.replaceChildren();
    [
      ['Status', state.exam.status === 'published' ? 'Opublikowany' : 'Szkic'],
      ['Pytania', `${inlineQuestions + refs} (${refs} z banku)`],
      ['Punkty własnych pytań', maxPoints],
      ['Próg', `${state.exam.metadata.passThreshold}%`],
      ['Timer', state.exam.timing.mode === 'none' ? 'Bez limitu' : state.exam.timing.mode === 'exam' ? 'Cały egzamin' : 'Na pytanie'],
      ['Próby', state.exam.attempts.mode === 'unlimited' ? 'Bez limitu' : state.exam.attempts.mode === 'one' ? '1' : state.exam.attempts.maxAttempts]
    ].forEach(([label, value]) => {
      const item = create('div'); item.append(create('small', '', label), create('strong', '', value)); elements.summary.append(item);
    });
  }

  function handleInput(event) {
    if (event.target.dataset.questionSearch) {
      if (state.questionQuery === event.target.value) return;
      state.questionQuery = event.target.value;
      pagedListApi?.reset(state.questionPaging, 'exam-questions');
      const list = elements.editor.querySelector('[data-question-list]');
      if (list) renderQuestionList(list);
      return;
    }
    if (event.type === 'input' && event.target.matches('[data-exam-media-alt]')) { handleMediaControl(event); return; }
    if (event.target.dataset.reviewSearch) { state.reviewQuery = event.target.value; renderReviewRoster(); return; }
    if (event.target.dataset.reviewFilter) { state.reviewFilter = event.target.value; renderReviewRoster(); return; }
    if (event.target.dataset.reviewAttempt && event.type === 'change') { void openAttemptReport(state.reviewUser.userId, event.target.value); return; }
    const gradeId = event.target.dataset.examGradePoints || event.target.dataset.examGradeFeedback;
    if (gradeId && state.attemptReport) {
      const key = gradeDraftKey(state.attemptReport); const drafts = state.gradeDrafts.get(key) || {};
      drafts[gradeId] = { ...drafts[gradeId], [event.target.dataset.examGradePoints ? 'points' : 'feedback']: event.target.value };
      state.gradeDrafts.set(key, drafts); return;
    }
    const control = event.target.closest('[data-exam-path]');
    if (!control || !control.dataset.examPath) {
      if (event.target.dataset.bankSearch && state.bankQuery !== event.target.value) filterBank(event.target.value);
      if (event.target.dataset.audienceSearch) {
        state.userQuery = event.target.value;
        renderAudienceResults(elements.editor.querySelector('[data-audience-results]'));
        const status = elements.editor.querySelector('[data-audience-status]');
        if (status) status.textContent = audienceStatus();
        window.clearTimeout(state.userSearchTimer);
        if (state.userQuery.trim().length >= 2 && state.usersHasMore) {
          state.userSearchTimer = window.setTimeout(() => void loadIdentityUsers(true), 250);
        }
      }
      return;
    }
    const value = control.type === 'checkbox' ? control.checked : control.value;
    if (control.dataset.examPath.startsWith('@')) updateQuestion(control, value);
    else updatePath(control.dataset.examPath, value, control.type);
    saveDrafts();
    renderSummary();
    elements.badge.textContent = 'Niezapisane zmiany';
  }

  function updatePath(path, raw, type) {
    if (['availability.from', 'availability.until', 'availability.mode', 'availability.timeZone'].includes(path)) {
      updateAvailabilityPath(path, raw);
      return;
    }
    const parts = path.split('.');
    let target = state.exam;
    while (parts.length > 1) target = target[parts.shift()];
    const key = parts[0];
    let value = raw;
    if (type === 'number') value = raw === '' ? null : Number(raw);
    if (['metadata.tags', 'metadata.categories', 'availability.userIds'].includes(path)) value = splitList(raw);
    if (path === 'randomization.categoryQuotas') value = String(raw).split('\n').map((line) => {
      const match = /^\s*(.+?):\s*(\d+)\s*$/.exec(line);
      return match ? { category: match[1].trim(), count: Number(match[2]) } : null;
    }).filter(Boolean);
    if (path === 'randomization.totalQuestions' && raw === '') value = null;
    if (path === 'resultVisibility.feedbackMode') {
      state.exam.resultVisibility.feedbackMode = value;
      state.exam.resultVisibility.studentResultVisible = value !== 'never';
      state.exam.resultVisibility.correctAnswers = value !== 'never';
      state.exam.resultVisibility.errors = value !== 'never';
      render();
      return;
    }
    if (path === 'availability.audienceMode') {
      target[key] = value;
      if (value === 'all') state.exam.availability.userIds = [];
      render();
      return;
    }
    if (path === 'resultVisibility.studentResultVisible') {
      target[key] = value;
      render();
      return;
    }
    if (path === 'examId') {
      value = String(raw).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80);
      if (!state.conflict?.bank && value !== state.exam.examId) clearConflict();
      elements.remove.disabled = !state.remoteSha || state.remoteExamId !== value || state.saving;
    }
    if (path === 'metadata.cover.ref' || path === 'metadata.cover.alt') {
      state.exam.metadata.cover = state.exam.metadata.cover || { ref: '', alt: '' };
      state.exam.metadata.cover[key] = value;
      return;
    }
    target[key] = value;
  }

  function updateQuestion(control, raw) {
    const editor = control.closest('[data-question-id]');
    if (!editor) return;
    const collection = editor.dataset.questionScope === 'bank' ? state.bank.questions : state.exam.questions;
    const question = collection.find((candidate) => candidate.questionId === editor.dataset.questionId);
    if (!question) return;
    const fieldName = control.dataset.examPath.slice(1);
    if (fieldName === 'type') {
      if (raw === question.type) return;
      const choiceTypes = ['single_choice', 'multiple_choice', 'true_false'];
      const losesFields = !choiceTypes.includes(raw) || !choiceTypes.includes(question.type) || raw === 'true_false' || question.type === 'true_false';
      const losesKeys = raw === 'single_choice' && question.correctAnswerIds?.length > 1;
      if ((losesFields || losesKeys) && !window.confirm(losesKeys
        ? 'Pytanie ma kilka poprawnych odpowiedzi. Zachować tylko pierwszą poprawną odpowiedź?'
        : 'Zmiana rodzaju pytania zastąpi pola odpowiedzi i klucz. Polecenie, obrazy pytania i wprowadzenie pozostaną. Kontynuować?')) { control.value = question.type; return; }
      const replacement = modelApi.createQuestion({ ...question, interaction: undefined, type: raw, questionId: question.questionId,
        ...(raw === 'true_false' ? { options: undefined, correctAnswerIds: undefined } : {}) });
      collection.splice(collection.indexOf(question), 1, replacement);
      if (editor.dataset.questionScope === 'bank') state.bankDirty = true;
      render();
      focusQuestionEditor();
      return;
    }
    if (fieldName === 'gradingMode') {
      question.gradingMode = ['ai', 'manual', 'ungraded'].includes(raw) ? raw : 'ai';
      if (editor.dataset.questionScope === 'bank') state.bankDirty = true;
      render();
      elements.editor.querySelector('[data-exam-path="@gradingMode"]')?.focus({ preventScroll: true });
      return;
    }
    if (fieldName === 'questionId') {
      const nextId = String(raw).trim();
      if (modelApi.createQuestion({ questionId: nextId }).questionId !== nextId) return;
      const previous = question.questionId;
      if (previous === nextId) return;
      const bank = editor.dataset.questionScope === 'bank';
      if (collection.some(item => item.questionId === nextId) || state.exam.questionRefs.includes(nextId)
          || (bank && state.exam.questions.some(item => item.questionId === nextId))) {
        control.value = previous;
        examNotice('Identyfikator zajęty', 'Wybierz inny identyfikator pytania.', 'error');
        return;
      }
      question.questionId = nextId;
      editor.dataset.questionId = nextId;
      editor.querySelectorAll('[data-question-id]').forEach(node => {
        if (node.dataset.questionId === previous) node.dataset.questionId = nextId;
      });
      if (bank) {
        state.exam.questionRefs = state.exam.questionRefs.map((id) => id === previous ? nextId : id);
        state.selectedBankQuestionId = nextId;
        state.bankDirty = true;
      } else state.selectedQuestionId = nextId;
      const list = elements.editor.querySelector(bank ? '[data-bank-list]' : '[data-question-list]');
      if (list) renderQuestionList(list, bank);
    } else if (fieldName === 'timeLimitSeconds') {
      question.timeLimitSeconds = raw === '' ? null : Number(raw) || 0;
      editor.querySelectorAll('.exam-preset-pill[data-time-preset]').forEach(pill => {
        const active = pill.dataset.timePreset === String(question.timeLimitSeconds);
        pill.classList.toggle('is-active', active); pill.setAttribute('aria-pressed', String(active));
      });
    } else if (['points', 'negativePoints', 'correctNumber', 'tolerance'].includes(fieldName)) question[fieldName] = Number(raw) || 0;
    else if (['categories', 'tags', 'acceptedAnswers', 'correctAnswerIds'].includes(fieldName)) question[fieldName] = splitList(raw, fieldName === 'acceptedAnswers' ? /\n/ : /[,\n]/);
    else if (fieldName === 'images') question.images = parseImages(raw);
    else if (fieldName === 'options') {
      question.options = String(raw).split('\n').map((line, index) => {
        const [requestedId, copy, ...imageParts] = line.split('|');
        const answerId = requestedId.trim() || `${question.questionId}-answer-${index + 1}`;
        return {
          answerId,
          text: String(copy || '').trim() || requestedId.trim(),
          images: parseAnswerImages(imageParts.join('|'))
        };
      }).filter((option) => option.text);
      question.correctAnswerIds = question.correctAnswerIds.filter((id) => question.options.some((option) => option.answerId === id));
      if (!question.correctAnswerIds.length && question.options[0]) question.correctAnswerIds = [question.options[0].answerId];
    } else if (fieldName === 'pairs') {
      question.pairs = String(raw).split('\n').map((line, index) => {
        const parts = line.split(/\s*=>\s*/, 2);
        const previous = question.pairs[index];
        return {
          pairId: previous?.pairId || `${question.questionId}-pair-${index + 1}`,
          left: parts[0]?.trim() || '',
          right: parts[1]?.trim() || '',
          leftImages: previous?.leftImages || [],
          rightImages: previous?.rightImages || []
        };
      }).filter((pair) => pair.left || pair.right);
    } else if (fieldName === 'items') {
      question.items = String(raw).split('\n').map((entry, index) => ({
        itemId: question.items[index]?.itemId || `${question.questionId}-item-${index + 1}`,
        text: entry.trim(),
        images: question.items[index]?.images || []
      })).filter((item) => item.text);
      question.correctOrder = question.items.map((item) => item.itemId);
    } else if (fieldName === 'blanks') {
      question.blanks = String(raw).split('\n').map((line, index) => {
        const [requestedId, answers] = line.split('|', 2);
        return { blankId: requestedId.trim() || `${question.questionId}-blank-${index + 1}`, acceptedAnswers: String(answers || '').split(';').map((item) => item.trim()).filter(Boolean), caseInsensitive: true };
      }).filter((blank) => blank.acceptedAnswers.length);
    } else question[fieldName] = raw;
    if (editor.dataset.questionScope === 'bank') state.bankDirty = true;
  }

  function mediaQuestion(panel) {
    if (!panel || panel.dataset.examMediaScope !== 'question') return null;
    const questions = panel.dataset.questionScope === 'bank' ? state.bank.questions : state.exam.questions;
    return questions.find((question) => question.questionId === panel.dataset.questionId) || null;
  }

  function handleMediaControl(event) {
    const targetSelect = event.target.closest('[data-exam-media-target]');
    if (targetSelect) {
      state.mediaTarget = targetSelect.value;
      return;
    }
    const alt = event.target.closest('[data-exam-media-alt]');
    if (alt) {
      const panel = alt.closest('[data-exam-media-scope]');
      const value = String(alt.value || '').trim().slice(0, 300) || 'Ilustracja do pytania';
      if (panel?.dataset.examMediaScope === 'cover') {
        if (state.exam.metadata.cover?.ref === alt.dataset.mediaRef) state.exam.metadata.cover.alt = value;
      } else {
        const question = mediaQuestion(panel);
        const images = imagesForTarget(question, alt.dataset.mediaTarget);
        const image = images?.[Number(alt.dataset.mediaIndex)];
        if (image) { image.alt = value; if (state.bank.questions.includes(question)) state.bankDirty = true; }
      }
      saveDrafts(); elements.badge.textContent = 'Niezapisane zmiany';
      return;
    }
    const fileInput = event.target.closest('[data-exam-media-input]');
    if (fileInput?.files?.length) {
      void uploadExamMediaFiles(Array.from(fileInput.files), fileInput.closest('[data-exam-media-scope]'));
      fileInput.value = '';
    }
  }

  function handleMediaDragOver(event) {
    const dropzone = event.target.closest('.exam-media-dropzone, [data-answer-target]');
    if (!dropzone) return;
    if (event.dataTransfer?.types?.length && !Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    dropzone.classList.add('is-dragover');
  }

  function handleMediaDragLeave(event) {
    const dropzone = event.target.closest('.exam-media-dropzone, [data-answer-target]');
    if (dropzone && !dropzone.contains(event.relatedTarget)) dropzone.classList.remove('is-dragover');
  }

  function handleMediaDrop(event) {
    const dropzone = event.target.closest('.exam-media-dropzone, [data-answer-target]');
    if (!dropzone) return;
    event.preventDefault();
    dropzone.classList.remove('is-dragover');
    const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith('image/'));
    if (dropzone.dataset.answerTarget) state.mediaTarget = dropzone.dataset.answerTarget;
    const panel = dropzone.closest('[data-exam-media-scope]') || dropzone.closest('.exam-question-editor')?.querySelector('[data-exam-media-scope]');
    if (panel && dropzone.dataset.answerTarget) panel.querySelector('[data-exam-media-target]').value = state.mediaTarget;
    if (files.length) void uploadExamMediaFiles(files, panel);
  }

  function handleMediaPaste(event) {
    const files = window.ChemMediaManager?.imageFiles?.(event.clipboardData) || Array.from(event.clipboardData?.items || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    if (event.defaultPrevented || event.target.closest('dialog')) return;
    const answer = event.target.closest('[data-answer-target]');
    if (answer) state.mediaTarget = answer.dataset.answerTarget;
    const panel = event.target.closest('[data-exam-media-scope]') || elements.editor.querySelector('[data-exam-media-scope]');
    if (!panel) return;
    if (answer) panel.querySelector('[data-exam-media-target]').value = state.mediaTarget;
    event.preventDefault();
    void uploadExamMediaFiles(files, panel);
  }

  let draggedQuestionId = null;

  function handleQuestionDragStart(event) {
    const card = event.currentTarget || event.target.closest('.exam-question-card');
    if (!card) return;
    draggedQuestionId = card.dataset.questionId;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', draggedQuestionId);
    }
    card.classList.add('is-dragging');
  }

  function handleQuestionDragOver(event) {
    const card = event.currentTarget || event.target.closest('.exam-question-card');
    if (!card || !draggedQuestionId || card.dataset.questionId === draggedQuestionId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = card.getBoundingClientRect();
    const isBelow = event.clientY > rect.top + rect.height / 2;
    card.classList.toggle('is-drop-below', isBelow);
    card.classList.toggle('is-drop-above', !isBelow);
  }

  function handleQuestionDragLeave(event) {
    const card = event.currentTarget || event.target.closest('.exam-question-card');
    if (card) {
      card.classList.remove('is-drop-above', 'is-drop-below');
    }
  }

  function handleQuestionDrop(event) {
    const card = event.currentTarget || event.target.closest('.exam-question-card');
    if (!card || !draggedQuestionId || card.dataset.questionId === draggedQuestionId) return;
    event.preventDefault();
    const targetId = card.dataset.questionId;
    const isBelow = card.classList.contains('is-drop-below');
    card.classList.remove('is-drop-above', 'is-drop-below');

    const fromIndex = state.exam.questions.findIndex((q) => q.questionId === draggedQuestionId);
    let toIndex = state.exam.questions.findIndex((q) => q.questionId === targetId);
    if (fromIndex >= 0 && toIndex >= 0) {
      const [moved] = state.exam.questions.splice(fromIndex, 1);
      if (isBelow && fromIndex > toIndex) toIndex += 1;
      else if (!isBelow && fromIndex < toIndex) toIndex -= 1;
      state.exam.questions.splice(Math.max(0, toIndex), 0, moved);
      state.selectedQuestionId = moved.questionId;
      saveDrafts();
      render();
    }
    draggedQuestionId = null;
  }

  function handleQuestionDragEnd(event) {
    const card = event.currentTarget || event.target.closest('.exam-question-card');
    if (card) card.classList.remove('is-dragging');
    document.querySelectorAll('.exam-question-card.is-drop-above, .exam-question-card.is-drop-below').forEach((el) => {
      el.classList.remove('is-drop-above', 'is-drop-below');
    });
    draggedQuestionId = null;
  }

  function addTypedQuestion(type) {
    const question = modelApi.createQuestion({ type });
    state.exam.questions.push(question);
    state.selectedQuestionId = question.questionId;
    revealQuestion(false);
    state.questionCatalogOpen = false;
    saveDrafts();
    render();
    focusQuestionPrompt();
  }

  function revealQuestion(bank) {
    const key = bank ? 'bank-questions' : 'exam-questions';
    const collection = bank ? state.bank.questions : state.exam.questions;
    const selected = bank ? state.selectedBankQuestionId : state.selectedQuestionId;
    state[bank ? 'bankQuery' : 'questionQuery'] = '';
    if (state.questionPaging) state.questionPaging.limits[key] = (Math.floor(Math.max(0, collection.findIndex(question => question.questionId === selected)) / state.questionPaging.pageSize) + 1) * state.questionPaging.pageSize;
  }

  function resetQuestionLists() {
    state.questionQuery = '';
    state.bankQuery = '';
    state.selectedBankQuestionId = '';
    state.questionCatalogOpen = !window.matchMedia?.('(max-width: 1000px)').matches;
    pagedListApi?.reset(state.questionPaging);
  }

  function focusQuestionPrompt() {
    const prompt = elements.editor.querySelector('.assessment-editor > textarea');
    prompt?.focus(); prompt?.select();
  }

  function focusQuestionEditor() {
    const heading = elements.editor.querySelector('.exam-current-question-heading h3');
    heading?.focus({ preventScroll: true }); heading?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }

  function handleEditorKeydown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      const activeTag = document.activeElement?.tagName;
      if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
        if (state.tab === 'questions' && state.selectedQuestionId) {
          event.preventDefault();
          duplicateQuestion(state.exam.questions, state.selectedQuestionId, false);
          return;
        }
      }
    }
    handleMediaKeydown(event);
  }

  function handleMediaKeydown(event) {
    const dropzone = event.target.closest('.exam-media-dropzone');
    if (!dropzone || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (!state.mediaUploading) {
      dropzone.closest('[data-exam-media-scope]')?.querySelector('[data-exam-media-input]')?.click();
    }
  }

  async function uploadExamMediaFiles(files, panel) {
    if (!panel || state.mediaUploading || !files.length) return;
    const cover = panel.dataset.examMediaScope === 'cover';
    const target = panel.querySelector('[data-exam-media-target]')?.value || state.mediaTarget || 'question';
    const current = cover ? [] : imagesForTarget(mediaQuestion(panel), target) || [];
    const limit = cover ? 1 : Math.max(0, Math.min(8, (target === 'question' ? 12 : 4) - current.length));
    if (files.length > limit) {
      examNotice('Sprawdź liczbę obrazów', limit
        ? `Wybrano ${files.length}. W tym miejscu możesz dodać jednocześnie do ${limit}. Pozostałe pliki możesz wgrać do biblioteki.`
        : 'Usuń jeden z przypisanych obrazów, aby dodać kolejny.', 'warning');
      return;
    }
    const selected = files;
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
    if (selected.some(file => !allowed.has(file.type) || file.size <= 0 || file.size > 4 * 1024 * 1024)) {
      examNotice('Nie dodano obrazu', 'Wybierz obraz PNG, JPG, WebP, GIF lub SVG o rozmiarze do 4 MB.', 'error'); return;
    }
    const destination = mediaDestination(panel), exam = state.exam;
    state.mediaUploading = true;
    panel.setAttribute('aria-busy', 'true');
    const dropzone = panel.querySelector('.exam-media-dropzone');
    if (dropzone) { dropzone.setAttribute('aria-disabled', 'true'); dropzone.querySelector('strong').textContent = 'Dodawanie obrazów…'; }
    let uploadedCount = 0, owner;
    try {
      owner = await ensureMediaOwnerForPanel(panel);
      if (!owner || !owner.current()) return;
      const createThumbnails = selected.some(file => file.type !== 'image/svg+xml') ? await window.ChemMediaManager.chooseThumbnails?.(owner) : false;
      if (!owner.current()) return;
      if (createThumbnails === null) { elements.status.textContent = 'Dodawanie obrazów anulowano.'; return; }
      for (const [index, file] of selected.entries()) {
        if (!owner.current()) break;
        elements.status.textContent = `Dodawanie obrazu ${index + 1}/${selected.length} ${owner.materialKind === 'question_bank' ? 'do banku pytań' : 'do tego egzaminu'}…`;
        const media = await window.ChemMediaManager.uploadImage(file, { ...owner, createThumbnails });
        if (!owner.current()) break;
        if (destination(media)) { uploadedCount++; saveDrafts(); }
      }
      if (owner.current()) elements.status.textContent = `Dodano obrazy: ${uploadedCount}. Zapisz szkic, aby zachować zmiany w pytaniach.`;
    } catch (error) {
      if (state.exam === exam) examNotice('Nie dodano obrazu', error.message || 'Spróbuj ponownie.', 'error');
    } finally {
      state.mediaUploading = false;
      if (state.exam === exam) {
        refreshMediaPanel(panel);
        if (uploadedCount) {
          const currentPanel = Array.from(elements.editor.querySelectorAll('[data-exam-media-scope]')).find(candidate => candidate.dataset.questionId === panel.dataset.questionId && candidate.dataset.questionScope === panel.dataset.questionScope);
          const details = currentPanel?.closest('.exam-question-media-details'); if (details) details.open = true;
        }
        renderSummary();
        if (uploadedCount) elements.badge.textContent = 'Niezapisane zmiany';
      }
    }
  }

  function handleAction(event) {
    const button = event.target.closest('[data-exam-action]');
    if (!button) return;
    const action = button.dataset.examAction;
    const questionId = button.dataset.questionId;
    if (action === 'open-media-manager') {
      openExamMediaManager(button.closest('[data-exam-media-scope]'));
    } else if (action === 'choose-media') {
      if (!state.mediaUploading) button.closest('[data-exam-media-scope]')?.querySelector('[data-exam-media-input]')?.click();
    } else if (action === 'remove-media-reference') {
      const panel = button.closest('[data-exam-media-scope]');
      if (panel?.dataset.examMediaScope === 'cover') state.exam.metadata.cover = null;
      else {
        const question = mediaQuestion(panel);
        const images = imagesForTarget(question, button.dataset.mediaTarget);
        if (images) { images.splice(Number(button.dataset.mediaIndex), 1); if (state.bank.questions.includes(question)) state.bankDirty = true; }
      }
      render();
    } else if (action === 'add-question') {
      addTypedQuestion('single_choice');
    } else if (action === 'select-question') { state.selectedQuestionId = questionId; state.questionCatalogOpen = false; render(); focusQuestionEditor(); }
    else if (action === 'duplicate-question') duplicateQuestion(state.exam.questions, questionId, false);
    else if (action === 'delete-question') deleteQuestion(state.exam.questions, questionId, false);
    else if (action === 'remove-bank-reference') {
      state.exam.questionRefs = state.exam.questionRefs.filter((id) => id !== questionId);
      if (state.selectedBankQuestionId === questionId) state.selectedBankQuestionId = '';
      render();
      examNotice('Usunięto z egzaminu', 'Pytanie pozostaje w banku.');
    }
    else if (action === 'add-bank-question') {
      const question = modelApi.createQuestion(); state.bank.questions.push(question); state.selectedBankQuestionId = question.questionId; state.bankDirty = true; revealQuestion(true); render(); focusQuestionPrompt();
    } else if (action === 'select-bank-question' || action === 'select-bank-reference') { state.selectedBankQuestionId = questionId; if (action === 'select-bank-reference') { state.tab = 'bank'; revealQuestion(true); } render(); focusQuestionEditor(); }
    else if (action === 'duplicate-bank-question') duplicateQuestion(state.bank.questions, questionId, true);
    else if (action === 'delete-bank-question') deleteQuestion(state.bank.questions, questionId, true);
    else if (action === 'use-bank-question') return addBankReference(questionId, button);
    else if (action === 'show-bank-reference') return showBankReference(questionId);
    else if (action === 'refresh-report') void loadReport();
    else if (action === 'refresh-review') void loadReviewQueue();
    else if (action === 'first-report') void loadReport();
    else if (action === 'next-report' && state.report?.cursor) void loadReport(state.report.cursor);
    else if (action === 'open-attempt-report') void openAttemptReport(button.dataset.userId, button.dataset.attemptId);
    else if (action === 'reset-attempt') void resetAttempt(button.dataset.userId, button.dataset.attemptId);
    else if (action === 'ai-grade-attempt') void aiGradeAttemptReport(button);
    else if (action === 'grade-attempt') void gradeAttemptReport();
    else if (action === 'add-audience-user') {
      if (!state.exam.availability.userIds.includes(button.dataset.userId)) state.exam.availability.userIds.push(button.dataset.userId);
      state.exam.availability.audienceMode = 'selected'; render();
    } else if (action === 'remove-audience-user') {
      state.exam.availability.userIds = state.exam.availability.userIds.filter((userId) => userId !== button.dataset.userId); render();
    } else if (action === 'load-audience-users') void loadIdentityUsers(true);
    saveDrafts();
  }

  async function loadIdentityUsers(loadAll) {
    state.usersLoadAllRequested = state.usersLoadAllRequested || Boolean(loadAll);
    if (state.usersPromise || !state.usersHasMore) return state.usersPromise;
    state.usersLoading = true; state.usersError = '';
    const status = elements.editor.querySelector('[data-audience-status]');
    if (status) status.textContent = audienceStatus();
    state.usersPromise = (async () => {
      try {
        do {
          const page = state.usersPage + 1;
          const payload = await identityUsersPage(page);
          const known = new Map(state.users.map((user) => [user.id, user]));
          (payload.users || []).forEach((user) => { if (user?.id) known.set(user.id, user); });
          state.users = [...known.values()].sort((left, right) => userLabel(left, left.id).localeCompare(userLabel(right, right.id), 'pl'));
          state.usersPage = page;
          state.usersHasMore = Boolean(payload.pagination?.hasMore);
          state.usersTotal = Number.isFinite(Number(payload.pagination?.total)) ? Number(payload.pagination.total) : state.usersTotal;
        } while (state.usersHasMore && state.usersLoadAllRequested);
      } catch (error) {
        state.usersError = error.message || 'Nie udało się wczytać listy użytkowników.';
      } finally {
        state.usersLoading = false; state.usersPromise = null;
        if (!state.usersHasMore) state.usersLoadAllRequested = false;
        if (state.tab === 'access') render();
      }
    })();
    return state.usersPromise;
  }

  async function identityUsersPage(page) {
    const token = await window.ChemAuth.getAccessToken();
    const url = new URL('/.netlify/functions/admin-users', window.location.origin);
    url.searchParams.set('page', String(page)); url.searchParams.set('perPage', '100');
    const response = await fetch(url, {
      credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Nie udało się pobrać użytkowników.');
    return payload;
  }

  function duplicateQuestion(collection, questionId, bank) {
    const source = collection.find((question) => question.questionId === questionId);
    if (!source) return;
    const clone = modelApi.createQuestion({ ...structuredClone(source), questionId: '' });
    clone.prompt = `${clone.prompt} — kopia`;
    collection.splice(collection.indexOf(source) + 1, 0, clone);
    if (bank) { state.selectedBankQuestionId = clone.questionId; state.bankDirty = true; }
    else state.selectedQuestionId = clone.questionId;
    revealQuestion(bank);
    render();
    focusQuestionPrompt();
  }

  function deleteQuestion(collection, questionId, bank) {
    if (!window.confirm(bank ? 'Usunąć pytanie ze wspólnego banku? Inne egzaminy, które z niego korzystają, mogą przestać działać.'
      : 'Usunąć to pytanie? Zmiana zostanie utrwalona, gdy zapiszesz szkic lub opublikujesz egzamin.')) return;
    const index = collection.findIndex((question) => question.questionId === questionId);
    if (index < 0) return;
    collection.splice(index, 1);
    const neighbor = collection[Math.min(index, collection.length - 1)]?.questionId || '';
    if (bank) {
      state.exam.questionRefs = state.exam.questionRefs.filter((id) => id !== questionId);
      state.selectedBankQuestionId = neighbor;
      state.bankDirty = true;
    } else state.selectedQuestionId = neighbor;
    revealQuestion(bank);
    render();
  }

  function filterBank(query) {
    state.bankQuery = String(query || ''); pagedListApi?.reset(state.questionPaging, 'bank-questions');
    const list = elements.editor.querySelector('[data-bank-list]');
    if (list) renderQuestionList(list, true);
  }

  function isConflict(error) {
    return ['CONTENT_WRITE_CONFLICT', 'CONTENT_FILE_ALREADY_EXISTS'].includes(error?.code);
  }

  let comparison = null;
  function closeComparison() {
    const dialog = byId('exam-conflict');
    if (dialog.open) dialog.close();
    comparison = null;
    byId('exam-conflict-differences').replaceChildren();
  }

  function clearConflict() {
    state.conflict = null;
    byId('exam-conflict-notice').hidden = true;
    closeComparison();
  }

  function handleConflict(bank, bankWritten = false) {
    const file = bank ? 'question-bank.json' : state.exam.examId + '/exam.json';
    const conflict = state.conflict = { bank, file, repositoryId: state.repositoryId, examId: state.exam.examId };
    const notice = byId('exam-conflict-notice');
    const title = bank ? 'Konflikt w banku pytań' : 'Konflikt wersji egzaminu';
    notice.hidden = false;
    notice.querySelector('span').textContent = title + ' · ' + file;
    examNotice(title, (bankWritten ? 'Bank pytań zapisano. ' : '') +
      'Egzamin nie został zapisany. Twoje zmiany są w edytorze. Porównaj je z biblioteką.', 'warning');
    if (!elements.workspace.hidden) return compareVersions(conflict);
  }

  function downloadConflictCopy() {
    if (!state.conflict) return;
    const bank = state.conflict.bank;
    const link = document.createElement('a');
    link.download = (bank ? 'bank-pytan' : state.exam.examId) + '-moj-szkic.json';
    const json = JSON.stringify(bank ? state.bank : state.exam, null, 2);
    link.href = URL.createObjectURL(new Blob([json + '\n'], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function compareVersions(conflict) {
    if (!conflict || state.conflict !== conflict || state.repositoryId !== conflict.repositoryId) return;
    const { bank, repositoryId, examId } = conflict;
    const dialog = byId('exam-conflict');
    const description = byId('exam-conflict-description');
    const host = byId('exam-conflict-differences');
    const apply = byId('exam-conflict-apply');
    const session = comparison = { conflict, owner:bank ? state.bank : state.exam };
    const active = () => session === comparison && dialog.open && conflict === state.conflict &&
      state.repositoryId === repositoryId && session.owner === (bank ? state.bank : state.exam) &&
      (bank || state.exam.examId === examId);
    session.active = active;
    byId('exam-conflict-title').textContent = bank ? 'Porównaj bank pytań' : 'Porównaj wersje egzaminu';
    description.textContent = 'Pobieranie aktualnej wersji z biblioteki…';
    host.replaceChildren();
    apply.disabled = true;
    if (!dialog.open) dialog.showModal();
    try {
      const options = { repositoryId, refresh:true };
      const response = bank ? await library.readQuestionBank(options) : await library.readExam(examId, options);
      if (!active()) return;
      const parsed = JSON.parse(response.content);
      const hasQuestions = Array.isArray(parsed?.questions) || (!bank && parsed?.questions == null && Array.isArray(parsed?.questionRefs));
      if (!response.sha || !hasQuestions || (parsed.version != null && parsed.version !== 1) || (!bank && parsed.examId !== examId) ||
        (response.repositoryId && response.repositoryId !== repositoryId)) throw new Error('Nie można potwierdzić wersji pliku.');
      if (parsed.questions?.some(q => !q?.questionId)) throw new Error('W bibliotece są pytania bez identyfikatora. Sprawdź plik przed połączeniem.');
      session.sha = response.sha;
      const normalize = bank ? modelApi.createQuestionBank : modelApi.createExam;
      session.snapshot = JSON.stringify(session.owner);
      session.remote = normalize(parsed);
      const base = bank ? state.bankSha && state.savedBank :
        state.remoteExamId === examId && state.remoteSha && state.savedDefinition;
      session.plan = window.ChemExamRevisions.compare(base ? JSON.parse(base) : null, JSON.parse(session.snapshot), session.remote);
      const { changes } = session.plan;
      const count = changes.filter(change => !change.choice).length;
      const help = count ? 'Wybierz wersję dla każdej oznaczonej różnicy (' + count + '). ' :
        'Sprawdź proponowane połączenie. Możesz zmienić każdy wybór. ';
      description.textContent = (changes.length ? help : 'Treść obu wersji jest zgodna. ') +
        (changes.some(change => change.mine?.questionId || change.theirs?.questionId)
          ? 'Widać zmienione pola. Wybierasz całe pytanie z kluczem. ' : '') +
        'Zastosowanie zaktualizuje tylko edytor. Potem ponownie wybierz zapis lub publikację.';
      if (!bank && (!state.remoteSha || state.remoteExamId !== examId)) {
        description.textContent = 'W bibliotece istnieje już egzamin o ID „' + examId + '”. Jeśli to inny egzamin, wróć do szkicu i zmień ID. ' + description.textContent;
      }
      if (!bank && session.remote.status === 'published') {
        description.textContent += ' W bibliotece ten egzamin jest opublikowany.';
      }
      window.ChemExamRevisions.showChanges(host, changes, apply);
    } catch (error) {
      if (!active()) return;
      description.textContent = 'Nie udało się porównać wersji. Pobierz swój szkic lub spróbuj ponownie. ' +
        (error instanceof SyntaxError ? 'Sprawdź plik w bibliotece.' : error.message || '');
      const retry = create('button', 'button button-soft', 'Spróbuj ponownie');
      retry.type = 'button';
      retry.addEventListener('click', () => void compareVersions(conflict));
      host.append(retry);
    }
  }

  function applyComparison() {
    const session = comparison;
    if (!session?.plan || !session.active()) return;
    const { conflict, snapshot, owner, remote, sha, plan } = session;
    if (state.saving || state.mediaOwnerPromise || state.mediaUploading || JSON.stringify(owner) !== snapshot) {
      byId('exam-conflict-description').textContent = 'Szkic zmienił się podczas porównywania. Zamknij okno i porównaj ponownie.';
      return;
    }
    const result = plan.resolve();
    if (plan.changes.some(change => change.choice === 'remote') &&
        !window.confirm('Zastosować zaznaczone wersje z biblioteki w szkicu? Możesz najpierw pobrać własną kopię.')) return;
    resetQuestionLists();
    if (conflict.bank) {
      state.bank = result;
      state.bankSha = sha;
      state.savedBank = JSON.stringify(remote);
      state.bankDirty = JSON.stringify(result) !== state.savedBank;
      state.selectedBankQuestionId = result.questions[0]?.questionId || '';
    } else {
      state.exam = result;
      state.remoteExamId = result.examId;
      state.remoteSha = sha;
      state.savedDefinition = definitionSignature(remote);
      state.selectedQuestionId = result.questions[0]?.questionId || '';
      state.report = state.attemptReport = null;
      clearReviewSelection();
    }
    state.openRequest = (state.openRequest || 0) + 1;
    clearConflict();
    saveDrafts();
    render();
    renderLibrary();
    const pending = state.bankDirty || hasUnsavedExamChanges();
    examNotice('Wersje porównane', pending ? 'Sprawdź zmiany w edytorze i zapisz je.' : 'W edytorze masz wersję z biblioteki.', 'success');
  }

  async function saveExam(status) {
    if (state.saving) return;
    if (state.mediaUploading || state.mediaOwnerPromise) { elements.status.textContent = 'Poczekaj na zakończenie dodawania obrazów.'; return; }
    const owner = state.exam, id = owner.examId, repositoryId = state.repositoryId, bank = state.bank;
    const current = () => state.exam === owner && owner.examId === id && state.repositoryId === repositoryId;
    const draft = { ...owner, status };
    const validation = modelApi.validateExam(draft, { allowDraft: status === 'draft' });
    if (!validation.valid) { render(); examNotice('Sprawdź egzamin', validation.errors[0].message, 'error'); return; }
    const renamed = state.remoteSha && state.remoteExamId !== state.exam.examId;
    if (renamed && !window.confirm('ID wskazuje nową ścieżkę. Utworzyć nowy egzamin i pozostawić poprzedni bez zmian?')) return;
    let savingBank = false, bankWritten = false;
    state.openRequest = (state.openRequest || 0) + 1;
    state.saving = true; render();
    try {
      const content = modelApi.serializeExam(draft);
      if (state.bankDirty) {
        savingBank = true;
        const bankContent = modelApi.serializeQuestionBank(bank);
        const bankSaved = await library.save('question_bank', {
          filename: 'question-bank.json',
          content: bankContent,
          expectedSha: state.bankSha,
          repositoryId
        });
        if (state.repositoryId !== repositoryId || state.bank !== bank) return;
        state.bankSha = bankSaved.sha || '';
        state.savedBank = JSON.stringify(JSON.parse(bankContent));
        state.bankDirty = JSON.stringify(modelApi.createQuestionBank(bank)) !== state.savedBank;
        savingBank = false;
        bankWritten = true;
        if (state.conflict?.bank) clearConflict();
        saveDrafts();
        if (!current()) return;
      }
      const saved = await library.save('exam', {
        filename: id,
        content,
        expectedSha: renamed ? '' : state.remoteSha,
        repositoryId
      });
      if (!current()) return;
      clearConflict();
      state.remoteSha = saved.sha || '';
      state.remoteExamId = id; owner.status = status;
      state.savedDefinition = definitionSignature(JSON.parse(content));
      saveDrafts();
      await loadAssets(true, { keepBank: true });
      if (!current()) return;
      const pending = hasUnsavedExamChanges() || state.bankDirty;
      examNotice(pending ? 'Są nowsze zmiany' : status === 'published' ? 'Opublikowano egzamin' : 'Zapisano szkic',
        pending ? 'Wysłaną wersję zapisano. Nowsze zmiany nadal czekają na zapis.'
          : status === 'published' ? 'Egzamin został opublikowany.' : 'Szkic egzaminu zapisano.', pending ? 'warning' : 'success');
      window.document.dispatchEvent(new CustomEvent('chemdisk-content-changed', {
        detail: { kind: 'exam', repositoryId }
      }));
    } catch (error) {
      if (!current()) return;
      saveDrafts();
      if (isConflict(error)) {
        await handleConflict(savingBank, bankWritten);
      } else {
        const title = savingBank ? 'Nie zapisano banku pytań' : 'Błąd zapisu egzaminu';
        examNotice(title, (bankWritten ? 'Bank pytań zapisano. ' : '') + (error.message || 'Nie udało się zapisać zmian.'), 'error');
      }
    } finally { state.saving = false; render(); }
  }

  function previewExam() {
    if (state.saving || state.mediaUploading || state.mediaOwnerPromise) {
      elements.status.textContent = 'Poczekaj na zakończenie zapisu i dodawania obrazów, a następnie otwórz podgląd.';
      return;
    }
    if (hasUnsavedExamChanges() || state.bankDirty) {
      examNotice('Podgląd ucznia', 'Zapisz zmiany przed podglądem. Tekst i przypisane obrazy są jeszcze tylko w szkicu na tym urządzeniu.', 'warning');
      return;
    }
    const validation = modelApi.validateExam(state.exam);
    if (!validation.valid || !state.remoteSha || state.remoteExamId !== state.exam.examId) {
      examNotice('Podgląd ucznia', validation.valid ? 'Zapisz egzamin przed podglądem.' : validation.errors[0].message, 'warning');
      return;
    }
    const url = new URL(library.examUrl(state.exam.examId, state.repositoryId, modelApi.canonicalMaterialId(state.repositoryId, state.exam.examId)), window.location.origin);
    url.searchParams.set('preview', '1');
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  }

  async function deleteExam() {
    if (!state.remoteSha || state.remoteExamId !== state.exam.examId) return;
    const id = state.remoteExamId, sha = state.remoteSha, repositoryId = state.repositoryId;
    const current = () => state.exam.examId === id && state.remoteSha === sha && state.repositoryId === repositoryId;
    try {
      const warning = await examDeletionWarning(id, repositoryId);
      if (!current() || state.saving) return;
      if (!window.confirm(`${warning}Usunąć zapisany egzamin z biblioteki? Plik można odzyskać z historii repozytorium.`)) return;
      await library.remove('exam', { filename: id, expectedSha: sha, repositoryId });
      if (!current()) return;
      if (!state.conflict?.bank) clearConflict();
      state.remoteSha = '';
      state.remoteExamId = '';
      saveDrafts();
      elements.status.textContent = 'Egzamin usunięto z biblioteki. Szkic na tym urządzeniu pozostał w edytorze.';
      await loadAssets(true, { keepBank: true });
      window.document.dispatchEvent(new CustomEvent('chemdisk-content-changed', {
        detail: { kind: 'exam', repositoryId: state.repositoryId }
      }));
    } catch (error) { elements.status.textContent = error.message || 'Nie udało się usunąć egzaminu.'; }
  }

  async function examDeletionWarning(examId, repositoryId) {
    const references = await adminRequest({ view: 'references', repo: repositoryId, exam: examId });
    const places = (references.references || []).slice(0, 12).map((entry) => (
      `• ${entry.source === 'lesson' ? 'Lekcja' : 'Dashboard'}: ${entry.title || entry.filename || entry.materialId}`
    ));
    return references.count
      ? `Egzamin jest używany w ${references.count} miejscu/miejscach. Usunięcie pozostawi niedziałające odwołania:\n${places.join('\n')}${references.count > places.length ? `\n• …i ${references.count - places.length} kolejnych` : ''}\n\n${references.note || ''}\n\n`
      : `${references.note || 'Nie znaleziono odwołań w Dashboardzie ani lekcjach.'}\n\n`;
  }

  async function deletionWarning(asset) {
    if (!asset?.filename) throw new Error('Nie wybrano egzaminu do usunięcia.');
    return examDeletionWarning(asset.filename, asset.repositoryId || state.repositoryId);
  }

  function assetDeleted(asset) {
    if (!state.initialized || !asset?.filename) return;
    const repositoryId = asset.repositoryId || state.repositoryId;
    if (repositoryId !== state.repositoryId) return;
    state.assets = state.assets.filter((entry) => entry.filename !== asset.filename);
    if (state.remoteExamId === asset.filename) {
      if (!state.conflict?.bank) clearConflict();
      state.remoteSha = '';
      state.remoteExamId = '';
      saveDrafts();
      state.report = null;
      state.attemptReport = null;
      elements.status.textContent = 'Egzamin usunięto z biblioteki. Szkic na tym urządzeniu pozostał w edytorze.';
    }
    renderLibrary();
    render();
  }

  async function loadReport(cursor = '') {
    if (!state.remoteSha || state.reportLoading) return;
    state.reportLoading = true; render();
    try {
      state.report = await adminRequest({ view: 'overview', repo: state.repositoryId, exam: state.exam.examId, ...(cursor ? { cursor } : {}) });
      state.report.requestCursor = cursor;
      if (state.attemptReport && !state.report.attempts.some((attempt) => attempt.attemptId === state.attemptReport.attemptId)) state.attemptReport = null;
    } catch (error) { elements.status.textContent = error.message || 'Nie udało się pobrać raportu.'; }
    finally { state.reportLoading = false; render(); }
  }

  async function openAttemptReport(userId, attemptId) {
    if (state.gradingBusy || state.aiGrading) return;
    const request = ++state.attemptRequest; const scope = reviewScope();
    state.attemptLoading = true;
    if (state.tab === 'review') render();
    try {
      const payload = await adminRequest({ view: 'attempt', repo: state.repositoryId, exam: state.exam.examId, userId, attemptId });
      if (request !== state.attemptRequest || scope !== reviewScope()) return;
      state.attemptReport = payload.attempt;
    } catch (error) { if (request === state.attemptRequest && scope === reviewScope()) elements.status.textContent = error.message || 'Nie udało się pobrać próby.'; }
    finally { if (request === state.attemptRequest && scope === reviewScope()) { state.attemptLoading = false; render(); } }
  }

  async function resetAttempt(userId, attemptId) {
    if (state.gradingBusy || state.aiGrading) return;
    if (!window.confirm('Zresetować tę próbę? Pozostałe próby ucznia zostaną zachowane, a postęp egzaminu przeliczony ponownie.')) return;
    const scope = reviewScope();
    const draftKey = gradeDraftKey({ userId, attemptId });
    state.gradingBusy = true; render();
    try {
      await adminMutation({ repositoryId: state.repositoryId, examId: state.exam.examId, targetUserId: userId, attemptId, operationId: `admin-reset:${cryptoId()}` });
      state.gradeDrafts.delete(draftKey);
      if (scope !== reviewScope()) return;
      state.attemptReport = null;
      state.reviewUser = null;
      state.report = null;
      if (state.tab === 'review') await loadReviewQueue();
      else await loadReport();
    } catch (error) { elements.status.textContent = error.message || 'Nie udało się zresetować próby.'; }
    finally { state.gradingBusy = false; render(); }
  }

  async function gradeAttemptReport() {
    const attempt = state.attemptReport;
    if (!attempt || state.gradingBusy || state.aiGrading) return;
    const scope = reviewScope();
    const grades = Array.from(elements.editor.querySelectorAll('[data-exam-grade-points]')).filter((control) => control.value !== '').map((control) => ({
      questionId: control.dataset.examGradePoints,
      points: control.value === '' ? NaN : Number(control.value),
      feedback: elements.editor.querySelector(`[data-exam-grade-feedback="${CSS.escape(control.dataset.examGradePoints)}"]`)?.value || ''
    }));
    if (!grades.length || grades.some((grade) => !Number.isFinite(grade.points))) {
      elements.status.textContent = 'Wpisz punkty dla co najmniej jednego pytania. Puste pola pozostaną do oceny.';
      elements.status.classList.add('is-error');
      return;
    }
    state.gradingBusy = true; render();
    try {
      const payload = await adminGrade({
        action: 'grade', repositoryId: state.repositoryId, examId: state.exam.examId,
        targetUserId: attempt.userId, attemptId: attempt.attemptId, revision: attempt.revision,
        operationId: `admin-grade:${cryptoId()}`, grades
      });
      const drafts = state.gradeDrafts.get(gradeDraftKey(attempt));
      if (drafts) {
        grades.forEach((grade) => delete drafts[grade.questionId]);
        if (!Object.keys(drafts).length) state.gradeDrafts.delete(gradeDraftKey(attempt));
      }
      if (scope !== reviewScope()) return;
      acceptGradedAttempt(payload.attempt);
      elements.status.classList.remove('is-error');
      const warning = payload.warnings?.length ? ' Ocena jest zapisana; synchronizacja raportu dokończy się później.' : '';
      elements.status.textContent = payload.attempt.result?.gradingStatus === 'pending_review'
        ? `Punkty zapisano. Niektóre odpowiedzi nadal czekają na ocenę.${warning}`
        : `Punkty zapisano, a wynik ucznia został przeliczony.${warning}`;
      if (state.tab !== 'review') await loadReport();
    } catch (error) {
      elements.status.textContent = error.message || 'Nie udało się zapisać punktów.';
      elements.status.classList.add('is-error');
    } finally { state.gradingBusy = false; render(); }
  }

  function acceptGradedAttempt(attempt) {
    state.attemptReport = attempt;
    const update = (item) => item.attemptId === attempt.attemptId && (!item.userId || item.userId === attempt.userId)
      ? { ...item, gradingStatus: attempt.result?.gradingStatus, scorePercent: attempt.result?.scorePercent, passed: attempt.result?.passed, pendingQuestionCount: attempt.result?.pendingQuestionIds?.length || 0 } : item;
    if (state.reviewQueue?.scope === reviewScope()) state.reviewQueue.attempts = state.reviewQueue.attempts.map(update);
    if (state.reviewUser?.scope === reviewScope()) state.reviewUser.attempts = state.reviewUser.attempts.map(update);
    state.report = null;
  }

  async function aiGradeAttemptReport(button) {
    const attempt = state.attemptReport;
    if (!attempt || state.aiGrading || state.gradingBusy) return;
    if (state.gradeDrafts.has(gradeDraftKey(attempt))) { elements.status.textContent = 'Najpierw zapisz ręczne punkty i komentarze, zanim uruchomisz AI.'; return; }
    const scope = reviewScope();
    state.aiGrading = true;
    if (button) {
      button.disabled = true;
      button.textContent = 'AI sprawdza odpowiedzi…';
    }
    elements.status.classList.remove('is-error');
    elements.status.textContent = 'AI ocenia oczekujące odpowiedzi. Zwykle jest to jedno zbiorcze wywołanie…';
    render();
    try {
      const payload = await adminGrade({
        action: 'ai-grade', repositoryId: state.repositoryId, examId: state.exam.examId,
        targetUserId: attempt.userId, attemptId: attempt.attemptId, revision: attempt.revision,
        operationId: `admin-ai-grade:${cryptoId()}`
      });
      if (scope !== reviewScope()) return;
      acceptGradedAttempt(payload.attempt);
      const warning = payload.warnings?.length ? ' Ocena jest zapisana; synchronizacja raportu dokończy się później.' : '';
      elements.status.textContent = payload.attempt.result?.gradingStatus === 'pending_review'
        ? `AI oceniło ${payload.aiGradedCount || 0} odpowiedzi.${payload.aiDeferredCount ? ` Kolejne ${payload.aiDeferredCount} czekają na następne kliknięcie „Oceń AI”.` : ' Pozostałe wymagają sprawdzenia.'}${aiReviewIssueSummary(payload)}${warning}`
        : `AI oceniło odpowiedzi, a wynik ucznia został przeliczony.${warning}`;
      if (state.tab !== 'review') await loadReport();
    } catch (error) {
      elements.status.textContent = error.message || 'Nie udało się uruchomić oceny AI.';
      elements.status.classList.add('is-error');
    } finally {
      state.aiGrading = false;
      render();
      // loadReport may have replaced the clicked button while grading a batch.
      elements.editor.querySelectorAll('[data-exam-action="ai-grade-attempt"]').forEach((control) => {
        control.disabled = false;
        control.textContent = '✦ Sprawdź oczekujące odpowiedzi za pomocą AI';
      });
    }
  }

  async function adminRequest(params) {
    const token = await window.ChemAuth.getAccessToken();
    const url = new URL('/.netlify/functions/admin-exams', window.location.origin);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    const response = await fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, credentials: 'same-origin', cache: 'no-store' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Błąd raportu egzaminu.');
    return payload;
  }

  async function adminMutation(body) {
    const token = await window.ChemAuth.getAccessToken();
    const response = await fetch('/.netlify/functions/admin-exams', {
      method: 'DELETE', credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Błąd resetowania próby.');
    return payload;
  }

  async function adminGrade(body) {
    const token = await window.ChemAuth.getAccessToken();
    if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie i otwórz raport.');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    let response, payload;
    try {
      response = await fetch('/.netlify/functions/admin-exams', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      payload = await response.json().catch(() => ({}));
    } catch {
      throw new Error('Nie otrzymano odpowiedzi serwera. Odśwież próbę przed ponowną oceną — poprzednia operacja mogła zostać zapisana.');
    } finally { window.clearTimeout(timeout); }
    if (!response.ok) {
      const messages = {
        AI_NOT_CONFIGURED: 'Najpierw przypisz konfigurację AI do modułu aiGrader w panelu AI / Modele.',
        AI_RATE_LIMITED: 'Dostawca AI ograniczył ruch. Spróbuj ponownie później albo oceń odpowiedzi ręcznie.',
        AI_PROVIDER_TIMEOUT: 'AI nie odpowiedziało w wymaganym czasie. Odpowiedzi są zachowane — możesz przyznać punkty ręcznie albo spróbować później.',
        AI_INVALID_KEY: 'Klucz API jest nieprawidłowy. Sprawdź konfigurację przypisaną do modułu aiGrader w AI / Modele.',
        AI_PERMISSION_DENIED: 'Klucz API nie ma dostępu do wybranego modelu. Sprawdź konfigurację aiGrader.',
        AI_MODEL_UNAVAILABLE: 'Wybrany model jest niedostępny. W AI / Modele wybierz dostępny model dla aiGrader.',
        AI_QUOTA_EXHAUSTED: 'Dostawca AI zgłasza wyczerpaną kwotę API. Sprawdź rozliczenia klucza albo oceń ręcznie.',
        AI_CREDIT_BALANCE_EXHAUSTED: 'Brak środków na koncie dostawcy API. Doładuj je albo oceń odpowiedzi ręcznie.',
        AI_CONCURRENT_REQUEST_LIMIT_REACHED: 'Inna operacja AI nadal trwa. Zaczekaj na jej zakończenie.',
        AI_LIMIT_STORAGE_UNAVAILABLE: 'Nie można odczytać limitów AI. Sprawdź dostęp do Netlify Blobs (SITE_ID i NETLIFY_API_TOKEN).',
        EMPTY_MODEL_RESPONSE: 'Model nie zwrócił oceny. Spróbuj innym modelem przypisanym do aiGrader albo oceń ręcznie.',
        AI_DISABLED_FOR_USER: 'Ocena AI jest wyłączona dla Twojego konta.',
        AI_GRADING_MISSING_KEY: 'W zapisanej próbie brakuje klucza odpowiedzi. Oceń ręcznie i uzupełnij klucz w edytorze dla przyszłych prób.',
        AI_GRADING_CONTEXT_TOO_LONG: 'Dane pytania przekraczają limit jednej analizy. Oceń odpowiedź ręcznie.',
        AI_GRADING_INSUFFICIENT_CONTEXT: 'AI wskazało brak informacji potrzebnych do oceny. Odpowiedź pozostaje bez punktacji do sprawdzenia.',
        AI_GRADING_INVALID_RESPONSE: 'AI nie zwróciło poprawnej punktacji. Spróbuj ponownie albo oceń ręcznie.',
        NO_AI_ANSWERS_TO_GRADE: 'Nie ma już oczekujących odpowiedzi przeznaczonych do oceny AI.',
        ATTEMPT_VERSION_CONFLICT: 'Raport został w międzyczasie zmieniony. Otwórz próbę ponownie i ponów ocenę.',
        ATTEMPT_NOT_FINISHED: 'Ta próba nie została jeszcze zakończona.'
      };
      const limit = /LIMIT.*(?:REACHED|EXCEEDED)/.test(payload.error || '');
      throw new Error((messages[payload.error] || (limit ? 'Osiągnięto limit AI dla tej operacji. Sprawdź AI Limity dla konta sprawdzającego i modułu aiGrader.' : payload.error) || 'Błąd zapisywania punktów.') + aiReviewIssueSummary(payload));
    }
    return payload;
  }

  function aiReviewIssueSummary(payload) {
    return (Array.isArray(payload.aiReviewIssues) ? payload.aiReviewIssues : []).slice(0, 3)
      .map((issue) => ` Pytanie ${issue.questionId}: ${String(issue.message || '').slice(0, 300)}`).join('');
  }

  function cryptoId() {
    return window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function splitList(value, separator = /[,\n]/) {
    return [...new Set(String(value || '').split(separator).map((item) => item.trim()).filter(Boolean))];
  }

  function parseImages(value) {
    return String(value || '').split('\n').map((line) => {
      const [ref, ...alt] = line.split('|');
      return { ref: ref.trim(), alt: alt.join('|').trim() || 'Ilustracja do pytania' };
    }).filter((image) => image.ref);
  }

  function imagesToText(images) {
    return (images || []).map((image) => `${image.ref} | ${image.alt}`).join('\n');
  }

  function answerImagesToText(images) {
    return (images || []).map((image) => `${image.ref} :: ${image.alt}`).join('; ');
  }

  function parseAnswerImages(value) {
    return String(value || '').split(';').map((item) => {
      const [ref, ...alt] = item.split('::');
      return { ref: String(ref || '').trim(), alt: alt.join('::').trim() || 'Ilustracja przy odpowiedzi' };
    }).filter((image) => image.ref);
  }

  function dateTimeLocal(value) {
    return modelApi.localDateTime(value, state.exam?.availability?.timeZone || modelApi.DEFAULT_TIME_ZONE);
  }

  function formatDuration(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    const minutes = Math.floor(value / 60);
    return minutes ? `${minutes} min ${value % 60} s` : `${value} s`;
  }

  function draftImageUsage(materialId, repositoryId) {
    if (state.exam?.examId !== materialId || state.repositoryId !== repositoryId) return new Map();
    return examImageUsage({ materialKind: 'exam', repositoryId });
  }

  function validateSource(exam) {
    if (state.saving || state.mediaOwnerPromise || state.mediaUploading) throw new Error('Poczekaj na zakończenie zapisu lub dodawania obrazu.');
    const ids = new Set(exam.questions.map(question => question.questionId));
    for (const id of exam.questionRefs) {
      if (ids.has(id) || !state.bank.questions.some(q => q.questionId === id)) {
        throw new Error('Powtórzone lub niedostępne pytanie z banku: ' + id);
      }
      ids.add(id);
    }
  }

  function applySource(exam) {
    validateSource(exam);
    state.openRequest = (state.openRequest || 0) + 1;
    state.exam = exam;
    resetQuestionLists();
    clearReviewSelection();
    state.selectedQuestionId = exam.questions[0]?.questionId || '';
    state.report = state.attemptReport = null;
    state.tab = 'questions';
    saveDrafts();
    render();
    renderLibrary();
  }

  window.ChemExamBuilder = { sourceOwner: () => state.repositoryId, currentModel: () => state.exam, validateSource, applySource, prepare: initialize, activate, assetDeleted, deletionWarning, draftImageUsage, flush: saveDrafts, openAsset };
})();
