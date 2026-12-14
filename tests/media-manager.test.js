'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const code = fs.readFileSync(path.join(__dirname, '../public/assets/js/media-manager.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const waitFor = async check => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(check(), 'Operation completed');
};
function mockThumbnailCanvas(w) {
  w.createImageBitmap = async () => ({ width: 800, height: 600, close() {} });
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  w.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(new w.Blob(['RIFF1234WEBP'], { type: 'image/webp' })); };
}
const asset = (index, other = {}) => ({ filename: `image-${index}.png`, reference: `assets/shared/image-${index}.png`,
  mimeType: 'image/png', size: 1024, sha: String(index).padStart(40, 'a'), createdAt: new Date(1700000000000 + index * 1000).toISOString(), ...other });
function setup(t, overrides = {}) {
  const dom = new JSDOM('<body></body>', { url: 'https://course.test', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, reads = [], revoked = [], observers = [], calls = [];
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.URL.createObjectURL = () => `blob:${Math.random()}`;
  w.URL.revokeObjectURL = url => revoked.push(url);
  w.confirm = () => true;
  w.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.nodes = []; observers.push(this); }
    observe(node) { this.nodes.push(node); }
    unobserve() {} disconnect() {}
    visible(count = this.nodes.length) { this.callback(this.nodes.slice(0, count).map(target => ({ target, isIntersecting: true }))); }
  };
  w.ChemContentLibrary = {
    repositories: async () => [{ id: 'bio', label: 'Biologia', default: true }, { id: 'chem', label: 'Chemia' }],
    listMedia: async input => { calls.push(input); return [asset(1)]; },
    readMediaBlob: async input => { reads.push(input); return new w.Blob(['image'], { type: 'image/png' }); },
    ...overrides
  };
  w.eval(code);
  t.after(() => { w.document.querySelector('dialog[open]')?.close(); w.close(); });
  return { w, d: w.document, reads, revoked, observers, calls, open: options => w.ChemMediaManager.open({ repositoryId: 'bio', ...options }) };
}

function realLibrary(t) {
  const h = setup(t), catalogs = new Map();
  const fixture = { writes: [], lists: [], writeGate: null, listGates: new Map() };
  const ownerKey = input => JSON.stringify([input.repositoryId || input.repo || '', input.scope, input.materialKind || '', input.materialId || '']);
  fixture.records = input => {
    const key = ownerKey(input);
    if (!catalogs.has(key)) catalogs.set(key, [asset(1, { hasThumbnail: false, reference: `${input.scope === 'shared' ? 'assets/shared' : 'photos'}/image-1.png` })]);
    return catalogs.get(key);
  };
  fixture.replace = (input, entries) => catalogs.set(ownerKey(input), entries);
  h.w.ChemAuth = { getUser: () => ({ id: 'media-fixture' }), getAccessToken: async () => 'fixture-token' };
  h.w.fetch = async (rawUrl, options = {}) => {
    const url = new URL(String(rawUrl)), body = JSON.parse(options.body || '{}');
    if (url.pathname.endsWith('/content-media')) return { ok: true, status: 200, blob: async () => new h.w.Blob(['original'], { type: 'image/png' }) };
    let payload;
    if (body.kind === 'media_thumbnail') {
      fixture.writes.push(body); if (fixture.writeGate) await fixture.writeGate.promise;
      fixture.replace(body, fixture.records(body).map(entry => entry.reference === body.reference && entry.sha === body.expectedSha ? { ...entry, hasThumbnail: true } : entry));
      payload = { hasThumbnail: true, thumbnailSaved: true, reference: body.reference };
    } else if (url.searchParams.get('action') === 'repositories') payload = { repositories: [{ id: 'bio', default: true }, { id: 'chem' }] };
    else if (url.searchParams.get('action') === 'list-media') {
      const input = Object.fromEntries(url.searchParams), entries = JSON.parse(JSON.stringify(fixture.records(input)));
      fixture.lists.push(input);
      const gate = fixture.listGates.get(fixture.lists.length); if (gate) await gate.promise;
      payload = { assets: entries };
    } else throw Error(`Unexpected media fixture route: ${url}`);
    return { ok: true, status: 200, json: async () => payload };
  };
  h.w.eval(fs.readFileSync(path.join(__dirname, '../public/assets/js/content-library.js'), 'utf8'));
  mockThumbnailCanvas(h.w);
  return { ...h, fixture };
}

test('1000 media names are searchable locally while DOM and thumbnail requests stay bounded', async t => {
  const assets = Array.from({ length: 1000 }, (_, index) => asset(index, index === 10 ? { displayName: 'Żółć — przekrój' } : {}));
  const h = setup(t, { listMedia: async () => assets }); await h.open();
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 24);
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'image-999.png');
  assert.equal(h.reads.length, 0);
  h.observers.at(-1).visible(3); await settle();
  assert.equal(h.reads.length, 3);
  const search = h.d.querySelector('input[type=search]'); search.value = 'zolc'; search.dispatchEvent(new h.w.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 1);
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'Żółć — przekrój');
  search.value = ''; search.dispatchEvent(new h.w.Event('input')); await new Promise(resolve => setTimeout(resolve, 150));
  h.observers.at(-1).visible(3); await settle();
  assert.equal(h.reads.length, 3, 'returning to a page reuses thumbnails');
  h.d.querySelector('[aria-label="Następna strona obrazów"]').click();
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 24);
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'image-975.png');
});

test('lesson picker switches repositories together with the folder and retains the actual owner on selection', async t => {
  const h = setup(t, {
    repositories: async () => [{ id: 'bio', default: true }, { id: 'chem', lessonMedia: true }],
    listMedia: async input => {
      h.calls.push(input);
      return [asset(1, { reference: input.scope === 'shared' ? 'assets/shared/image-1.png' : 'photos/image-1.png' })];
    }
  });
  let selected;
  const options = { lessonPicker: true, materialKind: 'lesson', materialId: 'draft.md', scope: 'shared', onSelect: value => { selected = value; } };
  await h.open(options);
  const select = h.d.querySelector('.chem-media-repository select');
  assert.equal(select.value, 'chem');
  h.d.querySelector('[data-media-scope=local]').click(); await settle();
  assert.equal(select.value, 'bio');
  h.d.querySelector('[data-media-scope=shared]').click(); await settle();
  assert.equal(select.value, 'chem');
  assert.deepEqual(h.calls.map(value => [value.repositoryId, value.materialId, value.scope]),
    [['chem', '', 'shared'], ['bio', 'draft.md', 'local'], ['chem', '', 'shared']]);
  h.d.querySelector('.chem-media-select').click();
  assert.equal(selected.repositoryId, 'chem'); assert.equal(selected.materialId, '');
  await h.open({ ...options, scope: 'local' });
  h.d.querySelector('.chem-media-select').click();
  assert.equal(selected.repositoryId, 'bio'); assert.equal(selected.materialId, 'draft.md');
});

test('lesson picker never silently uploads to the lesson repository if an assigned library is offline', async t => {
  const h = setup(t, { repositories: async () => [{ id: 'bio', default: true }, { id: 'chem', lessonMedia: true, configured: false }] });
  await h.open({ lessonPicker: true, materialKind: 'lesson', materialId: 'draft.md', scope: 'shared' });
  assert.equal(h.calls.length, 0);
  assert.ok(h.d.querySelector('.chem-media-drop button').disabled);
  assert.ok(h.d.querySelector('.chem-media-configure'));
});

