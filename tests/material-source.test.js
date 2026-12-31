'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAssetContent } = require('../netlify/content-repository')._test;
const studio = '../public/members/module/studio/';
const player = require('../public/members/module/lesson/lesson-parser');
require(studio + 'lesson-source');
require(studio + 'material-source');
require(studio + 'source-guides');
const models = {};
const documents = {};
const source = globalThis.ChemMaterialSource;

function target(mode) {
  return { id:'teacher', filename:'lekcja.md', [mode + 'Id']:'woda',
    metadata:{}, availability:{ audienceMode:'all', userIds:[] }, questionRefs:[] };
}
const parse = (mode, raw, current = target(mode)) => source.parse(mode, models[mode], raw, current);
const types = (actual, expected) => assert.deepEqual([...new Set(actual)].sort(), [...expected].sort());

for (const mode of ['lesson', 'presentation', 'quiz', 'exam']) {
  const api = models[mode] = require(studio + mode + '-model');
  require(studio + 'guide-' + mode);
  const guide = source.instructions(mode, api);
  // Read what teachers actually copy, including the fences and formatting.
  const examples = documents[mode] = Array.from(guide.matchAll(/~~~~(?:md|json)\n([\s\S]*?)\n~~~~/g), match => match[1]);
  test(mode + ' guide covers the complete native catalog and survives edit/export/reimport', () => {
    assert.ok(examples.length >= 2);
    assert.equal(examples.length, globalThis.ChemSourceGuides.examples(mode, api).length);
    assert.doesNotMatch(guide, /undefined|\[object Object\]|data:image\//);
    assert.equal(guide, source.instructions(mode, api));
    const all = examples.map(raw => {
      const lesson = mode === 'lesson';
      const model = parse(mode, '```' + (lesson ? 'markdown' : 'json') + '\r\n' + raw + '\r\n```');
      if (lesson) {
        const exportDraft = value => api.serializeLesson(value, {draft:true}).trim();
        assert.equal(exportDraft(model), raw);
        assert.equal(exportDraft(parse(mode, exportDraft(model))), raw);
        assert.equal(model.id, 'teacher');
        const complete = parse(mode, raw.replace(/^ref: *$/gm,'ref: photos/woda.webp'));
        assert.deepEqual(api.validateLesson(complete).errors, []);
        const markdown = api.serializeLesson(complete);
        assert.equal(validateAssetContent('lesson','lekcja.md',markdown),markdown);
        assert.equal(player.parseLesson(markdown, 'lekcja.md').slides.length, model.slides.length);
        assert.equal(api.serializeLesson(parse(mode, markdown)), markdown);
      } else {
        const backend = require('../netlify/' + mode + '-common');
        const serialize = mode === 'exam' ? api.serializeExam : api.serialize;
        const content = serialize(model);
        assert.equal(validateAssetContent(mode, 'woda', content), content);
        assert.deepEqual(model, JSON.parse(raw));
        const specification = guide.split('~~~~')[0];
        function checkFields(value) {
          if (!value || typeof value !== 'object') return;
          if (!Array.isArray(value)) {
            for (const key of Object.keys(value)) assert.ok(specification.includes(key), 'Missing field in ' + mode + ' guide — ' + key);
          }
          Object.values(value).forEach(checkFields);
        }
        checkFields(model);
        assert.deepEqual(parse(mode, serialize(model)), model);
        assert.deepEqual(backend.validateDefinition(model, 'woda').errors, []);
        const complete = JSON.parse(raw, (key, v) => v?.ref === '' && v.alt ? {...v, ref:'photos/woda.webp'} : v);
        if (mode === 'exam') complete.status = 'published';
        else complete.metadata.status = 'published';
        if (complete.mode === 'deck') complete.metadata.courseId = 'kurs';
        assert.equal(source.placeholders(complete), 0);
        if (source.placeholders(model)) {
          const unfinished = JSON.parse(raw);
          if (mode === 'exam') unfinished.status = 'published';
          else unfinished.metadata.status = 'published';
          if (unfinished.mode === 'deck') unfinished.metadata.courseId = 'kurs';
          assert.equal(backend.validateDefinition(unfinished,'woda').valid, false);
          assert.throws(() => serialize(unfinished));
        }
        const validation = mode === 'exam' ? api.validateExam(complete) : api.validate(complete);
        assert.deepEqual(validation.errors, []);
        assert.deepEqual(backend.validateDefinition(complete, 'woda').errors, []);
      }
      return model;
    });
    assert.ok(all.some(model => source.placeholders(model) > 0));
    if (mode === 'lesson') {
      const slides = all.flatMap(doc => doc.slides);
      types(slides.flatMap(s => s.blocks.map(b => b.type)), api.BLOCK_TYPES);
      types(slides.filter(s => s.task).map(s => s.task.type), api.TASK_TYPES);
      for (const directive of Object.keys(globalThis.ChemLessonSource.fields)) {
        if (directive !== 'zadanie') assert.ok(examples.some(code => code.includes(':::' + directive)), directive);
      }
    } else if (mode === 'presentation') {
      const slides = all.flatMap(doc => doc.slides);
      const elements = slides.flatMap(slide => slide.elements);
      types(slides.map(s => s.layout), api.LAYOUTS);
      types(elements.map(el => el.type), api.ELEMENT_TYPES);
      types(elements.filter(el => el.type === 'quiz').map(el => el.quizType),
        ['single_choice','multiple_choice','short_text','open_answer',...require('../public/assets/js/scored-questions').presentation]);
    } else {
      types(all.filter(doc => doc.mode !== 'deck').flatMap(doc => doc.questions.map(q => q.type)), api.QUESTION_TYPES);
      if (mode === 'quiz') {
        types(all.find(doc => doc.mode === 'deck').questions.map(q => q.type), globalThis.ChemQuizPractice.DECK_TYPES);
        for (const name of Object.keys(globalThis.ChemQuizOcclusionModel.MODES)) assert.ok(guide.includes(name), name);
      }
    }
  });
}

test('import preserves the active identity, audience, course and omitted bank links without mutating the original', () => {
  for (const mode of ['presentation','quiz','exam']) {
    const current = target(mode);
    current[mode+'Id'] = 'moj-material';
    current.availability = {audienceMode:'selected',userIds:['existing']};
    current.questionRefs = ['bank-1'];
    current.metadata = {courseId:'zajecia',active:true};
    const before = JSON.stringify(current);
    const input = JSON.parse(documents[mode][mode === 'quiz' ? 2 : 0]);
    if (mode === 'exam') {
      input.status = 'published';
      delete input.questionRefs;
    }
    const model = parse(mode, JSON.stringify(input), current);
    assert.equal(JSON.stringify(current), before);
    assert.equal(model[mode+'Id'], 'moj-material');
    assert.equal(mode === 'exam' ? model.status : model.metadata.status, 'draft');
    if (mode === 'exam') {
      assert.deepEqual(model.questionRefs, current.questionRefs);
      assert.equal(model.availability.audienceMode, 'selected');
      assert.deepEqual(model.availability.userIds, ['existing']);
    }
    if (mode === 'quiz') {
      assert.equal(model.metadata.courseId, 'zajecia');
      assert.equal(model.metadata.active, true);
    }
  }
});

test('rejects unknown fields, unsafe references, missing keys, bad IDs and lossy factory corrections', () => {
  function reject(mode, mutate) {
    const value = JSON.parse(documents[mode][1]);
    mutate(value);
    assert.throws(() => parse(mode, JSON.stringify(value)), Error, mutate.toString());
  }
  for (const mode of ['presentation','quiz','exam']) {
    assert.throws(() => parse(mode, '{\n  "version": \n}'), /Wiersz 3/);
    assert.throws(() => parse(mode, '{"a":1,"\u0061":2}'), /powtórzone/);
    assert.throws(() => parse(mode, '{"__proto__":{}}'), /niedozwolone/);
    assert.throws(() => parse(mode, '['.repeat(25) + ']'.repeat(25)), /zagnieżdżenia/);
    reject(mode, doc => { doc.metadata.unknown = 3; });
    reject(mode, doc => { doc.metadata[mode === 'exam' ? 'name' : 'title'] = 'a'.repeat(1000); });
  }
  const element = (doc, type) => doc.slides.flatMap(s => s.elements).find(el => el.type === type);
  reject('presentation', doc => { element(doc,'image').ref = 'data:image/png;base64,abc'; });
  reject('presentation', doc => { element(doc,'button').href = 'javascript:alert(1)'; });
  reject('presentation', doc => { element(doc,'text').type = 'unknown'; });
  reject('presentation', doc => { element(doc,'quiz').options.forEach(o => delete o.correct); });
  reject('presentation', doc => { doc.slides[1].slideId = doc.slides[0].slideId; });
  for (const mode of ['quiz','exam']) {
    reject(mode, doc => { doc.questions[0].type = 'unknown'; });
    reject(mode, doc => { doc.questions[0].questionId = doc.questions[1].questionId; });
    reject(mode, doc => { doc.questions[0].options.push(doc.questions[0].options[0]); });
  }
  reject('quiz', doc => { doc.questions[0].options.forEach(o => delete o.correct); });
  reject('quiz', doc => { doc.questions[2].options.forEach(o => { o.correct = false; }); });
  reject('quiz', doc => { doc.questions[1].image.ref = 'https://other.invalid/file.png'; });
  reject('exam', doc => { delete doc.questions[0].correctAnswerIds; });
  reject('exam', doc => { doc.questions[1].images[0].ref = 'photos/a//b.webp'; });
  reject('exam', doc => { doc.questions.find(q => q.type === 'ordering').correctOrder.pop(); });
  reject('exam', doc => { delete doc.questions.find(q => q.type === 'number').correctNumber; });
});

test('Markdown import reports bad directives, unsafe links, missing answers and discarded extra layout children', () => {
  for (const text of [':::pdf\nid: documents/test.pdf\npdf_mode: local\n:::', ':::pdf\nid: https://example.org/a.pdf\npdf_mode: drive\n:::', ':::board\nvariant: bitpaper\nboard_mode: auto\n:::', ':::board\nboard_mode: url\n:::', ':::invalid\n:::', ':::style size=biggest\nSekcja\n:::',':::task\ntype: text\n:::',
    ':::image\nref: \n:::', ':::layout x=10\n# A\n\nB\n:::', ':::image\nref: ../file.png\nalt: obraz\n:::',
    '[Link](javascript:alert(1))', ':::task\ntype: abcd\noptions: jeden|dwa|trzy|cztery\nanswer: A|B\n:::',
    ':::image\nref:\nalt: opis\nwidth: 500\n:::', ':::style\nTreść']) {
    assert.throws(() => parse('lesson', '# Tytuł\n\n' + text), Error, text);
  }
  assert.throws(() => parse('lesson', 'ą'.repeat(262145)), /512 KiB/);
});
