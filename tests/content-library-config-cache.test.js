'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/assets/js/content-library.js'), 'utf8');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function client() {
  const state = {
    repositories: [
      { id: 'lessons', provider: 'github', repository: 'school/course', ref: 'main', root: 'old-course', default: true, configured: true, lessonMedia: true },
      { id: 'quizzes', provider: 'github', repository: 'school/quizzes', ref: 'main', root: 'quiz-course', configured: true }
    ],
    requests: [], holds: new Map()
  };
  const listeners = new Map();
  const context = vm.createContext({
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout, structuredClone,
    location: { origin: 'https://course.test' },
    ChemAuth: { getUser: () => ({ id: 'fixture-admin' }), getAccessToken: async () => 'fixture-token' },
    addEventListener: (name, callback) => listeners.set(name, callback),
    fetch: async (rawUrl, options) => {
      const url = new URL(String(rawUrl)), action = url.pathname.endsWith('/content-media') ? 'image' : url.searchParams.get('action');
      const repo = url.searchParams.get('repo') || '';
      const configuration = state.repositories.find(entry => repo && repo !== 'default' ? entry.id === repo : entry.default);
      const version = configuration?.root || configuration?.repository || 'unconfigured';
      const record = { action, repo, cache: options.cache, variant: url.searchParams.get('variant') || '' };
      state.requests.push(record);
      let payload;
      if (action === 'repositories') payload = { repositories: structuredClone(state.repositories) };
      else if (action === 'list-media') payload = { assets: [{ reference: 'assets/shared/model.png', filename: `${version}.png`, sha: 'a'.repeat(40) }] };
      else if (action === 'list') payload = { assets: [{ filename: `${version}.md` }] };
      else if (action === 'read') payload = { content: version };
      else if (action === 'status') payload = { repository: structuredClone(configuration) };
      else if (action === 'studio-bootstrap') payload = {
        repositories: structuredClone(state.repositories), repository: structuredClone(configuration),
        assets: { lesson: [{ filename: `${version}.md` }] }
      };
      else if (action !== 'image') throw new Error(`Unexpected client request ${url}`);
      const hold = state.holds.get(action)?.shift();
      if (hold) { hold.started.resolve(); await hold.release.promise; }
      return action === 'image'
        ? new Response(`${version}:${record.variant || 'original'}`, { headers: { 'content-type': 'image/png' } })
        : new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } });
    }
  });
  vm.runInContext(source, context);
  state.api = context.ChemContentLibrary;
  state.count = (action, repo) => state.requests.filter(request => request.action === action && (repo === undefined || request.repo === repo)).length;
  state.hold = action => {
    const hold = { started: deferred(), release: deferred() };
    if (!state.holds.has(action)) state.holds.set(action, []);
    state.holds.get(action).push(hold);
    return hold;
  };
  state.authChanged = () => listeners.get('chem-auth-user-changed')();
  return state;
}

const media = (repositoryId = 'lessons', variant) => ({ repositoryId, scope: 'shared', reference: 'assets/shared/model.png', ...(variant ? { variant } : {}) });

test('fresh repository configuration invalidates only changed IDs, including original and thumbnail HTTP cache', async () => {
  const h = client(), api = h.api;
  await api.repositories();
  await api.list('lesson', { repositoryId: 'lessons' });
  await api.readLesson('one.md', { repositoryId: 'lessons' });
  await api.status({ repositoryId: 'lessons' });
  await api.listMedia(media()); await api.listMedia(media('quizzes'));
  await api.readMediaBlob(media()); await api.readMediaBlob(media('lessons', 'thumbnail'));
  const unrelated = await api.readMediaBlob(media('quizzes'));
  h.repositories[0].root = 'new-course';
  await api.repositories({ refresh: true });
  assert.equal((await api.list('lesson', { repositoryId: 'lessons' }))[0].filename, 'new-course.md');
  assert.equal((await api.readLesson('one.md', { repositoryId: 'lessons' })).content, 'new-course');
  assert.equal((await api.status({ repositoryId: 'lessons' })).repository.root, 'new-course');
  for (const action of ['list', 'read', 'status']) assert.equal(h.count(action, 'lessons'), 2, action);
  assert.equal((await api.listMedia(media()))[0].filename, 'new-course.png');
  assert.equal((await api.listMedia(media('quizzes')))[0].filename, 'quiz-course.png');
  assert.equal(await (await api.readMediaBlob(media())).text(), 'new-course:original');
  assert.equal(await (await api.readMediaBlob(media('lessons', 'thumbnail'))).text(), 'new-course:thumbnail');
  assert.equal(await api.readMediaBlob(media('quizzes')), unrelated);
  assert.equal(h.count('list-media', 'lessons'), 2); assert.equal(h.count('list-media', 'quizzes'), 1);
  assert.equal(h.count('image', 'quizzes'), 1);
  assert.ok(h.requests.filter(request => request.action === 'image' && request.repo === 'lessons').slice(2).every(request => request.cache === 'reload'));
  await api.readMediaBlob(media()); assert.equal(h.count('image', 'lessons'), 4, 'Fresh Blobs remain reusable after the configuration change');
});