test('repository changes ignore stale lists and disable local folder from a different owner', async t => {
  const first = deferred(), second = deferred();
  const h = setup(t, { listMedia: input => input.repositoryId === 'bio' ? first.promise : second.promise });
  const opening = h.open({ materialKind: 'presentation', materialId: 'lesson' }); await settle();
  const select = h.d.querySelector('.chem-media-repository select'); select.value = 'chem'; select.dispatchEvent(new h.w.Event('change'));
  second.resolve([asset(2)]); await settle(); first.resolve([asset(1)]); await opening;
  assert.equal(select.value, 'chem');
  assert.equal(h.d.querySelector('[data-media-scope=local]').disabled, true);
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'image-2.png');
  h.observers.at(-1).visible(); await settle();
  assert.equal(h.reads[0].repositoryId, 'chem'); assert.equal(h.reads[0].scope, 'shared');
});

test('rapid search discards queued thumbnails and closing prevents late object URL creation', async t => {
  const release = deferred(); let active = 0, peak = 0, requests = 0;
  const h = setup(t, { listMedia: async () => Array.from({ length: 100 }, (_, i) => asset(i)),
    readMediaBlob: async () => { requests++; active++; peak = Math.max(active, peak); await release.promise; active--; return new h.w.Blob(['image']); } });
  await h.open(); h.observers.at(-1).visible();
  assert.equal(requests, 3);
  const search = h.d.querySelector('input[type=search]'); search.value = 'nothing'; search.dispatchEvent(new h.w.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 150));
  h.d.querySelector('dialog').close(); release.resolve(); await settle();
  assert.equal(peak, 3); assert.equal(requests, 3); assert.equal(h.revoked.length, 0);
});

test('picker selection is consumed once and image paste never bubbles to the presentation editor', async t => {
  const selected = [], uploads = [], release = deferred(); let bubbled = 0;
  const h = setup(t, { uploadMedia: async input => { uploads.push(input); await release.promise; return { ...asset(2), repositoryId: input.repositoryId }; } });
  await h.open({ onSelect: value => selected.push(value) });
  const select = h.d.querySelector('.chem-media-select'); select.click(); select.click();
  assert.equal(selected.length, 1); assert.equal(selected[0].repositoryId, 'bio');
  await h.open(); h.d.addEventListener('paste', () => { bubbled++; });
  const file = new h.w.File(['image'], 'test.png', { type: 'image/png' });
  const paste = () => { const event = new h.w.Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'clipboardData', { value: { files: [file] } }); h.d.querySelector('.chem-media-drop').dispatchEvent(event); };
  paste(); paste();
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(uploads.length, 1); assert.equal(bubbled, 0);
  release.resolve(); await settle(); assert.match(h.d.querySelector('.chem-media-status').textContent, /Dodano 1/);
});

test('rename keeps the reference and safely renders searchable names containing HTML', async t => {
  const names = [], selected = [];
  const h = setup(t, { renameMedia: async input => { names.push(input); return { displayName: input.displayName }; } });
  await h.open({ onSelect: value => selected.push(value) });
  h.d.querySelector('.chem-media-rename').click();
  const input = h.d.querySelector('.chem-media-name-form input'); input.value = '<img src=x onerror=alert(1)> Żółć';
  h.d.querySelector('form').dispatchEvent(new h.w.Event('submit', { bubbles: true, cancelable: true })); await settle();
  assert.equal(names[0].reference, asset(1).reference); assert.equal(names[0].repositoryId, 'bio');
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, input.value);
  assert.equal(h.d.querySelector('.chem-media-card-copy img'), null);
  h.d.querySelector('.chem-media-select').click(); assert.equal(selected[0].reference, asset(1).reference);
});

test('deleting one of two identical binary files keeps the other reference', async t => {
  const h = setup(t, { listMedia: async () => [asset(1), asset(2, { sha: asset(1).sha })], removeMedia: async () => ({ deleted: true }) });
  await h.open(); h.d.querySelector('.chem-media-remove').click(); await settle();
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 1);
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'image-1.png');
});

test('a material library cannot switch to the shared folder or another repository', async t => {
  const h = setup(t);
  await h.open({ scope: 'local', materialKind: 'presentation', materialId: 'chemia', lockLocal: true, title: 'Obrazy tej prezentacji' });
  assert.equal(h.d.querySelector('#chem-media-title').textContent, 'Obrazy tej prezentacji');
  assert.equal(h.d.querySelector('.chem-media-location').hidden, true);
  h.d.querySelector('[data-media-scope=shared]').click();
  const select = h.d.querySelector('.chem-media-repository select');
  select.value = 'chem'; select.dispatchEvent(new h.w.Event('change')); await settle();
  assert.equal(select.value, 'bio'); assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].scope, 'local'); assert.equal(h.calls[0].materialId, 'chemia');
  assert.match(h.d.querySelector('.chem-media-footer').textContent, /presentations\/chemia\/photos\//);
  h.observers.at(-1).visible(1); await settle(); assert.equal(h.reads[0].variant, 'thumbnail');
});

test('upload produces a bounded WebP thumbnail and preserves the original binary', async t => {
  const uploads = [], sizes = []; let closed = 0;
  const h = setup(t, { uploadMedia: async input => { uploads.push(input); return { reference: `photos/${input.filename}`, thumbnailSaved: true }; } });
  h.w.createImageBitmap = async () => ({ width: 2000, height: 4000, close() { closed++; } });
  h.w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  h.w.HTMLCanvasElement.prototype.toBlob = function (callback) { sizes.push([this.width, this.height]); callback(new h.w.Blob(['RIFF1234WEBP'], { type: 'image/webp' })); };
  const file = new h.w.File(['original-binary'], 'Zdjęcie.png', { type: 'image/png' });
  const asset = await h.w.ChemMediaManager.uploadImage(file, { scope: 'local', materialKind: 'exam', materialId: 'test', repositoryId: 'bio', createThumbnails: true });
  assert.deepEqual(sizes, [[240, 480]]); assert.equal(closed, 1);
  assert.equal(uploads[0].contentBase64, Buffer.from('original-binary').toString('base64'));
  assert.equal(uploads[0].thumbnailBase64, Buffer.from('RIFF1234WEBP').toString('base64'));
  assert.equal(uploads[0].scope, 'local'); assert.equal(asset.width, 2000); assert.equal(asset.height, 4000);
  await assert.rejects(h.w.ChemMediaManager.uploadImage(file, { scope: 'local' }), /Nie wybrano/);
  assert.equal(uploads.length, 1, 'Invalid owner must never fall back to shared storage');
});

test('thumbnail decoding failure does not lose an otherwise valid upload', async t => {
  let saved;
  const h = setup(t, { uploadMedia: async input => { saved = input; return { reference: `photos/${input.filename}` }; } });
  h.w.createImageBitmap = async () => { throw Error('Decoder unavailable'); };
  await h.w.ChemMediaManager.uploadImage(new h.w.File(['gif'], 'animation.gif', { type: 'image/gif' }), { scope: 'local', materialKind: 'presentation', materialId: 'slides', repositoryId: 'bio', createThumbnails: true });
  assert.equal(saved.mimeType, 'image/gif'); assert.equal(saved.thumbnailBase64, undefined);
});

