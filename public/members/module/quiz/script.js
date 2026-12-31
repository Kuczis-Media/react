(async () => {
  'use strict';

  const auth = await window.ChemAuth.ready;
  if (!auth?.authenticated || !auth.session?.ok) return;
  const params = new URLSearchParams(location.search);
  const quizId = String(params.get('quiz') || '').trim().toLowerCase();
  const repositoryId = String(params.get('repo') || 'default').trim().toLowerCase() || 'default';
  const preview = params.get('preview') === '1';
  const progressApi = window.ChemProgress;
  const elements = {
    loading: document.getElementById('quiz-player-loading'),
    error: document.getElementById('quiz-player-error'),
    errorCopy: document.getElementById('quiz-player-error-copy'),
    player: document.getElementById('quiz-player'),
    title: document.getElementById('quiz-player-title'),
    description: document.getElementById('quiz-player-description'),
    checkingMode: document.getElementById('quiz-player-checking-mode'),
    cover: document.getElementById('quiz-player-cover'),
    questionCount: document.getElementById('quiz-player-question-count'),
    threshold: document.getElementById('quiz-player-threshold'),
    points: document.getElementById('quiz-player-points'),
    form: document.getElementById('quiz-player-form'),
    check: document.getElementById('quiz-player-check'),
    retry: document.getElementById('quiz-player-retry'),
    validation: document.getElementById('quiz-player-validation'),
    result: document.getElementById('quiz-player-result'),
    save: document.getElementById('quiz-player-save'),
    theme: document.getElementById('quiz-player-theme')
  };
  const state = {
    quiz: null, questions: [], materialId: '', attempts: 0, savedRecord: null,
    urls: new Set(), lockedAfterAttempt: false, imageObserver: null, latestAttempt: null,
    answers: {}, questionResults: {}, controlsLocked: false, deckImageCache: null
  };

  const create = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };

  function showError(message) {
    elements.loading.hidden = true;
    elements.player.hidden = true;
    elements.error.hidden = false;
    elements.errorCopy.textContent = message;
  }

  async function requestQuiz() {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(quizId) || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(repositoryId)) {
      throw new Error('Nieprawidłowa referencja quizu.');
    }
    const token = await window.ChemAuth.getAccessToken();
    const url = new URL('/.netlify/functions/quiz', location.origin);
    url.searchParams.set('quiz', quizId);
    url.searchParams.set('repo', repositoryId);
    if (preview) url.searchParams.set('preview', '1');
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (payload.error === 'QUIZ_NOT_ACTIVE') throw new Error('Ta pula fiszek jest obecnie wyłączona przez autora.');
      if (payload.error === 'QUIZ_NOT_PUBLISHED') throw new Error('Quiz nie został jeszcze opublikowany.');
      if (payload.error === 'ADMIN_REQUIRED') throw new Error('Podgląd draftu jest dostępny tylko dla administratora.');
      throw new Error(payload.error || 'Nie udało się pobrać quizu.');
    }
    return payload;
  }

  async function submitForServerGrading(answers) {
    const token = await window.ChemAuth.getAccessToken();
    const response = await fetch('/.netlify/functions/quiz', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit', repositoryId, quizId, answers,
        materialId: state.materialId, preview
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        QUIZ_ANSWERS_REQUIRED: 'Uzupełnij wymagane pytania.',
        ATTEMPT_LIMIT_REACHED: 'Ten quiz został już wysłany i nie pozwala na kolejną próbę.',
        AI_DISABLED_FOR_USER: 'Ocena AI jest wyłączona dla tego konta.'
      };
      throw new Error(messages[payload.error] || 'Nie udało się ocenić pytań otwartych. Spróbuj ponownie.');
    }
    return payload;
  }

  async function requestStoredResult(attemptId) {
    const token = await window.ChemAuth.getAccessToken();
    const url = new URL('/.netlify/functions/quiz', location.origin);
    url.searchParams.set('action', 'result');
    url.searchParams.set('repo', repositoryId);
    url.searchParams.set('quiz', quizId);
    url.searchParams.set('attemptId', attemptId);
    const response = await fetch(url, {
      credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Nie udało się pobrać ocenionego wyniku.');
    return payload.result;
  }

  async function beginProgress() {
    if (!progressApi || preview) return;
    await progressApi.load().catch(() => {});
    state.savedRecord = progressApi.record(state.materialId) || null;
    state.attempts = Number(state.savedRecord?.details?.attempts) || 0;
    try {
      const payload = await progressApi.update({
        materialId: state.materialId,
        materialType: 'quiz',
        action: 'quiz',
        opened: true,
        details: { started: true, completed: false, attempts: state.attempts }
      }, { immediate: true, throwOnError: true });
      state.savedRecord = payload?.record || state.savedRecord;
      state.attempts = Number(state.savedRecord?.details?.attempts) || state.attempts;
    } catch (error) {
      if (error?.code === 'SEQUENCE_LOCKED') {
        throw new Error('Ten quiz jest jeszcze zablokowany. Najpierw ukończ poprzedni krok organizatora.');
      }
      throw new Error('Nie udało się potwierdzić dostępu do quizu. Spróbuj ponownie.');
    }
  }

  function normalized(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl');
  }

  function shuffle(values) {
    const result = values.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1));
      [result[index], result[target]] = [result[target], result[index]];
    }
    return result;
  }

  async function mediaBlob(reference, mediaRepositoryId = '', variant = '') {
    const shared = reference.startsWith('assets/shared/');
    return window.ChemContentLibrary.readMediaBlob({
      scope: shared ? 'shared' : 'local',
      materialKind: shared ? '' : 'quiz',
      materialId: shared ? '' : quizId,
      reference, ...(variant ? { variant } : {}),
      repositoryId: mediaRepositoryId || repositoryId
    });
  }

  async function loadImage(image, reference, priority = false) {
    if (window.ChemProgressiveImage) {
      image.loading = priority ? 'eager' : 'lazy'; image.decoding = 'async'; image.fetchPriority = priority ? 'high' : 'auto';
      return window.ChemProgressiveImage.load(image, reactImageUrl, {
        reference, repositoryId: image.dataset.quizMediaRepository,
        onError: () => image.replaceWith(create('p', 'quiz-player-feedback is-wrong', 'Nie udało się wczytać obrazu.'))
      });
    }
    try {
      const blob = await mediaBlob(reference, image.dataset.quizMediaRepository);
      if (!image.isConnected) return;
      const url = URL.createObjectURL(blob);
      state.urls.add(url);
      image.loading = priority ? 'eager' : 'lazy';
      image.decoding = 'async';
      image.fetchPriority = priority ? 'high' : 'auto';
      image.src = url;
      image.hidden = false;
    } catch (_) {
      image.replaceWith(create('p', 'quiz-player-feedback is-wrong', 'Nie udało się wczytać obrazu.'));
    }
  }

  function bookRef(q) { return !preview && window.ChemNotebook?.card(state.notebookRepo,quizId,q.studyKey||q.questionId); }
  function notebookButton(q) {
    const box=document.createElement('div');
    for (const part of (q.type==='image_occlusion'?window.ChemStudyScheduler.cards([q]):[q])) {
      const b=window.ChemNotebook.button(bookRef(part),!['image_occlusion','flashcard'].includes(q.type));
      if(part.studyKey && b.tagName) b.title+=' · '+part.studyKey;
      box.append(b);
    }
    if (q.contactEnabled && window.ChemMessages) {
      const first=q.type==='image_occlusion'?window.ChemStudyScheduler.cards([q])[0]:q;
      if (first) box.append(window.ChemMessages.button(bookRef(first),q.prompt || q.front?.text));
    }
    return box;
  }
  function renderQuestion(question, index) {
    if (['image_occlusion','flashcard'].includes(question.type)) {
      const render=question.type==='image_occlusion'?window.ChemQuizOcclusion.player:window.ChemQuizFlashcards.card;
      const card=render(question, reactImageUrl, { askAi: state.askAi });
      card.dataset.questionId=question.questionId;
      if(!preview && window.ChemNotebook)card.append(notebookButton(question));
      return card;
    }
    const fieldset = create('fieldset', 'quiz-player-question');
    fieldset.dataset.questionId = question.questionId;
    const heading = create('div', 'quiz-player-question-heading');
    const pointLabel = question.type === 'open' && question.gradingMode === 'ungraded'
      ? 'bez punktów' : `${question.points} pkt`;
    heading.append(create('span', '', `Pytanie ${index + 1}`), create('span', '', pointLabel));
    const prompt = create('div', 'quiz-player-prompt'); prompt.append(window.ChemQuizFlashcards.text(question.prompt, reactImageUrl));
    fieldset.append(heading, prompt);
    if (question.image.ref) {
      const image = create('img');
      image.alt = question.image.alt || '';
      image.hidden = true;
      image.dataset.quizMediaRef = question.image.ref;
      image.dataset.quizMediaRepository = question.image.repositoryId || '';
      fieldset.append(image);
    }
    if (window.ChemScored?.quiz.includes(question.type)) {
      fieldset.append(window.ChemScored.control(question.type,question.interaction,state.answers[question.questionId],v=>recordAnswer(question.questionId,v)));
    } else if (question.type === 'open') {
      const input = create(question.multiline === false ? 'input' : 'textarea', 'quiz-player-text quiz-player-open-answer');
      if (question.multiline !== false) input.rows = 7;
      input.maxLength = 8000; input.autocomplete = 'off';
      input.placeholder = 'Wpisz własną odpowiedź…'; input.dataset.answerText = '1';
      fieldset.append(input);
    } else if (question.type === 'text') {
      const input = create('textarea', 'quiz-player-text'); input.rows = 2; input.maxLength = 500;
      input.autocomplete = 'off'; input.placeholder = 'Wpisz odpowiedź'; input.dataset.answerText = '1';
      fieldset.append(input);
      if (window.ChemAssessmentEditor) fieldset.append(window.ChemAssessmentEditor.equationButton(input));
    } else {
      question.options.forEach((option) => {
        const label = create('label', 'quiz-player-option');
        const input = create('input');
        input.type = question.type === 'multiple' ? 'checkbox' : 'radio';
        input.name = `quiz-answer-${question.questionId}`;
        input.value = option.optionId;
        label.append(input, window.ChemQuizFlashcards.text(option.text, reactImageUrl));
        if (option.image?.ref) label.append(window.ChemQuizFlashcards.image(option.image, reactImageUrl));
        fieldset.append(label);
      });
    }
    const feedback = create('p', 'quiz-player-feedback');
    feedback.hidden = true;
    fieldset.append(feedback);
    if(!preview && window.ChemNotebook)fieldset.append(notebookButton(question));
    return window.ChemQuizFlashcards.withAi(fieldset, question, reactImageUrl, { askAi: state.askAi });
  }

  function queueQuestionImages() {
    state.imageObserver?.disconnect();
    state.imageObserver = null;
    const images = Array.from(elements.form.querySelectorAll('[data-quiz-media-ref]'));
    if (!images.length) return;
    if (typeof window.IntersectionObserver !== 'function') {
      images.forEach((image) => void loadImage(image, image.dataset.quizMediaRef));
      return;
    }
    state.imageObserver = new window.IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        state.imageObserver?.unobserve(entry.target);
        const image = entry.target.querySelector('[data-quiz-media-ref]');
        if (image) void loadImage(image, image.dataset.quizMediaRef);
      });
    }, { rootMargin: '400px 0px' });
    images.forEach((image) => {
      const target = image.closest('.quiz-player-question');
      if (target) state.imageObserver.observe(target);
      else void loadImage(image, image.dataset.quizMediaRef);
    });
  }

  const progressBar = document.getElementById('quiz-answer-progress');
  const missingButton = document.getElementById('quiz-next-missing');
  let progressQuestions = [], firstMissing;
  const answered = new Set();
  function updateAnswerProgress() {
    if (!progressQuestions.length || state.lockedAfterAttempt) { progressBar.hidden = true; return; }
    progressBar.hidden = false;
    firstMissing = progressQuestions.find(q => q.required && !answered.has(q.questionId))
      || progressQuestions.find(q => !answered.has(q.questionId));
    const total = progressQuestions.length;
    const label = document.getElementById('quiz-progress-label');
    label.textContent = 'Udzielone odpowiedzi · ' + answered.size + ' z ' + total;
    const meter = progressBar.querySelector('progress');
    meter.max = total; meter.value = answered.size;
    missingButton.textContent = firstMissing ? 'Przejdź do pytania ' + (state.questions.indexOf(firstMissing) + 1) + ' ↓' : 'Przejdź do sprawdzania ↓';
    missingButton.disabled = state.controlsLocked;
  }

  function recordAnswer(id, value) {
    if (state.controlsLocked) return;
    state.answers[id] = value;
    const question = progressQuestions.find(q=>q.questionId===id);
    const complete = question && isAnswered(question,value);
    if (answered.has(id) === complete) return;
    if (complete) answered.add(id); else answered.delete(id);
    elements.validation.textContent = '';
    updateAnswerProgress();
  }

  function jumpToQuestion(question) {
    const selector = '[data-question-id="' + question.questionId + '"]';
    if (elements.form.dataset.reactView && !elements.form.querySelector(selector)) renderReactQuestions(question.questionId);
    const target = elements.form.querySelector(selector);
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    }
  }

  missingButton.addEventListener('click', () => {
    if (firstMissing) jumpToQuestion(firstMissing);
    else { elements.check.focus({ preventScroll: true }); elements.check.scrollIntoView?.({ block: 'center' }); }
  });
  elements.form.addEventListener('input', event => {
    if (elements.form.dataset.reactView || state.quiz?.mode === 'deck' || event.target.closest('.quiz-flashcard-ai')) return;
    const field = event.target.closest('[data-question-id]');
    const question = field && progressQuestions.find(q => q.questionId === field.dataset.questionId);
    if (question) recordAnswer(question.questionId, answerFor(question));
  });

  function renderQuiz() {
    const quiz = state.quiz;
    elements.title.textContent = quiz.metadata.title;
    elements.description.textContent = quiz.metadata.description;
    elements.description.hidden = !quiz.metadata.description;
    if (elements.checkingMode) elements.checkingMode.textContent = quiz.questions.some((question) => question.type === 'open')
      ? 'Pytania otwarte są oceniane zgodnie z ustawieniami autora.'
      : 'Sprawdzanie na Twoim urządzeniu. Wynik zobaczysz od razu.';
    window.NextMedBrand ? window.NextMedBrand.setTitle(quiz.metadata.title) : (document.title = quiz.metadata.title + " — NextMed");
    try {
      localStorage.setItem('chem.last-studied', JSON.stringify({
        title: quiz.metadata.title,
        type: quiz.mode === 'deck' ? 'Fiszki' : 'Quiz',
        url: window.location.pathname + window.location.search,
        progress: 10
      }));
    } catch (_) {}
    document.getElementById('quiz-player-kind').textContent = quiz.mode === 'deck' ? 'Fiszki' : 'Quiz';
    elements.player.classList.toggle('is-deck', quiz.mode === 'deck');
    elements.questionCount.textContent = String(quiz.questions.length);
    elements.threshold.textContent = `${quiz.settings.passingScore}%`;
    elements.points.textContent = String(quiz.questions.reduce((sum, question) => (
      sum + (['flashcard', 'image_occlusion'].includes(question.type) || (question.type === 'open' && question.gradingMode === 'ungraded') ? 0 : question.points)
    ), 0));
    if (quiz.metadata.cover.ref) { elements.cover.dataset.quizMediaRepository = quiz.metadata.cover.repositoryId || ''; void loadImage(elements.cover, quiz.metadata.cover.ref, true); }
    state.questions = quiz.settings.shuffleQuestions ? shuffle(quiz.questions) : quiz.questions.slice();
    const actionsFooter = document.querySelector('.quiz-player-actions');
    if (quiz.mode === 'deck') {
      if (actionsFooter) actionsFooter.hidden = true;
      ensureImageCache();
      elements.check.hidden = true; elements.retry.hidden = true;
      elements.threshold.parentElement.hidden = true; elements.points.parentElement.hidden = true;
      document.querySelector('.quiz-player-eyebrow').textContent = 'Pula nauki';
      elements.questionCount.previousElementSibling.textContent = 'Karty';
      elements.questionCount.textContent = String(quiz.questions.reduce((count, q) => count + (q.type === 'image_occlusion' && q.occlusion.mode === 'one_per_mask' ? Math.max(1, q.occlusion.masks.length) : 1), 0));
      elements.checkingMode.textContent = state.studyClient
        ? 'Odsłoń odpowiedź i oceń trudność, aby zaplanować powtórkę.'
        : 'To podgląd nauki: odsłaniaj fiszki i sprawdzaj odpowiedzi. Oceny nie planują tu powtórek.';
      if (state.studyClient) elements.questionCount.textContent = String(window.ChemStudyScheduler.cards(quiz.questions).length);
      const props = {
        questions: state.questions, getUrl: state.deckImageCache.get, preview, review: state.studyClient, mode: params.get('study'), askAi: state.askAi,
        onComplete: async () => {
          state.attempts += 1;
          await saveResult({ percent: null, passed: null, gradingStatus: 'not_scored' });
        }
      };
      if (!window.NextMedUI?.render('quiz-deck', elements.form, props)) elements.form.replaceChildren(window.ChemQuizFlashcards.study(props));
      return;
    }
    if (actionsFooter) actionsFooter.hidden = false;
    progressQuestions = state.questions.filter(q => !['flashcard', 'image_occlusion'].includes(q.type));
    updateAnswerProgress();
    if (!renderReactQuestions()) { window.ChemQuizFlashcards.disposeAi(elements.form); elements.form.replaceChildren(...state.questions.map(renderQuestion)); }
    elements.check.textContent = checkButtonLabel();
    if (!elements.form.dataset.reactView) queueQuestionImages();
  }

  function ensureImageCache() {
    if (!state.deckImageCache) state.deckImageCache = window.ChemQuizFlashcards.imageCache(mediaBlob,
      (reference, repositoryId) => mediaBlob(reference, repositoryId, 'thumbnail'));
    return state.deckImageCache;
  }
  function reactImageUrl(reference, mediaRepositoryId = '') { return ensureImageCache().get(reference, mediaRepositoryId); }
  reactImageUrl.preview = (reference, mediaRepositoryId) => ensureImageCache().get.preview(reference, mediaRepositoryId);

  function renderReactQuestions(revealId) {
    return window.NextMedUI?.render('quiz-questions', elements.form, {
      questions: state.questions, answers: state.answers, results: state.questionResults,
      locked: state.controlsLocked, revealId, getUrl: reactImageUrl,
      showExplanation: state.quiz.settings.showFeedback, askAi: state.askAi,
      notebook: !preview && window.ChemNotebook ? notebookButton : null,
      onAnswer: recordAnswer
    });
  }

  function checkButtonLabel() {
    return state.quiz?.questions?.some((question) => question.type === 'open' && question.gradingMode === 'ai' && question.points > 0)
      ? 'Sprawdź odpowiedzi za pomocą AI'
      : 'Sprawdź odpowiedzi';
  }

  function answerFor(question) {
    if (['flashcard', 'image_occlusion'].includes(question.type)) return [];
    if (elements.form.dataset.reactView) return state.answers[question.questionId] ?? (['text', 'open'].includes(question.type) ? '' : []);
    const fieldset = elements.form.querySelector(`[data-question-id="${question.questionId}"]`);
    if (!fieldset) return [];
    if (window.ChemScored?.quiz.includes(question.type)) return fieldset.querySelector('.sq-control')?.read();
    if (['text', 'open'].includes(question.type)) return fieldset.querySelector('[data-answer-text]')?.value || '';
    return Array.from(fieldset.querySelectorAll('input:checked')).map((input) => input.value);
  }

  function isAnswered(question, answer) {
    if (window.ChemScored?.quiz.includes(question.type)) return window.ChemScored.answered(question.type,question.interaction,answer);
    return ['text', 'open'].includes(question.type) ? Boolean(normalized(answer)) : Array.isArray(answer) && answer.length > 0;
  }

  function refreshInteractions(locked) {
    for (const q of state.questions) {
      if (!window.ChemScored?.quiz.includes(q.type)) continue;
      const previous = elements.form.querySelector(`[data-question-id="${q.questionId}"] .sq-control`);
      previous?.replaceWith(window.ChemScored.control(q.type,q.interaction,state.answers[q.questionId],v=>recordAnswer(q.questionId,v),locked));
    }
  }

  function lockControls(locked) {
    state.controlsLocked = locked;
    updateAnswerProgress();
    if (elements.form.dataset.reactView) {
      renderReactQuestions();
      elements.check.disabled = locked;
      return;
    }
    elements.form.querySelectorAll('input, textarea').forEach((input) => { if (!input.closest('.quiz-flashcard-ai')) input.disabled = locked; });
    elements.form.querySelectorAll('.assessment-equation-trigger').forEach((button) => { button.disabled = locked; });
    refreshInteractions(locked);
    elements.check.disabled = locked;
  }

  async function saveResult(result, alreadySaved = false) {
    try {
      const pct = Number.isFinite(result?.percent) ? Math.round(result.percent) : 100;
      localStorage.setItem('chem.last-studied', JSON.stringify({
        title: state.quiz?.metadata?.title || 'Quiz',
        type: state.quiz?.mode === 'deck' ? 'Fiszki' : 'Quiz',
        url: window.location.pathname + window.location.search,
        progress: pct
      }));
    } catch (_) {}
    if (!progressApi || preview) return;
    if (alreadySaved) {
      elements.save.textContent = 'Wynik zapisany';
      return;
    }
    elements.save.textContent = 'Zapisywanie wyniku…';
    try {
      await progressApi.update({
        materialId: state.materialId,
        materialType: 'quiz',
        action: 'quiz',
        details: {
          started: true,
          completed: true,
          scorePercent: result.percent ?? null,
          passed: result.passed ?? null,
          attempts: state.attempts,
          gradingStatus: result.gradingStatus,
          ...(result.attemptId ? { attemptId: result.attemptId } : {})
        }
      }, { immediate: true, throwOnError: true });
      elements.save.textContent = 'Wynik zapisany';
    } catch (_) {
      elements.save.textContent = 'Nie udało się zapisać wyniku';
    }
  }

  function showResult(result) {
    const { earned, maximum, percent, passed } = result;
    const pending = result.gradingStatus === 'pending_review';
    const unscored = result.gradingStatus === 'not_scored';
    const aiDeferred = pending && Number(result.aiDeferredCount) > 0;
    elements.result.className = `quiz-player-result${passed ? ' is-passed' : ''}${pending || unscored ? ' is-pending' : ''}`;
    elements.result.hidden = false;
    const score = create('strong', '', pending ? '…' : unscored ? '—' : `${percent}%`);
    const copy = create('div');
    copy.append(
      create('h2', '', pending ? 'Quiz czeka na ocenę' : unscored ? 'Odpowiedzi zapisane' : passed ? 'Quiz zaliczony' : 'Quiz ukończony'),
      create('p', '', unscored
        ? 'Ten quiz nie ma punktowanych pytań, dlatego nie wyznacza wyniku ani statusu zaliczenia.'
        : pending
        ? aiDeferred
          ? `AI nie mogło teraz ocenić ${result.aiDeferredCount === 1 ? 'jednej odpowiedzi' : `${result.aiDeferredCount} odpowiedzi`}. Wszystko zostało zapisane — autor może przyznać punkty ręcznie. Później kliknij „Odśwież wynik”.`
          : `Sprawdzający musi ocenić ${result.pendingQuestionCount || 1} ${result.pendingQuestionCount === 1 ? 'pytanie otwarte' : 'pytań otwartych'}. Po sprawdzeniu kliknij „Odśwież wynik”.`
        : `${earned}/${maximum} pkt. Próg zaliczenia wynosi ${state.quiz.settings.passingScore}%.`)
    );
    if (pending && result.attemptId) {
      const refresh = create('button', 'quiz-player-button is-secondary', 'Odśwież wynik');
      refresh.type = 'button';
      refresh.addEventListener('click', () => refreshQuizResult(result, refresh));
      copy.append(refresh);
    }
    if (!window.NextMedUI?.render('quiz-result', elements.result, {
      score: score.textContent, title: copy.querySelector('h2').textContent, message: copy.querySelector('p').textContent,
      onRefresh: pending && result.attemptId ? (button) => refreshQuizResult(result, button) : null
    })) elements.result.replaceChildren(score, copy);
    elements.result.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }

  function showSavedResult(record) {
    if (record?.details?.gradingStatus === 'pending_review') {
      showResult({
        earned: 0,
        maximum: 0,
        percent: null,
        passed: null,
        gradingStatus: 'pending_review',
        pendingQuestionCount: 1
      });
      elements.save.textContent = 'Odpowiedzi zapisane — oczekują na ocenę';
      elements.retry.hidden = true;
      state.lockedAfterAttempt = true;
      lockControls(true);
      return;
    }
    if (record?.details?.gradingStatus === 'not_scored') {
      showResult({ earned: 0, maximum: 0, percent: null, passed: null, gradingStatus: 'not_scored', pendingQuestionCount: 0 });
      elements.save.textContent = 'Odpowiedzi zapisane';
      elements.retry.hidden = true;
      state.lockedAfterAttempt = true;
      lockControls(true);
      return;
    }
    const percent = Math.max(0, Math.min(100, Number(record?.details?.scorePercent) || 0));
    const passed = record?.details?.passed === true;
    elements.result.className = `quiz-player-result${passed ? ' is-passed' : ''}`;
    elements.result.hidden = false;
    const score = create('strong', '', `${Math.round(percent)}%`);
    const copy = create('div');
    copy.append(
      create('h2', '', passed ? 'Quiz został już zaliczony' : 'Quiz został już ukończony'),
      create('p', '', 'Autor wyłączył ponowne rozwiązywanie tego quizu. Wyświetlamy zapisany wynik.')
    );
    if (!window.NextMedUI?.render('quiz-result', elements.result, {
      score: score.textContent, title: copy.querySelector('h2').textContent, message: copy.querySelector('p').textContent
    })) elements.result.replaceChildren(score, copy);
    elements.save.textContent = 'Wynik zapisany';
    elements.retry.hidden = true;
    state.lockedAfterAttempt = true;
    lockControls(true);
  }

  function renderQuestionResults(result,submitted) {
    // Teacher and deferred AI grades can arrive long after the original submission.
    if(!preview&&window.ChemNotebook&&(submitted||result.attemptId)){
      (result.results||[]).forEach((entry,index)=>{
        if(typeof entry.correct!=='boolean'||['pending','not_scored'].includes(entry.reviewStatus))return;
        const answer=submitted?.[entry.questionId]??entry.answer??state.answers[entry.questionId];
        const trigger=!entry.correct&&entry.points>0?'partial':'quiz';
        const uid=result.attemptId?'quiz-'+result.attemptId+'-'+index:undefined;
        window.ChemNotebook.rate(bookRef(entry),entry.correct,answer,trigger,entry.correct?3:1,uid,result.attemptId);
      });
    }
    (result.results || []).forEach((entry) => { if (entry.answer != null) state.answers[entry.questionId] = entry.answer; });
    if (elements.form.dataset.reactView) {
      state.questionResults = Object.fromEntries((result.results || []).map((entry) => [entry.questionId, entry]));
      renderReactQuestions();
      return;
    }
    (result.results || []).forEach((entry) => {
      const fieldset = elements.form.querySelector(`[data-question-id="${entry.questionId}"]`);
      const feedback = fieldset?.querySelector('.quiz-player-feedback');
      const pending = entry.reviewStatus === 'pending';
      const ungraded = entry.reviewStatus === 'not_scored';
      if (!pending && !ungraded) {
        fieldset?.classList.toggle('is-correct', entry.correct === true);
        fieldset?.classList.toggle('is-wrong', entry.correct === false);
      }
      if (feedback) {
        feedback.hidden = false;
        feedback.className = `quiz-player-feedback ${pending || ungraded ? '' : entry.correct ? 'is-correct' : 'is-wrong'}`;
        feedback.textContent = pending
          ? 'Odpowiedź zapisana — oczekuje na ocenę.'
          : ungraded
            ? 'Odpowiedź zapisana — to pytanie nie wpływa na wynik.'
            : `${entry.correct ? 'Poprawnie' : 'Ocena częściowa lub niepoprawna'} · ${entry.points}/${entry.maximum} pkt${entry.feedback ? ` — ${entry.feedback}` : entry.explanation ? ` — ${entry.explanation}` : ''}`;
      }
      const question = state.quiz.questions.find((item) => item.questionId === entry.questionId);
      fieldset?.querySelector('.quiz-practice-feedback')?.remove();
      if (fieldset && question && entry.practice) fieldset.append(window.ChemQuizFlashcards.feedback(question, entry.practice, reactImageUrl, state.quiz.settings.showFeedback));
    });
  }

  async function refreshQuizResult(result, refresh) {
    refresh.disabled = true;
    refresh.textContent = 'Odświeżanie…';
    try {
      const updated = await requestStoredResult(result.attemptId);
      updated.attemptId = result.attemptId;
      renderQuestionResults(updated);
      showResult(updated);
      elements.save.textContent = updated.gradingStatus === 'pending_review'
        ? 'Odpowiedzi zapisane — oczekują na ocenę' : 'Wynik zapisany';
    } catch (error) { elements.validation.textContent = error.message; }
    finally { refresh.disabled = false; refresh.textContent = 'Odśwież wynik'; }
  }

  async function checkAnswers() {
    if (state.quiz.mode === 'deck') return;
    if (state.lockedAfterAttempt || state.controlsLocked) return;
    const answers = Object.fromEntries(state.quiz.questions.map((question) => [question.questionId, answerFor(question)]));
    const unanswered = progressQuestions.filter((question) => question.required && !isAnswered(question, answers[question.questionId]));
    if (unanswered.length) {
      jumpToQuestion(unanswered[0]);
      elements.validation.textContent = `Uzupełnij ${unanswered.length === 1 ? 'wymagane pytanie' : `${unanswered.length} wymagane pytania`}.`;

      return;
    }
    elements.validation.textContent = '';
    if (state.quiz.questions.some((question) => question.type === 'open')) {
      lockControls(true);
      elements.check.textContent = 'Ocenianie odpowiedzi…';
      try {
        const payload = await submitForServerGrading(answers);
        const result = payload.result;
        result.attemptId = payload.attemptId || '';
        renderQuestionResults(result,answers);
        state.attempts = Number(payload.attemptNumber) || state.attempts + 1;
        showResult(result);
        state.lockedAfterAttempt = true;
        lockControls(true);
        elements.retry.hidden = !state.quiz.settings.allowRetry;
        await saveResult(result, payload.progressSaved === true);
      } catch (error) {
        elements.validation.textContent = error.message;
        lockControls(false);
      } finally {
        elements.check.textContent = checkButtonLabel();
      }
      return;
    }
    let earned = 0;
    lockControls(true);
    elements.check.textContent = 'Sprawdzanie na Twoim urządzeniu…';
    const maximum = progressQuestions.reduce((sum, question) => sum + question.points, 0);
    for (let index = 0; index < state.quiz.questions.length; index++) {
      // Keep long text quizzes responsive without making grading requests.
      if (index && index % 8 === 0) await new Promise((resolve) => window.setTimeout(resolve, 0));
      const question = state.quiz.questions[index];
      if (['flashcard', 'image_occlusion'].includes(question.type)) continue;
      const evaluated = window.ChemQuizPractice.evaluate(question, answers[question.questionId]);
      const ok = evaluated.correct;
      if(!preview) window.ChemNotebook?.rate(bookRef(question),ok,answers[question.questionId],'quiz');
      if (ok) earned += question.points;
      const message = `${ok ? 'Poprawnie' : 'Niepoprawnie'} · ${ok ? question.points : 0}/${question.points} pkt`;
      if (elements.form.dataset.reactView) {
        state.questionResults[question.questionId] = { ...evaluated, message };
        continue;
      }
      const fieldset = elements.form.querySelector(`[data-question-id="${question.questionId}"]`);
      const feedback = fieldset?.querySelector('.quiz-player-feedback');
      fieldset?.classList.toggle('is-correct', ok);
      fieldset?.classList.toggle('is-wrong', !ok);
      if (feedback) {
        feedback.hidden = false;
        feedback.className = `quiz-player-feedback ${ok ? 'is-correct' : 'is-wrong'}`;
        feedback.textContent = message;
      }
      fieldset?.querySelector('.quiz-practice-feedback')?.remove();
      if (fieldset) fieldset.append(window.ChemQuizFlashcards.feedback(question, evaluated, reactImageUrl, state.quiz.settings.showFeedback));
    }
    elements.check.textContent = checkButtonLabel();
    const percent = maximum ? Math.round((earned / maximum) * 10_000) / 100 : null;
    const passed = percent == null ? null : percent >= state.quiz.settings.passingScore;
    const gradingStatus = maximum > 0 ? 'graded' : 'not_scored';
    state.attempts += 1;
    showResult({ earned: Math.round(earned * 100) / 100, maximum: Math.round(maximum * 100) / 100, percent, passed, gradingStatus, pendingQuestionCount: 0 });
    state.lockedAfterAttempt = true;
    lockControls(true);
    elements.retry.hidden = !state.quiz.settings.allowRetry;
    await saveResult({ percent, passed, gradingStatus });
  }

  function retry() {
    if (!state.quiz.settings.allowRetry) return;
    state.lockedAfterAttempt = false;
    state.answers = {};
    state.questionResults = {};
    state.controlsLocked = false;
    answered.clear(); updateAnswerProgress();
    if (elements.form.dataset.reactView) renderReactQuestions();
    else {
    elements.form.querySelectorAll('input, textarea').forEach((input) => {
      if (input.closest('.quiz-flashcard-ai')) return;
      input.disabled = false;
      if (['checkbox', 'radio'].includes(input.type)) input.checked = false;
      else input.value = '';
    });
    elements.form.querySelectorAll('.quiz-player-question').forEach((question) => question.classList.remove('is-correct', 'is-wrong'));
    elements.form.querySelectorAll('.quiz-player-feedback').forEach((feedback) => { feedback.hidden = true; });
    elements.form.querySelectorAll('.assessment-equation-trigger').forEach((button) => { button.disabled = false; });
    elements.form.querySelectorAll('.quiz-practice-feedback, [data-local-answer-key]').forEach((key) => key.remove());
    refreshInteractions(false);
    }
    elements.result.hidden = true;
    elements.retry.hidden = true;
    elements.check.disabled = false;
    elements.validation.textContent = '';
    window.scrollTo({ top: elements.form.offsetTop - 80, behavior: 'smooth' });
  }

  try {
    state.materialId = progressApi?.materialId('quiz', `${repositoryId}:${quizId}`, params.get('material') || '') || '';
    await beginProgress();
    const quizPayload = await requestQuiz();
    state.quiz = quizPayload.quiz;
    state.notebookRepo=quizPayload.repositoryId || repositoryId;
    state.askAi = window.ChemQuizFlashcards.aiClient({ repositoryId: quizPayload.repositoryId || repositoryId, quizId, preview });
    if (state.quiz.mode === 'deck' && !preview && window.ChemStudyClient && progressApi?.studyRequest) {
      state.studyClient = await window.ChemStudyClient.connect(repositoryId, quizId).load();
    }
    state.latestAttempt = quizPayload.latestAttempt || null;
    state.attempts = Math.max(state.attempts, Number(state.latestAttempt?.number) || 0);
    renderQuiz();
    const jump=state.questions?.find(q=>q.questionId===params.get('reviewItem'));
    if(jump && state.quiz.mode!=='deck') requestAnimationFrame(()=>jumpToQuestion(jump));
    elements.loading.hidden = true;
    elements.player.hidden = false;
    if (!preview && state.attempts > 0 && state.quiz.mode !== 'deck') {
      const attemptId = state.latestAttempt?.status === 'submitted'
        ? state.latestAttempt.attemptId : state.savedRecord?.status === 'completed' ? state.savedRecord?.details?.attemptId : '';
      if (attemptId && state.quiz.questions.some((question) => question.type === 'open')) {
        try {
          const result = await requestStoredResult(attemptId);
          result.attemptId = attemptId;
          renderQuestionResults(result);
          showResult(result);
          elements.save.textContent = result.gradingStatus === 'pending_review'
            ? 'Odpowiedzi zapisane — oczekują na ocenę'
            : 'Wynik zapisany';
          state.lockedAfterAttempt = true;
          lockControls(true);
          elements.retry.hidden = !state.quiz.settings.allowRetry;
        } catch (_) {
          if (!state.quiz.settings.allowRetry && state.latestAttempt?.status !== 'active') showSavedResult(state.savedRecord);
        }
      } else if (!state.quiz.settings.allowRetry && state.latestAttempt?.status !== 'active') showSavedResult(state.savedRecord);
    }
  } catch (error) {
    showError(error.message);
    return;
  }

  elements.check.addEventListener('click', () => void checkAnswers());
  elements.retry.addEventListener('click', retry);
  elements.form.addEventListener('submit', (event) => event.preventDefault());
  elements.theme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('chem.theme', next); } catch (_) {}
  });
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) { window.ChemQuizFlashcards.cancelAi(elements.form); return; }
    window.ChemQuizFlashcards.disposeAi(elements.form);
    state.imageObserver?.disconnect();
    state.urls.forEach((url) => URL.revokeObjectURL(url));
    state.urls.clear();
    state.deckImageCache?.clear();
  });
})();
