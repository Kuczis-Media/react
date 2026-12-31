// Strict input boundary for pasted Markdown. Existing stored lessons keep their tolerant reader.
(function (root) {
  'use strict';
  const card = 'title description button';
  const fields = {
    slide: 'transition layout background background_color decoration text_tone',
    table: 'caption align headers row',
    image: 'ref repository owner alt width align',
    youtube: 'id url title', googleslides: 'id url published controls title',
    googlemedia: 'url id title width height_percent height',
    presentation: card + ' repository presentation', quiz: card + ' study repository quiz',
    exam: card + ' repository exam requirement minimum_score', pdf: card + ' id url protection type pdf_mode controls owner repository',
    atonom: 'formula title', formula: 'mode title expression left arrow above below right',
    linkcard: 'title description url icon color new_tab', board: card + ' variant path new_tab board_mode',
    contactform: card + ' internal new_tab contact_id daily_limit weekly_limit monthly_limit', flashcards: 'title color',
    aihelp: card + ' repository prompt point include_slide include_task context_json context',
    studentanswer: 'question_id question_json question label placeholder_json placeholder min_height multiline max_length required save_progress allow_edit button',
    answerreview: 'question_id question_json question show_student_answer ai_enabled ai_instruction_json ai_instruction order key_json key',
    style: 'font size align bold color background', layout: 'id x y width height',
    accordion: '', question: '', task: '', zadanie: ''
  };
  const id = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
  const conditions = ['next_click','previous_completed','material_completed','quiz_completed','correct_answer','exam_completed','exam_passed','minimum_score'];
  function inspect(raw, api, nested = false) {
    const choices = {
      transition: api.SLIDE_TRANSITIONS, layout: ['flow','canvas'], decoration: api.SLIDE_DECORATIONS,
      text_tone: api.SLIDE_TEXT_TONES, align: api.STYLE_ALIGNS, size: api.STYLE_SIZES, font: api.STYLE_FONTS,
      icon: api.LINK_ICONS, mode: ['chemistry','math','matematyka'], arrow: api.FORMULA_ARROWS,
      requirement: ['optional','completed','passed','minimum_score'], order: ['student-first','key-first'],
      pdf_mode: ['drive','local','link'], protection: ['1','2','3','4','5'], variant: ['whiteboard','bitpaper'], board_mode: ['inline','auto','link'], check_mode: ['all','each']
    };
    const booleans = 'published controls new_tab bold study required multiline save_progress allow_edit show_student_answer ai_enabled include_slide include_task case_sensitive'.split(' ');
    const stack = [], ids = new Set(), contactIds = new Set();
    let code = false, number = 0, metadata = false, step = false;
    const check = (ok, message) => { if (!ok) throw new Error('Wiersz ' + number + ' — ' + message); };
    const remember = value => {
      check(typeof value === 'string' && id.test(value) && !ids.has(value), 'Nieprawidłowe lub powtórzone ID.');
      ids.add(value);
    };
    const decode = value => {
      try { return JSON.parse(value); } catch { check(false, 'Sprawdź składnię JSON.'); }
    };
    function field(entry, key, value) {
      const type = entry.type;
      if (type !== 'task' && type !== 'zadanie') check(fields[type].split(' ').includes(key), 'Nieznane pole ' + key + ' w :::' + type);
      check(!entry.keys.has(key) || key === 'row', 'Powtórzone pole ' + key);
      entry.keys.add(key);
      if (type==='board' && (key==='variant' || key==='board_mode')) {
        entry[key]=value;
        check(entry.variant!=='bitpaper' || !entry.board_mode || entry.board_mode==='link','Osadzenie na slajdzie obsługuje tylko tablica tldraw.');
      }
      if (type === 'image' && key === 'alt') {
        check(value.length <= 220, 'Opis ilustracji może mieć do 220 znaków.');
        entry.alt = value;
      }
      if (type === 'image' && key === 'ref') entry.ref = value;
      if (['title','description','button','url','id','path','internal'].includes(key) ||
        (key === 'label' && !['task','zadanie'].includes(type))) {
        check(value.length <= 500 && !value.includes(':::'), 'Skróć pole ' + key + ' do 500 znaków i usuń :::.');
      }
      if (['question','placeholder','key','context','ai_instruction','answer','options','text','label','hint','success'].some(
        name => entry.keys.has(name) && entry.keys.has(name + '_json'))) check(false,'Podaj tylko jedną wersję pola — tekst lub JSON.');
      if (Object.hasOwn(choices,key)) check(choices[key].includes(value), 'Sprawdź ' + key + '. Dostępne wartości to ' + choices[key].join(', '));
      if (key === 'background' && type === 'slide') check(api.SLIDE_BACKGROUNDS.includes(value), 'Nieznane tło slajdu.');
      else if (['background','background_color','color'].includes(key)) check(/^#[a-f0-9]{6}$/i.test(value), 'Użyj koloru #RRGGBB.');
      if (booleans.includes(key)) check(/^(true|false|1|0|tak|nie|yes|no)$/i.test(value), 'Sprawdź wartość logiczną ' + key);
      if (key === 'study') check(['true','false'].includes(value), 'study wymaga true lub false.');
      if (key === 'id' && type === 'layout') remember(value);
      if (key === 'contact_id') {
        check(id.test(value) && !contactIds.has(value), 'Sprawdź, czy ID przycisku kontaktu jest poprawne i unikalne.');
        contactIds.add(value);
      }
      const range = { daily_limit:[0,9999], weekly_limit:[0,9999], monthly_limit:[0,9999], x:[0,92], y:[0,92], width:[type === 'layout' ? 8 : 20,100], height_percent:[20,150],
        min_height:[80,800], max_length:[0,6000], minimum_score:[0,100], point:[1,9999] };
      if (type === 'layout') range.height = [8,100];
      if (Object.hasOwn(range,key)) {
        const [min,max] = range[key];
        check(value && Number(value) >= min && Number(value) <= max && (type === 'layout' || Number.isInteger(Number(value))),
          'Pole ' + key + ' ma zakres ' + min + '–' + max + '.');
      }
      if (['row','headers'].includes(key)) {
        const cells = value.split('|');
        check(cells.length <= 8 && cells.every(c => c.trim().length <= 240), 'Tabela ma maksymalnie 8 kolumn po 240 znaków.');
        if (key === 'row') check(++entry.count <= 30, 'Tabela ma maksymalnie 30 wierszy.');
      }
      if (key === 'caption' || key === 'internal') check(value.length <= (key === 'caption' ? 180 : 240), 'Skróć ' + key);
      if (key === 'key_json' || key === 'key') {
        check(!nested, 'Nie zagnieżdżaj omówień.');
        const markdown = key === 'key' ? value : decode(value);
        check(typeof markdown === 'string','Klucz musi być tekstem.');
        inspect(markdown, api, true);
      }
      if (key === 'type' && type === 'pdf') check(choices.protection.includes(value), 'Nieznany typ ochrony PDF.');
      if (['task','zadanie'].includes(type)) {
        if (key === 'type' || key === 'typ') entry.task = value;
        if (['answer','answers','odpowiedz','odpowiedzi','answer_json'].includes(key)) {
          entry.answers = key === 'answer_json' ? decode(value) : value.split('|');
        }
      }
    }
    const lines = raw.split(/\r?\n/);
    for (const rawLine of lines) {
      number++;
      const line = rawLine.trim();
      if (line.startsWith('```')) { code = !code; continue; }
      if (code || !line) continue;
      if (/^<!--\s*chemdisk-/i.test(line)) {
        const match = /^<!--\s*chemdisk-(lesson|step):(\{.*\})\s*-->$/i.exec(line);
        check(match && !stack.length, 'Sprawdź komentarz z metadanymi.');
        const data = decode(match[2]);
        if (match[1] === 'lesson') {
          check(!metadata && Object.keys(data).length === 1 && ['sequential','free'].includes(data.navigation), 'Niepoprawna nawigacja lekcji.');
          metadata = true;
        } else {
          check(!step && Object.keys(data).every(k => ['id','includeInLesson','requiredToAdvance','condition'].includes(k)), 'Sprawdź pola postępu kroku.');
          step = true;
          if ('id' in data) remember(data.id);
          if ('includeInLesson' in data) check(['ON','OFF','INHERIT'].includes(data.includeInLesson), 'includeInLesson wymaga ON, OFF lub INHERIT.');
          if ('requiredToAdvance' in data) check(typeof data.requiredToAdvance === 'boolean', 'requiredToAdvance wymaga true lub false.');
          if ('condition' in data) {
            const c = data.condition;
            check(conditions.includes(c?.type) && Object.keys(c).every(k => ['type','minimumScore','materialId'].includes(k))
              && (c.materialId === undefined || (typeof c.materialId === 'string' && c.materialId.length <= 128))
              && (c.minimumScore === undefined || (Number.isFinite(c.minimumScore) && c.minimumScore >= 0 && c.minimumScore <= 100)), 'Niepoprawny warunek postępu.');
          }
        }
        continue;
      }
      if (line === '---' && !stack.length) step = false;
      if (line === ':::') {
        const entry = stack.pop();
        check(entry, 'Nieoczekiwane zamknięcie :::.');
        if (entry.type === 'image') check(entry.ref || entry.alt, 'Dodaj opis brakującej ilustracji w alt.');
        if (entry.type === 'layout') {
          const children = api.parseBlocks(lines.slice(entry.start, number - 1).join('\n'), true);
          check(children.length === 1, ':::layout wymaga dokładnie jednego bloku. Pozostałe umieść w osobnych ramkach.');
        }
        if (entry.type === 'task' || entry.type === 'zadanie') {
          if (entry.keys.has('interaction_json')) check(api.TASK_TYPES.includes(entry.task), 'Sprawdź typ pytania.');
          else check(entry.answers?.length && entry.answers.every(a => typeof a === 'string' && a.trim()), 'Uzupełnij klucz odpowiedzi.');
          if (entry.task?.toLowerCase() === 'abcd') check(entry.answers.length === 1, 'ABCD wymaga jednego klucza.');
        }
        if (['studentanswer','answerreview'].includes(entry.type)) check(entry.keys.has('question_id'), 'Podaj question_id.');
        continue;
      }
      if (line.startsWith(':::')) {
        const [,type,attrs] = /^:::(\S+)(?:\s+(.*))?$/.exec(line) || [];
        check(Object.hasOwn(fields,type), 'Nieznana dyrektywa ' + line.slice(0,60));
        check(stack.length < 4 && (!stack.length || ['layout','style','accordion'].includes(stack.at(-1).type)), 'Sprawdź zagnieżdżenie i zamknięcie dyrektyw.');
        if (stack.length) {
          check(!['layout','task','zadanie','slide','question'].includes(type), 'Ta dyrektywa wymaga osobnego bloku na slajdzie.');
          if (stack.at(-1).type !== 'layout') check(!['style','accordion'].includes(type), 'Kontenery stylu i sekcje rozwijane nie mogą zawierać innych kontenerów.');
        }
        const entry = { type, keys:new Set(), count:0, start:number };
        stack.push(entry);
        if (attrs && type !== 'accordion') {
          check(['layout','style'].includes(type), 'Umieść pola dyrektywy w kolejnych wierszach.');
          for (const part of attrs.split(/\s+/)) {
            const pos = part.indexOf('=');
            check(pos > 0, 'Oczekiwano pole=wartość.');
            field(entry, part.slice(0,pos), part.slice(pos+1));
          }
        }
        continue;
      }
      const top = stack.at(-1);
      if (top && !['style','accordion','layout','question'].includes(top.type)) {
        if (top.type === 'flashcards' && line.includes('=>')) {
          check(++top.count <= 20 && line.split('=>').length === 2, 'Sprawdź fiszki i limit 20 kart.');
          continue;
        }
        if (['task','zadanie'].includes(top.type) && line.startsWith('#')) continue;
        const match = /^([^:]+):\s*(.*)$/.exec(line);
        check(match, 'Wymagany zapis pole: wartość.');
        field(top, match[1].trim(), match[2]);
      } else {
        for (const [,image,url] of line.matchAll(/(!?)\[[^\]]*\]\(([^)]*)\)/g)) {
          check(image ? api.safeImageUrl(url) : api.safeLinkUrl(url), 'Nieprawidłowy adres obrazu lub linku.');
        }
      }
    }
    check(!code && !stack.length, 'Zamknij blok kodu albo dyrektywę :::' + (stack.at(-1)?.type || ''));
  }

  function read(raw, api, current) {
    if (/^[{[]/.test(raw) && /"version"\s*:/.test(raw)) throw new Error('Wybierz plik Markdown lekcji.');
    inspect(raw, api);
    const lesson = api.parseLesson(raw, current.filename);
    const result = api.validateLesson(lesson);
    const error = result.errors.find(e => {
      if (e.code !== 'UNSAFE_IMAGE_URL') return true;
      const image = e.path.split(/[.[\]]+/).filter(Boolean).slice(0,-1).reduce((item,key) => item?.[key], lesson);
      return !image || image.url || image.ref || !image.alt;
    });
    if (error) throw new Error(error.path + ' — ' + error.message);
    const canonical = api.serializeLesson(lesson, { draft:true });
    if (new Blob([canonical]).size > 524288) throw new Error('Po zapisie lekcja przekroczyłaby 512 KiB.');
    root.ChemLesson?.parseLesson(canonical,current.filename);
    lesson.id = current.id;
    return lesson;
  }
  root.ChemLessonSource = Object.freeze({ read, fields, conditions });
})(typeof window !== 'undefined' ? window : globalThis);