test('thumbnail choice asks once per material, supports no, and cancellation never uploads', async t => {
  const uploads = [];
  const h = setup(t, { uploadMedia: async input => { uploads.push(input); return { reference: `photos/${input.filename}` }; } });
  const owner = { scope: 'local', materialKind: 'presentation', materialId: 'first', repositoryId: 'bio' };
  const file = new h.w.File(['image'], 'a.png', { type: 'image/png' });
  const uploading = h.w.ChemMediaManager.uploadImage(file, owner);
  const dialog = h.d.querySelector('.chem-thumbnail-dialog'); assert.ok(dialog.open); assert.equal(uploads.length, 0);
  [...dialog.querySelectorAll('button')].find(node => node.textContent === 'Nie, tylko oryginały').click();
  await uploading; assert.equal(uploads.length, 1); assert.equal(uploads[0].thumbnailBase64, undefined);
  await h.w.ChemMediaManager.uploadImage(file, owner); assert.equal(uploads.length, 2); assert.equal(h.d.querySelector('.chem-thumbnail-dialog'), null);
  const cancelled = h.w.ChemMediaManager.uploadImage(file, { ...owner, materialId: 'second' });
  h.d.querySelector('.chem-thumbnail-dialog').dispatchEvent(new h.w.Event('cancel', { cancelable: true }));
  await assert.rejects(cancelled, error => error.code === 'MEDIA_UPLOAD_CANCELLED'); assert.equal(uploads.length, 2);
  await h.open({ ...owner, lockLocal: true });
  const preference = h.d.querySelector('.chem-media-thumbnail-policy select'); assert.equal(preference.value, 'no');
  preference.value = 'ask'; preference.dispatchEvent(new h.w.Event('change'));
  const again = h.w.ChemMediaManager.chooseThumbnails(owner); assert.ok(h.d.querySelector('.chem-thumbnail-dialog'));
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click(); assert.equal(await again, true);
  assert.equal(preference.value, 'yes');
});

test('unremembered thumbnail choices apply to one batch and preferences are isolated by repository and user', async t => {
  const h = setup(t); h.w.ChemAuth = { getUser: () => ({ id: 'first-user' }) };
  const owner = { scope: 'local', materialKind: 'exam', materialId: 'first', repositoryId: 'bio' };
  const choice = h.w.ChemMediaManager.chooseThumbnails(owner);
  h.d.querySelector('.chem-thumbnail-dialog input').checked = false;
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click(); assert.equal(await choice, true);
  const next = h.w.ChemMediaManager.chooseThumbnails(owner); assert.ok(h.d.querySelector('.chem-thumbnail-dialog'));
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click(); await next;
  assert.equal(await h.w.ChemMediaManager.chooseThumbnails(owner), true);
  for (const input of [{ ...owner, repositoryId: 'chem' }, owner]) {
    h.w.ChemAuth = { getUser: () => ({ id: 'second-user' }) };
    const ask = h.w.ChemMediaManager.chooseThumbnails(input);
    assert.ok(h.d.querySelector('.chem-thumbnail-dialog')); h.d.querySelector('.chem-thumbnail-dialog').dispatchEvent(new h.w.Event('cancel', { cancelable: true }));
    assert.equal(await ask, null);
  }
});

test('question bank picker keeps its own folder, offers thumbnails and selects the bank reference', async t => {
  const uploads = [], selections = [];
  const h = setup(t, {
    listMedia: async input => { assert.equal(input.materialKind, 'question_bank'); return [asset(1, { reference: 'bank-photos/image-1.png' })]; },
    uploadMedia: async input => { uploads.push(input); return { reference: `bank-photos/${input.filename}` }; }
  });
  mockThumbnailCanvas(h.w);
  const owner = { scope: 'local', materialKind: 'question_bank', materialId: 'question-bank.json', repositoryId: 'bio' };
  await h.open({ ...owner, lockLocal: true, onSelect: asset => selections.push(asset) });
  assert.match(h.d.body.textContent, /banku pytań/);
  assert.match(h.d.body.textContent, /exams\/\.question-bank\/photos/);
  const uploading = h.w.ChemMediaManager.uploadImage(new h.w.File(['image'], 'a.png', { type: 'image/png' }), owner);
  assert.match(h.d.querySelector('.chem-thumbnail-dialog').textContent, /banku pytań/);
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click();
  await uploading;
  assert.equal(uploads.length, 1); assert.equal(uploads[0].materialKind, 'question_bank');
  assert.equal(uploads[0].materialId, 'question-bank.json'); assert.ok(uploads[0].thumbnailBase64);
  h.d.querySelector('.chem-media-card .chem-media-select').click();
  assert.equal(selections[0].reference, 'bank-photos/image-1.png');
});

test('generating a missing thumbnail keeps exactly one original image card', async t => {
  const writes = [];
  const h = setup(t, { listMedia: async () => [asset(1, { hasThumbnail: false })], createMediaThumbnail: async input => { writes.push(input); return { hasThumbnail: true }; } });
  h.w.createImageBitmap = async () => ({ width: 800, height: 600, close() {} });
  h.w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  h.w.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(new h.w.Blob(['RIFF1234WEBP'], { type: 'image/webp' })); };
  await h.open(); h.d.querySelector('.chem-media-generate').click();
  for (let i = 0; i < 10 && !writes.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
  await settle();
  assert.equal(writes.length, 1); assert.equal(writes[0].reference, asset(1).reference); assert.equal(writes[0].expectedSha, asset(1).sha);
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 1); assert.equal(h.d.querySelector('.chem-media-generate'), null);
  assert.equal(h.d.querySelector('.chem-media-thumbnail-state').textContent, 'Miniatura gotowa');
});

test('shared lesson and quiz library asks once per batch and shares the preference across editors', async t => {
  const writes = [];
  const h = setup(t, { listMedia: async () => [], uploadMedia: async input => { writes.push(input); return { ...asset(writes.length), thumbnailSaved: true }; } });
  mockThumbnailCanvas(h.w);
  await h.open({ scope: 'shared', materialKind: 'lesson', materialId: 'one.md' });
  assert.equal(h.d.querySelector('.chem-media-thumbnail-policy').hidden, false);
  assert.equal(h.d.querySelector('#chem-media-title').textContent, 'Obrazy lekcji i quizów');
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: [1, 2].map(i => new h.w.File([`original-${i}`], `${i}.png`, { type: 'image/png' })) } });
  h.d.querySelector('.chem-media-drop').dispatchEvent(event);
  assert.equal(writes.length, 0);
  assert.match(h.d.querySelector('.chem-thumbnail-dialog label').textContent, /wspólnej biblioteki lekcji i quizów/);
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click();
  await waitFor(() => h.d.querySelectorAll('.chem-media-card').length === 2);
  assert.equal(writes.length, 2);
  assert.ok(writes.every(write => write.scope === 'shared' && write.materialKind === '' && write.materialId === '' && write.thumbnailBase64));
  await h.open({ scope: 'shared', materialKind: 'quiz', materialId: 'two' });
  assert.equal(h.d.querySelector('.chem-media-thumbnail-policy select').value, 'yes');
  await h.w.ChemMediaManager.uploadImage(new h.w.File(['original'], 'quiz.png', { type: 'image/png' }), { scope: 'shared', repositoryId: 'bio' });
  assert.equal(writes.length, 3); assert.equal(h.d.querySelector('.chem-thumbnail-dialog'), null);
  const repository = h.d.querySelector('.chem-media-repository select'); repository.value = 'chem'; repository.dispatchEvent(new h.w.Event('change')); await settle();
  assert.equal(h.d.querySelector('.chem-media-thumbnail-policy select').value, 'ask');
});

test('local lesson and quiz images have independent thumbnail choices with correct labels', async t => {
  const h = setup(t);
  for (const [materialKind, materialId, label] of [['lesson', 'one.md', 'tej lekcji'], ['quiz', 'one', 'tego quizu']]) {
    const owner = { scope: 'local', materialKind, materialId, repositoryId: 'bio' };
    const choice = h.w.ChemMediaManager.chooseThumbnails(owner);
    assert.match(h.d.querySelector('.chem-thumbnail-dialog label').textContent, new RegExp(label));
    h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click(); assert.equal(await choice, true);
    await h.open(owner); assert.equal(h.d.querySelector('.chem-media-thumbnail-policy select').value, 'yes');
  }
  await h.open({ scope: 'shared' }); assert.equal(h.d.querySelector('.chem-media-thumbnail-policy select').value, 'ask');
});

