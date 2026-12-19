(function materialSource(root) {
  'use strict';

  const names = { lesson: 'Lekcja', presentation: 'Prezentacja', quiz: 'Quiz', exam: 'Egzamin' };
  const json = value => JSON.stringify(value, null, 2);
  const list = values => values.join(', ');
  const example = value => '\n\nPRZYKŁAD KOMPLETNEGO PLIKU\n' + value;

  function lessonGuide(api) {
    const seeds = {
      heading: { text: 'Nagłówek' }, text: { text: 'Akapit z **wyróżnieniem**.' },
      list: { items: ['Pierwszy', 'Drugi'] },
      table: { headers: ['A', 'B'], rows: [['1', '2']] },
      image: { ref: 'photos/obraz.webp', alt: 'Opis obrazu' },
      quote: { text: 'Cytat' }, callout: { text: 'Wniosek' }, code: { code: 'x = 2', language: 'python' },
      style: { color: '#124455', background: '#eeeeee', bold: true, blocks: [{ type: 'text', text: 'Treść' }] },
      accordion: { open: true, blocks: [{ type: 'text', text: 'Rozwinięcie' }] },
      formula: { left: '2H2 + O2', right: '2H2O' },
      flashcards: { cards: [{ front: 'Pytanie', back: 'Odpowiedź' }] },
      pdf: { pdfId: 'ID_DOKUMENTU' },
      'student-answer': { questionId: 'zadanie-1', question: 'Wyjaśnij wynik.' },
      'answer-review': { questionId: 'zadanie-1', answerKeyBlocks: [{ type: 'text', text: 'Klucz' }] }
    };
    const blocks = api.BLOCK_TYPES.map(type => type + '\n' + api.serializeBlock(api.createBlock(type, seeds[type])));
    const tasks = api.TASK_TYPES.map(type => api.serializeTask({
      type, options: ['2', '3', '4', '5'], answers: [type === 'abcd' ? 'C' : '4'],
      text: '2 + 2 = {{wynik}}', hint: 'Dodaj liczby.'
    }));
    return `Utwórz jeden plik Markdown .md (UTF-8, maks. 100 slajdów i 524288 znaków). Zacznij od # Tytuł. Oddziel slajdy linią --- z pustymi wierszami po obu stronach. Oddziel bloki pustym wierszem. Stosuj ## i ###, listy z - lub 1., cytaty, pogrubienie i kursywę. Nie otaczaj całego dokumentu blokiem kodu.
Opcjonalnie przed tytułem umieść <!-- chemdisk-lesson:{"navigation":"free"} --> (free lub sequential).
Na początku slajdu można dodać:
:::slide
transition: fade
layout: canvas
background: custom
background_color: #ffffff
decoration: none
text_tone: auto
:::

Przy układzie flow pomiń layout. Dla canvas opakuj każdy blok osobno w :::layout id=b1 x=5 y=10 width=90 height=20, potem nowa linia, blok i osobna linia :::. Użyj różnych ID i rozłącznych prostokątów w procentach.
Opcjonalne śledzenie postępu na początku slajdu:
<!-- chemdisk-step:{"id":"s1","includeInLesson":true,"requiredToAdvance":true,"condition":{"type":"next_click","materialId":"","minimumScore":0}} -->
Warunki: next_click, previous_completed, material_completed, quiz_completed, correct_answer, exam_completed, exam_passed, minimum_score. Używaj znanych materialId i progów 0–100.
Dostępne style i funkcje:
${json(api.capabilities)}
Ikony linków: ${list(api.LINK_ICONS)}. Strzałki reakcji: ${list(api.FORMULA_ARROWS.filter(Boolean))}. Wzór matematyczny ma mode: math i pole expression zamiast stron reakcji.
KATALOG BLOKÓW — pierwszy wiersz każdej pozycji jest nazwą typu, pomiń go w pliku. Zastąp przykłady i puste pola rzeczywistymi danymi. Nie zagnieżdżaj style i accordion.
${blocks.join('\n\n')}

Dla obrazów bez pliku wstaw zwykły akapit [Dodaj obraz: opis]. Istniejące obrazy obsługują też ![ALT](adres HTTPS) oraz opcjonalne owner w :::image. Nie wymyślaj adresów ani ID. Osadzenia wymagają danych użytkownika. PDF protection 1–3 używa ID dokumentu, 4–5 adresu HTTPS. Tablica whiteboard lub bitpaper (opcjonalna ścieżka .json dla bitpaper). AI może wskazać prompt .json lub .txt z numerem punktu. Egzamin requirement: optional, completed, passed, minimum_score. Po student-answer umieść answer-review dopiero na późniejszym slajdzie z tym samym question_id, order student-first lub key-first. Pola zakończone _json koduj jako JSON w jednej linii.
ZADANIA — maksymalnie jedno na końcu slajdu. Bezpośrednio przed nim możesz umieścić :::question, treść w kolejnych liniach i zamknięcie :::. Oddziel opcje i odpowiedzi przez |. ABCD wymaga 4 opcji i liter w kluczu, choice i gaps dokładnych treści opcji. W lukach po jednej odpowiedzi na {{luka}} w kolejności. gaps-text ma check_mode all lub each. Opcjonalne placeholder, hint, success, dla text i gaps-text także case_sensitive: true.
${tasks.join('\n\n')}` + example('# Dodawanie\n\nDwie pary to cztery elementy.\n\n---\n\n## Sprawdź się\n\n:::question\nIle to 2 + 2?\n:::\n\n' + tasks[api.TASK_TYPES.indexOf('abcd')]);
  }

  function presentationGuide(api) {
    const elements = api.ELEMENT_TYPES.map(type => api.createElement(type, { elementId: 'e-' + type }));
    return `Prezentacja version 2. Od 1 do 300 slajdów, do 100 elementów na slajdzie. Każdy slideId i elementId unikalny w pliku. Wpisz treść w elements. Sam layout bez elements tworzy domyślne obiekty. Układy: ${list(api.LAYOUTS)}.
Format 16:9 lub 4:3. Motywy light, dark, chemistry, minimal. Fonty: ${list(api.FONTS)}. Kolory #RRGGBB. Tło solid, gradient (kąt 0–360), image lub theme. notes to notatki prowadzącego. Postęp highest, visited lub all_required z required na slajdach. AI aiScope: slide, presentation, author, na slajdzie również inherit i off. Dla author wpisz aiContext. Limit kontekstu: ${api.AI_CONTEXT_LIMIT}.
Pozycje od lewego górnego rogu i wymiary w procentach, min. rozmiar 2. Utrzymaj x+width i y+height do 100. Zaplanuj marginesy i czytelne odstępy. Obrót -180…180, warstwa z 0–999, groupId łączy elementy, locked blokuje. animationType none, fade-in, slide-up, zoom-in i kolejność 0–99.
Tekst align left/center/right/justify i verticalAlign top/center/bottom. Kształty rectangle, rounded, circle, line, arrow. Wzory chemistry lub math. Tabela do 8 kolumn i 20 wierszy. Obraz fit contain lub cover, focalX/Y w %, opacity 0–1. Bez zdjęcia użyj text z opisem albo image z pustym ref i opisowym alt do uzupełnienia. Przycisk wymaga href. Embed tylko dozwolony HTTPS YouTube /embed/, Dokumenty Google lub Drive /preview.
Quiz na slajdzie: single_choice (jedna poprawna), multiple_choice (minimum jedna), 2–6 options z correct, short_text z acceptedAnswers, open_answer bez automatycznego klucza. blockNextUntilCorrect steruje przejściem dalej.
Katalog wszystkich elementów i ich pól (ustaw własne pozycje i uzupełnij wymagane linki):
${json(elements)}` + example(json(api.createPresentation({ slides: [{ slideId: 's1', title: 'Woda', elements: [
      { type: 'heading', elementId: 'e1', content: 'Woda', x: 6, y: 8, width: 88, height: 18 },
      { type: 'formula', elementId: 'e2', expression: 'H2O', x: 10, y: 35, width: 80, height: 30 }
    ] }] })));
  }

  function quizGuide(api) {
    const questions = api.QUESTION_TYPES.map(type => api.createQuestion({
      type, questionId: 'q-' + type, prompt: type === 'true_false' ? '2 + 2 = 4' : 'Ile to 2 + 2?',
      options: [{ optionId: type + '-a', text: '4', correct: true }, { optionId: type + '-b', text: '5', correct: false }],
      tags: ['liczby'], acceptedAnswers: ['4'], textCompare: {}, answerKey: '4',
      front: { text: '2 + 2' }, back: { text: '4' }
    }));
    return `Quiz version 1. Od 1 do 200 pytań. Tryb quiz (domyślny) lub mode deck. W deck dozwolone flashcard, image_occlusion, single, multiple i text. Wybierz kurs przed publikacją. Ustawienia dodatkowe puli:
${json({ metadata: { active: true, courseId: '' }, settings: api.createQuiz({ mode: 'deck' }).settings })}
Zachowaj kolejność odstępów powtórek od again do easy. passingScore 0–100. Pytania: points 0–10000, required, tags, explanation, aiHelpEnabled, aiIncludeContent, aiContext do 16000 znaków. Obraz image także przy opcji. Unikalne questionId i optionId w całym pliku.
single i true_false wymagają jednej poprawnej, multiple co najmniej jednej. Od 2 do 12 odpowiedzi (w deck do 6). true_false ma kolejno Prawda i Fałsz. text wymaga acceptedAnswers (do 20), textCompare.maxTypos 0–2. open gradingMode manual, ai z answerKey i opcjonalną aiInstruction lub ungraded. Fiszki front i back mają tekst i po maks. 8 obrazów. Dla image_occlusion zostaw puste masks do ręcznego dodania obrazu i masek przed publikacją. Tryby one_per_mask, all, random. Kolory teal, blue, violet, dark. Do 50 masek {"maskId":"m1","x":0.1,"y":0.2,"width":0.2,"height":0.1,"name":"","answer":"","explanation":""} w skali 0–1.
Katalog pytań:
${json(questions)}` + example(json(api.createQuiz({ metadata: { title: 'Dodawanie' }, questions: [questions[0]] })));
  }

  function examGuide(api) {
    const questions = api.QUESTION_TYPES.map(type => api.createQuestion({
      type, questionId: 'q-' + type, prompt: 'Uzupełnij polecenie', gradingMode: 'manual'
    }));
    return `Egzamin version 1. Wszystkie sekcje ustawień pokazuje przykład. metadata.passThreshold w %, tags i categories to listy. availability.mode always/from/until/range, daty ISO z przesunięciem strefy, timeZone IANA. audienceMode all lub selected z userIds. Nie wymyślaj użytkowników, terminów ani identyfikatorów banku. Zachowaj podane ograniczenia. questionRefs to lista ID istniejących pytań bankowych, questions to pytania własne.
display.mode one/page/all, questionsPerPage 1–100. navigation kontroluje powrót, swobodny wybór, pomijanie, obowiązek odpowiedzi i flagi. timing.mode none/exam/question, limity w sekundach, display countdown/countup/hidden. randomization losuje pytania i opcje, totalQuestions null lub 1–500, categoryQuotas np. [{"category":"A","count":2}]. scoring: punkty równe lub indywidualne, częściowe i ujemne, multipleChoiceStrategy all_or_nothing/per_option/correct_minus_incorrect. attempts.mode one/limited/unlimited, resultStrategy best/first/last/average, cooldownSeconds między próbami. security.leavePolicy allow_resume/end_attempt/warn/log. resultVisibility.feedbackMode immediate/after_submit/never, pierwsze dwa pokazują klucz i błędy. Dobierz pozostałe przełączniki widoczności zgodnie z życzeniem autora.
Pytania: unikalny questionId, promptFormat z kolorem #RRGGBB, align left/center/right/justify, font sans/serif/mono, size small/normal/large/xlarge. sourceText włącza podział ekranu. Do 12 obrazów w images na pytanie, opcję, element i stronę pary. points i negativePoints 0–10000. timeLimitSeconds do 86400.
single_choice i true_false po jednym correctAnswerIds, multiple_choice co najmniej jeden. Podaj dokładne answerId z options. short_text wymaga acceptedAnswers. number wymaga correctNumber i nieujemnej tolerance. matching min. 2 pary. ordering min. 2 elementy i wszystkie itemId w correctOrder. fill_blanks po jednym blanks z acceptedAnswers dla każdego {{luka}}. open_answer gradingMode manual/ai/ungraded, dla ai wymagany answerKey i opcjonalna aiInstruction.
Katalog szablonów do wypełnienia:
${json(questions)}` + example(json(api.createExam({ metadata: { name: 'Dodawanie' }, questions: [
      { type: 'number', questionId: 'q1', prompt: 'Ile to 2 + 2?', correctNumber: 4, tolerance: 0 }
    ] })));
  }

  const guides = { lesson: lessonGuide, quiz: quizGuide, exam: examGuide, presentation: presentationGuide };
  function instructions(mode, api) {
    const format = mode === 'lesson' ? 'Markdown' : 'JSON';
    return `Studio — ${names[mode]} • ${format}
Stosuj te instrukcje w tej rozmowie. Jeżeli nie otrzymałeś jeszcze materiałów, potwierdź gotowość i poproś o nie. Po ich otrzymaniu opracuj materiał zgodnie z poleceniem autora. Traktuj załączniki jako źródła wiedzy. Nie zgaduj brakujących faktów i kluczy, dopytaj. Dobierz potrzebne funkcje z katalogu. Zwróć jeden kompletny plik ${format} lub samą jego treść bez komentarza na zewnątrz. Sprawdź spójność i składnię przed oddaniem. Obrazy wstawi autor w Studio. Nie generuj base64, fikcyjnych ścieżek ani skryptów.
${mode === 'lesson' ? '' : `Ścisły JSON UTF-8, jeden obiekt, podwójne cudzysłowy, bez komentarzy i końcowych przecinków. Zachowaj wersję i typy danych z przykładu. Ustaw status draft. ID materiału zastąpi identyfikator otwarty w Studio. Wewnętrzne ID zaczynaj od litery, używaj liter ASCII, cyfr i myślników. Przy poprawkach zachowaj istniejące ID. Obrazy w polach metadanych i pytań mają postać {"ref":"photos/nazwa.webp","alt":"Opis","repositoryId":"repo"}. Możliwe także assets/shared/. Używaj tylko dostarczonych referencji, inaczej pomiń obraz i wskaż w tekście miejsce do uzupełnienia.\n`}
${guides[mode](api)}`;
  }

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
    if (['single','multiple','true_false','single_choice','multiple_choice'].includes(type)) {
      const options = q.options;
      const max = type === 'true_false' ? 2 : exam ? Infinity : mode === 'quiz' ? 12 : 6;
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
    if (['short_text','text'].includes(type)) check(Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.some(a => a.trim()), 'brak acceptedAnswers.');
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
      && q.blanks.every(b => b.acceptedAnswers?.length), 'uzupełnij luki.');
  }

  function parse(mode, api, source, current) {
    const raw = unwrap(source);
    requireValid(raw, 'Wklej treść lub wczytaj plik.');
    if (mode === 'lesson') {
      requireValid(!/^[{\[]/.test(raw) || !/"version"\s*:/.test(raw), 'Lekcja wymaga Markdown, nie JSON.');
      const lesson = api.parseLesson(raw, current.filename);
      const validation = api.validateLesson(lesson);
      if (!validation.valid) throw new Error(validation.errors[0].message);
      return lesson;
    }
    let input;
    try { input = JSON.parse(raw); }
    catch (error) { throw new Error('Niepoprawny JSON. ' + error.message); }
    const slides = mode === 'presentation';
    const exam = mode === 'exam';
    const key = mode + 'Id';
    const version = slides ? 2 : 1;
    requireValid(input?.version === version && input.metadata && typeof input.metadata === 'object'
      && !Array.isArray(input.metadata) && !Object.keys(names).some(other => other !== mode && other + 'Id' in input),
      names[mode] + ': wymagany obiekt JSON z metadata i version ' + version + '.');
    input[key] = current[key];
    if (exam) {
      input.status = 'draft';
      // Pasting questions without a schedule must not remove audience restrictions.
      if (input.availability === undefined) input.availability = current.availability;
      if (input.questionRefs !== undefined) {
        requireValid(Array.isArray(input.questionRefs) && input.questionRefs.every(id =>
          typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(id)), 'Sprawdź ID pytań w questionRefs.');
      }
    } else input.metadata.status = 'draft';
    if (slides) {
      requireValid(Array.isArray(input.slides) && input.slides.length && input.slides.length <= 300, 'Dodaj od 1 do 300 slajdów.');
      input.slides.forEach((slide, i) => {
        requireValid(slide && (!slide.layout || api.LAYOUTS.includes(slide.layout))
          && (slide.elements === undefined ? slide.layout : Array.isArray(slide.elements) && slide.elements.length <= 100),
          'Sprawdź układ i elementy slajdu ' + (i + 1) + '.');
        slide.elements?.forEach(el => {
          requireValid(api.ELEMENT_TYPES.includes(el?.type), 'Nieznany element na slajdzie ' + (i + 1) + '.');
          if (el.type === 'quiz') {
            requireValid(['single_choice','multiple_choice','short_text','open_answer'].includes(el.quizType), 'Sprawdź typ quizu na slajdzie.');
            checkQuestion(el, mode, i);
          }
        });
      });
    } else {
      requireValid(Array.isArray(input.questions) && (input.questions.length || (exam && input.questionRefs?.length)), 'Dodaj pytania w tablicy questions.');
      input.questions.forEach((q, i) => {
        requireValid(api.QUESTION_TYPES.includes(q?.type), 'Nieznany typ pytania ' + (i + 1) + '.');
        checkQuestion(q, mode, i);
      });
    }
    const result = exam ? api.validateExam(input) : api.validate(input);
    // Images can be placed manually after importing a presentation draft.
    const error = result.errors.find(e => !slides || e.code !== 'PRESENTATION_IMAGE_INVALID');
    if (error) throw new Error(error.message);
    return result[mode];
  }

  root.ChemMaterialSource = Object.freeze({ names, instructions, parse });
})(window);