test('a configuration change detaches stale in-flight lists and Blobs without poisoning fresh reads', async () => {
  const h = client(), api = h.api;
  await api.repositories();
  const listHold = h.hold('list-media'), imageHold = h.hold('image');
  const oldList = api.listMedia(media()), oldImage = api.readMediaBlob(media());
  await Promise.all([listHold.started.promise, imageHold.started.promise]);
  h.repositories[0].root = 'new-course'; await api.repositories({ refresh: true });
  const newList = await api.listMedia(media()), newImage = await api.readMediaBlob(media());
  assert.equal(newList[0].filename, 'new-course.png'); assert.equal(await newImage.text(), 'new-course:original');
  listHold.release.resolve(); imageHold.release.resolve();
  assert.equal((await oldList)[0].filename, 'old-course.png'); assert.equal(await (await oldImage).text(), 'old-course:original');
  assert.equal((await api.listMedia(media()))[0].filename, 'new-course.png');
  assert.equal(await api.readMediaBlob(media()), newImage);
  assert.equal(h.count('list-media'), 2); assert.equal(h.count('image'), 2);
});

test('provider, repository and branch changes also invalidate the same configured ID', async () => {
  for (const [field, value] of [['provider', 'gitea'], ['repository', 'school/new-course'], ['ref', 'release']]) {
    const h = client(), api = h.api;
    await api.repositories(); await api.listMedia(media()); await api.readMediaBlob(media());
    h.repositories[0][field] = value; await api.repositories({ refresh: true });
    await api.listMedia(media()); await api.readMediaBlob(media());
    assert.equal(h.count('list-media'), 2, field); assert.equal(h.count('image'), 2, field);
    assert.equal(h.requests.at(-1).cache, 'reload');
  }
});

test('changing the default invalidates both default aliases while retaining explicit owners', async () => {
  const h = client(), api = h.api;
  await api.repositories();
  for (const id of ['', 'default', 'lessons']) { await api.listMedia(media(id)); await api.readMediaBlob(media(id)); }
  h.repositories[0].default = false; h.repositories[1].default = true;
  await api.repositories({ refresh: true });
  for (const id of ['', 'default']) {
    assert.equal((await api.listMedia(media(id)))[0].filename, 'quiz-course.png');
    assert.equal(await (await api.readMediaBlob(media(id))).text(), 'quiz-course:original');
    assert.equal(h.count('image', id), 2);
  }
  await api.listMedia(media('lessons')); await api.readMediaBlob(media('lessons'));
  assert.equal(h.count('list-media', 'lessons'), 1); assert.equal(h.count('image', 'lessons'), 1);
});

test('labels and lesson assignment alone do not evict content, and cached bootstrap cannot restore old flags', async () => {
  const h = client(), api = h.api;
  await api.studioBootstrap({ repositoryId: 'lessons' });
  await api.listMedia(media()); const image = await api.readMediaBlob(media());
  h.repositories[0].label = 'Nowa nazwa'; h.repositories[0].lessonMedia = false; h.repositories[1].lessonMedia = true;
  await api.repositories({ refresh: true });
  await api.studioBootstrap({ repositoryId: 'lessons' });
  const repositories = await api.repositories();
  assert.equal(repositories[1].lessonMedia, true); assert.equal(repositories[0].label, 'Nowa nazwa');
  await api.listMedia(media()); assert.equal(await api.readMediaBlob(media()), image);
  assert.equal(h.count('studio-bootstrap'), 1); assert.equal(h.count('list-media'), 1); assert.equal(h.count('image'), 1);
});

test('an older pending bootstrap cannot reseed metadata or builder lists after a configuration change', async () => {
  const h = client(), api = h.api;
  await api.repositories();
  const hold = h.hold('studio-bootstrap'), oldBootstrap = api.studioBootstrap({ repositoryId: 'lessons' });
  await hold.started.promise;
  h.repositories[0].root = 'new-course'; h.repositories[0].lessonMedia = false; h.repositories[1].lessonMedia = true;
  await api.repositories({ refresh: true });
  const fresh = await api.studioBootstrap({ repositoryId: 'lessons' });
  assert.equal(fresh.assets.lesson[0].filename, 'new-course.md');
  hold.release.resolve(); await oldBootstrap;
  assert.equal((await api.repositories())[1].lessonMedia, true);
  assert.equal((await api.list('lesson', { repositoryId: 'lessons' }))[0].filename, 'new-course.md');
  assert.equal((await api.studioBootstrap({ repositoryId: 'lessons' })).assets.lesson[0].filename, 'new-course.md');
  assert.equal(h.count('studio-bootstrap'), 2); assert.equal(h.count('list'), 0);
});

test('first metadata discovery clears earlier unversioned reads and supports legacy default IDs', async () => {
  const h = client(), api = h.api;
  h.repositories = [{ ...h.repositories[0], id: 'default' }];
  await api.listMedia(media('default')); await api.readMediaBlob(media('default'));
  h.repositories[0].root = 'new-course'; await api.repositories();
  assert.equal((await api.listMedia(media('default')))[0].filename, 'new-course.png');
  assert.equal(await (await api.readMediaBlob(media('default'))).text(), 'new-course:original');
  assert.equal(h.count('list-media'), 2); assert.equal(h.count('image'), 2);
});
