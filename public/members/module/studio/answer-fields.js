(function exposeAnswerFields(root) {
  'use strict';
  let sequence = 0;
  const make = (tag, className = '', text) => {
    const node = root.document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  function button(label, action, disabled = false) {
    const node = make('button', 'mini-button', label);
    node.type = 'button'; node.disabled = disabled;
    node.addEventListener('click', action);
    return node;
  }
  function textField(label, value, update, multiline = false, maxLength = 1000) {
    const wrap = make('label', 'answer-field');
    const input = make(multiline ? 'textarea' : 'input');
    if (!multiline) input.type = 'text';
    else input.rows = 2;
    input.value = value || ''; input.maxLength = maxLength;
    input.addEventListener('input', () => update(input.value));
    wrap.append(make('span', '', label), input);
    return wrap;
  }
  function container(title, help) {
    const host = make('section', 'answer-configurator');
    host.append(make('h4', '', title));
    if (help) host.append(make('p', 'answer-help', help));
    return host;
  }
  function newId(prefix, existing) {
    let id;
    do { id = `${String(prefix).slice(0, 70)}-${Date.now().toString(36)}-${++sequence}`; } while (existing.includes(id));
    return id;
  }
  function textList(initial, onChange, options = {}) {
    let values = [...initial];
    const host = container(options.title || 'Akceptowane odpowiedzi', 'Każdy wariant wpisz w osobne pole. Nie musisz podawać identyfikatorów.');
    const list = make('div', 'answer-row-list');
    const add = button('＋ Dodaj wariant odpowiedzi', () => {
      values.push(''); onChange([...values]); render();
      list.lastElementChild?.querySelector('input,textarea')?.focus();
    });
    function render() {
      list.replaceChildren();
      values.forEach((value, index) => {
        const row = make('div', 'answer-list-row');
        row.append(textField(`Wariant ${index + 1}`, value, (next) => {
          values[index] = next; onChange([...values]);
        }, options.multiline === true, options.maxLength || 240));
        if (options.equations && root.ChemAssessmentEditor) {
          row.firstElementChild.append(root.ChemAssessmentEditor.equationButton(row.querySelector('input,textarea')));
        }
        const remove = button('Usuń', () => { values.splice(index, 1); onChange([...values]); render(); }, values.length <= 1);
        remove.setAttribute('aria-label', `Usuń wariant ${index + 1}`);
        row.append(remove); list.append(row);
      });
      add.disabled = values.length >= (options.maximum || 30);
    }
    host.setFirst=value=>{
      values[0]=value;
      const first=list.querySelector('input,textarea');
      if(first) first.value=value;
      else render();
    };
    host.append(list, add); render();
    return host;
  }
  function exam(question, onChange, options = {}) {
    const host = make('div', 'exam-answer-fields');
    const notify = (structural = false) => onChange(structural);
    const action = (label, callback, disabled) => button(label, () => { const focus = callback(); notify(true); render(); if (typeof focus === 'number') host.querySelectorAll('textarea')[focus]?.focus(); }, disabled);
    function render() {
      host.replaceChildren();
      if (Array.isArray(question.options)) renderChoices();
      else if (question.type === 'matching') renderPairs();
      else if (question.type === 'ordering') renderOrder();
      else if (question.type === 'fill_blanks') renderGaps();
    }
    function renderChoices() {
      const multiple = question.type === 'multiple_choice';
      const section = container('Odpowiedzi', multiple ? 'Zaznacz wszystkie poprawne odpowiedzi.' : 'Zaznacz kółkiem jedną poprawną odpowiedź.');
      const list = make('div', 'answer-row-list answer-choice-grid');
      const warning = make('p', 'answer-warning', 'Zaznacz poprawną odpowiedź przed publikacją.');
      warning.setAttribute('role', 'status'); warning.hidden = question.correctAnswerIds.length > 0;
      question.options.forEach((option, index) => {
        const row = make('div', 'answer-choice-row answer-choice-card');
        const isCorrect = question.correctAnswerIds.includes(option.answerId);
        row.classList.toggle('is-correct', isCorrect);
        
        const letter = index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
        row.setAttribute('data-answer-target', `answer:${option.answerId}`);
        const header = make('div', 'answer-choice-header');
        const badge = make('span', 'answer-choice-letter', letter);
        
        const toggleWrapper = make('label', 'answer-choice-toggle');
        toggleWrapper.title = isCorrect ? multiple ? 'Poprawna odpowiedź — kliknij, aby odznaczyć' : 'Poprawna odpowiedź' : 'Oznacz jako poprawną odpowiedź';
        toggleWrapper.setAttribute('data-state', isCorrect ? 'correct' : 'not-selected');
        const correct = make('input');
        correct.type = multiple ? 'checkbox' : 'radio';
        correct.name = `answer-${question.questionId}`;
        correct.checked = isCorrect;
        correct.setAttribute('aria-label', `Poprawna odpowiedź ${letter}`);
        
        const checkIcon = make('span', 'answer-choice-check-icon', isCorrect ? '✓' : '');
        checkIcon.setAttribute('aria-hidden', 'true');
        toggleWrapper.append(correct, checkIcon, make('span', 'answer-choice-correct-label', 'Poprawna'));

        const onToggle = () => {
          if (multiple) {
            question.correctAnswerIds = question.options
              .filter((entry) => entry.answerId === option.answerId ? correct.checked : question.correctAnswerIds.includes(entry.answerId))
              .map((entry) => entry.answerId);
          } else {
            question.correctAnswerIds = correct.checked ? [option.answerId] : [];
          }
          list.querySelectorAll('.answer-choice-row').forEach((item, itemIndex) => {
            const opt = question.options[itemIndex];
            const active = opt && question.correctAnswerIds.includes(opt.answerId);
            item.classList.toggle('is-correct', active);
            const icon = item.querySelector('.answer-choice-check-icon');
            if (icon) icon.textContent = active ? '✓' : '';
            const label = item.querySelector('.answer-choice-toggle');
            if (label) {
              label.setAttribute('data-state', active ? 'correct' : 'not-selected');
              label.title = active ? multiple ? 'Poprawna odpowiedź — kliknij, aby odznaczyć' : 'Poprawna odpowiedź' : 'Oznacz jako poprawną odpowiedź';
            }
            const inp = item.querySelector('input');
            if (inp) inp.checked = active;
          });
          warning.hidden = question.correctAnswerIds.length > 0;
          notify();
        };

        correct.addEventListener('change', onToggle);
        toggleWrapper.addEventListener('click', (event) => {
          if (event.target !== correct) {
            event.preventDefault();
            if (!multiple) {
              correct.checked = true;
              onToggle();
            } else {
              correct.checked = !correct.checked;
              onToggle();
            }
          }
        });

        header.append(badge, toggleWrapper);
        const textRow = textField(`Odpowiedź ${letter}`, option.text, (value) => { option.text = value; notify(); }, true);
        textRow.querySelector('span').className = 'sr-only';
        const editor = textRow.querySelector('textarea');
        editor.placeholder = 'Wpisz odpowiedź…';
        editor.setAttribute('aria-label', `Treść odpowiedzi ${letter}`);
        editor.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && question.type !== 'true_false' && question.options.length < 30) {
            event.preventDefault(); addChoice();
          }
        });
        const deleteButton = action('Usuń', () => {
          question.options.splice(index, 1);
          question.correctAnswerIds = question.correctAnswerIds.filter((id) => id !== option.answerId);
          return Math.min(index, question.options.length - 1);
        }, question.type === 'true_false' || question.options.length <= 2);
        deleteButton.setAttribute('aria-label', `Usuń odpowiedź ${letter}`);
        deleteButton.classList.toggle('is-danger', true);

        const actions = make('div', 'answer-inline-actions answer-choice-actions');
        if (root.ChemAssessmentEditor?.equationButton) {
          const formula = root.ChemAssessmentEditor.equationButton(editor);
          formula.className += ' answer-choice-formula';
          formula.textContent = 'fx';
          formula.title = `Wstaw wzór do odpowiedzi ${letter}`;
          formula.setAttribute('aria-label', formula.title);
          actions.append(formula);
        }
        if (question.type !== 'true_false') for (const [label, offset] of [['↑', -1], ['↓', 1]]) {
          const move = action(label, () => {
            [question.options[index], question.options[index + offset]] = [question.options[index + offset], question.options[index]];
            return index + offset;
          }, index + offset < 0 || index + offset >= question.options.length);
          move.setAttribute('aria-label', `${offset < 0 ? 'Przenieś wyżej' : 'Przenieś niżej'} odpowiedź ${letter}`);
          actions.append(move);
        }
        if (options.onMedia) {
          const media = button(option.images?.length ? `Obrazy (${option.images.length})` : 'Dodaj obraz', () => options.onMedia(`answer:${option.answerId}`));
          media.setAttribute('aria-label', `Obrazy odpowiedzi ${letter}`);
          actions.append(media);
        }
        actions.append(deleteButton);
        row.append(header, textRow, actions);
        if (option.images?.length) row.append(make('small', 'answer-attached', `${option.images.length} ${option.images.length === 1 ? 'obraz' : 'obrazy'} · podgląd i opis poniżej`));
        list.append(row);
      });
      section.append(list, warning);
      if (question.type !== 'true_false') {
        section.append(button('＋ Dodaj odpowiedź', addChoice, question.options.length >= 30));
        section.append(make('small', 'answer-help', 'Ctrl/Cmd + Enter dodaje kolejną odpowiedź. Obraz możesz też wkleić lub upuścić bezpośrednio na odpowiedź.'));
      }
      host.append(section);
    }
    function addChoice() {
      question.options.push({ answerId: newId('answer', question.options.map((entry) => entry.answerId)), text: '', images: [] });
      notify(true); render(); host.querySelectorAll('textarea')[question.options.length - 1]?.focus();
    }
    function renderPairs() {
      const section = container('Połącz w pary', 'Każdy wiersz to poprawna para. Uczniowi elementy zostaną przemieszane.');
      const board=root.ChemScored?.pairEditor(()=>question.pairs.map(p=>[p.left,p.right]),(i,j)=>{
        const a=question.pairs[i], b=question.pairs[j];
        [a.right,b.right]=[b.right,a.right];
        [a.rightImages,b.rightImages]=[b.rightImages,a.rightImages];
        notify(true);render();
      });
      question.pairs.forEach((pair, index) => {
        const row = make('div', 'answer-pair-row');
        row.append(textField(`Lewa strona ${index + 1}`, pair.left, (value) => { pair.left = value; board?.refresh(); notify(); }),
          make('span', 'answer-connector', '↔'),
          textField(`Prawa strona ${index + 1}`, pair.right, (value) => { pair.right = value; board?.refresh(); notify(); }),
          action('Usuń parę', () => question.pairs.splice(index, 1), question.pairs.length <= 2));
        section.append(row);
      });
      if(board) section.append(board);
      section.append(action('＋ Dodaj parę', () => question.pairs.push({ pairId: newId('pair', question.pairs.map((pair) => pair.pairId)), left: '', right: '', leftImages: [], rightImages: [] }), question.pairs.length >= 40));
      host.append(section);
    }
    function renderOrder() {
      const section = container('Poprawna kolejność', 'Przeciągaj elementy lub użyj strzałek. Ta kolejność jest kluczem odpowiedzi.');
      const ordered = question.correctOrder.map((id) => question.items.find((item) => item.itemId === id)).filter(Boolean);
      question.items.filter((item) => !ordered.includes(item)).forEach((item) => ordered.push(item));
      ordered.forEach((item, index) => {
        const row = make('div', 'answer-list-row');
        row.append(textField(`Miejsce ${index + 1}`, item.text, (value) => { item.text = value; notify(); }));
        const actions = make('div', 'answer-inline-actions');
        for (const [label, offset] of [['↑', -1], ['↓', 1]]) {
          const move = action(label, () => {
            const next = index + offset;
            [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
            question.correctOrder = ordered.map((entry) => entry.itemId);
          }, index + offset < 0 || index + offset >= ordered.length);
          move.setAttribute('aria-label', `${offset < 0 ? 'Przenieś wyżej' : 'Przenieś niżej'} element ${index + 1}`);
          actions.append(move);
        }
        actions.append(action('Usuń', () => {
          question.items = question.items.filter((entry) => entry !== item);
          question.correctOrder = ordered.filter((entry) => entry !== item).map((entry) => entry.itemId);
        }, ordered.length <= 2));
        row.append(actions); section.append(row);
      });
      if(root.ChemScored) {
        root.ChemScored.dragRows(section.querySelectorAll('.answer-list-row'),(from,to)=>{
          ordered.splice(to,0,ordered.splice(from,1)[0]);
          question.correctOrder=ordered.map(item=>item.itemId);
          notify(true);render();
        },true);
      }
      section.append(action('Odwróć kolejność',()=>{question.correctOrder=ordered.map(item=>item.itemId).reverse();}));
      section.append(action('＋ Dodaj element', () => {
        const item = { itemId: newId('item', question.items.map((entry) => entry.itemId)), text: '', images: [] };
        question.items.push(item); question.correctOrder = [...ordered.map((entry) => entry.itemId), item.itemId];
      }, question.items.length >= 40));
      host.append(section);
    }
    function renderGaps() {
      const section = container('Zdanie z lukami', 'Wpisz tekst pomiędzy lukami. Dodaj lukę przyciskiem i wpisz pod nią poprawną odpowiedź.');
      const parts = String(question.template || '').split(/\{\{[^{}]*\}\}/g);
      const labels = [...String(question.template || '').matchAll(/\{\{([^{}]*)\}\}/g)].map((match) => match[1]);
      const sync = () => { question.template = parts.map((part, index) => part + (index < labels.length ? `{{${labels[index]}}}` : '')).join(''); };
      if (labels.length !== question.blanks.length) {
        section.append(make('p', 'answer-warning', 'Liczba znaczników w starym tekście różni się od liczby odpowiedzi.'), action('Dopasuj luki, zachowując odpowiedzi', () => {
          while (labels.length < question.blanks.length) { labels.push('luka'); parts.push(''); }
          while (question.blanks.length < labels.length) question.blanks.push({ blankId: newId('blank', question.blanks.map((entry) => entry.blankId)), acceptedAnswers: [''], caseInsensitive: true });
          sync();
        }));
      }
      parts.forEach((part, index) => {
        section.append(textField(index === 0 ? 'Początek zdania' : `Tekst po luce ${index}`, part, (value) => { parts[index] = value; sync(); notify(); }, true, 10000));
        section.append(action('＋ Wstaw lukę tutaj', () => {
          labels.splice(index, 0, 'luka'); parts.splice(index + 1, 0, '');
          question.blanks.splice(index, 0, { blankId: newId('blank', question.blanks.map((entry) => entry.blankId)), acceptedAnswers: [''], caseInsensitive: true });
          sync();
        }, labels.length >= 40 || labels.length !== question.blanks.length));
        const blank = question.blanks[index];
        if (index >= labels.length || !blank) return;
        const card = container(`Luka ${index + 1}`);
        card.append(textList(blank.acceptedAnswers, (values) => { blank.acceptedAnswers = values; notify(); }, { title: 'Poprawna odpowiedź i jej warianty' }));
        const caseLabel = make('label', 'answer-case-toggle');
        const check = make('input'); check.type = 'checkbox'; check.checked = blank.caseInsensitive;
        check.addEventListener('change', () => { blank.caseInsensitive = check.checked; notify(); });
        caseLabel.append(check, make('span', '', 'Ignoruj wielkość liter')); card.append(caseLabel);
        card.append(action('Usuń lukę', () => {
          labels.splice(index, 1); parts.splice(index, 2, parts[index] + parts[index + 1]);
          question.blanks.splice(index, 1); sync();
        }, question.blanks.length <= 1 || labels.length !== question.blanks.length));
        section.append(card);
      });
      host.append(section);
    }
    render();
    return host;
  }
  const api = { textList, exam, newId };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChemAnswerFields = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
