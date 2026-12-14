'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const repository = require('../netlify/content-repository.js');
const content = require('../netlify/functions/content-library.js');
const exam = require('../netlify/exam-common.js');
const examModel = require('../public/members/module/studio/exam-model.js');
const config = { configured: true, token: 'fixture', repository: 'school/content', ref: 'main', root: 'course', id: 'bio', label: 'Biologia' };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const webp = Buffer.from('RIFF1234WEBPfixture');
const sha = 'a'.repeat(40);
const reply = (data, status = 200) => new Response(Buffer.isBuffer(data) ? data : JSON.stringify(data), { status });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('admin can add, thumbnail and label a draft lesson image through the Function before publishing any Markdown', async t => {
  const before = { ...process.env }, previousFetch = global.fetch, files = new Map(), writes = [];
  t.after(() => {
    for (const key of ['GITHUB_CONTENT_TOKEN', 'GITHUB_CONTENT_REPOSITORY']) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
    global.fetch = previousFetch;
  });
  process.env.GITHUB_CONTENT_TOKEN = 'fixture';
  process.env.GITHUB_CONTENT_REPOSITORY = 'school/lessons';
  let roles = ['admin'];
  global.fetch = async (url, options) => {
    if (String(url).includes('/.netlify/identity/user')) return reply({ id: 'author', app_metadata: { roles } });
    const name = decodeURIComponent(new URL(url).pathname.split('/contents/')[1]);
    if (options.method === 'PUT') {
      files.set(name, { sha, content: JSON.parse(options.body).content, encoding: 'base64' });
      writes.push(name);
      return reply({ content: { sha } }, 201);
    }
    return files.has(name) ? reply(files.get(name)) : reply({}, 404);
  };
  const owner = { scope: 'local', materialKind: 'lesson', materialId: 'draft.md' };
  const post = input => content.handler({
    httpMethod: 'PUT', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json',
      origin: 'https://course.example', host: 'course.example', 'x-forwarded-proto': 'https' },
    body: JSON.stringify({ ...owner, ...input })
  }, { clientContext: { identity: { url: 'https://course.example/.netlify/identity' }, user: { id: 'author', app_metadata: { roles } } } });
  const upload = { kind: 'media', filename: 'diagram.png', contentBase64: png.toString('base64'), mimeType: 'image/png' };
  const saved = await post(upload);
  assert.equal(saved.statusCode, 201, saved.body);
  const target = { reference: JSON.parse(saved.body).reference, expectedSha: sha };
  assert.equal((await post({ ...target, kind: 'media_thumbnail', thumbnailBase64: webp.toString('base64') })).statusCode, 200);
  assert.equal((await post({ ...target, kind: 'media_name', displayName: 'Model atomu' })).statusCode, 200);
  assert.equal((await post({ ...upload, materialId: '../draft.md' })).statusCode, 400);
  assert.equal((await post({ ...upload, materialKind: 'exam', materialId: 'missing' })).statusCode, 404);
  roles = ['active'];
  assert.equal((await post(upload)).statusCode, 403);
  assert.deepEqual(writes, ['lessons/draft/photos/diagram.png', 'lessons/draft/photos/.thumbs/diagram.png.webp', 'lessons/draft/photos/.media-library.json']);
});

test('original and thumbnail are saved next to the owning presentation or exam, never in shared media', async () => {
  for (const kind of ['presentation', 'exam']) {
    const requests = [];
    const saved = await repository.saveMedia('local', kind, 'test', 'image.png', png.toString('base64'), 'image/png', {
      config, thumbnailBase64: webp.toString('base64'), fetchImpl: async (url, options) => {
        requests.push({ url: String(url), body: JSON.parse(options.body) }); return reply({ content: { sha } }, 201);
      }
    });
    assert.equal(saved.thumbnailSaved, true); assert.equal(saved.reference, 'photos/image.png');
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, new RegExp(`/course/${kind}s/test/photos/image.png$`));
    assert.match(requests[1].url, new RegExp(`/course/${kind}s/test/photos/\\.thumbs/image.png.webp$`));
    assert.equal(requests[0].body.content, png.toString('base64')); assert.equal(requests[1].body.content, webp.toString('base64'));
    assert.ok(requests.every(entry => !entry.url.includes('shared')));
  }
});

