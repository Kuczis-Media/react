'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const base = path.join(__dirname, '../public/members/module/chat');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(base, 'script.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const token = 'context-safe-123', key = `chem.lesson-ai-context.${token}`;
const record = (extra = {}) => ({ context: 'Własne wskazówki.\n\nDane bieżącego slajdu: pH = 7.', title: 'Równowaga', createdAt: Date.now(), ...extra });

async function chat(t, { url = `https://course.test/members/module/chat/?lesson_context=${token}`, local = new Map(), session = new Map(), entry = null, userId = 'student-1', blocked = {} } = {}) {
  const errors = [], output = new VirtualConsole(); output.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: output });
  t.after(() => { dom.window.close(); assert.deepEqual(errors, []); });
  const w = dom.window, d = w.document, calls = []; let activeUserId = userId;
  if (entry) w.history.replaceState(entry, '', url);
  for (const [name, storage] of [['localStorage', local], ['sessionStorage', session]]) {
    Object.defineProperty(w, name, { value: {
      getItem: key => { if (blocked[name]?.read) throw Error('Storage unavailable'); return storage.get(key) || null; },
      setItem: (key, value) => { if (blocked[name]?.write) throw Error('Storage full'); if (!blocked[name]?.drop) storage.set(key, value); },
      removeItem: key => { if (blocked[name]?.remove) throw Error('Storage unavailable'); storage.delete(key); }
    } });
  }
  w.scrollTo = () => {};
  w.ChemAuth = { ready: Promise.resolve({ authenticated: true, session: { ok: true } }), getAccessToken: async () => 'fixture', getUser: () => ({ id: activeUserId }) };
  w.ChemPromptLoader = { parsePromptRequest: () => null };
  w.fetch = async (url, options) => {
    if (url.includes('ai-usage')) return { ok: true, json: async () => ({ visible: false }) };
    calls.push({ url, body: JSON.parse(options.body) });
    return url.endsWith('chat-stream') ? { ok: false, status: 503, json: async () => ({ error: 'STREAM_OFFLINE' }) }
      : { ok: true, json: async () => ({ text: 'Wyjaśnienie.' }) };
  };
  w.eval(script); await tick(); await tick();
  return { w, d, calls, local, session, switchUser: id => { activeUserId = id; }, send: async () => {
    d.querySelector('.prompt-input').value = 'Wyjaśnij reakcję.';
    d.querySelector('.prompt-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    for (let i = 0; i < 50 && d.querySelector('.prompt-input').disabled; i++) await tick();
    await tick();
  } };
}

test('reload restores the exact active lesson context after its cross-tab handoff has been consumed', async t => {
  const value = record(), local = new Map([[key, JSON.stringify(value)]]), session = new Map();
  const first = await chat(t, { local, session });
  assert.equal(first.w.location.search, `?lesson_context=${token}`); assert.equal(local.has(key), false);
  const next = await chat(t, { url: first.w.location.href, entry: first.w.history.state, local, session });
  await next.send(); assert.equal(next.calls.length, 2);
  for (const call of next.calls) assert.deepEqual(call.body.lessonContext, { context: value.context, title: value.title });
  assert.equal(next.d.getElementById('lesson-context-status').dataset.state, 'active');
  assert.equal(next.d.getElementById('lesson-context-active').hidden, false);
  assert.match(next.d.getElementById('lesson-context-active').textContent, /Równowaga/);
});

test('missing context blocks both transports until an explicit retry successfully reads the material', async t => {
  const h = await chat(t); await h.send();
  assert.equal(h.calls.length, 0); assert.equal(h.d.getElementById('send-prompt-btn').disabled, true);
  assert.equal(h.d.getElementById('lesson-context-status').dataset.state, 'error');
  assert.equal(h.w.location.search, `?lesson_context=${token}`, 'A failed handoff remains recoverable');
  h.local.set(key, JSON.stringify(record())); h.d.getElementById('lesson-context-retry').click();
  await h.send(); assert.equal(h.calls.length, 2); assert.match(h.calls[0].body.lessonContext.context, /pH = 7/);
});

test('a context from another account cannot be restored and general chat requires an explicit action', async t => {
  const local = new Map([[key, JSON.stringify(record())]]), session = new Map();
  const first = await chat(t, { local, session });
  const other = await chat(t, { url: first.w.location.href, entry: first.w.history.state, local, session, userId: 'student-2' });
  await other.send(); assert.equal(other.calls.length, 0);
  other.d.getElementById('lesson-context-general').click(); await other.send();
  assert.equal(other.calls.length, 2); assert.equal(other.calls[0].body.lessonContext, null);
  assert.equal(other.w.history.state?.nextmedLessonContext, undefined);
  assert.equal(other.w.location.search, '');
  assert.equal(other.d.getElementById('lesson-context-status').dataset.state, 'inactive');
  assert.equal(other.d.getElementById('lesson-context-active').hidden, true);
});