test('bulk backfill covers all pages, skips existing thumbnails and SVGs, and can retry individual failures', async t => {
  const writes = []; let fail = true;
  const assets = Array.from({ length: 28 }, (_, index) => asset(index, { hasThumbnail: index === 27, ...(index === 26 ? { mimeType: 'image/svg+xml' } : {}) }));
  const h = setup(t, { listMedia: async () => assets, createMediaThumbnail: async input => {
    writes.push(input); if (input.reference === asset(1).reference && fail) throw Error('Brak połączenia'); return { hasThumbnail: true };
  } });
  mockThumbnailCanvas(h.w); await h.open({ scope: 'shared' });
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 24);
  assert.match(h.d.querySelector('.chem-media-generate-missing').textContent, /\(26\)/);
  h.d.querySelector('.chem-media-generate-missing').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.equal(writes.length, 26); assert.ok(writes.every(write => write.scope === 'shared' && write.expectedSha));
  assert.match(h.d.querySelector('.chem-media-status').textContent, /25\/26.*Błędy: 1/);
  assert.match(h.d.querySelector('.chem-media-generate-missing').textContent, /\(1\)/);
  fail = false; h.d.querySelector('.chem-media-generate-missing').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.equal(writes.length, 27); assert.equal(writes.at(-1).reference, asset(1).reference);
  assert.equal(h.d.querySelector('.chem-media-generate-missing').hidden, true);
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 24);
});

test('stopping or closing bulk generation does not start another derivative write', async t => {
  for (const action of ['stop', 'close']) {
    const release = deferred(), writes = [];
    const h = setup(t, { listMedia: async () => [asset(1, { hasThumbnail: false }), asset(2, { hasThumbnail: false })],
      createMediaThumbnail: async input => { writes.push(input); await release.promise; return { hasThumbnail: true }; } });
    mockThumbnailCanvas(h.w); await h.open(); h.d.querySelector('.chem-media-generate-missing').click();
    await waitFor(() => writes.length === 1);
    h.d.querySelector(action === 'stop' ? '.chem-media-stop' : '.chem-media-close').click();
    release.resolve(); await settle();
    assert.equal(writes.length, 1);
    if (action === 'stop') {
      assert.match(h.d.querySelector('.chem-media-status').textContent, /Zatrzymano.*1\/2/);
      assert.match(h.d.querySelector('.chem-media-generate-missing').textContent, /\(1\)/);
    }
  }
});

test('bulk generation updates each completed card without replacing its DOM or disturbing scroll and focus', async t => {
  const second = deferred(); let writes = 0;
  const h = setup(t, {
    listMedia: async () => [asset(1, { hasThumbnail: false }), asset(2, { hasThumbnail: false })],
    createMediaThumbnail: async () => { if (++writes === 2) await second.promise; return { hasThumbnail: true }; }
  });
  mockThumbnailCanvas(h.w); await h.open({ scope: 'local', materialKind: 'lesson', materialId: 'one.md' });
  h.d.querySelector('.chem-media-generate-missing').click();
  const grid = h.d.querySelector('.chem-media-grid'), firstCard = grid.querySelector('.chem-media-card'), thumb = firstCard.querySelector('.chem-media-thumb');
  grid.scrollTop = 90; thumb.focus();
  await waitFor(() => writes === 2);
  assert.equal(firstCard, grid.querySelector('.chem-media-card')); assert.equal(grid.scrollTop, 90); assert.equal(h.d.activeElement, thumb);
  assert.equal(firstCard.querySelector('.chem-media-thumbnail-state').textContent, 'Miniatura gotowa');
  assert.equal(firstCard.querySelector('.chem-media-generate'), null);
  assert.match(h.d.querySelectorAll('.chem-media-thumbnail-state')[1].textContent, /bez miniatury/);
  second.resolve(); await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
});

test('the real content client persists the generated lesson thumbnail across a normal close and reopen', async t => {
  const h = realLibrary(t), owner = { scope: 'local', materialKind: 'lesson', materialId: 'one.md' };
  await h.open(owner); h.d.querySelector('.chem-media-generate').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.equal(h.d.querySelector('.chem-media-thumbnail-state').textContent, 'Miniatura gotowa');
  h.d.querySelector('.chem-media-dialog').close(); await h.open(owner);
  assert.equal(h.fixture.lists.length, 2, 'The successful write invalidates the real client list cache');
  assert.equal(h.d.querySelector('.chem-media-thumbnail-state').textContent, 'Miniatura gotowa');
  assert.equal(h.fixture.writes[0].scope, 'local'); assert.equal(h.fixture.writes[0].materialKind, 'lesson');
  assert.equal(h.fixture.writes[0].materialId, 'one.md'); assert.equal(h.fixture.writes[0].repositoryId, 'bio');
});

test('a late successful thumbnail write refreshes a reopened lesson after an older in-flight list has finished', async t => {
  const h = realLibrary(t), owner = { scope: 'local', materialKind: 'lesson', materialId: 'one.md' }, write = deferred(), list = deferred();
  h.fixture.writeGate = write;
  await h.open(owner); h.d.querySelector('.chem-media-generate').click(); await waitFor(() => h.fixture.writes.length === 1);
  h.d.querySelector('.chem-media-dialog').close(); await h.open(owner);
  h.fixture.listGates.set(2, list); h.d.querySelector('.chem-media-refresh').click(); await waitFor(() => h.fixture.lists.length === 2);
  write.resolve(); await waitFor(() => h.fixture.records({ ...owner, repositoryId: 'bio' })[0].hasThumbnail); await settle();
  assert.equal(h.fixture.lists.length, 2, 'Do not reuse the stale in-flight response as the post-write refresh');
  list.resolve(); await waitFor(() => h.d.querySelector('.chem-media-thumbnail-state')?.textContent === 'Miniatura gotowa');
  assert.equal(h.fixture.lists.length, 3); assert.equal(h.fixture.lists[2].refresh, '1');
  h.d.querySelector('.chem-media-refresh').click(); await waitFor(() => h.fixture.lists.length === 4 && Boolean(h.d.querySelector('.chem-media-thumbnail-state')));
  assert.equal(h.d.querySelector('.chem-media-thumbnail-state').textContent, 'Miniatura gotowa');
});

test('a stale thumbnail operation cannot refresh another repository, material or shared folder', async t => {
  for (const destination of [
    { scope: 'local', materialKind: 'lesson', materialId: 'one.md', repositoryId: 'chem' },
    { scope: 'local', materialKind: 'lesson', materialId: 'other.md', repositoryId: 'bio' },
    { scope: 'shared', repositoryId: 'bio' }
  ]) {
    const h = realLibrary(t), write = deferred(); h.fixture.writeGate = write;
    const owner = { scope: 'local', materialKind: 'lesson', materialId: 'one.md', repositoryId: 'bio' };
    await h.open(owner); h.d.querySelector('.chem-media-generate').click(); await waitFor(() => h.fixture.writes.length === 1);
    h.d.querySelector('.chem-media-dialog').close(); await h.open(destination);
    const card = h.d.querySelector('.chem-media-card'), listCount = h.fixture.lists.length;
    write.resolve(); await waitFor(() => h.fixture.records(owner)[0].hasThumbnail); await settle();
    assert.equal(h.fixture.lists.length, listCount); assert.equal(h.d.querySelector('.chem-media-card'), card);
    assert.match(card.querySelector('.chem-media-thumbnail-state').textContent, /bez miniatury/);
  }
});