for (const [name, owner, directory, prefix, providerConfig = config] of [
  ['shared lesson and quiz', ['shared', '', ''], 'course/assets/shared', 'assets/shared/'],
  ['shared lesson images on Gitea', ['shared', '', ''], 'course/assets/shared', 'assets/shared/', { ...config, provider: 'gitea', baseUrl: 'https://git.example', apiUrl: 'https://git.example/api/v1' }],
  ['lesson folder', ['local', 'lesson', 'one.md'], 'course/lessons/one/photos', 'photos/'],
  ['lesson folder on Gitea', ['local', 'lesson', 'one.md'], 'course/lessons/one/photos', 'photos/', { ...config, provider: 'gitea', baseUrl: 'https://git.example', apiUrl: 'https://git.example/api/v1' }],
  ['question bank', ['local', 'question_bank', 'question-bank.json'], 'course/exams/.question-bank/photos', 'bank-photos/'],
  ['question bank on Gitea', ['local', 'question_bank', 'question-bank.json'], 'course/exams/.question-bank/photos', 'bank-photos/', { ...config, provider: 'gitea', baseUrl: 'https://git.example', apiUrl: 'https://git.example/api/v1' }]
]) test(`${name} images keep one list entry, support originals without thumbnails, and delete each pair together`, async () => {
  repository._test.clearCache();
  const files = new Map(), mutations = []; let revision = 1;
  const opts = { config: providerConfig, fetchImpl: async (url, options = {}) => {
    const name = decodeURIComponent(new URL(url).pathname.split('/contents/')[1]);
    assert.ok(name.startsWith(directory), 'Media operations stay in the owning library');
    const original = files.get(name);
    if (options.method === 'PUT' || options.method === 'POST') {
      const body = JSON.parse(options.body), version = String(revision++).padStart(40, 'a');
      files.set(name, { sha: version, buffer: Buffer.from(body.content, 'base64') }); mutations.push({ name, method: 'PUT' });
      return reply({ content: { sha: version } }, 201);
    }
    if (options.method === 'DELETE') {
      assert.equal(JSON.parse(options.body).sha, original?.sha);
      files.delete(name); mutations.push({ name, method: 'DELETE' }); return reply({ commit: { sha } });
    }
    if (name === directory || name === `${directory}/.thumbs`) {
      const entries = new Map();
      for (const [file, value] of files) {
        if (!file.startsWith(`${name}/`)) continue;
        const rest = file.slice(name.length + 1), part = rest.split('/')[0];
        entries.set(part, { name: part, type: rest.includes('/') ? 'dir' : 'file', size: value.buffer.length, sha: value.sha });
      }
      return reply([...entries.values()]);
    }
    if (!original) return reply({}, 404);
    if (providerConfig.provider === 'gitea') return reply({ sha: original.sha, encoding: 'base64', content: original.buffer.toString('base64') });
    return options.headers.Accept.includes('raw') ? reply(original.buffer) : reply({ sha: original.sha });
  } };
  const pair = await repository.saveMedia(...owner, 'pair.png', png.toString('base64'), 'image/png', { ...opts, thumbnailBase64: webp.toString('base64') });
  const legacy = await repository.saveMedia(...owner, 'old.png', png.toString('base64'), 'image/png', opts);
  assert.equal(pair.reference, `${prefix}pair.png`); assert.equal(pair.thumbnailSaved, true);
  assert.deepEqual((await repository.readMedia(...owner, pair.reference, opts)).buffer, png);
  assert.deepEqual((await repository.readMedia(...owner, pair.reference, { ...opts, variant: 'thumbnail' })).buffer, webp);
  const listed = await repository.listMedia(...owner, opts);
  assert.equal(listed.length, 2); assert.equal(listed.find(file => file.filename === 'pair.png').hasThumbnail, true);
  assert.equal(listed.find(file => file.filename === 'old.png').hasThumbnail, false);
  assert.deepEqual((await repository.readMedia(...owner, legacy.reference, { ...opts, variant: 'thumbnail' })).buffer, png);
  const before = mutations.length;
  await repository.saveMediaThumbnail(...owner, legacy.reference, legacy.sha, webp.toString('base64'), opts);
  assert.equal(mutations.length, before + 1); assert.equal(mutations.at(-1).name, `${directory}/.thumbs/old.png.webp`);
  const refreshed = await repository.listMedia(...owner, { ...opts, force: true });
  assert.equal(refreshed.find(file => file.filename === 'old.png').hasThumbnail, true, 'A saved thumbnail must remain visible after reloading the library');
  assert.equal(refreshed.length, 2, 'The original and its thumbnail remain one item');
  assert.deepEqual((await repository.readMedia(...owner, legacy.reference, { ...opts, variant: 'thumbnail' })).buffer, webp);
  await repository.deleteMedia(...owner, pair.reference, pair.sha, opts);
  assert.deepEqual(mutations.slice(-2).map(entry => entry.name), [`${directory}/.thumbs/pair.png.webp`, `${directory}/pair.png`]);
  assert.equal((await repository.listMedia(...owner, opts)).length, 1);
  files.delete(`${directory}/.thumbs/old.png.webp`);
  await repository.deleteMedia(...owner, legacy.reference, legacy.sha, opts);
  assert.equal(files.size, 0, 'An original without a thumbnail can be removed as well');
});

