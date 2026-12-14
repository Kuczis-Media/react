'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'public/members/dashboard.js'), 'utf8');

function configurator(t, entries) {
  const errors = [], virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'public/members/module/studio/admin/index.html'), 'utf8'), {
    url: 'https://course.test/members/module/studio/admin/?tab=content', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole
  });
  const w = dom.window, requests = [];
  w.ChemAuth = { getUser: () => ({ app_metadata: { roles: ['admin'] }, jwt: async () => 'fixture-token' }) };
  w.fetch = async (url, options) => {
    assert.equal(url, '/.netlify/functions/admin-content-repositories');
    const body = JSON.parse(options.body); requests.push(body);
    return { ok: true, status: 200, json: async () => ({ saved: true, requiresDeploy: true, scopes: ['functions'], repositories: body.repositories.map(repo => ({ ...repo, secret: '', tokenConfigured: true })) }) };
  };
  const exposed = source.replace(/  if \(document\.readyState === 'loading'\) document\.addEventListener\('DOMContentLoaded', init, \{ once: true \}\);\s*else init\(\);/, `
    window.repositoryTest = {
      render(entries) { adminContentConfigDrafts = entries.map(contentRepositoryDraft); adminContentConfigBaseline = contentConfigSignature(adminContentConfigDrafts); renderAdminContentConfigurator(); },
      collect: collectAdminContentDrafts, dirty: contentConfigHasUnsavedChanges,
      mark: markAdminContentDraftDirty, validate: validateAdminContentDrafts, save: saveAdminContentRepositories
    };`);
  assert.notEqual(exposed, source); w.eval(exposed); w.repositoryTest.render(entries);
  const list = w.document.getElementById('admin-content-config-list');
  list.addEventListener('change', w.repositoryTest.mark);
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return { w, d: w.document, api: w.repositoryTest, requests };
}

const entries = [
  { id: 'default', label: 'Egzaminy', repository: 'school/exams', ref: 'main', default: true, tokenConfigured: true },
  { id: 'lessons', label: 'Lekcje', repository: 'school/course', ref: 'main', root: 'kursy/medycyna', lessonMedia: true, tokenConfigured: true }
];

test('admin UI selects one lesson library independently of the default and saves the flag with the existing root', async t => {
  const h = configurator(t, entries), checks = h.d.querySelectorAll('[data-content-field="lessonMedia"]');
  assert.equal(checks[0].checked, false); assert.equal(checks[1].checked, true); assert.equal(h.api.dirty(), false);
  checks[0].click(); assert.equal(checks[1].checked, false); assert.equal(h.api.dirty(), true);
  assert.equal(h.api.collect()[0].default, true);
  checks[1].click(); assert.equal(checks[0].checked, false); assert.equal(h.api.dirty(), false);
  await h.api.save(false);
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].repositories[1].lessonMedia, true);
  assert.equal(h.requests[0].repositories[0].lessonMedia, false); assert.equal(h.requests[0].repositories[1].root, 'kursy/medycyna');
  assert.equal(h.requests[0].repositories[1].repository, 'school/course');
  assert.equal(h.d.querySelector('[data-content-field="lessonMedia"]').disabled, true, 'Saved configuration waits for deployment');
});

test('admin UI can clear the optional assignment and does not lose typed secrets when changing it', async t => {
  const h = configurator(t, entries), checks = h.d.querySelectorAll('[data-content-field="lessonMedia"]');
  const secret = h.d.querySelector('[data-content-field="secret"]'); secret.value = 'fixture-token-entered-in-draft';
  checks[0].click(); assert.equal(secret.value, 'fixture-token-entered-in-draft');
  checks[0].click(); assert.ok(h.api.collect().every(repo => !repo.lessonMedia));
  await h.api.save(false);
  assert.equal(h.requests.length, 1); assert.ok(h.requests[0].repositories.every(repo => repo.lessonMedia === false));
  assert.equal(h.requests[0].repositories[0].secret, 'fixture-token-entered-in-draft');
});

test('invalid multiple lesson assignments are blocked before an admin save request', async t => {
  const h = configurator(t, entries);
  h.d.querySelectorAll('[data-content-field="lessonMedia"]').forEach(input => { input.checked = true; });
  await h.api.save(false); assert.equal(h.requests.length, 0);
  assert.match(h.d.getElementById('admin-content-config-status').textContent, /najwyżej jedną bibliotekę obrazów lekcji/);
});