test('switching repositories discards a pending post-write refresh while an older list is still in flight', async t => {
  const h = realLibrary(t), owner = { scope: 'local', materialKind: 'lesson', materialId: 'one.md', repositoryId: 'bio' }, write = deferred(), list = deferred();
  h.fixture.writeGate = write;
  await h.open(owner); h.d.querySelector('.chem-media-generate').click(); await waitFor(() => h.fixture.writes.length === 1);
  h.d.querySelector('.chem-media-dialog').close(); await h.open(owner);
  h.fixture.listGates.set(2, list); h.d.querySelector('.chem-media-refresh').click(); await waitFor(() => h.fixture.lists.length === 2);
  write.resolve(); await waitFor(() => h.fixture.records(owner)[0].hasThumbnail); await settle();
  const select = h.d.querySelector('.chem-media-repository select'); select.value = 'chem'; select.dispatchEvent(new h.w.Event('change'));
  await waitFor(() => h.fixture.lists.length === 3 && Boolean(h.d.querySelector('.chem-media-thumbnail-state')));
  const card = h.d.querySelector('.chem-media-card'); list.resolve(); await settle(); await settle();
  assert.equal(h.fixture.lists.length, 3); assert.equal(select.value, 'chem'); assert.equal(h.d.querySelector('.chem-media-card'), card);
  assert.match(card.querySelector('.chem-media-thumbnail-state').textContent, /bez miniatury/);
  assert.equal(h.fixture.lists[2].scope, 'shared');
});

test('a late success rereads the current original instead of assigning the old thumbnail flag to a changed SHA', async t => {
  const h = realLibrary(t), write = deferred(), owner = { scope: 'local', materialKind: 'lesson', materialId: 'one.md', repositoryId: 'bio' };
  h.fixture.writeGate = write;
  await h.open(owner); h.d.querySelector('.chem-media-generate').click(); await waitFor(() => h.fixture.writes.length === 1);
  h.d.querySelector('.chem-media-dialog').close(); await h.open(owner);
  h.fixture.replace(owner, [{ ...h.fixture.records(owner)[0], sha: 'b'.repeat(40), hasThumbnail: false }]);
  write.resolve(); await waitFor(() => h.fixture.lists.length === 2 && h.d.querySelector('[data-media-thumb]')?.dataset.sha === 'b'.repeat(40));
  assert.match(h.d.querySelector('.chem-media-thumbnail-state').textContent, /bez miniatury/);
  assert.ok(h.d.querySelector('.chem-media-generate')); assert.equal(h.d.querySelectorAll('.chem-media-card').length, 1);
});

test('lightbox shows a thumbnail until the original decodes and does not downgrade to a late thumbnail', async t => {
  const full = deferred(), decodeFull = deferred();
  const h = setup(t, { readMediaBlob: input => input.variant ? Promise.resolve(new h.w.Blob(['small'])) : full.promise });
  let created = 0; h.w.URL.createObjectURL = () => `blob:${++created}`;
  h.w.HTMLImageElement.prototype.decode = function () { return this.src === 'blob:2' ? decodeFull.promise : Promise.resolve(); };
  await h.open(); h.d.querySelector('.chem-media-thumb').click(); await settle();
  assert.equal(h.d.querySelector('.chem-media-lightbox img').src, 'blob:1');
  full.resolve(new h.w.Blob(['full'])); await settle();
  assert.equal(h.d.querySelector('.chem-media-lightbox img').src, 'blob:1');
  decodeFull.resolve(); await settle();
  assert.equal(h.d.querySelector('.chem-media-lightbox img').src, 'blob:2'); assert.ok(h.revoked.includes('blob:1'));
  h.d.querySelector('.chem-media-lightbox-close').click(); assert.ok(h.revoked.includes('blob:2'));

  const small = deferred();
  h.w.ChemContentLibrary.readMediaBlob = input => input.variant ? small.promise : Promise.resolve(new h.w.Blob(['full']));
  h.d.querySelector('.chem-media-thumb').click(); await settle();
  const originalUrl = h.d.querySelector('.chem-media-lightbox img').src;
  small.resolve(new h.w.Blob(['small'])); await settle();
  assert.equal(h.d.querySelector('.chem-media-lightbox img').src, originalUrl);
});

test('lightbox keeps a useful preview when the original fails and drops results after closing', async t => {
  const thumbnail = deferred();
  const h = setup(t, { readMediaBlob: input => input.variant ? thumbnail.promise : Promise.reject(Error('offline')) });
  await h.open(); h.d.querySelector('.chem-media-thumb').click(); await settle();
  thumbnail.resolve(new h.w.Blob(['preview'])); await settle();
  assert.ok(h.d.querySelector('.chem-media-lightbox img'));
  assert.match(h.d.querySelector('.chem-media-lightbox-status').textContent, /Pełne zdjęcie jest niedostępne/);
  h.d.querySelector('.chem-media-lightbox-close').click();
  const pending = deferred(); h.w.ChemContentLibrary.readMediaBlob = () => pending.promise;
  h.d.querySelector('.chem-media-thumb').click(); h.d.querySelector('.chem-media-lightbox-close').click();
  let created = 0; h.w.URL.createObjectURL = () => { created++; return 'blob:late'; };
  pending.resolve(new h.w.Blob(['late'])); await settle(); assert.equal(created, 0);
});

test('repository and media-list failures offer a working retry and never masquerade as an empty folder', async t => {
  let repositories = 0, lists = 0; const uploads = [];
  const h = setup(t, {
    repositories: async () => { if (++repositories === 1) throw Error('Brak połączenia z bibliotekami'); return [{ id: 'bio', default: true }]; },
    listMedia: async input => { lists++; if (lists === 1) throw Error('Nie udało się pobrać obrazów'); return [asset(1)]; },
    uploadMedia: async input => { uploads.push(input); return asset(2); }
  });
  await h.open({ materialKind: 'exam', materialId: 'owner-exam', lockLocal: true });
  assert.match(h.d.querySelector('.chem-media-empty.is-error').textContent, /Brak połączenia/);
  assert.equal(h.d.querySelector('.chem-media-drop button').disabled, true);
  const file = new h.w.File(['image'], 'a.png', { type: 'image/png' });
  for (const [type, field] of [['paste', 'clipboardData'], ['drop', 'dataTransfer']]) {
    const event = new h.w.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, field, { value: { files: [file], types: ['Files'] } }); h.d.querySelector('.chem-media-grid').dispatchEvent(event);
  }
  assert.equal(uploads.length, 0); assert.equal(h.d.querySelector('.chem-thumbnail-dialog'), null, 'A failed repository lookup cannot send pasted or dropped files to a default repository');
  h.d.querySelector('.chem-media-retry').click(); await waitFor(() => lists === 1 && Boolean(h.d.querySelector('.chem-media-empty.is-error')));
  assert.equal(repositories, 2); assert.match(h.d.querySelector('.chem-media-empty').textContent, /pobrać obrazów/);
  assert.equal(h.d.querySelector('.chem-media-location').hidden, true);
  h.d.querySelector('.chem-media-retry').click(); await waitFor(() => Boolean(h.d.querySelector('.chem-media-card:not(.is-skeleton)')));
  assert.equal(repositories, 2); assert.equal(lists, 2); assert.equal(h.d.querySelector('.chem-media-empty'), null);
  assert.equal(h.d.querySelector('.chem-media-drop button').disabled, false);
  assert.match(h.d.querySelector('.chem-media-footer').textContent, /exams\/owner-exam\/photos/);
});

test('file dragging across nested elements stays highlighted and a drop anywhere in the dialog cannot reach the editor', async t => {
  const uploads = []; let escaped = 0;
  const h = setup(t, { uploadMedia: async input => { uploads.push(input); return asset(2); } });
  await h.open({ scope: 'shared', materialKind: 'quiz', materialId: 'quiz-one' });
  h.d.addEventListener('drop', () => { escaped++; });
  const policy = h.d.querySelector('.chem-media-thumbnail-policy select'); policy.value = 'no'; policy.dispatchEvent(new h.w.Event('change'));
  const drop = h.d.querySelector('.chem-media-drop'), child = drop.querySelector('strong');
  const file = new h.w.File(['image'], 'zdjecie.png', { type: 'image/png' });
  const drag = (target, type, data = { types: ['Files'], files: [file] }) => {
    const event = new h.w.Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: data }); target.dispatchEvent(event); return event;
  };
  drag(drop, 'dragenter'); drag(child, 'dragenter'); drag(drop, 'dragleave');
  assert.equal(drop.classList.contains('is-dragging'), true, 'Moving onto a nested label cannot flash the drop indicator off');
  drag(child, 'dragleave'); assert.equal(drop.classList.contains('is-dragging'), false);
  assert.equal(drag(child, 'dragover', { types: ['text/plain'], files: [] }).defaultPrevented, false);
  const event = drag(h.d.querySelector('.chem-media-grid'), 'drop'); assert.equal(event.defaultPrevented, true);
  await waitFor(() => uploads.length === 1 && h.d.querySelectorAll('.chem-media-card').length === 2);
  assert.equal(escaped, 0); assert.equal(uploads[0].scope, 'shared'); assert.equal(uploads[0].materialKind, '');
});

