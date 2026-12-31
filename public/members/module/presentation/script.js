(async () => {
  'use strict';

  const elements = {
    main: document.getElementById('presentation-player-main'),
    loading: document.getElementById('presentation-player-loading'),
    error: document.getElementById('presentation-player-error'),
    errorCopy: document.getElementById('presentation-player-error-copy'),
    retry: document.getElementById('presentation-player-retry'),
    player: document.getElementById('presentation-player'),
    title: document.getElementById('presentation-player-title'),
    outline: document.getElementById('presentation-player-outline'),
    outlineToggle: document.getElementById('presentation-player-outline-toggle'),
    stage: document.getElementById('presentation-player-stage'),
    mobileQuizzes: document.getElementById('presentation-mobile-quizzes'),
    previous: document.getElementById('presentation-player-previous'),
    next: document.getElementById('presentation-player-next'),
    position: document.getElementById('presentation-player-position'),
    progress: document.getElementById('presentation-player-progress'),
    fullscreen: document.getElementById('presentation-player-fullscreen'),
    theme: document.getElementById('presentation-player-theme'),
    save: document.getElementById('presentation-player-save'),
    edit: document.getElementById('presentation-player-edit'),
    presenterBtn: document.getElementById('presentation-player-presenter'),
    pdf: document.getElementById('presentation-player-pdf'),
    annotationCanvas: document.getElementById('presentation-annotation-canvas'),
    laserDot: document.getElementById('presentation-laser-dot'),
    annotationToolbar: document.getElementById('presentation-annotation-toolbar'),
    toolColors: document.getElementById('presentation-tool-colors'),
    toggleTools: document.getElementById('presentation-toggle-tools'),
    presenterView: document.getElementById('presentation-presenter-view'),
    presenterTitle: document.getElementById('presenter-title'),
    presenterClock: document.getElementById('presenter-clock'),
    presenterTimer: document.getElementById('presenter-timer'),
    presenterTimerToggle: document.getElementById('presenter-timer-toggle'),
    presenterTimerReset: document.getElementById('presenter-timer-reset'),
    presenterSyncStatus: document.getElementById('presenter-sync-status'),
    presenterSyncText: document.getElementById('presenter-sync-text'),
    presenterStepBadge: document.getElementById('presenter-step-badge'),
    presenterStageCurrent: document.getElementById('presenter-stage-current'),
    presenterStageNext: document.getElementById('presenter-stage-next'),
    presenterNextEnd: document.getElementById('presenter-next-end'),
    presenterPos: document.getElementById('presenter-pos-indicator'),
    presenterPrevBtn: document.getElementById('presenter-prev-btn'),
    presenterNextBtn: document.getElementById('presenter-next-btn'),
    presenterNotes: document.getElementById('presenter-notes-content'),
    presenterFontInc: document.getElementById('presenter-font-inc'),
    presenterFontDec: document.getElementById('presenter-font-dec'),
    presenterFilmstrip: document.getElementById('presenter-filmstrip'),
    presenterNextTitle: document.getElementById('presenter-next-title')
  };

  const state = {
    definition: null,
    index: 0,
    currentStep: 0,
    visited: new Set(),
    urls: new Set(),
    materialId: '',
    repositoryId: 'default',
    presentationId: '',
    preview: false,
    loading: false,
    activeTool: 'pointer',
    activeColor: '#e63946',
    annotations: {},
    isPresenterMode: false,
    timerSeconds: 0,
    timerRunning: true,
    notesFontSize: 1.1,
    syncChannel: null,
    quizAnswers: Object.create(null),
    quizResponses: Object.create(null)
  };


  const progressApi = window.ChemProgress;

  function showError(message) {
    elements.loading.hidden = true;
    elements.player.hidden = true;
    elements.error.hidden = false;
    elements.errorCopy.textContent = message;
  }

  function friendlyError(error) {
    const code = error?.code || error?.message || '';
    if (window.ChemContentLibrary?.ERROR_MESSAGES?.[code]) {
      return window.ChemContentLibrary.ERROR_MESSAGES[code];
    }
    const messages = {
      AUTH_REQUIRED: 'Zaloguj się ponownie, aby przejść do prezentacji.',
      PRESENTATION_PREVIEW_EXPIRED: 'Ten podgląd wygasł. Otwórz nowy podgląd bieżących zmian w Studio.',
      PRESENTATION_NOT_PUBLISHED: 'Prezentacja nie została jeszcze opublikowana.',
      INVALID_PRESENTATION_REFERENCE: 'Nieprawidłowy identyfikator prezentacji lub repozytorium.',
      INVALID_CONTENT_REPOSITORY: 'Wybrane repozytorium materiałów nie zostało skonfigurowane.',
      CONTENT_REPOSITORY_NOT_CONFIGURED: 'Biblioteka materiałów nie została jeszcze skonfigurowana.',
      CONTENT_FILE_NOT_FOUND: 'Nie znaleziono pliku prezentacji w bibliotece.',
      PRESENTATION_FILE_INVALID: 'Plik prezentacji jest nieprawidłowy. Sprawdź go w Studio.',
      CONTENT_REPOSITORY_TIMEOUT: 'Serwer repozytorium zbyt długo nie odpowiadał. Spróbuj ponownie za chwilę.',
      CONTENT_REPOSITORY_UNAVAILABLE: 'Biblioteka materiałów jest chwilowo niedostępna.'
    };
    return messages[code] || error?.message || 'Nie udało się pobrać prezentacji.';
  }

  function fontStack(font) {
    return ({
      roboto: 'Roboto, Arial, sans-serif',
      'open-sans': '"Open Sans", Arial, sans-serif',
      montserrat: 'Montserrat, Arial, sans-serif',
      poppins: 'Poppins, Arial, sans-serif',
      lato: 'Lato, Arial, sans-serif',
      nunito: 'Nunito, Arial, sans-serif',
      lora: 'Lora, Georgia, serif',
      merriweather: 'Merriweather, Georgia, serif',
      playfair: '"Playfair Display", Georgia, serif',
      georgia: 'Georgia, serif',
      times: '"Times New Roman", serif',
      'jetbrains-mono': '"JetBrains Mono", ui-monospace, monospace',
      'source-code-pro': '"Source Code Pro", ui-monospace, monospace',
      mono: 'ui-monospace, monospace',
      arial: 'Arial, sans-serif',
      verdana: 'Verdana, sans-serif'
    })[font] || 'Inter, system-ui, sans-serif';
  }

  async function fetchPresentation(repoId, presId, isPreview, isRetry = false) {
    const token = await window.ChemAuth.getAccessToken({ forceRefresh: isRetry });
    const url = new URL('/.netlify/functions/presentation', location.origin);
    url.searchParams.set('presentation', presId);
    url.searchParams.set('repo', repoId);
    if (isPreview) url.searchParams.set('preview', '1');

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => controller?.abort(), 12_000);
    try {
      const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        ...(controller ? { signal: controller.signal } : {})
      });
      let payload;
      try { payload = await response.json(); }
      catch (error) { if (controller?.signal.aborted) throw error; }
      if (response.status === 401 && !isRetry) return fetchPresentation(repoId, presId, isPreview, true);
      if (!response.ok) {
        const code = payload?.error || `HTTP_${response.status}`;
        const err = new Error(code);
        err.code = code;
        throw err;
      }
      if (!payload?.presentation?.metadata || !payload.presentation.slides?.length) throw new Error('PRESENTATION_FILE_INVALID');
      // Resolve the legacy "default" alias from the same response, without a
      // separate repository catalogue request before opening the first slide.
      if (repoId === 'default' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(payload.repositoryId || '')) state.repositoryId = payload.repositoryId;
      return payload.presentation;
    } catch (err) {
      if (controller?.signal.aborted || err.name === 'AbortError') {
        const timeoutErr = new Error('CONTENT_REPOSITORY_TIMEOUT');
        timeoutErr.code = 'CONTENT_REPOSITORY_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function requestDefinition() {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(state.presentationId) || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(state.repositoryId)) {
      throw new Error('INVALID_PRESENTATION_REFERENCE');
    }
    const draftToken = new URLSearchParams(location.search).get('draft');
    if (state.preview && draftToken) {
      const user = window.ChemAuth.getUser?.();
      const roles = user?.app_metadata?.roles;
      if (!Array.isArray(roles) || !roles.includes('admin')) throw new Error('AUTH_REQUIRED');
      const draft = window.ChemPresentationPreview.read(window.localStorage, window.sessionStorage, {
        token: draftToken, userId: user.id, repositoryId: state.repositoryId, presentationId: state.presentationId
      });
      if (!draft) throw new Error('PRESENTATION_PREVIEW_EXPIRED');
      const validation = window.ChemPresentationStudioModel.validate(draft);
      if (!validation.valid) throw new Error('Nieprawidłowa zawartość podglądu. Wróć do edytora i sprawdź slajdy.');
      return validation.presentation;
    }
    return fetchPresentation(state.repositoryId, state.presentationId, state.preview);
  }

  function cleanup() {
    state.urls.forEach((url) => URL.revokeObjectURL(url));
    state.urls.clear();
  }

  function geometry(node, item) {
    Object.assign(node.style, {
      left: `${item.x}%`,
      top: `${item.y}%`,
      width: `${item.width}%`,
      height: `${item.height}%`,
      transform: `rotate(${item.rotation}deg)`,
      zIndex: String(item.z)
    });
    if (item.fontSize) node.style.setProperty('--elem-fs', String(item.fontSize));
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
        container.append(document.createElement('br'));
      } else {
        if (currentTag) {
          const el = document.createElement(currentTag);
          el.textContent = part;
          container.append(el);
        } else {
          container.append(document.createTextNode(part));
        }
      }
    });
  }

  function renderElement(item,slideIndex=state.index) {
    const node = document.createElement('div');
    node.className = `presentation-player-element is-${item.type}`;
    geometry(node, item);
    if (item.animationType && item.animationType !== 'none' && item.animationOrder > 0) {
      node.classList.add('presentation-player-animated', `is-${item.animationType}`);
      node.dataset.animOrder = String(item.animationOrder);
      if (item.animationOrder > state.currentStep) {
        node.classList.add('is-anim-hidden');
      } else {
        node.classList.add('is-anim-visible');
      }
    }

    if (item.type === 'text' || item.type === 'heading') {
      const copy = document.createElement('div');
      copy.className = 'presentation-player-text';
      const textRun = document.createElement('div');
      textRun.className = 'presentation-text-run';
      renderFormattedText(textRun, item.content);
      copy.append(textRun);
      Object.assign(copy.style, {
        fontFamily: fontStack(item.fontFamily),
        fontSize: window.ChemPresentationLayout.length(item.fontSize),
        color: item.color,
        fontWeight: String(item.fontWeight || (item.bold ? 800 : 400)),
        fontStyle: item.italic ? 'italic' : 'normal',
        textDecoration: [item.underline ? 'underline' : '', item.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
        textAlign: item.align || 'left',
        justifyContent: item.verticalAlign === 'center' ? 'center' : item.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start',
        lineHeight: String(item.lineHeight || 1.15),
        letterSpacing: window.ChemPresentationLayout.length(item.letterSpacing || 0)
      });
      node.append(copy);
    } else if (item.type === 'shape') {
      const shape = document.createElement('div');
      shape.className = `presentation-player-shape is-${item.shape}`;
      Object.assign(shape.style, {
        background: item.fill,
        borderColor: item.border,
        borderWidth: window.ChemPresentationLayout.length(item.borderWidth),
        opacity: String(item.opacity),
        color: item.border
      });
      node.append(shape);
    } else if (item.type === 'formula') {
      const formula = document.createElement('div');
      formula.className = 'presentation-player-formula';
      window.ChemPresentationLayout.renderFormula(formula, item);
      node.append(formula);
    } else if (item.type === 'image') {
      const placeholder = document.createElement('div');
      placeholder.className = 'presentation-player-image-placeholder';
      placeholder.textContent = 'Wczytywanie…';
      node.append(placeholder);
      void loadImage(node, item);
    } else if (item.type === 'icon') {
      const icon = document.createElement('div');
      icon.className = 'presentation-player-icon';
      icon.textContent = item.symbol;
      Object.assign(icon.style, {
        color: item.color,
        background: item.background,
        fontSize: window.ChemPresentationLayout.length(item.fontSize),
        borderRadius: window.ChemPresentationLayout.length(item.borderRadius)
      });
      node.append(icon);
    } else if (item.type === 'table') {
      const table = document.createElement('table');
      table.className = 'presentation-player-table';
      table.style.fontSize = window.ChemPresentationLayout.length(item.fontSize);
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      item.headers.forEach((value) => {
        const cell = document.createElement('th');
        cell.textContent = value;
        cell.style.background = item.headerColor;
        headRow.append(cell);
      });
      thead.append(headRow);
      const tbody = document.createElement('tbody');
      item.rows.forEach((row, rowIndex) => {
        const tr = document.createElement('tr');
        row.forEach((value) => {
          const cell = document.createElement('td');
          cell.textContent = value;
          if (rowIndex % 2) cell.style.background = item.accentColor;
          tr.append(cell);
        });
        tbody.append(tr);
      });
      table.append(thead, tbody);
      node.append(table);
    } else if (item.type === 'button' || item.type === 'contact') {
      const link = document.createElement('a');
      link.className = 'presentation-player-button';
      link.textContent = item.label;
      if (item.type === 'contact') {
        const ref=!state.preview && window.NotebookModel?.slide('presentation',state.repositoryId,state.presentationId,state.definition.slides,slideIndex,'',state.materialId);
        window.ChemMessages?.bind(link,ref && {...ref,button:item.elementId},state.definition?.slides[slideIndex]?.title || state.definition?.metadata?.title);
      } else link.href = item.href;
      if (/^https:\/\//.test(item.href)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      Object.assign(link.style, {
        color: item.color,
        background: item.background,
        borderRadius: window.ChemPresentationLayout.length(item.borderRadius)
      });
      node.append(link);
    } else if (item.type === 'code') {
      const code = document.createElement('pre');
      code.className = 'presentation-player-code';
      code.textContent = item.code;
      Object.assign(code.style, {
        color: item.color,
        background: item.background,
        fontSize: window.ChemPresentationLayout.length(item.fontSize)
      });
      node.append(code);
    } else if (item.type === 'embed') {
      const frame = document.createElement('iframe');
      frame.className = 'presentation-player-embed';
      frame.src = item.url;
      frame.title = item.title;
      frame.loading = 'lazy';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation');
      frame.setAttribute('allow', 'fullscreen; encrypted-media');
      node.append(frame);
    } else if (item.type === 'quiz') {
      node.append(renderQuiz(item));
    }
    return node;
  }

  function renderQuiz(item) {
    const ref=!state.preview && window.NotebookModel?.slide('presentation',state.repositoryId,state.presentationId,state.definition.slides,state.index,item.elementId,state.materialId);
    const type = item.quizType || 'single_choice', multiple = type === 'multiple_choice';
    const custom = window.ChemScored?.presentation.includes(type);
    const textual = type === 'short_text' || type === 'open_answer';
    const card = document.createElement('form');
    card.className = `presentation-player-quiz${multiple ? ' is-multiple' : ''}`; card.dataset.quizId = item.elementId;
    Object.assign(card.style, {
      background: item.background || '#ffffff', border: `2px solid ${item.borderColor || '#d9e2ec'}`,
      borderRadius: window.ChemPresentationLayout.length(item.borderRadius || 14), color: item.color || '#17233a',
      padding: window.ChemPresentationLayout.length(24), boxSizing: 'border-box', overflowY: 'auto',
      display: 'flex', flexDirection: 'column', gap: window.ChemPresentationLayout.length(14), height: '100%'
    });
    const question = document.createElement('div'); question.className = 'presentation-quiz-question';
    if (window.ChemAssessmentText) window.ChemAssessmentText.render(question, item.question);
    else question.textContent = item.question || 'Wybierz poprawną odpowiedź:';
    question.style.fontSize = `max(16px, ${window.ChemPresentationLayout.length(item.fontSize || 20)})`;
    question.style.fontWeight = '700';
    if (item.blockNextUntilCorrect) {
      const badge = document.createElement('span'); badge.className = 'presentation-quiz-lock-badge';
      badge.textContent = type === 'open_answer' ? 'Wymaga zatwierdzenia odpowiedzi' : 'Wymagana poprawna odpowiedź'; question.append(badge);
    }
    const options = document.createElement('div'); options.className = 'presentation-quiz-options';
    options.setAttribute('role', 'group'); options.setAttribute('aria-label', multiple ? 'Zaznacz wszystkie poprawne odpowiedzi' : 'Odpowiedzi');
    const feedback = document.createElement('div'); feedback.className = 'presentation-quiz-feedback'; feedback.setAttribute('role', 'status'); feedback.hidden = true;
    const notice = document.createElement('div'); notice.className = 'presentation-quiz-locked-msg'; notice.style.display = 'none';
    notice.textContent = type === 'open_answer' ? 'Wpisz i zatwierdź odpowiedź, aby przejść dalej.' : 'Aby przejść dalej, wybierz lub wpisz poprawną odpowiedź.';
    let response = state.quizResponses[item.elementId] ?? (multiple ? [] : '');
    let input, submit, edit;
    function drawInteraction(locked) {
      options.replaceChildren(window.ChemScored.control(type,item.interaction,response,v=>{
        response=v; state.quizResponses[item.elementId]=v; feedback.hidden=true; feedback.style.display='none';
      },locked));
    }
    const successMessage = type === 'open_answer' ? (item.explanation ? 'Odpowiedź zatwierdzona. Porównaj ją z omówieniem.' : 'Odpowiedź zatwierdzona.') : `Poprawna odpowiedź. ${item.points || 1} / ${item.points || 1} pkt`;
    function showFeedback(passed, message) {
      feedback.hidden = false; feedback.style.display = 'block';
      feedback.className = `presentation-quiz-feedback ${passed ? 'is-correct' : 'is-incorrect'}`;
      feedback.textContent = message;
      if (passed && item.explanation) {
        const copy = document.createElement('div');
        if (window.ChemAssessmentText) window.ChemAssessmentText.render(copy, item.explanation); else copy.textContent = item.explanation;
        feedback.append(copy);
      }
    }
    function sync() {
      const passed = state.quizAnswers[item.elementId] === true;
      options.querySelectorAll('button[data-option-id]').forEach(button => {
        const selected = multiple ? response.includes(button.dataset.optionId) : response === button.dataset.optionId;
        button.classList.toggle('is-selected', selected); button.setAttribute('aria-pressed', String(selected));
        button.disabled = passed;
        const correct = (item.options || []).find(option => option.id === button.dataset.optionId)?.correct;
        button.classList.toggle('is-correct', passed && correct);
      });
      if (input) input.readOnly = passed;
      if (submit) { submit.disabled = passed; submit.textContent = passed ? (type === 'open_answer' ? 'Odpowiedź zatwierdzona' : 'Sprawdzono') : (type === 'open_answer' ? 'Zatwierdź odpowiedź' : 'Sprawdź odpowiedź'); }
      if (edit) edit.hidden = !passed;
    }
    function check() {
      if (state.quizAnswers[item.elementId] === true) return;
      const result = window.ChemPresentationStudioModel.gradeQuiz(item, response);
      if (!result.valid) { showFeedback(false, textual ? 'Wpisz odpowiedź.' : 'Zaznacz odpowiedź.'); return; }
      if (ref && result.automatic!==false) window.ChemNotebook?.rate(ref,result.passed,response,'presentation');
      if (result.passed) {
        state.quizAnswers[item.elementId] = true; notice.style.display = 'none';
        refreshSlideAccess();
        if (custom) drawInteraction(true);
        showFeedback(true, successMessage);
      } else {
        showFeedback(false, `0 / ${result.maximum} pkt. Spróbuj ponownie.`);
        if (input) input.setAttribute('aria-invalid', 'true');
      }
      sync();
      if (!result.passed && !textual) options.querySelectorAll('button[data-option-id]').forEach(button => button.classList.toggle('is-incorrect', button.getAttribute('aria-pressed') === 'true'));
    }
    if (custom) drawInteraction(state.quizAnswers[item.elementId] === true);
    else if (textual) {
      input = document.createElement(type === 'open_answer' ? 'textarea' : 'input'); input.className = 'presentation-quiz-response';
      input.setAttribute('aria-label', item.question || 'Twoja odpowiedź'); input.placeholder = item.placeholder || 'Wpisz odpowiedź…';
      input.maxLength = type === 'open_answer' ? 4000 : 300; input.value = String(response);
      if (type === 'open_answer') input.rows = 4; else input.type = 'text';
      input.addEventListener('input', () => { response = input.value; state.quizResponses[item.elementId] = response; input.removeAttribute('aria-invalid'); feedback.hidden = true; });
      options.append(input);
      if (type === 'open_answer') {
        const help = document.createElement('small'); help.className = 'presentation-quiz-help'; help.textContent = 'Pytanie do samodzielnej pracy. Odpowiedź nie jest oceniana automatycznie.'; options.append(help);
      }
    } else {
      if (multiple) { const help = document.createElement('small'); help.className = 'presentation-quiz-help'; help.textContent = 'Zaznacz wszystkie poprawne odpowiedzi, a następnie sprawdź.'; card.append(question, help); }
      (item.options || []).forEach((option, index) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'presentation-quiz-option'; button.dataset.optionId = option.id;
        const letter = document.createElement('span'); letter.className = 'presentation-quiz-opt-letter'; letter.textContent = String.fromCharCode(65 + index);
        const text = document.createElement('span'); text.className = 'presentation-quiz-opt-text';
        if (window.ChemAssessmentText) window.ChemAssessmentText.render(text, option.text); else text.textContent = option.text;
        text.style.fontSize = 'inherit';
        button.append(letter, text);
        if (multiple) { const marker = document.createElement('span'); marker.className = 'presentation-quiz-checkbox'; marker.setAttribute('aria-hidden', 'true'); button.append(marker); }
        if (state.isPresenterMode && option.correct) button.classList.add('is-presenter-hint');
        button.addEventListener('click', event => {
          event.stopPropagation(); if (state.quizAnswers[item.elementId] === true) return;
          options.querySelectorAll('button[data-option-id]').forEach(node => node.classList.remove('is-incorrect'));
          if (multiple) { response = response.includes(option.id) ? response.filter(id => id !== option.id) : [...response, option.id]; feedback.hidden = true; }
          else response = option.id;
          state.quizResponses[item.elementId] = response; sync(); if (!multiple) check();
        }); options.append(button);
      });
    }
    if (!multiple) card.append(question);
    card.append(options);
    if (multiple || textual || custom) { submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'presentation-quiz-submit'; card.append(submit); }
    if (textual) {
      edit = document.createElement('button'); edit.type = 'button'; edit.className = 'presentation-quiz-edit-answer'; edit.textContent = 'Zmień odpowiedź'; edit.hidden = true;
      edit.addEventListener('click', () => {
        delete state.quizAnswers[item.elementId];
        feedback.hidden = true;
        sync();
        refreshSlideAccess();
        input.focus();
      });
      card.append(edit);
    }
    card.append(feedback, notice);
    if(ref && window.ChemNotebook) card.append(window.ChemNotebook.button(ref,true));
    card.addEventListener('submit', event => { event.preventDefault(); check(); });
    sync();
    if (state.quizAnswers[item.elementId] === true) showFeedback(true, successMessage);
    return card;
  }

  let imageCache = null;
  const mediaLoads = new WeakMap();
  function imageUrls() {
    if (!imageCache) {
      const repositoryId = state.repositoryId, presentationId = state.presentationId;
      imageCache = window.ChemProgressiveImage.createCache(async (reference, ownerRepository, variant) => {
        const shared = reference.startsWith('assets/shared/');
        const input = { scope: shared ? 'shared' : 'local', materialKind: shared ? '' : 'presentation',
          materialId: shared ? '' : presentationId, reference, ...(variant ? { variant } : {}),
          repositoryId: ownerRepository || repositoryId };
        return window.ChemContentLibrary.readMediaBlob(input);
      }, { document, urlApi: URL });
    }
    return imageCache.get;
  }

  function loadImage(node, item) {
    const image = document.createElement('img');
    image.alt = item.alt || 'Ilustracja'; image.decoding = 'async';
    image.style.objectFit = item.fit; image.style.objectPosition = `${item.focalX}% ${item.focalY}%`;
    image.style.borderRadius = window.ChemPresentationLayout.length(item.borderRadius); image.style.opacity = String(item.opacity ?? 1);
    image.hidden = true; node.append(image);
    const pending = window.ChemProgressiveImage.load(image, imageUrls(), {
      reference: item.ref, repositoryId: item.repositoryId,
      onDisplay: () => node.querySelector('.presentation-player-image-placeholder')?.remove(),
      onError: () => {
        if (!node.isConnected) return;
        image.remove();
        const message = document.createElement('span'); message.textContent = 'Nie udało się wczytać obrazu. ';
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Spróbuj ponownie';
        retry.addEventListener('click', () => { node.replaceChildren(); node.classList.remove('is-missing-media'); loadImage(node, item); });
        node.replaceChildren(message, retry); node.classList.add('is-missing-media');
      }
    });
    mediaLoads.set(node, pending); return pending;
  }

  function loadBackground(slide, stage = elements.stage) {
    const image = document.createElement('img'); image.className = 'presentation-background-image';
    image.alt = ''; image.setAttribute('aria-hidden', 'true'); image.hidden = true; stage.prepend(image);
    const pending = window.ChemProgressiveImage.load(image, imageUrls(), {
      reference: slide.backgroundRef, repositoryId: slide.backgroundRepositoryId,
      onError: () => image.remove()
    });
    mediaLoads.set(stage, pending); return pending;
  }

  const slideSteps = new WeakMap();
  function animationSteps(slide) {
    if (!slide?.elements?.length) return [0];
    if (!slideSteps.has(slide)) {
      const steps = new Set([0]);
      for (const item of slide.elements) {
        if (item.animationType && item.animationType !== 'none' && item.animationOrder > 0) steps.add(item.animationOrder);
      }
      slideSteps.set(slide, [...steps].sort((a, b) => a - b));
    }
    return slideSteps.get(slide);
  }
  function getMaxStep(slide) { return animationSteps(slide).at(-1); }

  function isSlideLocked(slide) {
    if (state.isPresenterMode) return false;
    if (!slide || !slide.elements) return false;
    return slide.elements.some((el) => el.type === 'quiz' && el.blockNextUntilCorrect && !state.quizAnswers[el.elementId]);
  }

  function triggerLockNotice() {
    const slide = state.definition?.slides?.[state.index];
    if (!slide) return;
    const lockedQuizzes = (slide.elements || []).filter(
      (el) => el.type === 'quiz' && el.blockNextUntilCorrect && !state.quizAnswers[el.elementId]
    );
    lockedQuizzes.forEach((quizEl) => {
      const quizNode = [...elements.stage.querySelectorAll('[data-quiz-id]'), ...elements.mobileQuizzes.querySelectorAll('[data-quiz-id]')].find(node => node.dataset.quizId === quizEl.elementId);
      if (quizNode) {
        quizNode.classList.remove('presentation-quiz-shake');
        void quizNode.offsetWidth;
        quizNode.classList.add('presentation-quiz-shake');
        const alertMsg = quizNode.querySelector('.presentation-quiz-locked-msg');
        if (alertMsg) alertMsg.style.display = 'block';
        if (elements.mobileQuizzes.contains(quizNode)) quizNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }

  const model = window.ChemPresentationStudioModel;
  const aiButton = document.getElementById('presentation-ask');
  const aiPanel = document.getElementById('presentation-help');
  const aiContent = document.getElementById('presentation-help-content');
  const conversations = new Map();
  let helpSlide;
  function setHelpVisible(visible, focus = false) {
    aiPanel.hidden = !visible;
    elements.player.classList.toggle('has-help', visible);
    aiButton.setAttribute('aria-expanded', String(visible));
    if (!visible && focus) aiButton.focus();
    scheduleFit();
  }

  // A local preview has no published source. Only send fields used by slideText.
  function previewForHelp(current, scope) {
    const { presentationId, metadata, settings, slides } = state.definition;
    return {
      presentationId, settings: model.aiSettings(settings),
      metadata: scope === 'author' ? {} : { title: metadata.title, description: metadata.description },
      slides: slides.map(slide => {
        const { slideId, aiScope } = slide;
        const include = scope !== 'author' && (slide === current ||
          (scope === 'presentation' && !['off', 'author'].includes(model.aiScope(settings, slide))));
        return {
          slideId, aiScope, aiContext: slide === current ? slide.aiContext : undefined,
          title: include ? slide.title : undefined,
          elements: include ? slide.elements.map(({ type, content, expression, headers, rows, alt, code, label, title, question, quizType, options }) => ({
            type, content, expression, headers, rows, alt, code, label, title, question, quizType,
            options: options?.map(({ text }) => ({ text }))
          })) : []
        };
      })
    };
  }

  function renderHelp(slide) {
    const scope = model.aiScope(state.definition.settings, slide);
    aiButton.hidden = scope === 'off' || !window.ChemQuizFlashcards;
    if (helpSlide !== slide) {
      conversations.get(helpSlide)?.cancel();
      helpSlide = slide;
      aiContent.replaceChildren();
      if (aiButton.hidden || window.innerWidth <= 900) setHelpVisible(false);
    }
    if (aiButton.hidden || aiPanel.hidden || aiContent.firstElementChild) return;
    let help = conversations.get(slide);
    if (!help) {
      const draft = state.preview && new URLSearchParams(location.search).has('draft') ? previewForHelp(slide, scope) : undefined;
      const askAi = window.ChemQuizFlashcards.aiClient({
        repositoryId: state.repositoryId, presentationId: state.presentationId, preview: state.preview, draft
      });
      const sourceLabel = {
        slide: 'AI otrzyma treść tego slajdu, opisy ilustracji i wskazówki autora.',
        presentation: 'AI korzysta z prezentacji, opisów ilustracji i wskazówek autora. Pierwszeństwo ma bieżący slajd.',
        author: 'AI korzysta tylko ze wskazówek autora i tej rozmowy.'
      }[scope];
      help = window.ChemQuizFlashcards.aiHelp({ questionId: slide.slideId, type: 'slide' }, undefined, { askAi, sourceLabel });
      help.open = true;
      help.querySelector('summary').hidden = true;
    }
    conversations.delete(slide);
    conversations.set(slide, help);
    if (conversations.size > 6) {
      const [old, node] = conversations.entries().next().value;
      node.dispose(); conversations.delete(old);
    }
    document.getElementById('presentation-help-title').textContent = model.slideLabel(slide, state.index);
    aiContent.append(help);
  }
  aiButton.addEventListener('click', () => {
    const visible = aiPanel.hidden;
    if (visible && elements.player.classList.contains('is-outline-open')) elements.outlineToggle.click();
    setHelpVisible(visible);
    if (visible) {
      renderHelp(state.definition.slides[state.index]);
      if (window.innerWidth > 900) aiContent.querySelector('textarea')?.focus({ preventScroll: true });
      else aiPanel.scrollIntoView?.({ block: 'nearest' });
    }
  });
  document.getElementById('presentation-help-close').addEventListener('click', () => setHelpVisible(false, true));
  aiPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); setHelpVisible(false, true); }
    event.stopPropagation();
  });

  // A direct jump can reach the first required question, but cannot skip it.
  let lastReachable = -1;
  function refreshSlideAccess() {
    const slides = state.definition.slides;
    const previous = lastReachable;
    lastReachable = state.index;
    while (lastReachable < slides.length - 1 && !isSlideLocked(slides[lastReachable])) lastReachable++;
    slideFinder.sync(state.index, previous !== lastReachable);
  }

  const search = document.getElementById('presentation-slide-search');
  const slideFinder = window.ChemStudySearch.bindOutline({
    kind: 'presentation', list: elements.outline, input: search, getText: model.slideText,
    available: () => !state.isPresenterMode && !elements.player.hidden,
    allowed: index => index <= lastReachable,
    open() {
      if (!elements.player.classList.contains('is-outline-open')) elements.outlineToggle.click();
    },
    onEscape() {
      if (elements.player.classList.contains('is-outline-open')) elements.outlineToggle.click();
      elements.outlineToggle.focus();
    }
  });

  function followSlide() {
    const active = elements.outline.children[state.index];
    if (!active || active.hidden || !elements.player.classList.contains('is-outline-open')) return;
    const top = active.offsetTop, list = elements.outline;
    if (top < list.scrollTop || top + active.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
  }

  let outlineDefinition = null, outlineIndex = -1;
  function renderOutline() {
    if (outlineDefinition === state.definition) {
      if (outlineIndex === state.index) return;
      const previous = elements.outline.children[outlineIndex], current = elements.outline.children[state.index];
      previous?.classList.remove('is-active');
      previous?.removeAttribute('aria-current');
      current.classList.add('is-active');
      current.setAttribute('aria-current', 'step');
      outlineIndex = state.index;
      return;
    }
    outlineDefinition = state.definition;
    outlineIndex = state.index;
    elements.outline.replaceChildren(...state.definition.slides.map((slide, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.toggle('is-active', index === state.index);
      if (index === state.index) button.setAttribute('aria-current', 'step');
      const number = document.createElement('span');
      number.textContent = index + 1;
      const title = document.createElement('span');
      title.textContent = slide.title;
      button.append(number, title);
      button.addEventListener('click', () => {
        const target = Math.min(index, lastReachable);
        if (target < 0) return;
        if (window.innerWidth <= 780 && elements.player.classList.contains('is-outline-open')) elements.outlineToggle.click();
        if (target !== state.index) {
          state.index = target;
          state.currentStep = 0;
          render();
        }
        if (index > target) triggerLockNotice();
      });
      return button;
    }));
    slideFinder.load(state.definition.slides, state.repositoryId, state.presentationId, state.preview);
  }

  function presentationPercent() {
    const slides = state.definition.slides;
    const mode = state.definition.progress?.mode || 'visited';
    if (mode === 'highest') {
      for (let i = slides.length - 1; i >= 0; i--) {
        if (state.visited.has(slides[i].slideId)) return (i + 1) / slides.length * 100;
      }
      return 0;
    }
    if (mode === 'all_required') {
      const required = slides.filter((slide) => slide.required !== false);
      return required.length ? required.filter((slide) => state.visited.has(slide.slideId)).length / required.length * 100 : 100;
    }
    return state.visited.size / slides.length * 100;
  }

  let fitFrame = 0;
  function syncQuizLayout() {
    const mobile = window.matchMedia ? window.matchMedia('(max-width: 900px)').matches : window.innerWidth <= 900;
    const source = mobile ? elements.stage : elements.mobileQuizzes;
    const destination = mobile ? elements.mobileQuizzes : elements.stage;
    for (const node of [...source.children].filter(child => child.classList.contains('is-quiz'))) destination.append(node);
    elements.mobileQuizzes.hidden = !mobile || !elements.mobileQuizzes.children.length;
    elements.mobileQuizzes.classList.toggle('has-pending-quizzes', elements.mobileQuizzes.children.length > 0 && [...elements.mobileQuizzes.children].every(node => node.classList.contains('is-anim-hidden')));
  }
  function fitStage() {
    if (elements.player.hidden || !state.definition) return;
    syncQuizLayout();
    const shell = elements.stage.parentElement, controls = shell.querySelector('.presentation-player-controls');
    const style = getComputedStyle(shell), rect = shell.getBoundingClientRect();
    const width = shell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const availableTop = rect.top > innerHeight / 2 ? 0 : Math.max(0, rect.top);
    const height = Math.max(100, innerHeight - availableTop - (controls?.offsetHeight || 52) - 24);
    const size = window.ChemPresentationLayout.fit(width, height, state.definition.settings.aspectRatio);
    elements.stage.style.width = `${size.width}px`; elements.stage.style.height = `${size.height}px`;
    resizeCanvas();
  }
  function scheduleFit() {
    cancelAnimationFrame(fitFrame); fitFrame = requestAnimationFrame(fitStage);
  }
  async function toggleFullscreen() {
    if (!document.fullscreenElement && state.definition?.settings.allowFullscreen === false) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (elements.main.requestFullscreen) await elements.main.requestFullscreen();
      else elements.save.textContent = 'Pełny ekran jest niedostępny w tej przeglądarce.';
    } catch (_) { elements.save.textContent = 'Nie udało się włączyć pełnego ekranu.'; }
  }

  function render() {
    try { window.MathJax?.typesetClear?.([elements.stage]); } catch (_) {}
    const slide = state.definition.slides[state.index];
    state.visited.add(slide.slideId);
    const maxStep = getMaxStep(slide);
    state.currentStep = Math.min(Math.max(0, state.currentStep || 0), maxStep);
    elements.stage.dataset.aspect = state.definition.settings.aspectRatio;
    elements.stage.classList.toggle('has-only-quizzes', slide.elements.length > 0 && slide.elements.every(item => item.type === 'quiz') && !slide.backgroundRef);
    elements.stage.style.backgroundImage = 'none';
    elements.stage.style.background = slide.backgroundType === 'gradient'
      ? `linear-gradient(${slide.gradientAngle ?? 135}deg, ${slide.gradientFrom || '#ffffff'}, ${slide.gradientTo || '#cbd5e1'})`
      : slide.background;
    const slideElements = slide.elements.slice().sort((a, b) => a.z - b.z).map(item=>renderElement(item));
    elements.mobileQuizzes.replaceChildren();
    if (elements.annotationCanvas && elements.laserDot && elements.annotationToolbar) {
      elements.stage.replaceChildren(...slideElements, elements.annotationCanvas, elements.laserDot, elements.annotationToolbar);
    } else {
      elements.stage.replaceChildren(...slideElements);
    }
    syncQuizLayout();
    if (slide.backgroundRef && slide.backgroundType === 'image') void loadBackground(slide);
    elements.position.textContent = `${state.index + 1} / ${state.definition.slides.length}`;
    const currentPercent = Math.max(0, Math.min(100, Math.round(presentationPercent())));
    elements.progress.style.width = `${currentPercent}%`;
    try {
      if (!state.preview) localStorage.setItem('chem.last-studied', JSON.stringify({
        title: state.definition?.metadata?.title || 'Prezentacja',
        type: 'Prezentacja',
        url: window.location.pathname + window.location.search,
        progress: currentPercent
      }));
    } catch (_) {}
    elements.previous.disabled = state.index === 0 && state.currentStep === 0;
    const isLast = state.index === state.definition.slides.length - 1;
    elements.next.textContent = (isLast && state.currentStep >= maxStep) ? 'Zakończ ✓' : 'Dalej →';
    renderOutline();
    refreshSlideAccess();
    followSlide();
    renderHelp(slide);
    scheduleFit();
    saveProgress(slide);
    scheduleSlidePrefetch(state.index);
    resizeCanvas();
    redrawAnnotations();
    imageCache?.trim();
    broadcastState('NAVIGATE');
  }

  function nextStepOrSlide() {
    if (!state.definition?.slides?.length) return;
    const slide = state.definition.slides[state.index];
    const maxStep = getMaxStep(slide);
    if (state.currentStep < maxStep) {
      state.currentStep = animationSteps(slide).find(step => step > state.currentStep);
      const targets = elements.stage.parentElement.querySelectorAll(`.presentation-player-animated[data-anim-order="${state.currentStep}"]`);
      targets.forEach((el) => {
        el.classList.remove('is-anim-hidden');
        el.classList.add('is-anim-visible');
      });
      syncQuizLayout();
      elements.previous.disabled = false;
      const isLast = state.index === state.definition.slides.length - 1;
      elements.next.textContent = (isLast && state.currentStep >= maxStep) ? 'Zakończ ✓' : 'Dalej →';
      if (state.isPresenterMode) renderPresenter();
      broadcastState('NAVIGATE');
    } else if (state.index < state.definition.slides.length - 1) {
      if (isSlideLocked(slide)) {
        triggerLockNotice();
        return;
      }
      state.index += 1;
      state.currentStep = 0;
      if (state.isPresenterMode) renderPresenter();
      else render();
      broadcastState('NAVIGATE');
    } else {
      if (isSlideLocked(slide)) { triggerLockNotice(); return; }
      if (!state.isPresenterMode) {
        location.href = window.ChemModuleReturn?.url || '/members/';
      }
    }
  }

  function prevStepOrSlide() {
    if (!state.definition?.slides?.length) return;
    if (state.currentStep > 0) {
      const targets = elements.stage.parentElement.querySelectorAll(`.presentation-player-animated[data-anim-order="${state.currentStep}"]`);
      targets.forEach((el) => {
        el.classList.remove('is-anim-visible');
        el.classList.add('is-anim-hidden');
      });
      syncQuizLayout();
      state.currentStep = animationSteps(state.definition.slides[state.index]).filter(step => step < state.currentStep).at(-1) || 0;
      elements.previous.disabled = state.index === 0 && state.currentStep === 0;
      const isLast = state.index === state.definition.slides.length - 1;
      const slide = state.definition.slides[state.index];
      const maxStep = getMaxStep(slide);
      elements.next.textContent = (isLast && state.currentStep >= maxStep) ? 'Zakończ ✓' : 'Dalej →';
      if (state.isPresenterMode) renderPresenter();
      broadcastState('NAVIGATE');
    } else if (state.index > 0) {
      state.index -= 1;
      const prevSlide = state.definition.slides[state.index];
      state.currentStep = getMaxStep(prevSlide);
      if (state.isPresenterMode) renderPresenter();
      else render();
      broadcastState('NAVIGATE');
    }
  }

  // Live Annotation & Laser Pointer
  let isDrawing = false;
  let currentStroke = null;

  function resizeCanvas() {
    if (!elements.annotationCanvas || !elements.stage) return;
    const rect = elements.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (elements.annotationCanvas.width !== w || elements.annotationCanvas.height !== h) {
      elements.annotationCanvas.width = w;
      elements.annotationCanvas.height = h;
      redrawAnnotations();
    }
  }

  function redrawAnnotations() {
    if (!elements.annotationCanvas || !elements.stage || !state.definition?.slides?.length) return;
    const ctx = elements.annotationCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, elements.annotationCanvas.width, elements.annotationCanvas.height);
    const slide = state.definition.slides[state.index];
    if (!slide) return;
    const strokes = state.annotations[slide.slideId] || [];
    const w = elements.annotationCanvas.width;
    const h = elements.annotationCanvas.height;

    strokes.forEach((stroke) => {
      if (!stroke.points || stroke.points.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.tool === 'highlighter') {
        ctx.strokeStyle = stroke.color.startsWith('#') ? `${stroke.color}66` : stroke.color;
        ctx.lineWidth = Math.max(12, w * 0.015);
      } else {
        ctx.strokeStyle = stroke.color || '#e63946';
        ctx.lineWidth = Math.max(3, w * 0.0035);
      }
      ctx.stroke();
      ctx.restore();
    });
  }

  let annotationsInitialized = false;
  function initLiveAnnotations() {
    if (annotationsInitialized || !elements.annotationCanvas || !elements.stage) return;
    annotationsInitialized = true;

    window.addEventListener('resize', () => resizeCanvas());

    function getNormalizedPos(e) {
      const rect = elements.stage.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
      };
    }

    elements.stage.addEventListener('mousemove', (e) => {
      if (state.activeTool === 'laser' && elements.laserDot) {
        const rect = elements.stage.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        const relY = (e.clientY - rect.top) / rect.height;
        elements.laserDot.hidden = false;
        elements.laserDot.style.left = `${relX * 100}%`;
        elements.laserDot.style.top = `${relY * 100}%`;
        if (state.syncChannel) {
          state.syncChannel.postMessage({ type: 'LASER', x: relX, y: relY, visible: true });
        }
      }
    });

    elements.stage.addEventListener('mouseleave', () => {
      if (elements.laserDot) elements.laserDot.hidden = true;
      if (state.syncChannel) {
        state.syncChannel.postMessage({ type: 'LASER', visible: false });
      }
    });

    const canvas = elements.annotationCanvas;
    function startStroke(e) {
      if (state.activeTool !== 'pen' && state.activeTool !== 'highlighter') return;
      isDrawing = true;
      const pos = getNormalizedPos(e);
      currentStroke = {
        tool: state.activeTool,
        color: state.activeColor,
        points: [pos]
      };
    }

    function moveStroke(e) {
      if (!isDrawing || !currentStroke) return;
      const pos = getNormalizedPos(e);
      currentStroke.points.push(pos);

      const ctx = canvas.getContext('2d');
      if (ctx) {
        const w = canvas.width;
        const h = canvas.height;
        const pts = currentStroke.points;
        const p1 = pts[pts.length - 2];
        const p2 = pts[pts.length - 1];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x * w, p1.y * h);
        ctx.lineTo(p2.x * w, p2.y * h);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (currentStroke.tool === 'highlighter') {
          ctx.strokeStyle = currentStroke.color.startsWith('#') ? `${currentStroke.color}66` : currentStroke.color;
          ctx.lineWidth = Math.max(12, w * 0.015);
        } else {
          ctx.strokeStyle = currentStroke.color;
          ctx.lineWidth = Math.max(3, w * 0.0035);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    function endStroke() {
      if (!isDrawing || !currentStroke) return;
      isDrawing = false;
      const slide = state.definition?.slides?.[state.index];
      if (slide && currentStroke.points.length > 1) {
        if (!state.annotations[slide.slideId]) state.annotations[slide.slideId] = [];
        state.annotations[slide.slideId].push(currentStroke);
        if (state.syncChannel) {
          state.syncChannel.postMessage({
            type: 'STROKE',
            slideId: slide.slideId,
            stroke: currentStroke
          });
        }
      }
      currentStroke = null;
    }

    canvas.addEventListener('mousedown', startStroke);
    canvas.addEventListener('mousemove', moveStroke);
    window.addEventListener('mouseup', endStroke);
    canvas.addEventListener('touchstart', (e) => { e.preventDefault(); startStroke(e); }, { passive: false });
    canvas.addEventListener('touchmove', (e) => { e.preventDefault(); moveStroke(e); }, { passive: false });
    window.addEventListener('touchend', endStroke);

    if (elements.annotationToolbar) {
      elements.annotationToolbar.querySelectorAll('.anim-tool-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tool = btn.dataset.tool;
          if (tool === 'hide') {
            elements.annotationToolbar.hidden = true;
            elements.toggleTools?.classList.remove('is-active');
            setTool('pointer');
            return;
          }
          if (tool === 'clear') {
            const slide = state.definition?.slides?.[state.index];
            if (slide) {
              state.annotations[slide.slideId] = [];
              redrawAnnotations();
              if (state.syncChannel) {
                state.syncChannel.postMessage({ type: 'CLEAR', slideId: slide.slideId });
              }
            }
            return;
          }
          setTool(tool);
        });
      });
    }

    if (elements.toolColors) {
      elements.toolColors.querySelectorAll('.anim-color-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
          state.activeColor = dot.dataset.color;
          elements.toolColors.querySelectorAll('.anim-color-dot').forEach((d) => d.classList.remove('is-active'));
          dot.classList.add('is-active');
        });
      });
    }

    if (elements.toggleTools) {
      elements.toggleTools.addEventListener('click', () => {
        const isHidden = elements.annotationToolbar.hidden;
        elements.annotationToolbar.hidden = !isHidden;
        elements.toggleTools.classList.toggle('is-active', isHidden);
        if (!isHidden) setTool('pointer');
      });
    }
  }

  function setTool(tool) {
    state.activeTool = tool;
    if (elements.toggleTools) {
      elements.toggleTools.classList.toggle('is-active', tool !== 'pointer' || !elements.annotationToolbar?.hidden);
    }
    if (elements.annotationToolbar) {
      elements.annotationToolbar.querySelectorAll('.anim-tool-btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.tool === tool);
      });
    }
    if (elements.toolColors) {
      elements.toolColors.hidden = tool !== 'pen' && tool !== 'highlighter';
    }
    if (elements.stage) {
      elements.stage.classList.toggle('is-laser', tool === 'laser');
      elements.stage.classList.toggle('is-drawing', tool === 'pen' || tool === 'highlighter');
    }
    if (tool !== 'laser' && elements.laserDot) {
      elements.laserDot.hidden = true;
    }
  }

  // Presenter View Rendering & Timer
  let timerInterval = null;
  let timerSeconds = 0;
  let timerRunning = true;

  function renderSlidePreview(stageEl, slide, step = 999) {
    if (!stageEl || !slide) return;
    stageEl.dataset.slideId = slide.slideId;
    stageEl.dataset.aspect = state.definition?.settings?.aspectRatio || '16:9';
    stageEl.style.backgroundImage = 'none';
    stageEl.style.background = slide.backgroundType === 'gradient'
      ? `linear-gradient(${slide.gradientAngle ?? 135}deg, ${slide.gradientFrom || '#ffffff'}, ${slide.gradientTo || '#cbd5e1'})`
      : slide.background;
    const oldStep = state.currentStep;
    state.currentStep = step;
    const slideIndex=state.definition?.slides?.indexOf(slide);
    stageEl.replaceChildren(...slide.elements.slice().sort((a, b) => a.z - b.z).map(item=>renderElement(item,slideIndex)));
    state.currentStep = oldStep;
    if (slide.backgroundRef && slide.backgroundType === 'image') void loadBackground(slide, stageEl);
  }

  function renderPresenter() {
    if (!elements.presenterView || !state.definition) return;
    const slides = state.definition.slides;
    const slide = slides[state.index];
    const maxStep = getMaxStep(slide);
    state.currentStep = Math.min(Math.max(0, state.currentStep || 0), maxStep);

    if (elements.presenterTitle) elements.presenterTitle.textContent = state.definition.metadata.title || 'Prezentacja';
    if (elements.presenterPos) elements.presenterPos.textContent = `${state.index + 1} / ${slides.length}`;
    if (elements.presenterStepBadge) {
      const steps = animationSteps(slide);
      elements.presenterStepBadge.textContent = maxStep > 0 ? `Krok ${Math.max(0, steps.indexOf(state.currentStep))} / ${steps.length - 1}` : 'Brak kroków';
    }

    renderSlidePreview(elements.presenterStageCurrent, slide, state.currentStep);

    const nextIndex = state.index + 1;
    if (nextIndex < slides.length) {
      const nextSlide = slides[nextIndex];
      if (elements.presenterNextTitle) elements.presenterNextTitle.textContent = nextSlide.title || `Slajd ${nextIndex + 1}`;
      if (elements.presenterNextEnd) elements.presenterNextEnd.hidden = true;
      if (elements.presenterStageNext) {
        elements.presenterStageNext.hidden = false;
        renderSlidePreview(elements.presenterStageNext, nextSlide, 999);
      }
    } else {
      if (elements.presenterNextTitle) elements.presenterNextTitle.textContent = 'Koniec prezentacji';
      if (elements.presenterStageNext) {
        elements.presenterStageNext.replaceChildren();
        elements.presenterStageNext.hidden = true;
      }
      if (elements.presenterNextEnd) elements.presenterNextEnd.hidden = false;
    }

    if (elements.presenterNotes) {
      const notes = (slide.notes || '').trim();
      elements.presenterNotes.textContent = notes || 'Brak notatek dla tego slajdu.';
      elements.presenterNotes.style.fontStyle = notes ? 'normal' : 'italic';
      elements.presenterNotes.style.opacity = notes ? '1' : '0.6';
    }

    if (elements.presenterPrevBtn) {
      elements.presenterPrevBtn.disabled = state.index === 0 && state.currentStep === 0;
    }
    if (elements.presenterNextBtn) {
      const isLast = state.index === slides.length - 1;
      elements.presenterNextBtn.textContent = (isLast && state.currentStep >= maxStep) ? 'Zakończ ✓' : 'Następny krok →';
    }

    renderPresenterFilmstrip();
  }

  function renderPresenterFilmstrip() {
    if (!elements.presenterFilmstrip || !state.definition) return;
    const slides = state.definition.slides;
    elements.presenterFilmstrip.replaceChildren(...slides.map((s, idx) => {
      const thumb = document.createElement('div');
      thumb.className = `presenter-thumb${idx === state.index ? ' is-active' : ''}`;
      const num = document.createElement('span');
      num.className = 'presenter-thumb-num';
      num.textContent = idx + 1;
      const title = document.createElement('span');
      title.className = 'presenter-thumb-title';
      title.textContent = s.title || `Slajd ${idx + 1}`;
      thumb.append(num, title);
      thumb.addEventListener('click', () => {
        state.index = idx;
        state.currentStep = 0;
        renderPresenter();
        broadcastState('NAVIGATE');
      });
      return thumb;
    }));
  }

  function initPresenterTimer() {
    function formatTime(totalSec) {
      const hrs = Math.floor(totalSec / 3600).toString().padStart(2, '0');
      const mins = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
      const secs = (totalSec % 60).toString().padStart(2, '0');
      return `${hrs}:${mins}:${secs}`;
    }

    function updateClock() {
      if (!elements.presenterClock) return;
      const now = new Date();
      elements.presenterClock.textContent = now.toTimeString().split(' ')[0];
    }

    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      updateClock();
      if (timerRunning) {
        timerSeconds += 1;
        if (elements.presenterTimer) elements.presenterTimer.textContent = formatTime(timerSeconds);
      }
    }, 1000);
    updateClock();

    if (elements.presenterTimerToggle) {
      elements.presenterTimerToggle.addEventListener('click', () => {
        timerRunning = !timerRunning;
        elements.presenterTimerToggle.textContent = timerRunning ? '⏸' : '▶';
        elements.presenterTimerToggle.title = timerRunning ? 'Pauza' : 'Wznów';
      });
    }

    if (elements.presenterTimerReset) {
      elements.presenterTimerReset.addEventListener('click', () => {
        timerSeconds = 0;
        if (elements.presenterTimer) elements.presenterTimer.textContent = '00:00:00';
      });
    }

    if (elements.presenterFontInc) {
      elements.presenterFontInc.addEventListener('click', () => {
        state.notesFontSize = Math.min(2.2, (state.notesFontSize || 1.1) + 0.15);
        if (elements.presenterNotes) elements.presenterNotes.style.fontSize = `${state.notesFontSize}rem`;
      });
    }
    if (elements.presenterFontDec) {
      elements.presenterFontDec.addEventListener('click', () => {
        state.notesFontSize = Math.max(0.75, (state.notesFontSize || 1.1) - 0.15);
        if (elements.presenterNotes) elements.presenterNotes.style.fontSize = `${state.notesFontSize}rem`;
      });
    }

    if (elements.presenterPrevBtn) {
      elements.presenterPrevBtn.addEventListener('click', () => {
        prevStepOrSlide();
      });
    }
    if (elements.presenterNextBtn) {
      elements.presenterNextBtn.addEventListener('click', () => {
        nextStepOrSlide();
      });
    }
  }

  // Cross-Window Synchronization (BroadcastChannel)
  function initSyncChannel() {
    if (typeof BroadcastChannel !== 'function') return null;
    try {
      const channel = new BroadcastChannel(`nextmed-pres-sync-${state.repositoryId}-${state.presentationId}-${new URLSearchParams(location.search).get('draft') || (state.preview ? 'preview' : 'published')}`);
      channel.onmessage = (event) => {
        const data = event.data;
        if (!data) return;
        if (['NAVIGATE', 'STATE_RESPONSE'].includes(data.type) && (!Number.isInteger(data.index) || data.index < 0 || data.index >= state.definition.slides.length || !Number.isInteger(data.step) || data.step < 0 || data.step > 99)) return;
        if (data.type === 'NAVIGATE') {
          if (state.index !== data.index || state.currentStep !== data.step) {
            state.index = data.index;
            state.currentStep = data.step;
            if (state.isPresenterMode) renderPresenter();
            else render();
          }
        } else if (data.type === 'LASER') {
          if (elements.laserDot) {
            if (data.visible) {
              elements.laserDot.hidden = false;
              elements.laserDot.style.left = `${data.x * 100}%`;
              elements.laserDot.style.top = `${data.y * 100}%`;
            } else {
              elements.laserDot.hidden = true;
            }
          }
        } else if (data.type === 'STROKE') {
          if (!state.annotations[data.slideId]) state.annotations[data.slideId] = [];
          state.annotations[data.slideId].push(data.stroke);
          if (!state.isPresenterMode) redrawAnnotations();
        } else if (data.type === 'CLEAR') {
          state.annotations[data.slideId] = [];
          if (!state.isPresenterMode) redrawAnnotations();
        } else if (data.type === 'REQUEST_STATE') {
          broadcastState('STATE_RESPONSE');
        } else if (data.type === 'STATE_RESPONSE') {
          if (state.isPresenterMode) {
            state.index = data.index;
            state.currentStep = data.step;
            renderPresenter();
          }
        }
      };
      return channel;
    } catch (_) {
      return null;
    }
  }

  function broadcastState(type = 'NAVIGATE') {
    if (!state.syncChannel) return;
    try {
      state.syncChannel.postMessage({
        type,
        index: state.index,
        step: state.currentStep,
        presentationId: state.presentationId
      });
    } catch (_) {}
  }

  let printing = false;
  async function exportPresentationToPdf() {
    if (printing || !state.definition?.slides?.length) return;
    printing = true;
    const definition = state.definition, originalTitle = document.title;
    const printContainer = document.createElement('div');
    printContainer.id = 'presentation-print-container'; printContainer.className = 'presentation-print-container';
    document.getElementById(printContainer.id)?.remove(); document.body.append(printContainer);
    const restore = () => {
      printContainer.remove(); document.title = originalTitle; printing = false; imageCache?.trim();
      if (elements.pdf) { elements.pdf.disabled = false; elements.pdf.textContent = '📄 PDF'; }
    };
    if (elements.pdf) elements.pdf.disabled = true;
    try {
      document.title = `${definition.metadata.title || 'Prezentacja'} — Slajdy PDF`;
      for (let i = 0; i < definition.slides.length; i++) {
        if (state.definition !== definition) { restore(); return; }
        if (elements.pdf) elements.pdf.textContent = `PDF: ${i + 1}/${definition.slides.length}`;
        const slide = definition.slides[i], page = document.createElement('div'), stage = document.createElement('div');
        page.className = 'presentation-print-page'; stage.className = 'presentation-player-stage presentation-print-stage';
        page.append(stage); printContainer.append(page);
        renderSlidePreview(stage, slide, 999);
        const pending = [mediaLoads.get(stage), ...[...stage.children].map(node => mediaLoads.get(node))].filter(Boolean);
        await Promise.allSettled(pending);
        // Let controls and progress paint between pages of a large presentation.
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      if (window.__chemDiskMathPromise) await window.__chemDiskMathPromise.catch(() => {});
      window.addEventListener('afterprint', restore, { once: true });
      window.print();
    } catch (_) {
      restore(); elements.save.textContent = 'Nie udało się przygotować PDF. Spróbuj ponownie.';
    }
  }

  let prefetchTimer = 0;
  function scheduleSlidePrefetch(currentIndex) {
    clearTimeout(prefetchTimer);
    const connection = navigator.connection;
    if (connection?.saveData || /(?:^|-)2g$/i.test(connection?.effectiveType || '') || document.hidden) return;
    const definition = state.definition;
    prefetchTimer = setTimeout(() => {
      if (state.definition !== definition || state.index !== currentIndex || document.hidden) return;
      const slide = definition.slides[currentIndex + 1];
      if (!slide) return;
      const refs = new Map();
      if (slide.backgroundType === 'image' && slide.backgroundRef) refs.set(slide.backgroundRef, slide.backgroundRepositoryId);
      slide.elements.filter(item => item.type === 'image' && item.ref).forEach(item => {
        if (refs.size < 2) refs.set(item.ref, item.repositoryId);
      });
      // Warm only small blobs; no hidden full-resolution images to decode.
      refs.forEach((repositoryId, reference) => {
        const shared = reference.startsWith('assets/shared/');
        void window.ChemContentLibrary.readMediaBlob({ scope: shared ? 'shared' : 'local',
          materialKind: shared ? '' : 'presentation', materialId: shared ? '' : state.presentationId,
          reference, repositoryId: repositoryId || state.repositoryId, variant: 'thumbnail' }).catch(() => {});
      });
    }, 350);
  }

  let progressSaveId = 0;
  function saveProgress(slide) {
    if (!progressApi || state.preview) return;
    const saveId = ++progressSaveId;
    function failed() {
      if (saveId !== progressSaveId) return;
      elements.save.textContent = 'Nie udało się zapisać postępu. ';
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'presentation-save-retry'; retry.textContent = 'Ponów zapis';
      retry.addEventListener('click', () => saveProgress(state.definition.slides[state.index]));
      elements.save.append(retry);
    }
    elements.save.textContent = 'Zapisywanie…';
    progressApi.update({
      materialId: state.materialId,
      materialType: 'presentation',
      action: 'presentation',
      lastPosition: { slideId: slide.slideId, slideIndex: state.index },
      details: {
        lastSlideId: slide.slideId,
        lastSlideIndex: state.index,
        highestReachedSlide: Math.max(state.index + 1, ...Array.from(state.visited).map((id) => state.definition.slides.findIndex((slideItem) => slideItem.slideId === id) + 1)),
        visitedSlides: [...state.visited],
        totalSlides: state.definition.slides.length
      }
    }).then(result => {
      if (saveId !== progressSaveId) return;
      if (!result) { failed(); return; }
      elements.save.textContent = 'Postęp zapisany';
    }).catch(failed);
  }

  async function loadPresentation() {
    if (state.loading) return;
    progressSaveId++;
    imageCache?.clear(); imageCache = null; cleanup();
    state.loading = true;
    elements.loading.hidden = false;
    elements.player.hidden = true;
    elements.error.hidden = true;

    let auth;
    try {
      auth = await window.ChemAuth.ready;
    } catch (_) {
      auth = null;
    }
    if (!auth?.authenticated || !auth.session?.ok) {
      state.loading = false;
      showError('Sesja wygasła lub brak uprawnień. Zaloguj się ponownie.');
      return;
    }

    const params = new URLSearchParams(location.search);
    state.presentationId = String(params.get('presentation') || '').trim().toLowerCase();
    state.repositoryId = String(params.get('repo') || 'default').trim().toLowerCase() || 'default';
    state.preview = params.get('preview') === '1';

    try {
      if (params.get('notebook')==='1' && window.parent!==window && window.parent.location.origin===location.origin) {
        const slideData=window.parent.NotebookSlide?.(window);
        if (!slideData) throw new Error('NOT_AVAILABLE');
        state.preview=true;
        state.definition={settings:{aspectRatio:slideData.aspect},slides:[slideData.slide],metadata:{title:slideData.slide.title}};
        state.index=0;state.currentStep=999;state.loading=false;
        const shell=elements.stage.parentElement;
        shell.replaceChildren(elements.stage,elements.mobileQuizzes);
        document.body.replaceChildren(shell);
        document.body.style.cssText='display:block;min-height:0;padding:0;overflow:auto';
        shell.style.cssText='display:grid;grid-template-columns:100%;height:auto;min-height:0;padding:0;gap:8px;justify-items:center;overflow:visible';
        elements.player.hidden=false;
        renderSlidePreview(elements.stage,slideData.slide);
        fitStage();
        window.addEventListener('resize',scheduleFit);
        window.MathJax?.typesetPromise?.([shell]).catch(()=>{});
        return;
      }
      const progressReady = progressApi && !state.preview ? progressApi.load().catch(() => {}) : Promise.resolve();
      state.definition = await requestDefinition();
      state.index = 0; state.currentStep = 0; state.visited.clear(); state.quizAnswers = Object.create(null); state.quizResponses = Object.create(null);
      state.materialId = progressApi?.materialId('presentation', `${state.repositoryId}:${state.presentationId}`, params.get('material') || '') || '';
      if (progressApi && !state.preview) {
        await progressReady;
        const saved = progressApi.record(state.materialId);
        const lastId = saved?.details?.lastSlideId || saved?.lastPosition?.slideId;
        const last = state.definition.slides.findIndex((slide) => slide.slideId === lastId);
        if (last >= 0) state.index = last;
        const visited = new Set(Array.isArray(saved?.details?.visitedSlides) ? saved.details.visitedSlides : []);
        for (const { slideId } of state.definition.slides) if (visited.has(slideId)) state.visited.add(slideId);
      }
      elements.title.textContent = state.definition.metadata.title;
      elements.position.hidden = state.definition.settings.showSlideNumbers === false;
      elements.fullscreen.hidden = state.definition.settings.allowFullscreen === false;
      window.NextMedBrand ? window.NextMedBrand.setTitle(state.definition.metadata.title) : (document.title = state.definition.metadata.title + " — NextMed");
      elements.loading.hidden = true;

      const isPresenter = params.get('presenter') === '1' || params.get('mode') === 'presenter';
      state.isPresenterMode = isPresenter;
      state.syncChannel?.close();
      state.syncChannel = initSyncChannel();

      if (isPresenter) {
        document.querySelector('.presentation-player-topbar')?.setAttribute('hidden', '');
        elements.player.hidden = true;
        if (elements.presenterView) elements.presenterView.hidden = false;
        initPresenterTimer();
        renderPresenter();
        if (state.syncChannel) {
          state.syncChannel.postMessage({ type: 'REQUEST_STATE' });
        }
      } else {
        elements.player.hidden = false;
        if (elements.presenterView) elements.presenterView.hidden = true;
        const user = window.ChemAuth?.getUser?.();
        const roles = user?.app_metadata?.roles || [];
        const isAdmin = roles.includes('admin');
        if (isAdmin) {
          if (elements.edit) {
            elements.edit.hidden = false;
            elements.edit.href = `/members/module/studio/?mode=presentation&id=${encodeURIComponent(state.presentationId)}&repo=${encodeURIComponent(state.repositoryId)}`;
          }
          if (elements.presenterBtn) {
            elements.presenterBtn.hidden = false;
            elements.presenterBtn.onclick = () => {
              const url = new URL(location.href);
              url.searchParams.set('presenter', '1');
              window.open(url.toString(), `NextMedPresenter_${state.presentationId}`, 'width=1280,height=850,menubar=no,toolbar=no,location=no');
            };
          }
          if (elements.toggleTools) {
            elements.toggleTools.hidden = false;
          }
        } else {
          if (elements.edit) elements.edit.hidden = true;
          if (elements.presenterBtn) elements.presenterBtn.hidden = true;
          if (elements.toggleTools) elements.toggleTools.hidden = true;
        }
        initLiveAnnotations();
        render();
        const target=window.NotebookModel?.indexOf(state.definition.slides,{step:params.get('reviewItem'),occurrence:Number(params.get('occurrence'))});
        if(target>=0 && (isAdmin||target<=lastReachable||state.visited.has(state.definition.slides[target].slideId))) {
          state.index=target;render();
          const item=params.get('part');
          if(item)requestAnimationFrame(()=>{
            const card=[...document.querySelectorAll('[data-quiz-id]')].find(n=>n.dataset.quizId===item&&n.getClientRects().length);
            card?.scrollIntoView?.({block:'center'});
          });
        }
        if (params.get('print') === '1') {
          setTimeout(() => exportPresentationToPdf(), 500);
        }
      }
    } catch (error) {
      showError(friendlyError(error));
    } finally {
      state.loading = false;
    }
  }

  // Bind controls
  if (elements.retry) elements.retry.addEventListener('click', () => loadPresentation());
  if (elements.pdf) elements.pdf.addEventListener('click', () => exportPresentationToPdf());
  elements.previous.addEventListener('click', () => prevStepOrSlide());
  elements.next.addEventListener('click', () => nextStepOrSlide());

  elements.outlineToggle.setAttribute('aria-expanded', 'false');
  elements.outlineToggle.addEventListener('click', () => {
    const open = elements.player.classList.toggle('is-outline-open');
    if (open) setHelpVisible(false);
    document.getElementById('presentation-outline-panel').classList.toggle('is-open', open);
    if (open) {
      followSlide();
      if (window.innerWidth > 780) search.focus({ preventScroll: true });
    }
    elements.outlineToggle.setAttribute('aria-expanded', String(open)); scheduleFit();
  });
  elements.fullscreen.addEventListener('click', () => void toggleFullscreen());
  document.getElementById('presentation-player-exit-fullscreen')?.addEventListener('click', () => void toggleFullscreen());
  document.addEventListener('fullscreenchange', scheduleFit);
  window.addEventListener('resize', scheduleFit);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(scheduleFit);
    observer.observe(elements.stage.parentElement);
    observer.observe(document.querySelector('.presentation-player-topbar'));
  }
  elements.theme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('chem.theme', next); } catch (_) {}
  });

  document.addEventListener('keydown', (event) => {
    if (!state.definition?.slides?.length || state.loading || event.isComposing || event.defaultPrevented
      || event.target.closest?.('input,textarea,select,button,a,[contenteditable="true"]')) return;
    if ((event.ctrlKey || event.metaKey) && (event.key === 'p' || event.key === 'P')) {
      event.preventDefault();
      exportPresentationToPdf();
      return;
    }

    if (event.key === 'Escape') {
      if (elements.annotationToolbar && !elements.annotationToolbar.hidden) {
        event.preventDefault();
        elements.annotationToolbar.hidden = true;
        elements.toggleTools?.classList.remove('is-active');
        setTool('pointer');
        return;
      }
    }

    if (['l', 'L'].includes(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const nextTool = state.activeTool === 'laser' ? 'pointer' : 'laser';
      setTool(nextTool);
      if (elements.annotationToolbar && nextTool !== 'pointer') elements.annotationToolbar.hidden = false;
      return;
    } else if (['p', 'P'].includes(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const nextTool = state.activeTool === 'pen' ? 'pointer' : 'pen';
      setTool(nextTool);
      if (elements.annotationToolbar && nextTool !== 'pointer') elements.annotationToolbar.hidden = false;
      return;
    } else if (['h', 'H'].includes(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const nextTool = state.activeTool === 'highlighter' ? 'pointer' : 'highlighter';
      setTool(nextTool);
      if (elements.annotationToolbar && nextTool !== 'pointer') elements.annotationToolbar.hidden = false;
      return;
    } else if (['v', 'V'].includes(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      setTool('pointer');
      return;
    } else if (['e', 'E'].includes(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const slide = state.definition?.slides?.[state.index];
      if (slide) {
        state.annotations[slide.slideId] = [];
        redrawAnnotations();
        if (state.syncChannel) state.syncChannel.postMessage({ type: 'CLEAR', slideId: slide.slideId });
      }
      return;
    }

    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) {
      if (event.target.matches('button') && (event.key === ' ' || event.key === 'Enter')) return;
      event.preventDefault();
      nextStepOrSlide();
    } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(event.key)) {
      event.preventDefault();
      prevStepOrSlide();
    } else if (event.key === 'Home') {
      if (state.index !== 0 || state.currentStep !== 0) {
        event.preventDefault();
        state.index = 0;
        state.currentStep = 0;
        if (state.isPresenterMode) renderPresenter();
        else render();
        broadcastState('NAVIGATE');
      }
    } else if (event.key === 'End') {
      if (isSlideLocked(state.definition?.slides?.[state.index])) {
        event.preventDefault();
        triggerLockNotice();
        return;
      }
      const last = state.isPresenterMode ? state.definition.slides.length - 1 : lastReachable;
      if (last < 0) return;
      const lastSlide = state.definition.slides[last];
      const maxStep = getMaxStep(lastSlide);
      if (state.index !== last || state.currentStep !== maxStep) {
        event.preventDefault();
        state.index = last;
        state.currentStep = maxStep;
        if (state.isPresenterMode) renderPresenter();
        else render();
        broadcastState('NAVIGATE');
      }
    } else if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      void toggleFullscreen();
    }
  });


  let touchStart = null;
  elements.stage.addEventListener('touchstart', (event) => {
    if (state.activeTool !== 'pointer' || event.target.closest('button,a,input,textarea,select,iframe,[contenteditable],.sq-control')) { touchStart = null; return; }
    const point = event.changedTouches[0];
    touchStart = point ? { x: point.clientX, y: point.clientY } : null;
  }, { passive: true });
  elements.stage.addEventListener('touchend', (event) => {
    if (!touchStart || !state.definition?.slides?.length) return;
    const point = event.changedTouches[0];
    const dx = point ? point.clientX - touchStart.x : 0;
    const dy = point ? point.clientY - touchStart.y : 0;
    touchStart = null;
    if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    if (dx < 0) nextStepOrSlide();
    else if (dx > 0) prevStepOrSlide();
  }, { passive: true });


  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    conversations.forEach(node => node.dispose());
    conversations.clear();
    clearTimeout(prefetchTimer); clearInterval(timerInterval); cancelAnimationFrame(fitFrame);
    imageCache?.clear(); imageCache = null; cleanup(); state.syncChannel?.close();
  });
  await loadPresentation();
})();
