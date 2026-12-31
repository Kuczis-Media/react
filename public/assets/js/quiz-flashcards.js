(function (root) {
  'use strict';
  const MEDIA = /^(?:photos\/|assets\/shared\/)[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.(?:png|jpe?g|webp|gif|svg)$/i;
  const create = (tag, className, text) => {
    const node = root.document.createElement(tag);
    node.className = className || '';
    if (text != null) node.textContent = text;
    return node;
  };
  function button(text, action) {
    const node = create('button', 'quiz-player-button mini-button', text);
    node.type = 'button'; node.addEventListener('click', action);
    return node;
  }
  const pendingImages = new Map(), imageQueue = [];
  let imageObserver, imageCleanup, activeImages = 0;
  function drainImages() {
    while (activeImages < 3 && imageQueue.length) {
      const { figure, load } = imageQueue.shift();
      if (!figure.isConnected) continue;
      activeImages++;
      Promise.resolve().then(load).catch(() => {}).finally(() => { activeImages--; drainImages(); });
    }
  }
  function scheduleImage(figure, load) {
    const enqueue = () => { pendingImages.delete(figure); imageObserver?.unobserve(figure); imageQueue.push({ figure, load }); drainImages(); };
    if (!root.IntersectionObserver) { enqueue(); return; }
    if (!imageObserver) imageObserver = new root.IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) pendingImages.get(entry.target)?.();
    }, { rootMargin: '300px 0px' });
    pendingImages.set(figure, enqueue); imageObserver.observe(figure);
    if (!imageCleanup && root.MutationObserver) imageCleanup = new root.MutationObserver(() => {
      for (const node of pendingImages.keys()) if (!node.isConnected) { imageObserver.unobserve(node); pendingImages.delete(node); }
      if (!pendingImages.size) { imageObserver.disconnect(); imageCleanup.disconnect(); }
    });
    imageCleanup?.observe(root.document.body, { childList: true, subtree: true });
  }
  function imageCache(readBlob, readPreviewBlob) {
    const entries = new Map();
    let bytes = 0, generation = 0, trimScheduled = false;
    function trim() {
      const visible = new Set([...root.document.querySelectorAll('img[src]')].map((img) => img.src));
      for (const [ref, entry] of entries) {
        if (entries.size <= 32 && bytes <= 64 * 1024 * 1024) break;
        if (!entry.url || entry.users || visible.has(entry.url)) continue;
        root.URL.revokeObjectURL(entry.url); bytes -= entry.bytes; entries.delete(ref);
      }
    }
    function get(ref, repositoryId = '', variant = '') {
      const key = `${repositoryId}:${ref}:${variant}`;
      if (entries.has(key)) {
        const entry = entries.get(key); entries.delete(key); entries.set(key, entry);
        return entry.promise;
      }
      const owner = generation;
      const entry = { url: '', bytes: 0, users: 0, promise: null };
      entry.promise = Promise.resolve().then(() => (variant === 'thumbnail' ? readPreviewBlob : readBlob)(ref, repositoryId)).then((blob) => {
        if (owner !== generation) throw new Error('PREVIEW_CHANGED');
        entry.url = root.URL.createObjectURL(blob); entry.bytes = blob.size; bytes += blob.size;
        if (!trimScheduled) {
          trimScheduled = true;
          root.setTimeout(() => { trimScheduled = false; trim(); }, 0);
        }
        return entry.url;
      }).catch((error) => { if (entries.get(key) === entry) entries.delete(key); throw error; });
      entries.set(key, entry); return entry.promise;
    }
    get.retain = url => { for (const entry of entries.values()) if (entry.url === url) entry.users++; };
    get.release = url => {
      for (const entry of entries.values()) if (entry.url === url) entry.users = Math.max(0, entry.users - 1);
      if (!trimScheduled) { trimScheduled = true; root.setTimeout(() => { trimScheduled = false; trim(); }, 0); }
    };
    function clear() {
      generation++;
      entries.forEach((entry) => { if (entry.url) root.URL.revokeObjectURL(entry.url); });
      entries.clear(); bytes = 0;
    }
    if (readPreviewBlob) get.preview = (ref, repositoryId) => get(ref, repositoryId, 'thumbnail');
    return { get, clear };
  }
  function image(value, getUrl) {
    const figure = create('figure', 'quiz-flashcard-image');
    if (!MEDIA.test(value?.ref || '')) return figure;
    const img = create('img'); img.alt = value.alt || ''; img.decoding = 'async';
    const status = create('span', '', 'Wczytywanie obrazu…');
    status.setAttribute('role', 'status');
    const retry = button('Ponów wczytywanie', () => load()); retry.hidden = true;
    const failed = () => { if (!figure.isConnected) return; status.hidden = false; status.textContent = 'Nie udało się wczytać obrazu.'; retry.hidden = false; };
    figure.append(img, status, retry);
    function load() {
      retry.hidden = true; status.hidden = false; status.textContent = 'Wczytywanie obrazu…';
    if (root.ChemProgressiveImage) {
      return root.ChemProgressiveImage.load(img, getUrl, {
        reference: value.ref, repositoryId: value.repositoryId,
        onDisplay: () => { status.hidden = true; },
        onError: () => { img.hidden = true; failed(); },
        onFullError: () => { failed(); status.textContent = 'Wyświetlam miniaturę. Możesz ponowić wczytywanie pełnego obrazu.'; }
      });
    }
    // Start after mounting; stale previews never attach a completed request.
    return Promise.resolve().then(() => getUrl(value.ref, value.repositoryId)).then((url) => {
      if (!img.isConnected) return;
      img.hidden = false;
      img.onload = () => { status.hidden = true; };
      img.onerror = () => { img.hidden = true; failed(); };
      img.src = url;
    }).catch(failed);
    }
    Promise.resolve().then(() => { if (figure.isConnected) scheduleImage(figure, load); });
    return figure;
  }
  function text(value, getUrl) {
    const node = create('div', 'quiz-flashcard-text');
    const formulas = [];
    // Protect TeX from Markdown's superscript syntax, then use the same safe
    // equation renderer as the exam and Lesson Builder (including mhchem).
    const source = String(value || '')
      .replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$/g, (formula) => {
        formulas.push(formula); return `NEXTMEDFLASHMATH${formulas.length - 1}TOKEN`;
      })
      .replace(/(^|[^\\])\$([^\$\n]+?)\$/g, (_, prefix, formula) => {
        formulas.push(`\\(${formula}\\)`); return `${prefix}NEXTMEDFLASHMATH${formulas.length - 1}TOKEN`;
      });
    if (root.ChemLesson?.renderMarkdown) {
      const template = root.document.createElement('template');
      template.innerHTML = root.ChemLesson.renderMarkdown(source);
      // Fiszki use the text renderer, not interactive lesson directives.
      template.content.querySelectorAll('iframe,script,object,embed,input,button,style').forEach((item) => item.remove());
      template.content.querySelectorAll('img').forEach((item) => {
        const ref = item.getAttribute('src');
        item.replaceWith(MEDIA.test(ref || '') ? image({ ref, alt: item.alt }, getUrl) : create('span', '', item.alt));
      });
      node.append(template.content);
    } else node.textContent = source;
    const walker = root.document.createTreeWalker(node, 4);
    const leaves = []; while (walker.nextNode()) leaves.push(walker.currentNode);
    for (const leaf of leaves) {
      if (!/NEXTMEDFLASHMATH\d+TOKEN/.test(leaf.textContent)) continue;
      const fragment = root.document.createDocumentFragment();
      const parts = leaf.textContent.split(/(NEXTMEDFLASHMATH\d+TOKEN)/);
      for (const part of parts) {
        const index = /^NEXTMEDFLASHMATH(\d+)TOKEN$/.exec(part)?.[1];
        if (index == null || !formulas[index]) fragment.append(root.document.createTextNode(part));
        else {
          const formula = create('span');
          if (root.ChemAssessmentText) root.ChemAssessmentText.render(formula, formulas[index]);
          else formula.textContent = formulas[index];
          fragment.append(formula);
        }
      }
      leaf.replaceWith(fragment);
    }
    return node;
  }
  function face(value, getUrl) {
    const node = create('div', 'quiz-flashcard-face');
    node.append(text(value?.text, getUrl));
    const images = create('div', 'quiz-flashcard-images');
    (value?.images || []).forEach((entry) => images.append(image(entry, getUrl)));
    node.append(images);
    return node;
  }
  function aiClient({ repositoryId, quizId, presentationId, preview = false, draft }) {
    return async (questionId, message, history, signal) => {
      const ensureActive = () => { if (signal?.aborted) throw Object.assign(new Error('Pytanie anulowane.'), { name: 'AbortError' }); };
      ensureActive();
      const token = await root.ChemAuth.getAccessToken();
      ensureActive();
      const endpoint = presentationId ? '/.netlify/functions/presentation' : '/.netlify/functions/quiz';
      const body = presentationId
        ? { action: 'slide-help', repositoryId, presentationId, slideId: questionId, message, history, preview, ...(preview && draft ? { draft } : {}) }
        : { action: 'question-help', repositoryId, quizId, questionId, message, history, preview };
      const response = await root.fetch(endpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body) });
      const payload = await response.json().catch(() => ({}));
      ensureActive();
      if (!response.ok) {
        const messages = { FLASHCARD_AI_DISABLED: 'Autor wyłączył pomoc AI dla tej fiszki.', AI_NOT_CONFIGURED: 'Pomoc AI nie została jeszcze skonfigurowana.',
          QUESTION_AI_DISABLED: 'Autor wyłączył pomoc AI dla tego pytania.', QUESTION_NOT_FOUND: 'To pytanie nie jest już dostępne. Wczytaj materiał ponownie.',
          AI_CONTEXT_TOO_LONG: 'Materiał jest zbyt obszerny dla pomocy AI. Poproś autora o skrócenie kontekstu.', AI_RESPONSE_TOO_LONG: 'Odpowiedź AI była zbyt długa. Poproś o krótsze wyjaśnienie.',
          AI_RATE_LIMITED: 'Limit zapytań został osiągnięty. Spróbuj później.', AI_QUOTA_EXCEEDED: 'Limit zapytań został osiągnięty. Spróbuj później.',
          SEQUENCE_LOCKED: 'Najpierw ukończ wcześniejsze materiały.', QUIZ_NOT_PUBLISHED: 'Ta pula nie jest obecnie dostępna.',
          PRESENTATION_AI_DISABLED: 'Autor wyłączył pomoc AI dla tego slajdu.', PRESENTATION_NOT_PUBLISHED: 'Prezentacja nie jest teraz dostępna.',
          SLIDE_NOT_FOUND: 'Slajd został zmieniony. Odśwież prezentację.', AI_CONTEXT_EMPTY: 'Brakuje kontekstu autora dla tego slajdu.',
          AI_DISABLED_FOR_USER: 'Pomoc AI jest wyłączona dla Twojego konta.', REQUEST_TOO_LARGE: 'Podgląd jest za duży. Skróć prezentację lub otwórz zapisaną wersję.',
          ADMIN_REQUIRED: 'Ten podgląd jest dostępny tylko dla autora.' };
        throw new Error(messages[payload.error] || 'Nie udało się uzyskać odpowiedzi AI. Spróbuj ponownie.');
      }
      if (!payload.text?.trim()) throw new Error('AI nie zwróciło odpowiedzi. Spróbuj ponownie.');
      return payload;
    };
  }
  function aiHelp(question, getUrl, { askAi, sourceLabel } = {}) {
    const host = create('details', 'quiz-flashcard-ai');
    const presentation = question.type === 'slide';
    host.append(create('summary', '', presentation ? 'Zapytaj AI o slajd' : question.type === 'flashcard' ? 'Zapytaj AI o tę fiszkę' : 'Zapytaj AI o to pytanie'));
    const source = sourceLabel || (question.aiIncludeContent === false ? 'Treść karty nie jest dołączana. AI korzysta z dodatkowego kontekstu autora, jeśli go dodał, oraz z tej rozmowy.'
      : question.type === 'flashcard' ? 'AI otrzyma przód, tył, wyjaśnienie oraz ilustracje tej fiszki i dodatkowy kontekst autora, jeśli go dodał.'
        : question.type === 'image_occlusion' ? 'AI otrzyma polecenie i opis obrazu oraz dodatkowy kontekst autora. Zasłonięty obraz i odpowiedzi masek nie są udostępniane.'
          : 'AI otrzyma treść tego pytania, opcje i ilustracje oraz dodatkowy kontekst autora. Poprawne odpowiedzi i klucz oceniania nie są udostępniane.');
    host.append(create('p', 'quiz-editor-hint', askAi ? `${source} Rozmowa nie zmienia wyniku ani postępu.` : 'Podgląd pomocy AI. Zapisz materiał i otwórz podgląd ucznia, aby zadać pytanie.'));
    if (!askAi) return host;
    const conversation = create('div', 'quiz-flashcard-ai-conversation'), status = create('p', 'quiz-flashcard-ai-status'); status.setAttribute('role', 'status');
    const input = create('textarea'); input.rows = 2; input.maxLength = 2000; input.placeholder = 'Czego nie rozumiesz?'; input.setAttribute('aria-label', 'Twoje pytanie do AI');
    const actions = create('div', 'study-help-actions');
    const cancel = button('Przerwij', () => host.cancel());
    cancel.hidden = true;
    const reset = button('Wyczyść rozmowę', () => {
      if (busy) return;
      history.length = 0;
      root.MathJax?.typesetClear?.([conversation]);
      conversation.replaceChildren();
      status.textContent = 'Kolejne pytanie rozpocznie nową rozmowę.';
      reset.hidden = true;
      input.focus();
    });
    reset.hidden = true;
    const suggestions = create('div', 'study-help-suggestions');
    const prompts = [
      ['Wyjaśnij prościej', 'Wyjaśnij mi to prostszymi słowami.'],
      ['Podaj przykład', 'Pokaż podobny przykład i wyjaśnij go krok po kroku.'],
      ['Daj wskazówkę', 'Od czego zacząć? Daj jedną wskazówkę bez gotowej odpowiedzi.']
    ];
    for (const [label, prompt] of prompts) {
      const shortcut = button(label, () => {
        if (busy) return;
        input.value = (input.value.trim() ? input.value.trim() + '\n' : '') + prompt;
        input.value = input.value.slice(0, input.maxLength);
        input.focus();
      });
      suggestions.append(shortcut);
    }
    const history = []; let busy = false, activeRequest, disposed = false, cancelled = false;
    host.cancel = () => { if (activeRequest) { cancelled = true; activeRequest.abort(); } };
    host.dispose = () => { disposed = true; activeRequest?.abort(); };
    const send = button('Wyślij pytanie', async () => {
      if (busy || disposed) return;
      const message = input.value.trim();
      if (!message) { status.textContent = 'Wpisz pytanie.'; input.focus(); return; }
      cancelled = false; busy = true; send.disabled = true; cancel.hidden = false; reset.hidden = true;
      suggestions.hidden = true; input.readOnly = true; status.textContent = 'Przygotowuję odpowiedź…';
      const controller = new root.AbortController();
      activeRequest = controller;
      const timer = root.setTimeout(() => controller.abort(), 45_000);
      let abortListener;
      try {
        // Stop waiting even if an injected client/transport ignores AbortSignal.
        // The rejected request still has a handler, so its late result is inert.
        const result = await Promise.race([
          Promise.resolve().then(() => {
            if (controller.signal.aborted) throw Object.assign(new Error('Pytanie anulowane.'), { name: 'AbortError' });
            return askAi(question.questionId, message, history.slice(-6), controller.signal);
          }),
          new Promise((_, reject) => {
            abortListener = () => reject(Object.assign(new Error('Pytanie anulowane.'), { name: 'AbortError' }));
            controller.signal.addEventListener('abort', abortListener, { once: true });
          })
        ]);
        if (disposed || !host.isConnected) return;
        const entry = create('section', 'quiz-flashcard-ai-message');
        entry.append(create('strong', '', 'Twoje pytanie'), create('p', '', message), create('strong', '', 'Wyjaśnienie AI'), text(result.text, getUrl));
        conversation.append(entry);
        conversation.scrollTop = Math.max(0, entry.offsetTop - conversation.offsetTop);
        // Keep the DOM, memory and subsequent requests bounded during long chats.
        while (conversation.children.length > 4) { root.MathJax?.typesetClear?.([conversation.firstElementChild]); conversation.firstElementChild.remove(); }
        history.push({ role: 'user', content: message }, { role: 'assistant', content: result.text });
        if (history.length > 6) history.splice(0, history.length - 6);
        input.value = ''; status.textContent = result.warning || 'Odpowiedź AI może zawierać błędy. Porównaj ją z materiałem.';
      } catch (error) { if (!disposed && (host.isConnected || cancelled)) status.textContent = error.name === 'AbortError' ? cancelled ? 'Pytanie anulowano. Możesz wysłać je ponownie.' : 'Odpowiedź trwała zbyt długo. Spróbuj ponownie.' : error.message; }
      finally { controller.signal.removeEventListener('abort', abortListener); root.clearTimeout(timer); activeRequest = null; busy = false; send.disabled = false; input.readOnly = false;
        cancel.hidden = true; reset.hidden = history.length === 0; suggestions.hidden = false;
      }
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); send.click(); } });
    actions.append(send, cancel, reset);
    host.append(conversation, input, actions, suggestions, status);
    return host;
  }
  function withAi(node, question, getUrl, options = {}) {
    if (question.aiHelpEnabled !== true || node.querySelector(':scope > .quiz-flashcard-ai')) return node;
    const help = aiHelp(question, getUrl, options), previousDispose = node.dispose;
    node.append(help); node.dispose = () => { help.dispose?.(); previousDispose?.(); };
    return node;
  }
  function disposeAi(host) { host?.querySelectorAll('.quiz-flashcard-ai').forEach(help => help.dispose?.()); }
  function cancelAi(host) { host?.querySelectorAll('.quiz-flashcard-ai').forEach(help => help.cancel?.()); }
  function card(question, getUrl, options = {}) {
    const node = create('section', 'quiz-flashcard');
    node.dataset.flashcardId = question.questionId;
    const front = face(question.front, getUrl);
    const back = create('section', 'quiz-flashcard-back'); back.hidden = true;
    const reveal = button('Pokaż odpowiedź', () => {
      if (!back.childNodes.length) {
        back.replaceChildren(create('h3', '', 'Odpowiedź'), face(question.back, getUrl));
        if (question.explanation) back.append(create('h4', '', 'Wyjaśnienie'), text(question.explanation, getUrl));
      }
      back.hidden = !back.hidden;
      reveal.textContent = back.hidden ? 'Pokaż odpowiedź' : 'Ukryj odpowiedź';
      reveal.setAttribute('aria-expanded', String(!back.hidden));
      node.dispatchEvent(new root.CustomEvent('flashcard-reveal', { detail: !back.hidden }));
    });
    reveal.dataset.flashcardReveal = '1'; reveal.setAttribute('aria-expanded', 'false');
    node.append(create('h3', '', 'Przód'), front, reveal, back);
    return withAi(node, question, getUrl, options);
  }
  function feedback(question, result, getUrl, showExplanation = true) {
    const node = create('section', 'quiz-practice-feedback');
    node.setAttribute('aria-label', 'Sprawdzenie odpowiedzi');
    node.append(create('strong', result.correct ? 'quiz-diff-equal' : 'quiz-diff-wrong', result.correct ? 'Poprawna odpowiedź' : 'Sprawdź różnice'));
    const comparison = result.comparison;
    if (comparison) {
      node.append(create('p', '', `Podobieństwo: ${comparison.similarity}%${comparison.tolerated ? ' · zaakceptowano drobną literówkę' : ''}`));
      node.append(create('small', '', 'Porównanie uwzględnia ustawione tolerancje. Zielony: zgodne; czerwony: błędne; podkreślenie: brakujące.'));
      const difference = create('div', 'quiz-text-diff');
      difference.setAttribute('aria-label', 'Różnice znak po znaku');
      comparison.segments.forEach((part) => {
        const segment = create(part.type === 'missing' ? 'ins' : part.type === 'wrong' ? 'del' : 'span', `quiz-diff-${part.type}`, part.text);
        segment.title = part.type === 'missing' ? 'Brakujący fragment' : part.type === 'wrong' ? 'Błędny fragment' : 'Poprawny fragment';
        difference.append(segment);
      });
      node.append(difference);
    }
    const key = create('div', 'quiz-player-answer-key'); key.dataset.localAnswerKey = '1';
    key.append(create('strong', '', result.optionStates ? 'Twoje wybory i poprawne odpowiedzi' : 'Prawidłowa odpowiedź'));
    if (result.optionStates) {
      const labels = { correct: '✓ Poprawnie zaznaczona', wrong: '✕ Błędnie zaznaczona', missed: '＋ Poprawna, ale pominięta' };
      result.optionStates.forEach((state) => {
        if (state.status === 'neutral') return;
        const option = question.options.find((entry) => entry.optionId === state.optionId);
        if (!option) return;
        const item = create('div', `quiz-option-feedback is-${state.status}`);
        item.dataset.optionId = option.optionId; item.dataset.optionStatus = state.status;
        item.append(create('strong', '', labels[state.status]), text(option.text, getUrl));
        if (option.image?.ref) item.append(image(option.image, getUrl));
        key.append(item);
      });
    } else {
      (result.correctAnswers || []).forEach((answer) => key.append(text(answer, getUrl)));
      const variants = question.type === 'text' ? question.acceptedAnswers.filter((answer) => !result.correctAnswers?.includes(answer)) : [];
      if (variants.length) {
        key.append(create('small', '', 'Pozostałe akceptowane warianty:'));
        variants.forEach((answer) => key.append(text(answer, getUrl)));
      }
    }
    node.append(key);
    if (showExplanation && question.explanation) node.append(create('h4', '', 'Wyjaśnienie'), text(question.explanation, getUrl));
    return node;
  }
  function practiceCard(question, getUrl, options = {}) {
    const node = create('section', 'quiz-flashcard quiz-practice-card');
    node.dataset.practiceQuestion = question.questionId;
    node.append(text(question.prompt, getUrl));
    if (question.image?.ref) node.append(image(question.image, getUrl));
    const controls = [], output = create('div'); output.setAttribute('aria-live', 'polite');
    const custom = root.ChemScored?.quiz.includes(question.type);
    let widget;
    const read = () => custom ? widget.read() : question.type === 'text' ? controls[0].value : controls.filter((input) => input.checked).map((input) => input.value);
    let checked = Boolean(options.checked);
    const changed = () => options.onAnswer?.(read());
    if (custom) {
      widget=root.ChemScored.control(question.type,question.interaction,options.answer,changed);
      node.append(widget);
    } else if (question.type === 'text') {
      const input = create('textarea', 'quiz-player-text'); input.rows = 2; input.maxLength = 500;
      input.value = typeof options.answer === 'string' ? options.answer : '';
      input.setAttribute('aria-label', 'Twoja odpowiedź'); input.placeholder = 'Wpisz odpowiedź…';
      input.addEventListener('input', changed); controls.push(input); node.append(input);
      if (root.ChemAssessmentEditor) node.append(root.ChemAssessmentEditor.equationButton(input));
    } else {
      node.append(create('small', '', question.type === 'multiple' ? 'Zaznacz wszystkie poprawne odpowiedzi.' : 'Wybierz jedną odpowiedź.'));
      question.options.forEach((option) => {
        const label = create('label', 'quiz-player-option');
        const input = create('input'); input.type = question.type === 'multiple' ? 'checkbox' : 'radio';
        input.name = `practice-${question.questionId}`; input.value = option.optionId;
        input.checked = Array.isArray(options.answer) && options.answer.includes(option.optionId);
        input.addEventListener('change', changed); controls.push(input);
        label.append(input, text(option.text, getUrl));
        if (option.image?.ref) label.append(image(option.image, getUrl));
        node.append(label);
      });
    }
    function showResult() {
      controls.forEach((control) => { control.disabled = true; });
      node.querySelectorAll('.assessment-equation-trigger').forEach((button) => { button.disabled = true; });
      const result = root.ChemQuizPractice.evaluate(question, read());
      if (custom) widget.replaceWith(root.ChemScored.control(question.type,question.interaction,read(),null,true));
      output.replaceChildren(feedback(question, result, getUrl));
      if (question.points > 0) output.prepend(create('strong','',`${result.correct ? question.points : 0} / ${question.points} pkt`));
      return result;
    }
    const check = button('Sprawdź odpowiedź', () => {
      if (checked) return;
      const answer = read();
      if (custom ? !root.ChemScored.answered(question.type,question.interaction,answer) : !answer.length || (typeof answer === 'string' && !answer.trim())) {
        output.replaceChildren(create('p', '', 'Najpierw wpisz lub wybierz odpowiedź.')); return;
      }
      checked = true; check.disabled = true;
      const result = showResult();
      options.onCheck?.(answer, result);
    });
    check.dataset.practiceCheck = '1'; check.disabled = checked;
    node.append(check, output);
    if (checked) showResult();
    return withAi(node, question, getUrl, options);
  }
  const searchIndex = new WeakMap();
  const normalizeSearch = value => String(value || '').toLocaleLowerCase('pl').normalize('NFKD')
    .replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim();

  function cardMatches(c, query, scope = 'all') {
    if (!query) return true;
    if (!searchIndex.has(c)) {
      const masks = (c.occlusion?.masks || []).filter(m => c.activeMaskIds?.includes(m.maskId));
      const front = [c.front?.text, c.prompt, c.image?.alt, ...(c.front?.images || []).map(image => image.alt),
        ...masks.map(m => m.name)];
      const back = [c.back?.text, c.explanation, ...(c.acceptedAnswers || []), ...(c.back?.images || []).map(image => image.alt),
        ...(c.options || []).flatMap(o => [o.text, o.image?.alt]), ...masks.map(m => m.answer)];
      const field = items => normalizeSearch(items.filter(Boolean).join(' ').replace(/\*\*|__|\x60/g, ''));
      searchIndex.set(c, { front: field(front), back: field(back), tags: field(c.tags || []) });
    }
    const fields = searchIndex.get(c);
    return scope === 'all' ? Object.values(fields).some(value => value.includes(query)) : fields[scope]?.includes(query);
  }

  function cardFinder(cards, getUrl) {
    const finder = create('details', 'study-card-finder');
    const summary = create('summary', '', 'Szukaj w fiszkach');
    const input = create('input');
    input.type = 'search';
    input.placeholder = 'Pytanie, odpowiedź, tag…';
    input.setAttribute('aria-label', 'Szukaj w fiszkach tej puli');
    input.autocomplete = 'off';
    const status = create('small');
    status.setAttribute('aria-live', 'polite');
    const items = create('div', 'study-card-results');
    const paging = create('div', 'study-card-paging');
    const prev = button('← Poprzednie', () => { page--; render(); });
    const next = button('Następne →', () => { page++; render(); });
    const close = button('Wróć do nauki', () => { finder.open = false; summary.focus(); });
    let timer, page = 0, filtered = cards;
    const size = 8;
    function cleanup() {
      root.clearTimeout(timer);
      for (const body of items.querySelectorAll('.flashcards-detail-body')) body.dispose?.();
      root.MathJax?.typesetClear?.([items]);
      items.replaceChildren();
    }
    function render() {
      cleanup();
      const start = page * size;
      status.textContent = filtered.length
        ? (start + 1) + '–' + Math.min(start + size, filtered.length) + ' z ' + filtered.length + ' · Podgląd bez oceniania'
        : 'Brak pasujących fiszek';
      prev.disabled = page === 0;
      next.disabled = start + size >= filtered.length;
      paging.hidden = filtered.length <= size;
      for (const card of filtered.slice(start, start + size)) {
        const row = create('details');
        row.append(create('summary', '', caption(card)));
        row.addEventListener('toggle', () => {
          if (!items.contains(row)) return;
          if (row.open && row.children.length === 1) {
            for (const other of items.children) if (other !== row) other.open = false;
            row.append(cardDetail({ ...card, aiHelpEnabled: false }, getUrl));
          } else if (!row.open && row.children.length > 1) {
            row.lastElementChild.dispose?.();
            root.MathJax?.typesetClear?.([row]);
            row.lastElementChild.remove();
          }
        });
        items.append(row);
      }
    }
    function search() {
      const query = normalizeSearch(input.value);
      filtered = query ? cards.filter(card => cardMatches(card, query)) : cards;
      page = 0;
      render();
    }
    input.addEventListener('input', () => {
      root.clearTimeout(timer);
      timer = root.setTimeout(search, 120);
    });
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      search();
      if (items.firstElementChild) {
        items.firstElementChild.open = true;
        items.firstElementChild.querySelector('summary').focus();
      }
    });
    finder.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); close.click(); }
    });
    finder.addEventListener('toggle', event => {
      if (event.target !== finder) return;
      if (finder.open) {
        if (!items.childElementCount) search();
        if (!finder.contains(document.activeElement) || document.activeElement === summary) input.focus({ preventScroll: true });
      }
      else cleanup();
    });
    paging.append(prev, next);
    finder.append(summary, input, status, items, paging, close);
    finder.dispose = cleanup;
    return finder;
  }

  function caption(c) {
    const text = c.type === 'flashcard' ? c.front.text : c.prompt;
    const masks = (c.occlusion?.masks || []).filter((m) => c.activeMaskIds?.includes(m.maskId));
    return ((text || 'Fiszka z obrazem').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ')) + (masks.length ? ` · ${masks.map((m) => m.name || `Maska ${c.occlusion.masks.indexOf(m) + 1}`).join(', ')}` : '');
  }
  function cardDetail(c, getUrl, askAi) {
    if (c.type === 'image_occlusion') {
      const card = root.ChemQuizOcclusion.card(c, getUrl, { askAi }); card.classList.add('flashcards-detail-body'); return card;
    }
    const host = create('div', 'flashcards-detail-body');
    if (c.type === 'flashcard') host.append(create('h4', '', 'Przód'), face(c.front, getUrl), create('h4', '', 'Tył'), face(c.back, getUrl));
    else {
      host.append(text(c.prompt, getUrl));
      if (c.image?.ref) host.append(image(c.image, getUrl));
      if (root.ChemScored?.quiz.includes(c.type)) {
        const d=c.interaction, solution=c.type==='hotspot'?d.x+','+d.y:c.type==='slider'?String(d.target):
          c.type==='fill_blanks'?d.blanks.map(b=>b[0]):(d.items || d.pairs).map((_,i)=>String(i));
        host.append(root.ChemScored.control(c.type,d,solution,null,true),
          create('small','',root.ChemScored.evaluate(c.type,d,solution).correctAnswers.join(' / ')));
      }
      for (const o of c.options || []) {
        const item = create('div', o.correct ? 'flashcards-correct-option' : '');
        item.append(create('span', '', o.correct ? '✓ Poprawna: ' : ''), text(o.text, getUrl));
        if (o.image?.ref) item.append(image(o.image, getUrl)); host.append(item);
      }
      for (const answer of c.acceptedAnswers || []) host.append(text(answer, getUrl));
    }
    if (c.explanation) host.append(create('h4', '', 'Wyjaśnienie'), text(c.explanation, getUrl));
    return withAi(host, c, getUrl, { askAi });
  }

  function study({ questions, getUrl, onComplete, preview = false, review, mode, initialQuestionId, askAi }) {
    if (review && !preview && root.ChemStudyView) return root.ChemStudyView.study({ questions, getUrl, onComplete, review, mode, askAi });
    const sourceQuestions = questions;
    questions = root.ChemQuizOcclusionModel ? root.ChemQuizOcclusionModel.expand(sourceQuestions) : questions;
    const node = create('section', 'quiz-deck-study');
    const finder = cardFinder(questions, getUrl);
    node.dispose = () => {
      finder.open = false;
      finder.dispose();
      node.querySelector(':scope > .quiz-flashcard')?.dispose?.();
    };
    let index = preview ? Math.max(0, questions.findIndex((q) => q.questionId === initialQuestionId)) : 0, finished = false;
    const ratings = new Map(); // Session-only; at most 200 questions × 50 masks, no image duplication.
    const answers = new Map();
    function advance(rating) {
      if (finished) return;
      ratings.set(questions[index].studyKey || questions[index].questionId, rating);
      if (ratings.size === questions.length) { void finish(); return; }
      index = questions.findIndex((q, i) => i > index && !ratings.has(q.studyKey || q.questionId));
      if (index < 0) index = questions.findIndex((q) => !ratings.has(q.studyKey || q.questionId));
      render();
      node.querySelector('[data-flashcard-reveal], textarea, input:not([type=search])')?.focus({ preventScroll: true });
    }
    function render() {
      node.dispose();
      root.MathJax?.typesetClear?.([node]);
      const question = questions[index], flashcard = ['flashcard', 'image_occlusion'].includes(question.type);
      const heading = create('p', 'quiz-deck-position', `Karta ${index + 1} z ${questions.length} · przejrzano ${ratings.size}`);
      const actions = create('div', 'quiz-flashcard-ratings'); actions.hidden = true;
      const record = answers.get(question.questionId) || {};
      const current = question.type === 'image_occlusion' ? root.ChemQuizOcclusion.card(question, getUrl, { askAi }) : flashcard ? card(question, getUrl, { askAi }) : practiceCard(question, getUrl, {
        ...record, askAi, onAnswer: (answer) => answers.set(question.questionId, { answer, checked: false }),
        onCheck: (answer) => { answers.set(question.questionId, { answer, checked: true }); actions.hidden = false; }
      });
      if (flashcard) {
        const predictions = root.ChemStudyScheduler?.predictIntervals ? root.ChemStudyScheduler.predictIntervals(null) : null;
        ['Powtórz', 'Trudna', 'Dobra', 'Łatwa'].forEach((label, rating) => {
          const grade = rating + 1;
          const timeBadge = predictions?.[grade]?.timeLabel ? ` (${predictions[grade].timeLabel})` : '';
          const rate = button(`${grade}. ${label}${timeBadge}`, () => advance(grade));
          rate.dataset.flashcardRating = String(grade);
          actions.append(rate);
        });
      }
      current.addEventListener('flashcard-reveal', (event) => { actions.hidden = !event.detail; });
      if (!flashcard) {
        actions.hidden = !record.checked;
        actions.append(button('Dalej — zapamiętane', () => advance(true)));
      }
      const navigation = create('div', 'quiz-flashcard-navigation');
      [-1, 1].forEach((step) => {
        const control = button(step < 0 ? '← Poprzednia' : 'Następna →', () => { index += step; render(); });
        control.disabled = index + step < 0 || index + step >= questions.length;
        navigation.append(control);
      });
      const hint = create('div', 'quiz-flashcard-hint');
      hint.innerHTML = '<small>Skróty: <kbd>Spacja</kbd> odwróć • <kbd>1</kbd>-<kbd>4</kbd> oceń • <kbd>←</kbd> <kbd>→</kbd> przełącz</small>';
      if (preview && question.contactEnabled && root.ChemMessages) navigation.append(root.ChemMessages.button(null));
      node.replaceChildren(heading, finder, current, actions, navigation, hint, create('small', '', 'Samoocena dotyczy tylko tej sesji. Nie zmienia punktów i nie planuje powtórek.'));
    }
    async function finish() {
      if (finished) return;
      finished = true;
      node.dispose();
      node.replaceChildren(create('h2', '', 'Pula przejrzana'), create('p', '', `Ukończono ${ratings.size} kart.${preview ? ' To podgląd — postęp nie jest zapisywany.' : ''}`));
      try { if (!preview) await onComplete?.(); }
      catch (_) { node.append(create('p', '', 'Nie udało się zapisać postępu.')); }
      const restart = button('Ucz się ponownie', () => { ratings.clear(); answers.clear(); questions = root.ChemQuizOcclusionModel ? root.ChemQuizOcclusionModel.expand(sourceQuestions) : sourceQuestions; index = 0; finished = false; render(); });
      node.append(restart);
    }
    function onKeydown(event) {
      if (!node.isConnected || finished) return;
      if (event.repeat || event.target?.closest('input, textarea, select, .study-card-finder, .quiz-flashcard-ai, [contenteditable="true"]')) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const revealBtn = node.querySelector('[data-flashcard-reveal]');
      const isRevealed = revealBtn?.getAttribute('aria-expanded') === 'true';
      if ((event.code === 'Space' || event.key === ' ') && revealBtn && !isRevealed) {
        event.preventDefault();
        revealBtn.click();
        return;
      }
      if (isRevealed && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        node.querySelector(`[data-flashcard-rating="${event.key}"]`)?.click();
        return;
      }
      if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        index -= 1;
        render();
        return;
      }
      if (event.key === 'ArrowRight' && index < questions.length - 1) {
        event.preventDefault();
        index += 1;
        render();
        return;
      }
    }
    node.addEventListener('keydown', onKeydown);
    if (questions.length) render();
    else node.append(create('p', '', 'Ta pula nie zawiera jeszcze fiszek.'));
    return node;
  }

  function generateAbcd(questions, options = {}) {
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 20));
    const random = typeof options.random === 'function' ? options.random : Math.random;
    const extractText = (face) => {
      if (!face) return '';
      if (typeof face === 'string') return face.trim();
      return String(face.text || face.label || face.prompt || '').trim();
    };

    const flashcards = (questions || []).filter((q) => q && q.type === 'flashcard' && extractText(q.front) && extractText(q.back));
    if (!flashcards.length) return [];

    const selectedCards = flashcards.slice(0, limit);
    const allBacks = Array.from(new Set(flashcards.map((q) => extractText(q.back)).filter(Boolean)));

    if (allBacks.length < 4) return [];
    const shuffled = (items) => { const result = [...items]; for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; } return result; };
    return selectedCards.map((cardItem, cardIdx) => {
      const qText = extractText(cardItem.front);
      const correctAns = extractText(cardItem.back);

      const otherBacks = allBacks.filter((b) => b !== correctAns);
      const shuffledOthers = shuffled(otherBacks);
      const distractors = shuffledOthers.slice(0, 3);
      const rawOptions = [
        { text: correctAns, correct: true },
        ...distractors.map((d) => ({ text: d, correct: false }))
      ];
      const shuffledOptions = shuffled(rawOptions);

      return {
        questionId: `gen-abcd-${cardIdx + 1}`,
        type: 'single',
        interaction: 'single',
        prompt: qText,
        points: 1,
        options: shuffledOptions.map((opt, optIdx) => ({
          optionId: `gen-${cardIdx + 1}-opt-${String.fromCharCode(97 + optIdx)}`,
          text: opt.text,
          correct: opt.correct
        })),
        explanation: cardItem.explanation || `Poprawna odpowiedź: ${correctAns}`
      };
    });
  }

  const api = Object.freeze({ caption, normalizeSearch, cardMatches, cardFinder, cardDetail, text, face, card, study, image, imageCache, feedback, practiceCard, generateAbcd, aiClient, aiHelp, withAi, disposeAi, cancelAi });
  root.ChemQuizFlashcards = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