test('loading a library disables file selection until its destination is known and focuses the search field', async t => {
  const repositories = deferred(); let clicks = 0;
  const h = setup(t, { repositories: () => repositories.promise });
  const opening = h.open();
  const input = h.d.querySelector('.chem-media-drop input'); input.click = () => { clicks++; };
  h.d.querySelector('.chem-media-drop').click();
  assert.equal(clicks, 0); assert.equal(input.disabled, true);
  assert.equal(h.d.activeElement, h.d.querySelector('input[type=search]'));
  repositories.resolve([{ id: 'bio', default: true }]); await opening;
  h.d.querySelector('.chem-media-drop').click(); assert.equal(clicks, 1); assert.equal(input.disabled, false);
});

test('a failed rename preserves the typed name and focus, supports retry, and Escape cancels only the form', async t => {
  let saves = 0;
  const h = setup(t, { renameMedia: async input => { if (++saves === 1) throw Error('Zapis chwilowo niedostępny'); return { displayName: input.displayName }; } });
  await h.open(); h.d.querySelector('.chem-media-rename').click();
  const input = h.d.querySelector('.chem-media-name-form input'); input.value = 'Nowa nazwa — żółć';
  const submit = () => h.d.querySelector('form').dispatchEvent(new h.w.Event('submit', { bubbles: true, cancelable: true }));
  submit(); await settle();
  assert.equal(h.d.querySelector('.chem-media-name-form input'), input); assert.equal(input.value, 'Nowa nazwa — żółć');
  assert.equal(h.d.activeElement, input); assert.equal(input.disabled, false); assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.match(h.d.querySelector('.chem-media-name-error').textContent, /chwilowo/);
  submit(); await settle(); assert.equal(saves, 2); assert.equal(h.d.querySelector('.chem-media-card strong').textContent, input.value);
  assert.equal(h.d.activeElement, h.d.querySelector('.chem-media-rename'));
  h.d.querySelector('.chem-media-rename').click();
  h.d.querySelector('.chem-media-name-form input').dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(h.d.querySelector('.chem-media-name-form'), null); assert.equal(h.d.querySelector('.chem-media-dialog').open, true);
  assert.equal(h.d.activeElement, h.d.querySelector('.chem-media-rename'));
});

test('deleting or paging keeps keyboard focus in the library and scope tabs support arrow navigation', async t => {
  const h = setup(t, { listMedia: async () => Array.from({ length: 25 }, (_, index) => asset(index)), removeMedia: async () => ({ deleted: true }) });
  await h.open({ scope: 'shared', materialKind: 'lesson', materialId: 'one.md' });
  const next = h.d.querySelector('[aria-label="Następna strona obrazów"]'); next.focus(); next.click();
  assert.equal(h.d.activeElement.getAttribute('aria-label'), 'Poprzednia strona obrazów');
  h.d.querySelector('.chem-media-remove').click(); await settle();
  assert.equal(h.d.activeElement, h.d.querySelector('input[type=search]'), 'Deleting the last item on a page falls back to a useful control');
  const shared = h.d.querySelector('[data-media-scope=shared]'); shared.focus();
  shared.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); await settle();
  assert.equal(h.d.activeElement.dataset.mediaScope, 'local'); assert.equal(h.d.activeElement.getAttribute('aria-selected'), 'true');
  assert.equal(shared.tabIndex, -1);
});

test('lightbox traps Tab, retries a failed original in place, and Escape restores the preview button', async t => {
  let fail = true;
  const h = setup(t, { readMediaBlob: async (input, options = {}) => { if (!input.variant && (fail || !options.bypassCache)) throw Error('offline or stale cache'); return new h.w.Blob(['image']); } });
  await h.open({ onSelect() {} }); const thumb = h.d.querySelector('.chem-media-thumb'); thumb.focus(); thumb.click(); await settle();
  let lightbox = h.d.querySelector('.chem-media-lightbox'), close = lightbox.querySelector('.chem-media-lightbox-close');
  assert.equal(lightbox.querySelector('[role=dialog]').getAttribute('aria-modal'), 'true'); assert.equal(h.d.querySelector('.chem-media-shell').inert, true);
  close.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  assert.equal(h.d.activeElement, lightbox.querySelector('.chem-media-select'));
  h.d.activeElement.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(h.d.activeElement, close);
  assert.equal(lightbox.querySelector('.chem-media-lightbox-retry').hidden, false);
  fail = false; lightbox.querySelector('.chem-media-lightbox-retry').click(); await settle();
  lightbox = h.d.querySelector('.chem-media-lightbox'); close = lightbox.querySelector('.chem-media-lightbox-close');
  assert.equal(lightbox.querySelector('.chem-media-lightbox-retry').hidden, true); assert.ok(lightbox.querySelector('img'));
  close.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(h.d.querySelector('.chem-media-lightbox'), null); assert.equal(h.d.querySelector('.chem-media-dialog').open, true);
  assert.equal(h.d.querySelector('.chem-media-shell').inert, undefined); assert.equal(h.d.activeElement, thumb);
});

test('a pending search cannot erase a newly opened rename draft or strand focus after closing a preview', async t => {
  const h = setup(t); await h.open();
  const search = h.d.querySelector('input[type=search]');
  search.value = 'image'; search.dispatchEvent(new h.w.Event('input'));
  h.d.querySelector('.chem-media-rename').click();
  const input = h.d.querySelector('.chem-media-name-form input'); input.value = 'Niezapisany opis obrazu';
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(h.d.querySelector('.chem-media-name-form input'), input); assert.equal(input.value, 'Niezapisany opis obrazu'); assert.equal(h.d.activeElement, input);
  [...h.d.querySelectorAll('.chem-media-name-form button')].find(node => node.textContent === 'Anuluj').click();
  search.value = 'nic-nie-pasuje'; search.dispatchEvent(new h.w.Event('input'));
  const thumb = h.d.querySelector('.chem-media-thumb'); thumb.focus(); thumb.click();
  await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(thumb.isConnected, true);
  h.d.querySelector('.chem-media-lightbox-close').click();
  assert.equal(h.d.querySelector('.chem-media-card'), null); assert.equal(h.d.activeElement, search);
  assert.match(h.d.querySelector('.chem-media-empty').textContent, /Brak pasujących/);
});