test('a new ordinary chat never inherits a lesson context from a different history entry', async t => {
  const local = new Map([[key, JSON.stringify(record())]]), session = new Map();
  await chat(t, { local, session });
  const normal = await chat(t, { url: 'https://course.test/members/module/chat/', local, session });
  await normal.send(); assert.equal(normal.calls[0].body.lessonContext, null);
  assert.equal(normal.d.getElementById('lesson-context-status').hidden, true);
});

test('blocked handoff storage is visible and retry preserves the typed question', async t => {
  const blocked = { localStorage: { read: true } };
  const h = await chat(t, { local: new Map([[key, JSON.stringify(record())]]), blocked });
  h.d.querySelector('.prompt-input').value = 'Moje pytanie pozostaje.';
  h.d.querySelector('.prompt-form').dispatchEvent(new h.w.Event('submit', { cancelable: true }));
  assert.equal(h.calls.length, 0); assert.equal(h.d.querySelector('.prompt-input').value, 'Moje pytanie pozostaje.');
  blocked.localStorage.read = false; h.d.getElementById('lesson-context-retry').click();
  assert.equal(h.d.getElementById('send-prompt-btn').disabled, false);
  assert.equal(h.d.querySelector('.prompt-input').value, 'Moje pytanie pozostaje.');
});

test('a blocked session write keeps the original handoff and communicates its reload limitation', async t => {
  const local = new Map([[key, JSON.stringify(record())]]), blocked = { sessionStorage: { write: true } };
  const h = await chat(t, { local, blocked });
  assert.equal(local.has(key), true); assert.equal(h.w.location.search, `?lesson_context=${token}`);
  assert.match(h.d.getElementById('lesson-context-status').textContent, /nie pozwala zachować/);
  await h.send(); assert.match(h.calls[0].body.lessonContext.context, /pH = 7/);
});

for (const [name, value, suffix] of [
  ['expired', record({ createdAt: Date.now() - 11 * 60_000 }), ''],
  ['oversize', record({ context: 'x'.repeat(48_001) }), ''],
  ['malformed', 'broken JSON', ''],
  ['duplicate token', record(), `&lesson_context=${token}`]
]) test(`invalid ${name} handoff never sends an uncontextualized request`, async t => {
  const h = await chat(t, { url: `https://course.test/members/module/chat/?lesson_context=${token}${suffix}`, local: new Map([[key, typeof value === 'string' ? value : JSON.stringify(value)]]) });
  await h.send(); assert.equal(h.calls.length, 0); assert.equal(h.d.getElementById('lesson-context-status').dataset.state, 'error');
});


test('a silently discarded session copy never consumes the only handoff record', async t => {
  const local = new Map([[key, JSON.stringify(record())]]), blocked = { sessionStorage: { drop: true } };
  const h = await chat(t, { local, blocked });
  assert.equal(local.has(key), true);
  assert.match(h.d.getElementById('lesson-context-status').textContent, /nie pozwala zachować/);
  await h.send(); assert.match(h.calls[0].body.lessonContext.context, /pH = 7/);
});


for (const mode of ['write', 'drop']) test(`owned handoff remains bound to its account after a failed session ${mode}`, async t => {
  const local = new Map([[key, JSON.stringify(record({ userId: 'student-1' }))]]), blocked = { sessionStorage: { [mode]: true } };
  const owner = await chat(t, { local, blocked }); await owner.send();
  assert.match(owner.calls[0].body.lessonContext.context, /pH = 7/); assert.equal(local.has(key), true);
  const other = await chat(t, { local, blocked, userId: 'student-2' }); await other.send();
  assert.equal(other.calls.length, 0); assert.equal(local.has(key), true);
  assert.equal(other.d.getElementById('lesson-context-status').dataset.state, 'error');
});

test('changing accounts before sending never reuses the previous user material', async t => {
  const h = await chat(t, { local: new Map([[key, JSON.stringify(record({ userId: 'student-1' }))]]) });
  h.switchUser('student-2'); await h.send();
  assert.equal(h.calls.length, 0); assert.equal(h.d.getElementById('lesson-context-status').dataset.state, 'error');
});

test('changing accounts while refreshing the access token never dispatches either transport', async t => {
  const h = await chat(t, { local: new Map([[key, JSON.stringify(record({ userId: 'student-1' }))]]) });
  h.w.ChemAuth.getAccessToken = async () => { h.switchUser('student-2'); return 'new-user-token'; };
  await h.send(); assert.equal(h.calls.length, 0);
  assert.equal(h.d.getElementById('lesson-context-status').dataset.state, 'error');
});
