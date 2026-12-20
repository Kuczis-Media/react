// Compare the version opened by the author, the current draft and the new repository version.
// A question and its key form one unit. Never merge individual answers by array index.
(function expose(root) {
  'use strict';
  const labels = {
    name:'Nazwa', description:'Opis', instruction:'Instrukcja dla ucznia', cover:'Okładka',
    beforeStartMessage:'Przed rozpoczęciem', afterFinishMessage:'Po zakończeniu',
    passThreshold:'Próg zaliczenia', tags:'Tagi', categories:'Kategorie',
    availability:'Terminy i odbiorcy', display:'Wyświetlanie', navigation:'Nawigacja',
    timing:'Czas', randomization:'Losowanie', scoring:'Punktacja', attempts:'Próby',
    security:'Bezpieczeństwo', resultVisibility:'Widoczność wyników', questionRefs:'Powiązania z bankiem'
  };
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const questionLabels = {
    prompt:'Treść', sourceText:'Wprowadzenie', type:'Typ', images:'Obrazy', options:'Odpowiedzi',
    correctAnswerIds:'Poprawne odpowiedzi', answerKey:'Klucz', aiInstruction:'Instrukcja AI',
    explanation:'Omówienie', acceptedAnswers:'Uznawane odpowiedzi', points:'Punkty', negativePoints:'Punkty ujemne',
    timeLimitSeconds:'Czas w sekundach', correctNumber:'Poprawna liczba', tolerance:'Tolerancja',
    gradingMode:'Ocenianie', caseInsensitive:'Ignoruj wielkość liter', template:'Treść z lukami', blanks:'Luki',
    pairs:'Pary', items:'Elementy', correctOrder:'Kolejność', splitScreen:'Podzielony ekran',
    promptFormat:'Format treści', multiline:'Wiele wierszy', tags:'Tagi', categories:'Kategorie'
  };
  function display(value) {
    if (value === undefined) return 'Brak pytania';
    if (typeof value === 'string') return value || '(pusto)';
    if (typeof value === 'boolean') return value ? 'Tak' : 'Nie';
    return JSON.stringify(value, null, 2);
  }
  function describe(value, other) {
    if (!value?.questionId) return display(value);
    const fields = Object.keys(value).filter(key => key !== 'questionId' && !same(value[key], other?.[key]));
    return fields.map(key => {
      let text = display(value[key]);
      if (key === 'correctAnswerIds' && value.options) {
        text = value.options.filter(o => value[key].includes(o.answerId)).map(o => o.text || o.answerId).join('\n') || 'Brak';
      }
      return (questionLabels[key] || key) + '\n' + text;
    }).join('\n\n') || 'Bez dodatkowych pól';
  }
  function compare(base, local, remote) {
    const changes = [];
    function field(label, original, mine, theirs) {
      if (same(mine, theirs)) return () => mine;
      const choice = base && same(original, mine) ? 'remote' : base && same(original, theirs) ? 'local' : '';
      const change = { label, mine, theirs, choice };
      changes.push(change);
      return () => {
        if (!change.choice) throw new Error('Wybierz wersję dla każdej różnicy.');
        return change.choice === 'local' ? mine : theirs;
      };
    }

    const settings = [];
    if (local.metadata) {
      for (const key of Object.keys(local.metadata)) {
        const get = field(labels[key] || key, base?.metadata[key], local.metadata[key], remote.metadata[key]);
        settings.push(result => { result.metadata[key] = get(); });
      }
      for (const key of Object.keys(local)) {
        if (['metadata','status','version','examId','questions'].includes(key)) continue;
        const get = field(labels[key] || key, base?.[key], local[key], remote[key]);
        settings.push(result => { result[key] = get(); });
      }
    }
    const index = doc => {
      const byId = new Map();
      for (const q of doc?.questions || []) {
        if (!q.questionId || byId.has(q.questionId)) throw new Error('Sprawdź identyfikatory pytań przed połączeniem.');
        byId.set(q.questionId, q);
      }
      return byId;
    };
    const original = index(base), mine = index(local), theirs = index(remote);
    const common = ids => [...ids.keys()].filter(id => mine.has(id) && theirs.has(id));
    const order = field('Kolejność wspólnych pytań', common(original), common(mine), common(theirs));
    const questions = new Map();
    for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
      const q = mine.get(id) || theirs.get(id);
      questions.set(id, field('Pytanie · ' + (q.prompt || q.template || id).slice(0,100), original.get(id), mine.get(id), theirs.get(id)));
    }

    function resolve() {
      const result = { ...remote };
      if (remote.metadata) result.metadata = { ...remote.metadata };
      settings.forEach(apply => apply(result));
      // Keep new questions next to the preceding common question in each source.
      const following = new Map();
      for (const source of [mine, theirs]) {
        let anchor = '';
        for (const id of source.keys()) {
          if (mine.has(id) && theirs.has(id)) { anchor = id; continue; }
          if (!following.has(anchor)) following.set(anchor, []);
          following.get(anchor).push(id);
        }
      }
      const ids = ['', ...order()].flatMap(id => [id, ...(following.get(id) || [])]);
      result.questions = ids.slice(1).map(id => questions.get(id)()).filter(Boolean);
      return result;
    }
    return { changes, resolve };
  }

  function showChanges(host, changes, apply) {
    const unanswered = changes.filter(change => !change.choice);
    const update = () => { apply.disabled = unanswered.some(change => !change.choice); };
    update();
    const rows = document.createDocumentFragment();
    // Expand long question definitions only when requested.
    for (const [i, change] of changes.entries()) {
      const row = document.createElement('details');
      row.open = !change.choice && changes.length <= 6;
      const heading = document.createElement('summary');
      const name = document.createElement('span');
      name.textContent = change.label;
      const state = document.createElement('small');
      heading.append(name, state);
      const options = document.createElement('div');
      options.setAttribute('role','group');
      options.setAttribute('aria-label',change.label);
      row.append(heading, options);
      const mark = () => {
        state.textContent = change.choice === 'local' ? 'Twój szkic' : change.choice === 'remote' ? 'Biblioteka' : 'Wybierz wersję';
        row.classList.toggle('needs-choice', !change.choice);
      };
      mark();
      function populate() {
        if (!row.open || options.childElementCount) return;
        for (const key of ['local','remote']) {
          const label = document.createElement('label');
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = 'exam-version-' + i;
          radio.value = key;
          radio.checked = change.choice === key;
          radio.addEventListener('change', () => { change.choice = key; mark(); update(); });
          const content = document.createElement('pre');
          content.textContent = key === 'local' ? describe(change.mine, change.theirs) : describe(change.theirs, change.mine);
          label.append(radio, key === 'local' ? 'Twój szkic' : 'Biblioteka', content);
          options.append(label);
        }
      }
      row.addEventListener('toggle', populate);
      populate();
      rows.append(row);
    }
    host.replaceChildren(rows);
  }
  const api = Object.freeze({ compare, showChanges });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChemExamRevisions = api;
})(globalThis);