test('the main lesson library uses only its explicitly assigned repository and root, regardless of editor state', async t => {
  const h = setup(t, { repositories: async () => [
    { id: 'bio', label: 'Egzaminy', default: true },
    { id: 'lessons', label: 'Lekcje', root: 'kursy/medycyna', lessonMedia: true },
    { id: 'chem', label: 'Prezentacje' }
  ] });
  await h.open({ lessonLibrary: true, repositoryId: 'chem', scope: 'local', materialKind: 'exam', materialId: 'exam-one', lockLocal: true });
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].repositoryId, 'lessons'); assert.equal(h.calls[0].scope, 'shared');
  assert.equal(h.calls[0].materialKind, ''); assert.equal(h.calls[0].materialId, '');
  assert.equal(h.d.querySelector('#chem-media-title').textContent, 'Obrazy lekcji');
  const select = h.d.querySelector('.chem-media-repository select');
  assert.equal(select.options.length, 1); assert.equal(select.value, 'lessons'); assert.equal(select.disabled, true);
  select.append(new h.w.Option('Egzaminy', 'bio')); select.value = 'bio'; select.dispatchEvent(new h.w.Event('change'));
  h.d.querySelector('[data-media-scope=local]').click(); await settle();
  assert.equal(select.value, 'lessons'); assert.equal(h.calls.length, 1);
  assert.match(h.d.querySelector('.chem-media-footer').textContent, /kursy\/medycyna\/assets\/shared/);
  await h.open({ materialKind: 'exam', materialId: 'exam-one', scope: 'local', lockLocal: true, repositoryId: 'bio' });
  assert.equal(h.calls.at(-1).repositoryId, 'bio'); assert.equal(h.calls.at(-1).scope, 'local'); assert.equal(h.calls.at(-1).materialKind, 'exam');
});

test('an unassigned main lesson library never guesses by label or default and provides a settings link', async t => {
  const h = setup(t, { repositories: async () => [{ id: 'bio', label: 'Materiały lekcji', default: true }] });
  await h.open({ lessonLibrary: true });
  assert.equal(h.calls.length, 0); assert.match(h.d.querySelector('.chem-media-status').textContent, /Nie przypisano biblioteki/);
  assert.equal(h.d.querySelector('.chem-media-drop button').disabled, true);
  assert.equal(h.d.querySelector('.chem-media-configure').getAttribute('href'), '/members/module/studio/admin/?tab=content');
  assert.equal(h.d.querySelector('.chem-media-dialog').open, true);
});

test('main lesson library retry fetches fresh repository assignment after an initialization error', async t => {
  const refreshes = []; let attempt = 0;
  const h = setup(t, { repositories: async options => {
    refreshes.push(options.refresh); if (++attempt === 1) throw Error('Brak połączenia');
    return [{ id: 'bio', default: true }, { id: 'chem', lessonMedia: true }];
  } });
  await h.open({ lessonLibrary: true }); assert.match(h.d.querySelector('.chem-media-status').textContent, /Brak połączenia/);
  h.d.querySelector('.chem-media-retry').click(); await waitFor(() => Boolean(h.d.querySelector('.chem-media-card:not(.is-skeleton)')));
  assert.deepEqual(refreshes, [true, true]); assert.equal(h.calls.length, 1); assert.equal(h.calls[0].repositoryId, 'chem');
  assert.equal(h.d.querySelector('.chem-media-drop button').disabled, false);
});

test('a missing or unusable lesson assignment can be retried without falling back to another repository', async t => {
  for (const assigned of [[], [{ id: 'chem', lessonMedia: true, configured: false }], [{ id: 'bio', lessonMedia: true }, { id: 'chem', lessonMedia: true }]]) {
    let updated = false;
    const h = setup(t, { repositories: async options => {
      assert.equal(options.refresh, true);
      return updated ? [{ id: 'chem', lessonMedia: true }] : assigned;
    } });
    await h.open({ lessonLibrary: true }); assert.equal(h.calls.length, 0); assert.ok(h.d.querySelector('.chem-media-configure'));
    updated = true; h.d.querySelector('.chem-media-retry').click();
    await waitFor(() => h.calls.length === 1 && Boolean(h.d.querySelector('.chem-media-card:not(.is-skeleton)')));
    assert.equal(h.calls[0].repositoryId, 'chem');
  }
});

test('main lesson library uploads and thumbnail choices stay in the assigned repository', async t => {
  const uploads = [];
  const h = setup(t, {
    repositories: async () => [{ id: 'bio', default: true }, { id: 'chem', lessonMedia: true }],
    uploadMedia: async input => { uploads.push(input); return { ...asset(2), thumbnailSaved: true }; }
  });
  await h.open({ lessonLibrary: true });
  const event = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: [new h.w.File(['image'], 'a.png', { type: 'image/png' })] } });
  h.d.querySelector('.chem-media-drop').dispatchEvent(event);
  assert.match(h.d.querySelector('.chem-thumbnail-dialog label').textContent, /biblioteki obrazów lekcji/);
  assert.doesNotMatch(h.d.querySelector('.chem-thumbnail-dialog label').textContent, /quizów/);
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click(); await waitFor(() => uploads.length === 1);
  assert.equal(uploads[0].repositoryId, 'chem'); assert.equal(uploads[0].scope, 'shared'); assert.equal(uploads[0].materialKind, '');
});

test('refreshing the main lesson library reads a changed assignment before requesting its images', async t => {
  let assigned = 'bio'; const refreshes = [];
  const h = setup(t, {
    repositories: async options => {
      refreshes.push(options.refresh);
      return [{ id: 'bio', lessonMedia: assigned === 'bio' }, { id: 'chem', lessonMedia: assigned === 'chem' }];
    },
    listMedia: async input => { h.calls.push(input); return [asset(input.repositoryId === 'bio' ? 1 : 2)]; }
  });
  await h.open({ lessonLibrary: true });
  assigned = 'chem'; h.d.querySelector('.chem-media-refresh').click();
  await waitFor(() => h.calls.length === 2 && !h.d.querySelector('.chem-media-card.is-skeleton'));
  assert.deepEqual(refreshes, [true, true]);
  assert.deepEqual(h.calls.map(input => input.repositoryId), ['bio', 'chem']);
  assert.equal(h.d.querySelector('.chem-media-repository select').value, 'chem');
  assert.equal(h.d.querySelector('.chem-media-card strong').textContent, 'image-2.png');
});

test('refreshing after removal of the lesson assignment blocks uploads instead of retaining the old container', async t => {
  let assigned = true;
  const h = setup(t, { repositories: async () => [{ id: 'bio', default: true, lessonMedia: assigned }] });
  await h.open({ lessonLibrary: true }); assert.equal(h.calls.length, 1);
  assigned = false; h.d.querySelector('.chem-media-refresh').click();
  await waitFor(() => Boolean(h.d.querySelector('.chem-media-configure')));
  assert.equal(h.calls.length, 1); assert.equal(h.d.querySelector('.chem-media-card'), null);
  assert.equal(h.d.querySelector('.chem-media-drop button').disabled, true);
  assert.match(h.d.querySelector('.chem-media-status').textContent, /Nie przypisano biblioteki/);
});

test('a pinned lesson picker shows current and saved uses separately and warns before deleting draft photos', async t => {
  const local = asset(1, { reference: 'photos/one.png', filename: 'woda-mxlm6kc6-jt1qd.png', usageCount: 0 });
  const saved = asset(2, { reference: 'photos/two.png', usageCount: 2 });
  const both = asset(3, { reference: 'photos/three.png', usageCount: 2 });
  const h = setup(t, { listMedia: async () => [local, saved, both] });
  const messages = [];
  h.w.confirm = message => { messages.push(message); return false; };
  await h.open({ materialKind: 'lesson', materialId: 'woda.md', lockLocal: true,
    selectLabel: 'Wstaw na slajd 3', draftUsage: new Map([[local.reference, 1], [both.reference, 3]]), onSelect() {} });
  const card = h.d.querySelector('[data-reference="photos/one.png"]');
  assert.equal(card.querySelector('strong').textContent, 'woda.png');
  assert.equal(card.querySelector('.chem-media-usage').textContent, 'W szkicu ×1');
  assert.equal(card.querySelector('.chem-media-select').textContent, 'Wstaw na slajd 3');
  assert.equal(h.d.querySelector('[data-reference="photos/two.png"] .chem-media-usage').textContent, 'W zapisanej wersji ×2');
  assert.equal(h.d.querySelector('[data-reference="photos/three.png"] .chem-media-usage').textContent, 'W szkicu ×3 · W zapisanej wersji ×2');
  card.querySelector('.chem-media-remove').click();
  assert.match(messages[0], /bieżącym szkicu 1×/);
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 3);
  h.d.querySelector('.chem-media-close').click();
  await h.open({ materialKind: 'lesson', materialId: 'druga.md', lockLocal: true, onSelect() {} });
  assert.equal(h.d.querySelector('[data-reference="photos/one.png"] .chem-media-usage'), null);
  assert.equal(h.d.querySelector('.chem-media-select').textContent, 'Wybierz');
});

