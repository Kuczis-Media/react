(function materialSource(root) {
  'use strict';

  const scored = root.ChemScored || (typeof module === 'object' && module.exports ? require('../../../assets/js/scored-questions.js') : null);
  const names = { lesson: 'Lekcja', presentation: 'Prezentacja', quiz: 'Quiz', exam: 'Egzamin' };
  function unwrap(text) {
    const raw = text.trim();
    const fenced = raw.match(/^```(?:json|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
    return fenced ? fenced[1] : raw;
  }

  function requireValid(condition, message) {
    if (!condition) throw new Error(message);
  }

  function checkQuestion(q, mode, index) {
    const check = (ok, message) => requireValid(ok, 'Pytanie ' + (index + 1) + ': ' + message);
    const type = mode === 'presentation' ? q.quizType : q.type;
    const exam = mode === 'exam';
    if (type !== 'flashcard' && type !== 'image_occlusion' && type !== 'fill_blanks') {
      check((mode === 'presentation' ? q.question : q.prompt)?.trim(), 'uzupełnij treść.');
    }
    if (scored?.[mode]?.includes(type)) {
      check(!scored.validate(type,q.interaction), 'sprawdź ustawienia interakcji.');
      return;
    }
    if (['single','multiple','true_false','single_choice','multiple_choice'].includes(type)) {
      const options = q.options;
      const max = type === 'true_false' ? 2 : exam ? 30 : mode === 'quiz' ? 12 : 6;
      check(Array.isArray(options) && options.length >= 2 && options.length <= max, 'sprawdź liczbę opcji.');
      check(options.every(o => o.text?.trim() || (exam && o.images?.length)), 'uzupełnij opcje.');
      const multiple = type.startsWith('multiple');
      if (exam) {
        const ids = new Set(options.map(o => o.answerId));
        check(ids.size === options.length && Array.isArray(q.correctAnswerIds)
          && q.correctAnswerIds.every(id => id && ids.has(id))
          && new Set(q.correctAnswerIds).size === q.correctAnswerIds.length, 'sprawdź answerId i correctAnswerIds.');
      } else {
        check(options.every(o => o.correct === undefined || typeof o.correct === 'boolean'), 'correct musi być true lub false.');
      }
      const count = exam ? q.correctAnswerIds.length : options.filter(o => o.correct).length;
      check(multiple ? count > 0 : count === 1, 'sprawdź liczbę poprawnych odpowiedzi.');
    }
    if (['short_text','text'].includes(type)) check(Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length && q.acceptedAnswers.every(a => typeof a === 'string' && a.trim()), 'brak acceptedAnswers.');
    if (type === 'true_false' && mode === 'quiz') {
      check(q.options[0].text.trim().toLowerCase() === 'prawda' && q.options[1].text.trim().toLowerCase() === 'fałsz',
        'opcje muszą mieć kolejność Prawda, Fałsz.');
    }
    if (type === 'number') check(Number.isFinite(q.correctNumber), 'podaj correctNumber.');
    if (type === 'matching') check(Array.isArray(q.pairs) && q.pairs.length >= 2, 'podaj pary.');
    if (type === 'ordering') check(Array.isArray(q.items) && q.items.length >= 2 && Array.isArray(q.correctOrder)
      && q.correctOrder.length === q.items.length && new Set(q.correctOrder).size === q.items.length
      && q.correctOrder.every(id => id && q.items.some(item => item.itemId === id)), 'sprawdź kolejność i ID.');
    if (type === 'fill_blanks') check(q.template && Array.isArray(q.blanks) && q.blanks.length
      && q.blanks.every(b => Array.isArray(b.acceptedAnswers) && b.acceptedAnswers.length && b.acceptedAnswers.every(a => typeof a === 'string' && a.trim())), 'uzupełnij luki.');
  }


  const stable = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const filled = v => typeof v === 'string' && v.trim();
  const unique = (items, key, label) => {
    const ids = items.map(item => key ? item[key] : item);
    requireValid(ids.every(id => typeof id === 'string' && stable.test(id)) && new Set(ids).size === ids.length,
      label + ' — wymagane unikalne, poprawne identyfikatory.');
  };

  // JSON.parse alone silently keeps the last occurrence of a duplicate key.
  function readJson(raw) {
    let value;
    try { value = JSON.parse(raw); }
    catch (error) {
      const match = /position (\d+)/i.exec(error.message);
      const offset = match ? Number(match[1]) : raw.length;
      const lines = raw.slice(0, offset).split('\n');
      const line = Number(/line (\d+)/i.exec(error.message)?.[1]) || lines.length;
      throw new Error(`Niepoprawny JSON. Wiersz ${line}, kolumna ${lines.at(-1).length + 1}. Sprawdź cudzysłowy, przecinki i nawiasy.`);
    }
    const stack = [];
    for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}\[\]]/g)) {
      const token = match[0];
      if (token === '{' || token === '[') {
        requireValid(stack.length < 24, 'Zbyt wiele poziomów zagnieżdżenia.');
        stack.push(new Set());
      } else if (token === '}' || token === ']') stack.pop();
      else if (match[1]) {
        const key = JSON.parse(token.slice(0, -match[1].length));
        if (stack.at(-1).has(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) {
          throw new Error(`Wiersz ${raw.slice(0, match.index).split('\n').length} — powtórzone lub niedozwolone pole „${key}”.`);
        }
        stack.at(-1).add(key);
      }
    }
    return value;
  }

  // Native factories intentionally repair partial forms. Imports may omit defaults,
  // but must never silently lose fields, truncate arrays or coerce invalid values.
  function compare(input, native, path = '') {
    const error = () => { throw new Error((path || 'Dokument') + ' — nieobsługiwane pole, niepoprawny typ, wartość lub przekroczony limit.'); };
    if (input === native) return;
    if (Array.isArray(input)) {
      if (!Array.isArray(native) || input.length !== native.length) error();
      input.forEach((v, i) => compare(v, native[i], path + '[' + i + ']'));
    } else if (object(input)) {
      if (!object(native)) error();
      for (const key of Object.keys(input)) {
        const child = path ? path + '.' + key : key;
        if (!Object.hasOwn(native, key)) throw new Error(child + ' — nieznane pole dla tego typu.');
        compare(input[key], native[key], child);
      }
    } else if (typeof input === 'string' && typeof native === 'string') {
      if (input.trim().replace(/\r\n?/g, '\n') === native || input.trim().replace(/\s+/g,' ') === native) return;
      if (/^#[0-9a-f]{6}$/i.test(input) && input.toLowerCase() === native.toLowerCase()) return;
      if (/^availability\.(from|until)$/.test(path) && Date.parse(input) === Date.parse(native)) return;
      if (/\.(url|href)$/.test(path) && /^https:\/\//i.test(input) && new URL(input).href === native) return;
      error();
    } else error();
  }

  function checkSlides(input, api) {
    requireValid(Array.isArray(input.slides) && input.slides.length && input.slides.length <= 300, 'Dodaj od 1 do 300 slajdów.');
    input.slides.forEach((slide, i) => {
      const label = 'Slajd ' + (i + 1);
      requireValid(object(slide) && filled(slide.slideId) && (!slide.layout || api.LAYOUTS.includes(slide.layout))
        && Array.isArray(slide.elements) && slide.elements.length <= 100, label + ' — sprawdź slideId, układ i tablicę elements.');
      slide.elements.forEach((el, j) => {
        const at = label + ', element ' + (j + 1);
        requireValid(api.ELEMENT_TYPES.includes(el?.type) && filled(el.elementId), at + ' — nieznany typ lub brak elementId.');
        if (el.type === 'contact') {
          requireValid(['contactDaily','contactWeekly','contactMonthly'].every(key => el[key] === undefined ||
            Number.isInteger(el[key]) && el[key] >= 0 && el[key] <= 9999), at + ' — limity pytań muszą być liczbami całkowitymi od 0 do 9999.');
        }
        if (el.type === 'quiz') {
          requireValid(['single_choice','multiple_choice','short_text','open_answer',...(scored?.presentation || [])].includes(el.quizType), at + ' — nieznany quizType.');
          checkQuestion(el, 'presentation', j);
          if (el.options) unique(el.options, 'id', at);
        }
        if (el.type === 'table') requireValid(Array.isArray(el.headers) && el.headers.length && Array.isArray(el.rows)
          && el.rows.length && el.rows.every(row => Array.isArray(row) && row.length === el.headers.length), at + ' — dopasuj wiersze do nagłówków tabeli.');
        const field = { heading:'content', text:'content', code:'code', formula:'expression', icon:'symbol', button:'href', embed:'url' }[el.type];
        if (field) requireValid(filled(el[field]), at + ' — uzupełnij ' + field + '.');
        if (el.type === 'image' && el.repositoryId) requireValid(/^[a-z0-9][a-z0-9-]{0,39}$/.test(el.repositoryId), at + ' — niepoprawne ID biblioteki.');
        if (el.type === 'formula' && root.ChemAssessmentText) requireValid(root.ChemAssessmentText.safeFormula(el.expression), at + ' — niedozwolona komenda wzoru.');
        if (el.type === 'image' && !el.ref) requireValid(filled(el.alt), at + ' — opisz brakujący obraz w alt.');
        if (el.type === 'button') requireValid(!/[\\\s<>]/.test(el.href), at + ' — sprawdź adres przycisku.');
      });
    });
  }

  function checkQuestions(input, mode, api) {
    const exam = mode === 'exam';
    const refs = exam ? input.questionRefs || [] : [];
    requireValid(Array.isArray(refs) && refs.length <= 500, 'questionRefs musi być tablicą do 500 ID.');
    requireValid(Array.isArray(input.questions) && (input.questions.length || refs.length)
      && input.questions.length <= (exam ? 500 : 200), 'Sprawdź liczbę pytań w tablicy questions.');
    unique([...input.questions.map(q => q?.questionId), ...refs], '', 'questions i questionRefs');
    input.questions.forEach((q, i) => {
      const at = 'Pytanie ' + (i + 1);
      requireValid(api.QUESTION_TYPES.includes(q?.type), at + ' — nieznany typ pytania.');
      checkQuestion(q, mode, i);
      if (q.options) unique(q.options, exam ? 'answerId' : 'optionId', at);
      if (q.type === 'flashcard') for (const side of ['front','back']) {
        requireValid(filled(q[side]?.text) || q[side]?.images?.length, at + ' — uzupełnij ' + side + '.');
      }
      if (q.type === 'image_occlusion') requireValid(object(q.image) && (filled(q.image.ref) || filled(q.image.alt)), at + ' — dodaj opis obrazu pod maskami.');
      if (q.type === 'open' && q.gradingMode === 'ai') requireValid(filled(q.answerKey), at + ' — dodaj klucz oceny AI.');
      if (!exam) return;
      if (q.pairs) unique(q.pairs, 'pairId', at);
      if (q.items) unique(q.items, 'itemId', at);
      if (q.blanks) unique(q.blanks, 'blankId', at);
      requireValid(!(q.pairs?.length > 30 || q.items?.length > 40 || q.blanks?.length > 50 || q.acceptedAnswers?.length > 100
        || q.blanks?.some(b => b.acceptedAnswers.length > 50)), at + ' — przekroczono limit odpowiedzi, par, elementów lub luk.');
      for (const target of [...(q.options || []), ...(q.pairs || []), ...(q.items || [])]) {
        for (const key of ['images','leftImages','rightImages']) requireValid(!(target[key]?.length > 4), at + ' — maksymalnie 4 obrazy przy odpowiedzi.');
      }
    });
    if (exam) {
      // Match the server's path policy before it filters malformed image entries.
      const media = /^(?:photos\/|bank-photos\/|assets\/shared\/)(?!.*\.\.)(?:[A-Za-z0-9][A-Za-z0-9_.-]*\/)*[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;
      function checkImages(node) {
        if (!node || typeof node !== 'object') return;
        if (node.ref) requireValid(media.test(node.ref), 'Nieprawidłowa ścieżka obrazu egzaminu.');
        Object.values(node).forEach(checkImages);
      }
      checkImages(input);
      const quotas = input.randomization?.categoryQuotas || [];
      requireValid(Array.isArray(quotas) && quotas.length <= 50 && new Set(quotas.map(q=>q.category)).size === quotas.length
        && quotas.every(q => filled(q.category) && Number.isInteger(q.count))
        && quotas.reduce((sum,q) => sum + q.count, 0) <= (input.randomization?.totalQuestions ?? 500), 'Sprawdź liczebność i unikalność kategorii w categoryQuotas.');
      for (const field of ['tags','categories']) {
        for (const part of [input.metadata, ...input.questions]) {
          if (part[field]) requireValid(part[field].length <= 30 && part[field].every(s => s.length <= 80), field + ' — do 30 pozycji po 80 znaków.');
        }
      }
      for (const key of ['description','beforeStartMessage','afterFinishMessage']) requireValid(!(input.metadata[key]?.length > 5000), 'metadata.' + key + ' — do 5000 znaków.');
    }
  }

  function placeholders(value) {
    if (!value || typeof value !== 'object') return 0;
    if (value.ref === '' && !value.url && value.alt) return 1;
    return Object.values(value).reduce((n, item) => n + placeholders(item), 0);
  }

  function parse(mode, api, source, current) {
    const raw = unwrap(source);
    requireValid(raw && !raw.includes('\0'), 'Wklej treść lub wczytaj plik tekstowy UTF-8.');
    const limit = mode === 'lesson' ? 524288 : 2097152;
    requireValid(new Blob([raw]).size <= limit, 'Plik jest za duży. Limit wynosi ' + limit / 1024 + ' KiB.');
    if (mode === 'lesson') return root.ChemLessonSource.read(raw, api, current);
    const input = readJson(raw);
    const slides = mode === 'presentation', exam = mode === 'exam', key = mode + 'Id';
    requireValid(object(input) && input.version === (slides ? 2 : 1) && object(input.metadata)
      && filled(input.metadata[exam ? 'name' : 'title']), names[mode] + ' — podaj version ' + (slides ? 2 : 1) + ' i metadata.' + (exam ? 'name' : 'title') + '.');
    input[key] = current[key];
    try {
      if (slides) checkSlides(input, api);
      else checkQuestions(input, mode, api);
      if (input.mode === 'quiz' && mode === 'quiz') delete input.mode;
      const result = exam ? api.validateExam(input) : api.validate(input);
      if (result.errors.length) throw new Error(result.errors[0].message);
      if (slides && result.presentation.metadata.status === 'draft') {
        const { metadata, ...rest } = result.presentation;
        const issues = api.publicationAiErrors({ ...rest, metadata: { ...metadata, status:'published' } });
        if (issues.length) throw new Error(issues[0].message);
      }
      const model = result[mode];
      compare(input, model);
      if (exam) {
        model.status = 'draft';
        if (!input.availability) model.availability = { ...current.availability, userIds:current.availability.userIds.slice() };
        else {
          model.availability.audienceMode = current.availability.audienceMode;
          model.availability.userIds = current.availability.userIds.slice();
        }
        if (!input.questionRefs) model.questionRefs = current.questionRefs.slice();
        unique([...model.questions.map(q=>q.questionId), ...model.questionRefs], '', 'Pytania');
      } else {
        model.metadata.status = 'draft';
        if (model.mode === 'deck') {
          model.metadata.courseId = current.metadata.courseId || '';
          model.metadata.active = current.metadata.active ?? false;
        }
      }
      requireValid(new Blob([JSON.stringify(model, null, 2) + '\n']).size <= limit, 'Po uzupełnieniu ustawień domyślnych plik przekracza 2 MiB.');
      return model;
    } catch (error) {
      if (error instanceof TypeError) throw new Error('Niepoprawna struktura obiektu lub tablicy. Sprawdź pola pytań, slajdów i ustawień.');
      throw error;
    }
  }

  root.ChemMaterialSource = Object.freeze({ names, parse, placeholders,
    instructions: (mode, api) => root.ChemSourceGuides.instructions(mode, api) });
})(typeof window !== 'undefined' ? window : globalThis);