test('question bank media cannot escape its fixed owner or use exam-relative references', async () => {
  const opts = { config, fetchImpl: async () => { assert.fail('Invalid owners and references must be rejected before network access'); } };
  for (const id of ['other.json', '../question-bank.json', 'question-bank']) {
    await assert.rejects(repository.saveMedia('local', 'question_bank', id, 'a.png', png.toString('base64'), 'image/png', opts), error => error.code === 'INVALID_MEDIA_OWNER');
    assert.equal(content._test.validateMutationBody({ kind: 'media', scope: 'local', materialKind: 'question_bank', materialId: id, filename: 'a.png', contentBase64: png.toString('base64'), mimeType: 'image/png' }, 'PUT').ok, false);
  }
  for (const ref of ['photos/a.png', 'assets/shared/a.png', 'bank-photos/../a.png']) {
    await assert.rejects(repository.readMedia('local', 'question_bank', 'question-bank.json', ref, opts), error => error.code === 'INVALID_MEDIA_REFERENCE');
  }
});

test('thumbnail validation happens before any repository mutation and the request schema preserves it', async () => {
  let calls = 0;
  const options = { config, fetchImpl: async () => { calls++; throw Error('Must not write'); } };
  for (const [thumbnailBase64, code] of [[png.toString('base64'), 'MEDIA_INVALID'], [Buffer.concat([webp, Buffer.alloc(256 * 1024)]).toString('base64'), 'CONTENT_FILE_TOO_LARGE']]) {
    await assert.rejects(repository.saveMedia('local', 'exam', 'test', 'a.png', png.toString('base64'), 'image/png', { ...options, thumbnailBase64 }), error => error.code === code);
  }
  assert.equal(calls, 0);
  const body = { kind: 'media', scope: 'local', materialKind: 'presentation', materialId: 'test', filename: 'a.png', contentBase64: png.toString('base64'), mimeType: 'image/png', thumbnailBase64: webp.toString('base64') };
  assert.equal(content._test.validateMutationBody(body, 'PUT').value.thumbnailBase64, body.thumbnailBase64);
  assert.equal(content._test.validateMutationBody({ ...body, thumbnailBase64: {} }, 'PUT').ok, false);
  assert.equal(content._test.validateMutationBody({ ...body, thumbnailPath: '../other' }, 'PUT').ok, false);
});

test('failed derivative storage still returns the successfully stored original', async () => {
  const saved = await repository.saveMedia('local', 'presentation', 'test', 'a.png', png.toString('base64'), 'image/png', {
    config, thumbnailBase64: webp.toString('base64'), fetchImpl: async url => String(url).includes('.thumbs') ? reply({}, 503) : reply({ content: { sha } }, 201)
  });
  assert.equal(saved.sha, sha); assert.equal(saved.thumbnailSaved, false); assert.equal(saved.reference, 'photos/a.png');
});