test('bulk generation verifies current file revisions and skips thumbnails added since opening the lesson', async t => {
  let reads = 0, writes = 0;
  const h = setup(t, {
    listMedia: async input => {
      reads++;
      assert.equal(input.refresh, true);
      assert.equal(input.materialId, 'model.md');
      return [asset(1, { hasThumbnail: reads > 1 }), asset(2, { hasThumbnail: false, sha: (reads > 1 ? 'c' : 'b').repeat(40) })];
    },
    createMediaThumbnail: async () => { writes++; return { hasThumbnail: true }; }
  });
  await h.open({ materialKind: 'lesson', materialId: 'model.md' });
  h.d.querySelector('.chem-media-generate-missing').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.equal(writes, 0); assert.equal(h.reads.length, 0);
  assert.match(h.d.querySelector('.chem-media-status').textContent, /Już istniało 1.*Zmieniono plik/);
  assert.equal(h.d.querySelectorAll('.chem-media-generate').length, 1);
});

test('a pending thumbnail cannot be submitted twice after closing and reopening a lesson', async t => {
  const h = realLibrary(t), owner = { scope: 'local', materialKind: 'lesson', materialId: 'model.md' };
  const gate = deferred(); h.fixture.writeGate = gate;
  await h.open(owner);
  h.d.querySelector('.chem-media-generate-missing').click();
  await waitFor(() => h.fixture.writes.length === 1);
  h.d.querySelector('.chem-media-close').click(); await h.open(owner);
  assert.match(h.d.querySelector('.chem-media-thumbnail-state').textContent, /Zapisywanie/);
  assert.equal(h.d.querySelector('.chem-media-generate'), null);
  const generate = h.d.querySelector('.chem-media-generate-missing');
  assert.equal(generate.hidden, true); generate.click();
  gate.resolve();
  await waitFor(() => h.d.querySelector('.chem-media-thumbnail-state')?.textContent === 'Miniatura gotowa');
  assert.equal(h.fixture.writes.length, 1);
});

test('a failed directory check is visible, refreshable and cannot trigger blind thumbnail writes', async t => {
  let checked = false;
  const h = setup(t, {
    listMedia: async () => [asset(1, { hasThumbnail: checked ? true : null })],
    createMediaThumbnail: async () => assert.fail('No writes expected')
  });
  await h.open({ scope: 'local', materialKind: 'lesson', materialId: 'one.md' });
  assert.match(h.d.querySelector('.chem-media-status').textContent, /Odśwież/);
  assert.match(h.d.querySelector('.chem-media-thumbnail-state').textContent, /nieznany/);
  assert.equal(h.d.querySelector('.chem-media-generate'), null);
  assert.equal(h.d.querySelector('.chem-media-generate-missing').hidden, true);
  checked = true; h.d.querySelector('.chem-media-refresh').click();
  await waitFor(() => h.d.querySelector('.chem-media-thumbnail-state')?.textContent === 'Miniatura gotowa');
});

test('an unconfirmed write is not marked as saved and a confirmed retry switches the card preview to the derivative', async t => {
  let answer = { hasThumbnail: false };
  const h = setup(t, {
    listMedia: async () => [asset(1, { hasThumbnail: false })],
    createMediaThumbnail: async () => answer
  });
  mockThumbnailCanvas(h.w);
  await h.open(); h.observers.at(-1).visible(); await settle();
  assert.equal(h.reads[0].variant, undefined);
  for (const response of [{ hasThumbnail: false }, { hasThumbnail: true, sha: 'b'.repeat(40) }, { hasThumbnail: true, thumbnailSaved: false }]) {
    answer = response;
    h.d.querySelector('.chem-media-generate').click();
    await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
    assert.match(h.d.querySelector('.chem-media-status').textContent, /Brak potwierdzenia/);
    assert.match(h.d.querySelector('.chem-media-thumbnail-state').textContent, /bez miniatury/);
  }
  answer = { hasThumbnail: true, created: false };
  h.d.querySelector('.chem-media-generate').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.match(h.d.querySelector('.chem-media-status').textContent, /Już istniało 1/);
  h.observers.at(-1).visible(); await settle();
  assert.equal(h.reads.at(-1).variant, 'thumbnail');
});

test('oversize thumbnails are retried at smaller dimensions without sending the original twice', async t => {
  const uploads = [], widths = [];
  const h = setup(t, { uploadMedia: async input => { uploads.push(input); return { ...asset(1), thumbnailSaved: true }; } });
  mockThumbnailCanvas(h.w);
  h.w.HTMLCanvasElement.prototype.toBlob = function (callback) {
    widths.push(this.width);
    callback(new h.w.Blob([this.width === 480 ? new Uint8Array(262145) : 'compact'], { type: 'image/webp' }));
  };
  await h.w.ChemMediaManager.uploadImage(new h.w.File(['original'], 'file.png', { type: 'image/png' }),
    { scope: 'local', materialKind: 'lesson', materialId: 'model.md', createThumbnails: true });
  assert.deepEqual(widths, [480, 360]); assert.equal(uploads.length, 1);
  assert.equal(uploads[0].thumbnailBase64, Buffer.from('compact').toString('base64'));
});

test('a partial upload tells an author which action can restore missing thumbnails', async t => {
  const h = setup(t, {
    listMedia: async () => [],
    uploadMedia: async () => ({ ...asset(1), thumbnailSaved: false }),
    createMediaThumbnail: async () => ({ hasThumbnail: true })
  });
  mockThumbnailCanvas(h.w);
  await h.open({ materialKind: 'lesson', materialId: 'one.md' });
  const paste = new h.w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { files: [new h.w.File(['x'], 'image.png', { type: 'image/png' })] } });
  h.d.querySelector('.chem-media-drop').dispatchEvent(paste);
  h.d.querySelector('.chem-thumbnail-dialog .chem-media-select').click();
  await waitFor(() => Boolean(h.d.querySelector('.chem-media-generate')));
  assert.match(h.d.querySelector('.chem-media-status.is-error').textContent, /Dodano 1.*Uzupełnij miniatury/);
});

test('a timed-out write is verified without resending it or hiding other errors', async t => {
  let commits = 0, lists = 0;
  const h = setup(t, {
    listMedia: async () => {
      lists++;
      return [asset(2, { hasThumbnail: commits > 0 }), asset(2, { hasThumbnail: commits > 0 }), asset(1, { hasThumbnail: false })];
    },
    createMediaThumbnail: async input => {
      if (input.reference === asset(1).reference) throw Error('Błąd odczytu');
      commits++; throw Object.assign(Error('Timeout'), { status: 504 });
    }
  });
  mockThumbnailCanvas(h.w);
  await h.open({ materialKind: 'lesson', materialId: 'draft.md' });
  assert.equal(h.d.querySelectorAll('.chem-media-card').length, 2);
  h.d.querySelector('.chem-media-generate-missing').click();
  await waitFor(() => h.d.querySelector('.chem-media-stop').hidden);
  assert.equal(commits, 1); assert.equal(lists, 3);
  assert.match(h.d.querySelector('.chem-media-status').textContent, /Gotowe 1\/2.*Błędy: 1.*Błąd odczytu/);
  assert.equal(h.d.querySelectorAll('.chem-media-generate').length, 1);
});
