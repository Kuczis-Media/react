(function exposeExamClient(root) {
  'use strict';
  const ENDPOINT = '/.netlify/functions/exam';
  const SECURITY_EVENT_TYPES = new Set(['refresh', 'leave', 'resume', 'visibility_hidden', 'visibility_visible', 'window_blur', 'window_focus', 'fullscreen_enter', 'fullscreen_exit', 'connection_offline', 'connection_online', 'cursor_leave', 'copy', 'paste', 'context_menu']);
  const eventQueues = new Set();
  let cachedAuthorization = null;
  const accountId = () => String(root.ChemAuth?.getUser?.()?.id || '');

  function failure(code) { return Object.assign(new Error(code), { code }); }

  async function token(forceRefresh) {
    const owner = accountId();
    const value = await root.ChemAuth?.getAccessToken?.({ forceRefresh: Boolean(forceRefresh) });
    if (!value) throw new Error('AUTH_REQUIRED');
    if (owner !== accountId()) throw failure('AUTH_CHANGED');
    let expiresAt = Date.now() + 60_000;
    try { const payload = JSON.parse(root.atob(value.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (Number.isFinite(payload.exp)) expiresAt = payload.exp * 1000; } catch (_) {}
    cachedAuthorization = { owner, value, expiresAt };
    return value;
  }

  function keepaliveToken() {
    if (!cachedAuthorization || cachedAuthorization.owner !== accountId() || cachedAuthorization.expiresAt <= Date.now() + 5_000) throw failure('EXAM_AUTH_NOT_CACHED');
    return cachedAuthorization.value;
  }

  async function request(params, options = {}) {
    const url = new URL(ENDPOINT, root.location.origin);
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== '' && value != null) url.searchParams.set(key, String(value));
    });
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = root.setTimeout(() => { controller.abort(); reject(failure('EXAM_TIMEOUT')); }, 12_000);
    });
    const operation = async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        // pagehide cannot wait for Identity refresh. Leave the persisted queue
        // for the next visit when no recently authenticated token is available.
        const accessToken = options.keepalive ? keepaliveToken() : await token(options.forceRefresh || attempt > 0);
        if (controller.signal.aborted) throw failure('EXAM_TIMEOUT');
        let response;
        try {
          response = await root.fetch(url, {
            method: options.method || 'GET', signal: controller.signal,
            credentials: 'same-origin', cache: 'no-store', keepalive: Boolean(options.keepalive),
            headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`,
              ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
            ...(options.body ? { body: JSON.stringify(options.body) } : {})
          });
        } catch { throw failure(controller.signal.aborted ? 'EXAM_TIMEOUT' : 'EXAM_UNAVAILABLE'); }
        const payload = await response.json().catch(() => ({}));
        if (controller.signal.aborted) throw failure('EXAM_TIMEOUT');
        if (!response.ok) {
          if (response.status === 401 && !options.keepalive && !options.forceRefresh && attempt === 0) continue;
          const error = failure(payload.error || 'EXAM_UNAVAILABLE');
          error.status = response.status; error.payload = payload; throw error;
        }
        return payload;
      }
    };
    try {
      return await Promise.race([operation(), deadline]);
    } finally { root.clearTimeout(timer); }
  }

  function reference(input) {
    return {
      repo: input.repositoryId || 'default',
      exam: input.examId,
      ...(input.materialId ? { material: input.materialId } : {})
    };
  }

  function securityDetails(details) {
    const safe = {};
    if (!details || typeof details !== 'object' || Array.isArray(details)) return safe;
    Object.entries(details).slice(0, 12).forEach(([key, value]) => {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) return;
      if (typeof value === 'string') safe[key] = value.slice(0, 200);
      else if (typeof value === 'boolean' || Number.isFinite(value)) safe[key] = value;
    });
    return safe;
  }

  function createSecurityQueue(input, hooks = {}) {
    const owner = accountId(), scope = { repositoryId: input.repositoryId || 'default', examId: input.examId, attemptId: input.attemptId, preview: Boolean(input.preview) };
    const storageKey = `chemdisk.exam.events.v1:${encodeURIComponent(owner)}:${scope.repositoryId}:${scope.examId}:${scope.attemptId}`;
    let events = [], inFlight = null, retryTimer = 0, retryFailures = 0, stopped = false;
    const current = () => !stopped && accountId() === owner;
    const store = () => {
      try { if (events.length) root.localStorage.setItem(storageKey, JSON.stringify({ version: 1, events })); else root.localStorage.removeItem(storageKey); } catch (_) {}
    };
    try {
      const saved = JSON.parse(root.localStorage.getItem(storageKey) || 'null');
      if (saved?.version === 1 && Array.isArray(saved.events)) events = saved.events.filter(event => event && SECURITY_EVENT_TYPES.has(event.eventType)
        && /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/.test(event.eventId || '') && Number.isFinite(Date.parse(event.occurredAt))).slice(-500)
        .map(event => ({ eventId: event.eventId, eventType: event.eventType, occurredAt: new Date(event.occurredAt).toISOString(), details: securityDetails(event.details) }));
    } catch (_) {}
    const queue = {
      append(eventType, details = {}) {
        if (!current() || !SECURITY_EVENT_TYPES.has(eventType)) return false;
        const eventId = root.crypto?.randomUUID?.() || `event-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        events.push({ eventId, eventType, occurredAt: new Date(hooks.now?.() ?? Date.now()).toISOString(), details: securityDetails(details) });
        events = events.slice(-500); store();
        return eventId;
      },
      flush({ keepalive = false } = {}) {
        if (!current() || !events.length || root.navigator?.onLine === false) return Promise.resolve(false);
        if (inFlight && !keepalive) return inFlight;
        root.clearTimeout(retryTimer); retryTimer = 0;
        const batch = events.slice(0, 20);
        const captured = hooks.captureAnswers?.(batch) || null, answers = captured?.answers || null;
        const body = { attemptId: scope.attemptId, operationId: `events:${batch[0].eventId}:${batch[batch.length - 1].eventId}`, events: batch,
          ...(answers && Object.keys(answers).length ? { answers, revision: captured.revision } : {}) };
        // Audit delivery must remain independent of large answer buffers, also
        // when replaying offline events through an ordinary request. The player
        // saves answers in separate bounded batches and retains recovery copies.
        const bodyLimit = keepalive ? 48_000 : 200 * 1024;
        if (new Blob([JSON.stringify(body)]).size > bodyLimit) { delete body.answers; delete body.revision; }
        const sent = new Set(batch.map(event => event.eventId));
        const request = api.mutate('event', { ...scope, body }, { keepalive }).then(payload => {
          if (!current()) return false;
          const acknowledged = new Set(payload?.eventIds || []);
          if (acknowledged.size) retryFailures = 0;
          events = events.filter(event => !sent.has(event.eventId) || !acknowledged.has(event.eventId)); store();
          hooks.onResponse?.(payload, { captured, answersSent: body.answers !== undefined });
          return acknowledged.size > 0;
        }).catch(() => { retryFailures++; return false; }).finally(() => {
          if (inFlight === request) inFlight = null;
          if (current() && events.length && !keepalive && !retryTimer) retryTimer = root.setTimeout(() => { retryTimer = 0; void queue.flush(); }, Math.min(30_000, 5_000 * 2 ** Math.min(3, Math.max(0, retryFailures - 1))));
        });
        if (!keepalive) inFlight = request;
        return request.then(saved => {
          if (saved && current() && events.length && !keepalive) return queue.flush();
          return saved;
        });
      },
      get pending() { return events.length; },
      accountChanged() { if (!current()) queue.stop(); },
      stop() { stopped = true; root.clearTimeout(retryTimer); eventQueues.delete(queue); }
    };
    eventQueues.add(queue); return queue;
  }

  const api = {
    bootstrap(input) {
      return request({}, {
        method: 'POST',
        body: {
          action: 'bootstrap',
          repositoryId: input.repositoryId || 'default',
          examId: input.examId,
          preview: Boolean(input.preview),
          ...(input.materialId ? { materialId: input.materialId } : {})
        }
      });
    },
    definition(input) { return request({ action: 'definition', ...reference(input), preview: input.preview ? '1' : '' }); },
    attempt(input) { return request({ action: 'attempt', ...reference(input), attemptId: input.attemptId, preview: input.preview ? '1' : '' }); },
    result(input) { return request({ action: 'result', ...reference(input), attemptId: input.attemptId, preview: input.preview ? '1' : '' }); },
    mutate(action, input, options = {}) {
      return request({}, {
        method: 'POST',
        keepalive: options.keepalive,
        body: { action, repositoryId: input.repositoryId || 'default', examId: input.examId, preview: Boolean(input.preview), ...input.body }
      });
    },
    createSecurityQueue,
    flushSecurityQueues(options) { return Promise.all([...eventQueues].map(queue => queue.flush(options))); },
    imageUrl(input, ref) {
      const params = new URLSearchParams({ action: 'image', repo: input.repositoryId || 'default', exam: input.examId, ref });
      if (input.preview) params.set('preview', '1');
      return `${ENDPOINT}?${params}`;
    }
  };
  root.ChemExamClient = api;
  root.addEventListener('chem-auth-user-changed', () => {
    cachedAuthorization = null;
    eventQueues.forEach(queue => queue.accountChanged());
  });
})(window);