test('thumbnail reads are isolated by owner and variant, caching the original only under its own key', async () => {
  repository._test.clearCache();
  const calls = [];
  const options = { config, fetchImpl: async url => {
    calls.push(String(url)); return String(url).includes('.thumbs') ? reply(webp) : reply(png);
  } };
  const full = await repository.readMedia('local', 'presentation', 'one', 'photos/image.png', options);
  const thumbnail = await repository.readMedia('local', 'presentation', 'one', 'photos/image.png', { ...options, variant: 'thumbnail' });
  assert.equal(full.mimeType, 'image/png'); assert.equal(thumbnail.mimeType, 'image/webp');
  assert.deepEqual(thumbnail.buffer, webp); assert.equal(calls.length, 2);
  await repository.readMedia('local', 'presentation', 'one', 'photos/image.png', { ...options, variant: 'thumbnail' });
  assert.equal(calls.length, 2);
  await repository.readMedia('local', 'exam', 'one', 'photos/image.png', { ...options, variant: 'thumbnail' });
  assert.equal(calls.length, 3); assert.match(calls[2], /exams\/one\/photos\/\.thumbs\//);
  await assert.rejects(repository.readMedia('local', 'presentation', 'one', 'photos/../secret.png', { ...options, variant: 'thumbnail' }));
  await assert.rejects(repository.readMedia('local', 'presentation', 'one', 'photos/image.png', { ...options, variant: '../' }));
  assert.equal(calls.length, 3);
  repository._test.clearCache(); let olderCalls = 0;
  const legacy = { config, variant: 'thumbnail', fetchImpl: async url => { olderCalls++; return String(url).includes('.thumbs') ? reply({}, 404) : reply(png); } };
  assert.deepEqual((await repository.readMedia('local', 'exam', 'old', 'photos/a.png', legacy)).buffer, png);
  await repository.readMedia('local', 'exam', 'old', 'photos/a.png', legacy);
  await repository.readMedia('local', 'exam', 'old', 'photos/a.png', { ...legacy, variant: '' });
  assert.equal(olderCalls, 3, 'Probe the derivative again, but fetch the full image only once');
});

test('deleting a media file removes its derivative using that derivative SHA', async () => {
  const calls = [], derivativeSha = 'b'.repeat(40);
  const result = await repository.deleteMedia('local', 'exam', 'test', 'photos/a.png', sha, { config,
    fetchImpl: async (url, options = {}) => {
      calls.push({ url: String(url), method: options.method || 'GET', body: options.body && JSON.parse(options.body) });
      return reply(options.method === 'DELETE' ? { commit: { sha } } : { sha: derivativeSha });
    }
  });
  assert.equal(result.deleted, true);
  assert.deepEqual(calls.map(call => call.method), ['GET', 'DELETE', 'DELETE']);
  assert.equal(calls[2].body.sha, sha); assert.equal(calls[1].body.sha, derivativeSha);
  assert.match(calls[1].url, /exams\/test\/photos\/\.thumbs\/a.png.webp$/);
});

test('one image plus its derivative folder is one library item, and older originals remain listed', async () => {
  const options = { config, fetchImpl: async url => {
    if (String(url).includes('/.thumbs')) return reply([{ type: 'file', name: 'a.png.webp', sha }]);
    return reply([{ type: 'file', name: 'a.png', size: 20, sha }, { type: 'file', name: 'old.png', size: 40, sha }, { type: 'dir', name: '.thumbs', sha }]);
  } };
  const listed = await repository.listMedia('local', 'presentation', 'test', options);
  assert.equal(listed.length, 2);
  assert.equal(listed.find(item => item.filename === 'a.png').hasThumbnail, true);
  assert.equal(listed.find(item => item.filename === 'old.png').hasThumbnail, false);
  assert.ok(listed.every(item => !item.reference.includes('.thumbs')));
});

test('deleting an original without a thumbnail succeeds and a thumbnail deletion failure keeps the original', async () => {
  const calls = [];
  await repository.deleteMedia('local', 'exam', 'test', 'photos/a.png', sha, { config, fetchImpl: async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    return String(url).includes('.thumbs') ? reply({}, 404) : reply({ commit: { sha } });
  } });
  assert.deepEqual(calls.map(call => call.method), ['GET', 'DELETE']);
  assert.ok(!calls[1].url.includes('.thumbs'));
  const failures = [];
  await assert.rejects(repository.deleteMedia('local', 'exam', 'test', 'photos/a.png', sha, { config, fetchImpl: async (url, options = {}) => {
    failures.push({ url: String(url), method: options.method || 'GET' });
    return options.method === 'DELETE' ? reply({}, 503) : reply({ sha });
  } }), error => error.code === 'CONTENT_REPOSITORY_UNAVAILABLE');
  assert.equal(failures.filter(call => call.method === 'DELETE' && !call.url.includes('.thumbs')).length, 0);
});

