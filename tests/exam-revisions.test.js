'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compare } = require('../public/members/module/studio/exam-revisions.js');

const q = (questionId, prompt = questionId) => ({ questionId, prompt });
const doc = (...questions) => ({ version: 1, questions });

test('exam comparison keeps independent additions, removals and changed ordering', () => {
  const base = doc(q('a'), q('b'), q('c'));
  const mine = doc(q('c'), q('new'), q('a'), q('b'));
  const theirs = doc(q('first'), q('a', 'updated'), q('c'), q('last'));
  const plan = compare(base, mine, theirs);
  assert.deepEqual(plan.resolve(), doc(q('first'), q('c'), q('new'), q('last'), q('a', 'updated')));
  assert.deepEqual(base, doc(q('a'), q('b'), q('c')));
});

test('exam comparison asks before combining an edited question with a different key or deletion', () => {
  const one = { ...q('a'), correctAnswer: 'a' };
  const draft = { ...one, prompt: 'Inne pytanie' };
  const changed = { ...one, correctAnswer:'b' };
  const plan = compare(doc(one, q('b')), doc(draft, q('b','Inne')), doc(changed));
  assert.equal(plan.changes.length, 2);
  assert.throws(() => plan.resolve(), /Wybierz/);
  plan.changes[0].choice = 'local';
  assert.throws(() => plan.resolve(), /Wybierz/);
  plan.changes[1].choice = 'remote';
  assert.deepEqual(plan.resolve(), doc(draft));
  plan.changes[0].choice = 'remote';
  assert.deepEqual(plan.resolve(), doc(changed));
});

test('exam comparison needs explicit choices for restored drafts without a known base', () => {
  const plan = compare(null, doc(q('a')), doc(q('b')));
  assert.equal(plan.changes.length, 2);
  assert.ok(plan.changes.every(item => !item.choice));
  assert.throws(() => plan.resolve(), /Wybierz/);
  assert.throws(() => compare(null, doc(q('a'), q('a')), doc(q('b'))), /identyfikatory/);
});
