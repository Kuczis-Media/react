(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const node = (tag, text, cls = '') => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
  const button = (label, action, cls = 'flashcards-action-btn') => { const e = node('button', label, cls); e.type = 'button'; e.addEventListener('click', action); return e; };
  const scheduler = root.ChemStudyScheduler, rich = root.ChemQuizFlashcards;
  const params = new URLSearchParams(root.location.search), pools = new Map(), selected = new Set();
  let ownerId, sequence = 0, active = null, data = null, cursor = null, page = 0, filter = 'all', query = '', busy = false, moreBusy = false, searchTimer, lastSelected = '';
  const PAGE_SIZE = 25, POOL_PAGE_SIZE = 12;
  let poolPage = 0, catalogSequence = 0, catalogFailed = false;
  let poolRequest = null;
  const normalizeSearch = rich.normalizeSearch;
  const status = (text) => { $('flashcards-sync-status').textContent = text || ''; };
  const key = (repo, id) => `${repo}:${id}`;
  const valid = (repo, id) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(repo) && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
  const owned = () => ownerId && ownerId === root.ChemAuth.getUser()?.id;
  function matches(c) {
    const r = data.client.records[c.studyKey];
    if (filter === 'ai' && c.aiHelpEnabled !== true) return false;
    if (filter === 'learned' && !(r?.interval >= 3 && r.lastGrade >= 3)) return false;
    if (filter === 'learning' && !(r?.attempts && (r.interval < 3 || r.lastGrade === 1))) return false;
    if (['new', 'hard', 'due'].includes(filter) && !scheduler.matches(r, filter, data.client.now())) return false;
    return rich.cardMatches(c, query, $('card-search-scope').value);
  }
  const caption = rich.caption;
  function studyLink(pool, extra = {}) {
    return `/members/module/quiz/?${new URLSearchParams({ repo: pool.repositoryId, quiz: pool.deckId, study: 'all', order: $('btn-study-order-toggle').dataset.order || 'sequential', ...($('session-card-limit').value ? { limit: $('session-card-limit').value } : {}), ...(root.ChemModuleReturn?.url ? { lesson_return: root.ChemModuleReturn.url } : {}), ...extra })}`;
  }
  function addPool(pool) {
    const repo = pool.repositoryId || 'default', id = pool.deckId;
    if (!valid(repo, id)) return;
    const k = key(repo, id); pools.set(k, { ...pools.get(k), ...pool, repositoryId: repo, deckId: id, key: k });
  }
  function filteredPools() {
    const search = normalizeSearch($('pool-search-input').value.trim());
    return [...pools.values()].filter((pool) => !search || normalizeSearch(`${pool.title} ${pool.deckId} ${pool.repositoryLabel || ''}`).includes(search));
  }
  function setLibraryOpen(open, focus = false) {
    $('flashcards-workspace').classList.toggle('is-library-open', open);
    $('toggle-pools').setAttribute('aria-expanded', String(open));
    if (focus) $('active-pool-title').focus({ preventScroll: true });
  }
  function renderPools() {
    const filtered = filteredPools();
    poolPage = Math.min(poolPage, Math.max(0, Math.ceil(filtered.length / POOL_PAGE_SIZE) - 1));
    $('pools-list').replaceChildren(); $('pools-count').textContent = `${pools.size} wczytanych`;
    for (const pool of filtered.slice(poolPage * POOL_PAGE_SIZE, (poolPage + 1) * POOL_PAGE_SIZE)) {
      const item = button('', () => void openPool(pool), `flashcards-pool-item${active?.key === pool.key ? ' is-active' : ''}`);
      item.setAttribute('aria-current', String(active?.key === pool.key));
      item.append(node('strong', pool.title || pool.deckId), node('small', pool.repositoryLabel || pool.repositoryId));
      $('pools-list').append(item);
    }
    if (!filtered.length && !moreBusy) $('pools-list').append(node('p', 'Brak pasujących pul na wczytanych stronach.', 'flashcards-empty-card'));
    $('pools-more').hidden = !cursor && !catalogFailed && (poolPage + 1) * POOL_PAGE_SIZE >= filtered.length;
    $('pools-more').disabled = moreBusy; $('pools-previous').disabled = moreBusy || poolPage === 0;
    $('pools-more').textContent = catalogFailed ? 'Ponów pobranie' : 'Następne →';
  }
  async function loadMore(reset = false) {
    if ((!reset && moreBusy) || !owned()) return;
    if (!reset && !catalogFailed && (poolPage + 1) * POOL_PAGE_SIZE < filteredPools().length) { poolPage++; renderPools(); return; }
    const current = ++catalogSequence;
    if (reset) { pools.clear(); cursor = null; poolPage = 0; }
    moreBusy = true; catalogFailed = false; renderPools(); $('pools-status').textContent = 'Wczytywanie bibliotek…';
    try {
      const result = await root.ChemProgress.studyRequest('GET', null, { view: 'study-catalog', ...($('pool-repository').value ? { repo: $('pool-repository').value } : {}), ...(cursor ? { cursor } : {}) });
      if (!owned() || current !== catalogSequence) return;
      const repositorySelect = $('pool-repository'), previous = repositorySelect.value;
      if (result.repositories) {
        const all = node('option', 'Wszystkie biblioteki'); all.value = ''; repositorySelect.replaceChildren(all);
        for (const repo of result.repositories) { const option = node('option', repo.label); option.value = repo.id; repositorySelect.append(option); }
        repositorySelect.value = previous;
      }
      const hadPools = pools.size > 0;
      for (const pool of result.decks || []) addPool(pool);
      cursor = result.cursor;
      if (!reset && hadPools) poolPage++;
      $('pools-status').textContent = cursor ? 'Kolejne pule i biblioteki pobierzesz przyciskiem „Następne”. Wyszukiwanie obejmuje wczytane pule.' : 'Wczytano wszystkie dostępne pule z wybranych bibliotek.';
    } catch (_) {
      if (current !== catalogSequence || !owned()) return;
      catalogFailed = true; $('pools-status').textContent = 'Nie udało się pobrać tej strony biblioteki. Ponów pobranie.';
    } finally { if (current === catalogSequence && owned()) { moreBusy = false; renderPools(); } }
  }
  function clearCards() { $('cards-container').querySelectorAll('.flashcards-detail-body').forEach(body => body.dispose?.()); root.MathJax?.typesetClear?.([$('cards-container')]); $('cards-container').replaceChildren(); }
  async function loadPoolDefinition(pool, current) {
    poolRequest?.abort();
    const controller = new root.AbortController(); poolRequest = controller;
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = root.setTimeout(() => { reject(new Error('Pobieranie puli trwa zbyt długo. Spróbuj ponownie.')); controller.abort(); }, 30_000);
      controller.signal.addEventListener('abort', () => reject(new Error('Pobieranie anulowano.')), { once: true });
    });
    try {
      return await Promise.race([deadline, (async () => {
        const token = await root.ChemAuth.getAccessToken();
        if (controller.signal.aborted || current !== sequence || !owned()) throw new Error('Pobieranie anulowano.');
        const response = await root.fetch(`/.netlify/functions/quiz?${new URLSearchParams({ repo: pool.repositoryId, quiz: pool.deckId })}`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error === 'SEQUENCE_LOCKED' ? 'Ta pula wymaga ukończenia wcześniejszych materiałów.' : 'Pula jest niedostępna lub została wyłączona.');
        return payload;
      })()]);
    } finally { root.clearTimeout(timer); if (poolRequest === controller) poolRequest = null; }
  }
  async function openPool(pool) {
    if (busy || !owned()) return;
    if (data?.client.pending) { status('Najpierw ponów zapis oczekujących zmian.'); return; }
    const current = ++sequence;
    resetFilters();
    data?.client.dispose(); data?.images.clear(); data = null; active = pool;
    selected.clear(); lastSelected = ''; page = 0; clearCards(); controls(); renderPools();
    $('cards-result-count').textContent = ''; $('cards-container').setAttribute('aria-busy', 'true');
    $('active-pool-title').textContent = pool.title || pool.deckId; $('active-pool-desc').textContent = 'Wczytywanie puli…';
    $('pool-stats-strip').replaceChildren(); $('btn-study-pool').href = studyLink(pool);
    let client;
    try {
      const payload = await loadPoolDefinition(pool, current);
      const quiz = payload.quiz;
      if (quiz?.mode !== 'deck') throw new Error('Ten materiał jest zwykłym quizem. Otwórz go w module Quiz.');
      if (current !== sequence || !owned()) return;
      if (payload.repositoryId && payload.repositoryId !== pool.repositoryId) {
        pools.delete(pool.key); addPool({ ...pool, repositoryId: payload.repositoryId });
        pool = pools.get(key(payload.repositoryId, pool.deckId)); active = pool; renderPools();
      }
      client = root.ChemStudyClient.connect(pool.repositoryId, pool.deckId);
      await client.load(true);
      if (current !== sequence || !owned()) { client.dispose(); return; }
      const readImage = (reference, mediaRepositoryId, variant = '') => root.ChemContentLibrary.readMediaBlob({ reference, repositoryId: mediaRepositoryId || payload.repositoryId || pool.repositoryId,
        scope: reference.startsWith('assets/shared/') ? 'shared' : 'local', materialKind: reference.startsWith('assets/shared/') ? '' : 'quiz', materialId: reference.startsWith('assets/shared/') ? '' : pool.deckId, ...(variant ? { variant } : {}) });
      const images = rich.imageCache(readImage, (ref, repo) => readImage(ref, repo, 'thumbnail'));
      data = { quiz, cards: scheduler.cards(quiz.questions), client, images, askAi: rich.aiClient({ repositoryId: pool.repositoryId, quizId: pool.deckId }) };
      client.onStatus((s) => { if (current !== sequence) return; status(s.error || (s.pending ? `Oczekuje na zapis: ${s.pending}.` : !s.enabled ? 'Zapisywanie postępu jest wyłączone.' : '')); $('retry-save').hidden = !s.pending; controls(); });
      $('filter-pills').querySelector('[data-filter="ai"]').hidden = !data.cards.some(c => c.aiHelpEnabled);
      $('active-pool-title').textContent = quiz.metadata.title; $('active-pool-desc').textContent = quiz.metadata.description || 'Rozwiń kartę, by zajrzeć do środka. Shift + klik zaznacza zakres.';
      const url = new URL(root.location.href); url.searchParams.set('repo', pool.repositoryId); url.searchParams.set('quiz', pool.deckId); root.history.replaceState(null, '', url);
      $('btn-study-pool').href = studyLink(pool); renderCards();
      setLibraryOpen(false, root.matchMedia?.('(max-width: 700px)').matches);
    } catch (error) {
      if (current !== sequence || !owned()) return;
      client?.dispose(); $('active-pool-desc').textContent = error.message;
      $('cards-container').append(button('Spróbuj ponownie', () => void openPool(pool)));
    } finally { if (current === sequence) $('cards-container').setAttribute('aria-busy', 'false'); }
  }
  function controls() {
    const ready = Boolean(data) && !busy && owned(), pending = data?.client.pending > 0;
    $('btn-reset-selected').disabled = !ready || !data.client.canReset || ![...selected].some((id) => data.client.records[id]?.attempts) || pending;
    $('btn-reset-whole-pool').disabled = !ready || !data.client.canReset || pending;
    $('btn-study-selected').disabled = !ready || !selected.size || pending;
    $('btn-select-all').disabled = $('btn-select-page').disabled = !ready;
    $('btn-clear-selection').disabled = !ready || !selected.size;
    $('bulk-selected-label').textContent = `Zaznaczono: ${selected.size}`;
    $('btn-study-selected').textContent = `Ucz się wybranych (${selected.size})`;
    $('btn-study-pool').setAttribute('aria-disabled', String(!ready || pending));
    $('btn-study-order-toggle').disabled = !ready || pending;
    $('session-card-limit').disabled = $('session-limit-reset').disabled = !ready;
    $('bulk-bar').classList.toggle('has-selection', selected.size > 0);
    $('session-options-summary').textContent = `${$('btn-study-order-toggle').dataset.order === 'shuffle' ? 'Losowo' : 'Po kolei'} · ${$('session-card-limit').value ? `do ${$('session-card-limit').value} kart` : 'wszystkie karty'}`;
  }
  function syncSelection() {
    for (const row of $('cards-container').querySelectorAll('.flashcards-card-row')) row.querySelector('input').checked = selected.has(row.dataset.cardId);
    const filtered = data?.cards.filter(matches) || [];
    $('btn-select-all').textContent = filtered.length && filtered.every(c => selected.has(c.studyKey)) ? 'Odznacz pasujące' : `Zaznacz pasujące (${filtered.length})`;
    controls();
  }
  function refreshSessionLinks() {
    if (active) {
      $('btn-study-pool').href = studyLink(active);
      for (const row of $('cards-container').querySelectorAll('.flashcards-card-row')) row.querySelector('.flashcards-row-actions a').href = studyLink(active, { cards: row.dataset.cardId });
    }
    controls();
  }
  function badge(c) {
    const r = data.client.records[c.studyKey];
    if (!r?.attempts) return ['Nowa', 'new'];
    if (r.lastGrade === 1) return ['Do ponownej nauki', 'hard'];
    if (r.lastGrade === 2) return ['Trudna', 'hard'];
    if (scheduler.matches(r, 'due', data.client.now())) return ['Do powtórki', 'due'];
    return r.interval >= 3 ? ['Zapamiętana', 'learned'] : ['W nauce', 'learning'];
  }
  const detail = c => rich.cardDetail(c, data.images.get, data.askAi);
  const collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
  function resetFilters() {
    root.clearTimeout(searchTimer);
    page = 0; query = ''; filter = 'all'; lastSelected = '';
    $('card-search-scope').value = 'all';
    $('card-sort').value = 'original'; $('card-search-input').value = '';
    for (const pill of $('filter-pills').children) {
      pill.classList.toggle('is-active', pill.dataset.filter === 'all');
      pill.setAttribute('aria-pressed', String(pill.dataset.filter === 'all'));
    }
    $('card-clear-filters').hidden = true;
  }
  function orderedCards() {
    const cards = data.cards.filter(matches), order = $('card-sort').value;
    if (order === 'original') return cards;
    const value = card => {
      const record = data.client.records[card.studyKey];
      if (order === 'title') return caption(card);
      if (order === 'attempts') return -(record?.attempts || 0);
      const time = Date.parse(record?.dueAt);
      return Number.isFinite(time) ? time : Infinity;
    };
    return cards.map(card => ({ card, key: value(card) }))
      .sort((a, b) => order === 'title' ? collator.compare(a.key, b.key) : a.key - b.key)
      .map(item => item.card);
  }
  function renderCards() {
    if (!data || !owned()) return;
    const owner = data;
    const filtered = orderedCards();
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
    const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    // Keep open previews, in-flight images and AI conversations on cards that stay visible.
    const retained = new Map();
    const ids = new Set(visible.map(card => card.studyKey));
    for (const row of $('cards-container').querySelectorAll('.flashcards-card-row')) {
      const body = row.querySelector('details[open] > .flashcards-detail-body');
      if (body && ids.has(row.dataset.cardId)) {
        retained.set(row.dataset.cardId, body);
        body.remove();
      }
    }
    clearCards();
    const totals = scheduler.stats(data.cards, data.client.records, data.client.now());
    $('pool-stats-strip').replaceChildren(...[['Wszystkie karty', totals.total], ['Do powtórki', totals.due], ['Nowe', totals.new], ['Trudne', totals.hard], ['Poprawne próby', `${totals.correct}/${totals.attempts}`]].map(([label, value]) => {
      const metric = node('span', null, 'flashcards-stat'); metric.append(node('strong', value), node('small', label)); return metric;
    }));
    $('card-clear-filters').hidden = !query && filter === 'all' && $('card-search-scope').value === 'all' && $('card-sort').value === 'original';
    $('cards-result-count').textContent = filtered.length ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, filtered.length)} z ${filtered.length}` : 'Brak wyników';
    $('btn-select-all').textContent = filtered.length && filtered.every((c) => selected.has(c.studyKey)) ? 'Odznacz pasujące' : `Zaznacz pasujące (${filtered.length})`;
    for (const c of visible) {
      const row = node('article', null, 'flashcards-card-row'); row.dataset.cardId = c.studyKey;
      const check = node('input'); check.type = 'checkbox'; check.checked = selected.has(c.studyKey); check.disabled = busy;
      check.setAttribute('aria-label', `Zaznacz: ${caption(c)}`);
      check.addEventListener('click', (event) => {
        const from = filtered.findIndex((q) => q.studyKey === lastSelected), to = filtered.indexOf(c);
        const targets = event.shiftKey && from >= 0 ? filtered.slice(Math.min(from, to), Math.max(from, to) + 1) : [c];
        targets.forEach((q) => check.checked ? selected.add(q.studyKey) : selected.delete(q.studyKey)); lastSelected = c.studyKey;
        syncSelection();
      });
      const details = node('details'), summary = node('summary'); const [label, cls] = badge(c);
      summary.append(node('span', caption(c), 'flashcards-row-title'), node('span', label, `flashcards-stat-badge flashcards-badge-${cls}`)); details.append(summary);
      if (c.aiHelpEnabled === true) summary.querySelector('.flashcards-row-title').append(node('small', 'AI', 'flashcards-ai-label'));
      if (retained.has(c.studyKey)) {
        details.open = true;
        details.append(retained.get(c.studyKey));
      }
      details.addEventListener('toggle', () => {
        if (!details.isConnected || data !== owner || !owned()) return;
        if (details.open && details.children.length === 1) details.append(detail(c));
        else if (!details.open && details.children.length > 1) { details.lastElementChild.dispose?.(); root.MathJax?.typesetClear?.([details]); details.lastElementChild.remove(); }
      });
      const actions = node('div', null, 'flashcards-row-actions'), learn = node('a', 'Ucz się'); learn.href = studyLink(active, { cards: c.studyKey });
      learn.addEventListener('click', (event) => { if (busy || data.client.pending) event.preventDefault(); });
      const reset = button('Resetuj', () => void resetCards([c.studyKey]), 'flashcards-card-reset-btn'); reset.disabled = busy || !data.client.canReset || !data.client.records[c.studyKey]?.attempts || data.client.pending > 0;
      actions.append(learn, reset);
      if(window.ChemNotebook && data.client.notebookRef) actions.append(window.ChemNotebook.button(data.client.notebookRef(c.studyKey)));
      if (c.contactEnabled && data.client.notebookRef && window.ChemMessages) {
        actions.append(window.ChemMessages.button(data.client.notebookRef(c.studyKey), c.front?.text || c.prompt));
      }
      row.append(check, details, actions); $('cards-container').append(row);
    }
    if (!filtered.length) $('cards-container').append(node('p', 'Brak kart pasujących do filtra.', 'flashcards-empty-card'));
    const paging = node('nav', null, 'flashcards-paging'); paging.setAttribute('aria-label', 'Strony fiszek');
    const prev = button('← Poprzednie', () => { page--; renderCards(); }), next = button('Następne →', () => { page++; renderCards(); });
    prev.disabled = page === 0; next.disabled = (page + 1) * PAGE_SIZE >= filtered.length;
    paging.append(prev, node('span', `Strona ${page + 1}/${Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))} · ${filtered.length} kart`), next); $('cards-container').append(paging); controls();
  }
  async function resetCards(ids) {
    if (busy || !data?.client.canReset || data.client.pending || !owned()) return;
    ids = ids.filter((id) => data.client.records[id]?.attempts);
    if (!ids.length) return;
    if (!root.confirm(`Wyzerować postęp ${ids.length} ${ids.length === 1 ? 'karty' : 'kart'}? Pozostałe karty zachowają postęp.`)) return;
    busy = true; renderCards();
    try {
      for (let offset = 0; offset < ids.length; offset += 20) { await data.client.resetCards(ids.slice(offset, offset + 20)); ids.slice(offset, offset + 20).forEach((id) => selected.delete(id)); }
      status('Zresetowano wybrane karty.');
    } catch (error) { status(error.message || 'Nie udało się zapisać resetu. Ponów zapis.'); }
    finally { busy = false; renderCards(); }
  }
  $('btn-reset-selected').addEventListener('click', () => void resetCards([...selected]));
  $('btn-reset-whole-pool').addEventListener('click', async () => {
    if (busy || !data?.client.canReset || data.client.pending || !owned() || !root.confirm('Wyzerować postęp całej puli?')) return;
    busy = true; controls();
    try { await root.ChemProgress.reset(`quiz:${active.repositoryId}:${active.deckId}`); busy = false; await openPool(active); status('Postęp puli został wyzerowany.'); }
    catch (error) { status(error.message); }
    finally { busy = false; controls(); }
  });
  $('retry-save').addEventListener('click', async () => { if (busy || !data || !owned()) return; busy = true; controls(); try { await data.client.flush(); } catch (_) {} finally { busy = false; renderCards(); } });
  $('btn-select-all').addEventListener('click', () => {
    if (!data) return; const filtered = data.cards.filter(matches), all = filtered.every((c) => selected.has(c.studyKey));
    filtered.forEach((c) => all ? selected.delete(c.studyKey) : selected.add(c.studyKey)); syncSelection();
  });
  $('btn-select-page').addEventListener('click', () => { if (data) { orderedCards().slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).forEach((c) => selected.add(c.studyKey)); syncSelection(); } });
  $('btn-clear-selection').addEventListener('click', () => { selected.clear(); lastSelected = ''; syncSelection(); });
  $('btn-study-selected').addEventListener('click', () => {
    if (!selected.size || !owned() || busy || data.client.pending) return;
    try {
      const token = root.crypto.randomUUID();
      root.sessionStorage.setItem('chem.study.selection', JSON.stringify({ token, userId: ownerId, repo: active.repositoryId, quiz: active.deckId, expiresAt: Date.now() + 30 * 60000, cards: [...selected] }));
      root.location.assign(studyLink(active, { selection: token }));
    } catch (_) { status('Nie można zapisać wyboru kart w przeglądarce. Włącz pamięć sesji i spróbuj ponownie.'); }
  });
  $('btn-study-pool').addEventListener('click', (event) => { if (!data || busy || data.client.pending) event.preventDefault(); });
  $('btn-study-order-toggle').addEventListener('click', () => { const b = $('btn-study-order-toggle'); b.dataset.order = b.dataset.order === 'shuffle' ? 'sequential' : 'shuffle'; b.textContent = b.dataset.order === 'shuffle' ? 'Losowo' : 'Po kolei'; b.setAttribute('aria-pressed', String(b.dataset.order === 'shuffle')); refreshSessionLinks(); });
  $('session-card-limit').addEventListener('change', () => {
    const input = $('session-card-limit');
    if (input.value && (!Number.isInteger(Number(input.value)) || Number(input.value) < 1 || Number(input.value) > 10000)) { input.value = ''; status('Wpisz liczbę od 1 do 10 000; puste pole oznacza brak limitu.'); }
    refreshSessionLinks();
  });
  $('session-limit-reset').addEventListener('click', () => { $('session-card-limit').value = ''; refreshSessionLinks(); });
  $('toggle-pools').addEventListener('click', () => setLibraryOpen(!$('flashcards-workspace').classList.contains('is-library-open')));
  $('pool-search-input').addEventListener('input', () => { poolPage = 0; renderPools(); });
  $('pool-repository').addEventListener('change', () => void loadMore(true));
  $('pools-previous').addEventListener('click', () => { if (!moreBusy && poolPage > 0) { poolPage--; renderPools(); } });
  $('card-sort').addEventListener('change', () => { page = 0; lastSelected = ''; renderCards(); });
  $('card-clear-filters').addEventListener('click', () => { resetFilters(); renderCards(); $('card-search-input').focus(); });
  function searchCards() {
    root.clearTimeout(searchTimer);
    query = normalizeSearch($('card-search-input').value);
    page = 0;
    renderCards();
  }
  $('card-search-scope').addEventListener('change', searchCards);
  $('card-search-input').addEventListener('input', () => {
    root.clearTimeout(searchTimer);
    searchTimer = root.setTimeout(searchCards, 150);
  });
  $('card-search-input').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !data) return;
    event.preventDefault();
    searchCards();
    const first = $('cards-container').querySelector('.flashcards-card-row details');
    if (first) { first.open = true; first.querySelector('summary').focus(); }
  });
  $('filter-pills').addEventListener('click', (event) => { const pill = event.target.closest('[data-filter]'); if (!pill) return; filter = pill.dataset.filter; page = 0; for (const b of $('filter-pills').children) { b.classList.toggle('is-active', b === pill); b.setAttribute('aria-pressed', String(b === pill)); } renderCards(); });
  $('pools-more').addEventListener('click', () => void loadMore());
  $('theme-toggle').addEventListener('click', () => { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; try { root.localStorage.setItem('chem.theme', next); } catch (_) {} });
  root.addEventListener('chem-auth-user-changed', (event) => {
    if (!ownerId || (event.detail?.authenticated === true && owned())) return;
    sequence++; catalogSequence++; poolRequest?.abort(); data?.client.stop(); data?.images.clear(); data = null; pools.clear(); selected.clear(); clearCards(); $('pools-list').replaceChildren();
    $('flashcards-workspace').hidden = true; $('flashcards-error').hidden = false; $('flashcards-error-message').textContent = 'Sesja konta się zmieniła. Zaloguj się i odśwież stronę.';
  });
  async function init() {
    const auth = await window.ChemAuth.ready;
    if (!auth?.authenticated || !auth.session?.ok || !root.ChemAuth.getUser()?.id) throw new Error('Zaloguj się na konto z dostępem do kursu.');
    ownerId = root.ChemAuth.getUser().id;
    await loadMore(true); if (!owned()) return;
    const requested = params.get('quiz') || params.get('deck'), repo = params.get('repo') || 'default';
    if (requested) addPool({ repositoryId: repo, deckId: requested, title: pools.get(key(repo, requested))?.title || requested });
    $('flashcards-loading').hidden = true; $('flashcards-error').hidden = true; $('flashcards-workspace').hidden = false; renderPools(); controls();
    const first = pools.get(key(repo, requested)) || pools.values().next().value;
    if (first) await openPool(first); else { setLibraryOpen(true); $('active-pool-title').textContent = 'Wybierz pulę do nauki'; $('active-pool-desc').textContent = 'Wybierz bibliotekę lub wczytaj kolejną stronę pul. Dostępne są opublikowane, aktywne pule z Twoich kursów.'; }
  }
  init().catch((error) => { $('flashcards-loading').hidden = true; $('flashcards-workspace').hidden = true; $('flashcards-error').hidden = false; $('flashcards-error-message').textContent = error.message; });
})(window);