test('a conflict deleting the original can be retried after its thumbnail has already been removed', async () => {
  let thumbnailExists = true, conflict = true, originalExists = true;
  const opts = { config, fetchImpl: async (url, options = {}) => {
    if (String(url).includes('.thumbs')) {
      if (!thumbnailExists) return reply({}, 404);
      if (options.method === 'DELETE') { thumbnailExists = false; return reply({ commit: { sha } }); }
      return reply({ sha });
    }
    if (options.method === 'DELETE') {
      if (conflict) return reply({}, 409);
      originalExists = false; return reply({ commit: { sha } });
    }
    return reply(png);
  } };
  await assert.rejects(repository.deleteMedia('local', 'exam', 'conflict', 'photos/a.png', sha, opts), error => error.code === 'CONTENT_WRITE_CONFLICT');
  assert.equal(thumbnailExists, false); assert.equal(originalExists, true);
  repository._test.clearCache();
  assert.deepEqual((await repository.readMedia('local', 'exam', 'conflict', 'photos/a.png', { ...opts, variant: 'thumbnail' })).buffer, png);
  conflict = false;
  assert.equal((await repository.deleteMedia('local', 'exam', 'conflict', 'photos/a.png', sha, opts)).deleted, true);
  assert.equal(originalExists, false);
});

test('backfilling a thumbnail writes only the derivative and verifies the original revision', async () => {
  const calls = [];
  const opts = { config, fetchImpl: async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    if (options.method === 'PUT') return reply({ content: { sha } }, 201);
    return String(url).includes('.thumbs') ? reply({}, 404) : reply({ sha });
  } };
  const result = await repository.saveMediaThumbnail('local', 'presentation', 'test', 'photos/a.png', sha, webp.toString('base64'), opts);
  assert.equal(result.hasThumbnail, true); assert.equal(result.reference, 'photos/a.png');
  assert.equal(calls.filter(call => call.method === 'PUT').length, 1); assert.match(calls.at(-1).url, /photos\/\.thumbs\/a.png.webp$/);
  calls.length = 0;
  await assert.rejects(repository.saveMediaThumbnail('local', 'presentation', 'test', 'photos/a.png', 'b'.repeat(40), webp.toString('base64'), opts), error => error.code === 'CONTENT_WRITE_CONFLICT');
  assert.equal(calls.length, 1); assert.equal(calls[0].method, 'GET');
  const body = { kind: 'media_thumbnail', scope: 'local', materialKind: 'presentation', materialId: 'test', reference: 'photos/a.png', expectedSha: sha, thumbnailBase64: webp.toString('base64') };
  assert.equal(content._test.validateMutationBody(body, 'PUT').value.kind, 'media_thumbnail');
  assert.equal(content._test.validateMutationBody(body, 'DELETE').ok, false);
  assert.equal(content._test.validateMutationBody({ ...body, filename: 'other.png' }, 'PUT').ok, false);
});

test('incomplete exam drafts can own media, while publishing still rejects missing answers', async () => {
  const value = examModel.createExam({ examId: 'draft', questions: [{ questionId: 'q', type: 'short_text', prompt: 'Obejrzyj zdjęcie', acceptedAnswers: [] }] });
  value.status = 'draft';
  const json = examModel.serializeExam(value);
  assert.equal(exam.validateDefinition(JSON.parse(json), 'draft', { allowDraft: true }).valid, true);
  assert.equal(exam.validateDefinition(JSON.parse(json), 'draft').valid, false);
  assert.throws(() => examModel.serializeExam({ ...value, status: 'published' }), /poprawn/);
  const opts = { config, fetchImpl: async () => reply({ content: { sha } }, 201) };
  assert.equal((await repository.saveAsset('exam', 'draft', json, opts)).sha, sha);
  await assert.rejects(repository.saveAsset('exam', 'draft', JSON.stringify({ ...value, status: 'published' }), opts), error => error.code === 'QUESTION_ANSWER_REQUIRED');
  const invalidIds = { ...value, questions: [value.questions[0], value.questions[0]] };
  assert.equal(exam.validateDefinition(invalidIds, 'draft', { allowDraft: true }).valid, false);
});

function client(t, fetch) {
  const dom = new JSDOM('', { url: 'https://course.test', runScripts: 'outside-only' });
  const w = dom.window;
  w.ChemAuth = { getUser: () => ({ id: 'admin' }), getAccessToken: async () => 'fixture' };
  w.fetch = fetch;
  w.eval(fs.readFileSync(path.join(__dirname, '../public/assets/js/content-library.js'), 'utf8'));
  t.after(() => w.close());
  return w.ChemContentLibrary;
}
const media = { scope: 'local', materialKind: 'presentation', materialId: 'test', reference: 'photos/a.png', repositoryId: 'bio' };
const binary = blob => ({ ok: true, status: 200, blob: async () => blob });

test('progressive loading shows a thumbnail first, keeps variants separate and reuses both caches', async t => {
  const full = deferred(), small = deferred(), calls = [], shown = [];
  const api = client(t, async url => { calls.push(String(url)); return String(url).includes('variant=thumbnail') ? small.promise : full.promise; });
  const task = api.readMediaProgressively(media, (blob, info) => shown.push({ blob, ...info }));
  await tick(); assert.equal(calls.length, 2);
  small.resolve(binary(new Blob(['small'], { type: 'image/webp' }))); await tick();
  assert.equal(shown.length, 1); assert.equal(shown[0].thumbnail, true);
  full.resolve(binary(new Blob(['full'], { type: 'image/png' }))); await task;
  assert.equal(shown.length, 2); assert.equal(shown[1].thumbnail, false);
  await api.readMediaProgressively(media, () => {}); assert.equal(calls.length, 2);
});

test('late thumbnail never replaces an original and a failed original can leave a usable preview', async t => {
  const small = deferred(), shown = [];
  const api = client(t, async url => String(url).includes('variant=thumbnail') ? small.promise : binary(new Blob(['full'], { type: 'image/png' })));
  await api.readMediaProgressively(media, (blob, info) => shown.push(info.thumbnail));
  small.resolve(binary(new Blob(['small'], { type: 'image/webp' }))); await tick();
  assert.deepEqual(shown, [false]);
  const fallback = client(t, async url => String(url).includes('variant=thumbnail') ? binary(new Blob(['small'], { type: 'image/webp' })) : { ok: false, status: 404, json: async () => ({ error: 'CONTENT_FILE_NOT_FOUND' }) });
  const kept = await fallback.readMediaProgressively(media, () => {});
  assert.equal(await kept.text(), 'small');
});

test('creating a thumbnail bypasses a browser-cached full-size fallback on its next read', async t => {
  let generated = false; const reads = [];
  const api = client(t, async (url, options) => {
    if (options.method === 'PUT') { generated = true; return { ok: true, status: 200, json: async () => ({ reference: media.reference, hasThumbnail: true }) }; }
    reads.push(options.cache);
    return binary(new Blob([generated ? 'small' : 'original'], { type: generated ? 'image/webp' : 'image/png' }));
  });
  assert.equal(await (await api.readMediaBlob({ ...media, variant: 'thumbnail' })).text(), 'original');
  await api.createMediaThumbnail({ ...media, expectedSha: sha, thumbnailBase64: webp.toString('base64') });
  assert.equal(await (await api.readMediaBlob({ ...media, variant: 'thumbnail' })).text(), 'small');
  assert.deepEqual(reads, ['default', 'reload']);
});

test('saved media counts distinguish exact filenames, extensions and bank photos', async t => {
  t.mock.method(repository, 'listMedia', async () => ['photos/a.png', 'photos/a.png.webp', 'photos/b.jpg'].map(reference => ({ reference })));
  t.mock.method(repository, 'readAsset', async () => ({
    content: '![A](photos/a.png) ![A](photos/a.png) ![B](photos/a.png.webp) bank-photos/a.png photos/b.jpg.bak'
  }));
  const user = { id: 'author', app_metadata: { roles: ['admin'] } };
  t.mock.method(global, 'fetch', async () => reply(user));
  const result = await content.handler({
    httpMethod: 'GET', headers: { authorization: 'Bearer fixture' },
    queryStringParameters: { action: 'list-media', scope: 'local', materialKind: 'lesson', materialId: 'woda.md', usage: '1' }
  }, { clientContext: { identity: { url: 'https://course.example/.netlify/identity' }, user } });
  assert.equal(result.statusCode, 200, result.body);
  const { assets, references } = JSON.parse(result.body);
  assert.deepEqual(assets.map(asset => asset.usageCount), [2, 1, 0]);
  assert.equal(references, 3);
});

test('lesson folders probe hidden .thumbs on Gitea, keeping names with identical stems distinct', async () => {
  const provider = { ...config, provider: 'gitea', apiUrl: 'https://git.example/api/v1' };
  const assets = await repository.listMedia('local', 'lesson', 'one.md', { config: provider, fetchImpl: async url =>
    reply(String(url).includes('.thumbs')
      ? [{ name: 'model.png.webp', sha, type: 'file', size: 23 }, { name: 'model.jpg.webp', sha, type: 'file', size: 0 },
        { name: 'model.webp.webp', sha, type: 'file', size: 23 }]
      : ['model.png', 'model.jpg', 'model.webp'].map(name => ({ name, type: 'file', sha }))) });
  assert.deepEqual(Object.fromEntries(assets.map(a => [a.filename, a.hasThumbnail])), {
    'model.jpg': false, 'model.png': true, 'model.webp': true
  });
});

test('a failed .thumbs listing does not mislabel every original as missing a thumbnail', async () => {
  for (const status of [404, 503]) {
    const assets = await repository.listMedia('local', 'lesson', 'photo.md', { config, fetchImpl: async url =>
      String(url).includes('.thumbs') ? reply({}, status) : reply([{ type: 'dir', name: '.thumbs' }, { type: 'file', name: 'a.png', sha }]) });
    assert.equal(assets.length, 1); assert.equal(assets[0].hasThumbnail, null);
  }
});

test('large thumbnail lists are completed through the folder tree even when its parent is truncated', async () => {
  const files = Array.from({ length: 1000 }, (_, i) => ({ type: 'file', name: 'file-' + i + '.png.webp', sha }));
  const assets = await repository.listMedia('local', 'lesson', 'many.md', { config, fetchImpl: async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/git/trees/' + sha)) return reply({ truncated: false, tree: [{ type: 'blob', path: 'last.png.webp', sha }] });
    if (path.endsWith('/.thumbs')) return reply(files);
    return reply([{ type: 'file', name: 'last.png', sha }, { type: 'dir', name: '.thumbs', sha }]);
  } });
  assert.equal(assets[0].hasThumbnail, true);
});

test('racing lesson thumbnail writes reuse the committed file only if the original still matches', async () => {
  let conflicts = 0, exists = false, originalChanged = false;
  const opts = { config, fetchImpl: async (url, options) => {
    if (options.method === 'PUT') { conflicts++; exists = true; return reply({}, 409); }
    if (String(url).includes('.thumbs')) return exists ? reply({ type: 'file', sha, size: 10 }) : reply({}, 404);
    return reply({ sha: originalChanged && exists ? 'f'.repeat(40) : sha });
  } };
  const save = () => repository.saveMediaThumbnail('local', 'lesson', 'one.md', 'photos/a.png', sha, webp.toString('base64'), opts);
  assert.equal((await save()).created, false);
  assert.equal((await save()).created, false);
  assert.equal(conflicts, 1);
  exists = false; originalChanged = true;
  await assert.rejects(save(), { code: 'CONTENT_WRITE_CONFLICT' });
});

test('a malformed thumbnail lookup cannot report success and a zero-byte WebP is repaired in place', async () => {
  let existing = {}, writes = 0;
  const opts = { config, fetchImpl: async (url, options) => {
    if (options.method === 'PUT') {
      writes++;
      assert.equal(JSON.parse(options.body).sha, existing.sha);
      return reply({ content: { sha } });
    }
    return reply(String(url).includes('.thumbs') ? existing : { sha });
  } };
  const save = () => repository.saveMediaThumbnail('local', 'lesson', 'one.md', 'photos/a.png', sha, webp.toString('base64'), opts);
  await assert.rejects(save(), { code: 'CONTENT_REPOSITORY_RESPONSE_INVALID' });
  assert.equal(writes, 0);
  existing = { type: 'file', sha: 'b'.repeat(40), size: 0 };
  assert.equal((await save()).created, true); assert.equal(writes, 1);
});

test('a separate writer can create a WebP after a fallback without waiting for any cache TTL', async t => {
  repository._test.clearCache();
  let exists = false;
  const opts = { config, variant: 'thumbnail', fetchImpl: async url =>
    String(url).includes('.thumbs') ? exists ? reply(webp) : reply({}, 404) : reply(png) };
  const read = () => repository.readMedia('local', 'lesson', 'cache.md', 'photos/a.png', opts);
  const fallback = await read();
  assert.equal(fallback.thumbnailFallback, true);
  exists = true;
  const ready = await read();
  assert.deepEqual(ready.buffer, webp); assert.equal(ready.thumbnailFallback, undefined);

  const handler = require('../netlify/functions/content-media.js').handler;
  const user = { id: 'author', app_metadata: { roles: ['admin'] } };
  t.mock.method(global, 'fetch', async () => reply(user));
  let hits = 0;
  t.mock.method(repository, 'readMedia', async () => ++hits === 1 ? { ...fallback, sha } : ready);
  const api = client(t, async url => {
    const result = await handler({
      httpMethod: 'GET', headers: { authorization: 'Bearer fixture', 'if-none-match': '"' + sha + '"' },
      queryStringParameters: Object.fromEntries(new URL(url).searchParams)
    }, { clientContext: { identity: { url: 'https://course.example/.netlify/identity' }, user } });
    if (hits === 1) {
      assert.equal(result.statusCode, 200); assert.equal(result.headers.ETag, undefined);
      assert.match(result.headers['Cache-Control'], /no-store/);
    }
    return new Response(Buffer.from(result.body, 'base64'), { status: result.statusCode, headers: result.headers });
  });
  const image = { ...media, materialKind: 'lesson', materialId: 'cache.md', variant: 'thumbnail' };
  assert.equal((await api.readMediaBlob(image)).type, 'image/png');
  assert.equal((await api.readMediaBlob(image)).type, 'image/webp');
  assert.equal((await api.readMediaBlob(image)).type, 'image/webp');
  assert.equal(hits, 2);
});

test('the service worker respects thumbnail variants, explicit reloads and unrelated caches', async () => {
  const listeners = {}, deleted = [], fetched = [], stored = [], origin = 'https://course.example';
  const self = { location: { origin }, addEventListener: (name, fn) => { listeners[name] = fn; }, clients: { claim() {} } };
  const cache = { match: async () => new Response('old'), put: async key => stored.push(key) };
  const caches = { keys: async () => ['other', 'nextmed-media-v1', 'nextmed-media-v2'], delete: async k => deleted.push(k), open: async () => cache };
  const fetch = async req => { fetched.push(req); return new Response('fresh', { headers: { 'cache-control': 'private, no-store' } }); };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), { self, URL, caches, fetch });
  let pending;
  const waitUntil = promise => { pending = promise; };
  listeners.activate({ waitUntil }); await pending;
  assert.deepEqual(deleted, ['nextmed-media-v1']);
  const url = origin + '/.netlify/functions/content-media?ref=photos/a.png';
  const preview = url + '&variant=thumbnail';
  const invoke = async request => {
    let response;
    listeners.fetch({ request, respondWith(promise) { response = promise; } });
    return response && (await response).text();
  };
  assert.equal(await invoke(new Request(preview)), undefined);
  assert.equal(await invoke(new Request(url)), 'old');
  assert.equal(await invoke(new Request(url, { cache: 'reload' })), 'fresh');
  assert.equal(await invoke(new Request(url, { cache: 'no-store' })), undefined);
  listeners.message({ waitUntil, data: { type: 'PREFETCH_MEDIA', urls: [preview] } }); await pending;
  assert.deepEqual(stored, []); assert.equal(fetched.length, 1);
});

test('a thumbnail uses the catalog version of an original, even if an earlier read is cached', async t => {
  repository._test.clearCache();
  const provider = { ...config, provider: 'gitea', apiUrl: 'https://git.example/api/v1' };
  const old = 'c'.repeat(40), next = 'd'.repeat(40);
  let current = old, calls = 0;
  const opts = { config: provider, fetchImpl: async url => {
    calls++; assert.equal(new URL(url).searchParams.get('ref'), 'main');
    return reply({ sha: current, encoding: 'base64', content: Buffer.from(current).toString('base64') });
  } };
  const read = revision => repository.readMedia('local', 'lesson', 'file.md', 'photos/image.png', { ...opts, revision });
  assert.equal((await read()).sha, old);
  current = next;
  assert.equal((await read(next)).sha, next);
  assert.equal((await read(next)).sha, next);
  assert.equal(calls, 2);
  await assert.rejects(read(old), { code: 'CONTENT_WRITE_CONFLICT' });
  const urls = [];
  const api = client(t, async url => {
    const revision = new URL(url).searchParams.get('revision'); urls.push(revision);
    return binary(new Blob([revision], { type: 'image/png' }));
  });
  await api.readMediaBlob(media, { revision: old });
  const [previewSource, jobSource] = await Promise.all([api.readMediaBlob(media, { revision: next }), api.readMediaBlob(media, { revision: next })]);
  assert.equal(previewSource, jobSource);
  assert.equal(await jobSource.text(), next);
  assert.deepEqual(urls, [old, next]);
});
