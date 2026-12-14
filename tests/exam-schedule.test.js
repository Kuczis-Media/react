'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../public/members/module/studio/exam-model.js');
const engine = require('../netlify/exam-common.js');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const exam = availability => model.createExam({ examId: 'schedule', status: 'published', availability,
  questions: [{ questionId: 'one', type: 'short_text', prompt: 'Podaj wzór wody.', acceptedAnswers: ['H2O'] }] });

test('exam dates use an explicit zone while legacy absolute timestamps preserve their instant', () => {
  assert.equal(model.createExam().availability.timeZone, 'Europe/Warsaw');
  assert.equal(model.localDateTime('2026-01-15T10:00:00Z', 'Europe/Warsaw'), '2026-01-15T11:00');
  assert.equal(model.localDateTime('2026-07-15T10:00:00Z', 'Europe/Warsaw'), '2026-07-15T12:00');
  assert.equal(model.localDateTime('2026-07-15T10:00:00Z', 'America/New_York'), '2026-07-15T06:00');
  assert.equal(model.localDateTimeToInstant('2026-07-15T12:00', 'Europe/Warsaw').iso, '2026-07-15T10:00:00.000Z');
  const definition = exam({ mode: 'from', from: '2026-07-15T12:00:00+02:00' });
  assert.equal(definition.availability.from, '2026-07-15T10:00:00.000Z');
  assert.equal(exam({ mode: 'from', from: '2026-07-15T12:00:00+0200' }).availability.from, definition.availability.from);
  assert.equal(engine.normalizeDefinition(definition).availability.from, definition.availability.from);
  assert.equal(engine.publicMetadata(definition).availability.timeZone, 'Europe/Warsaw');
});

test('nonexistent spring hours and invalid calendar dates cannot silently shift an exam', () => {
  assert.equal(model.localDateTimeToInstant('2026-03-29T02:30', 'Europe/Warsaw').code, 'NONEXISTENT_LOCAL_TIME');
  assert.equal(model.localDateTimeToInstant('2026-02-30T12:00', 'Europe/Warsaw').code, 'INVALID_LOCAL_DATE');
  assert.equal(model.localDateTimeToInstant('2026-03-29T03:00', 'Europe/Warsaw').iso, '2026-03-29T01:00:00.000Z');
  assert.equal(model.localDateTimeToInstant('2026-01-15T10:00', 'Not/A_Timezone').code, 'INVALID_TIME_ZONE');
  assert.ok(Number.isNaN(model.instantTimestamp('2026-02-30T12:00:00Z')));
});

test('the repeated autumn hour requires an explicit occurrence and preserves an imported occurrence', () => {
  const ambiguous = model.localDateTimeToInstant('2026-10-25T02:30', 'Europe/Warsaw');
  assert.equal(ambiguous.code, 'AMBIGUOUS_LOCAL_TIME');
  assert.deepEqual(ambiguous.candidates, ['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']);
  for (const iso of ambiguous.candidates) {
    assert.equal(model.localDateTime(iso, 'Europe/Warsaw'), '2026-10-25T02:30');
    assert.equal(model.localDateTimeToInstant('2026-10-25T02:30', 'Europe/Warsaw', iso).iso, iso);
  }
});

test('offset-free imports remain unconfirmed until the author chooses the local date explicitly', () => {
  const definition = exam({ mode: 'from', from: '2026-07-15T12:00' });
  assert.equal(definition.availability.from, '2026-07-15T12:00');
  assert.equal(model.localDateTime(definition.availability.from, definition.availability.timeZone), '2026-07-15T12:00');
  assert.ok(model.validateExam(definition).errors.some(error => error.code === 'AVAILABILITY_DATE_INVALID'));
  assert.ok(engine.validateDefinition(definition).errors.some(error => error.code === 'AVAILABILITY_DATE_INVALID'));
  assert.equal(engine.availabilityState(definition, 'student').reason, 'EXAM_SCHEDULE_INVALID');
});

test('studio and backend reject missing or inverted active availability and allow incomplete drafts only', () => {
  for (const availability of [
    { mode: 'from' }, { mode: 'until' }, { mode: 'range', from: '2026-07-15T10:00:00Z' },
    { mode: 'range', from: '2026-07-15T10:00:00Z', until: '2026-07-15T09:00:00Z' },
    { mode: 'range', from: '2026-07-15T10:00:00Z', until: '2026-07-15T10:00:00Z' },
    { mode: 'from', from: 'not-a-date' }, { mode: 'always', timeZone: 'Wrong/Zone' }
  ]) {
    const definition = exam(availability);
    assert.equal(model.validateExam(definition).valid, false, JSON.stringify(availability));
    assert.equal(engine.validateDefinition(definition).valid, false, JSON.stringify(availability));
    assert.equal(engine.availabilityState(definition, 'student').available, false);
  }
  const draft = { ...exam({ mode: 'range' }), status: 'draft' };
  assert.equal(model.validateExam(draft, { allowDraft: true }).valid, true);
  assert.equal(engine.validateDefinition(draft, '', { allowDraft: true }).valid, true);
});

test('availability opens at the start instant and closes at the end instant, independently of display zone', () => {
  const definition = exam({ mode: 'range', from: '2026-07-15T10:00:00Z', until: '2026-07-15T11:00:00Z', timeZone: 'America/New_York' });
  const from = Date.parse(definition.availability.from), until = Date.parse(definition.availability.until);
  assert.equal(engine.availabilityState(definition, 'student', from - 1).reason, 'EXAM_NOT_OPEN_YET');
  assert.equal(engine.availabilityState(definition, 'student', from).available, true);
  assert.equal(engine.availabilityState(definition, 'student', until - 1).available, true);
  assert.equal(engine.availabilityState(definition, 'student', until).reason, 'EXAM_CLOSED');
});

test('local conversion keeps seconds and milliseconds and handles fractional UTC offsets', () => {
  const iso = '2026-07-15T10:00:05.123Z';
  const local = model.localDateTime(iso, 'Asia/Kathmandu');
  assert.equal(local, '2026-07-15T15:45:05.123');
  assert.equal(model.localDateTimeToInstant(local, 'Asia/Kathmandu').iso, iso);
});

function scheduleEditor(t, availability = {}) {
  const dom = new JSDOM('<main id="editor"></main>', { url: 'https://course.example/members/module/studio/' });
  t.after(() => dom.window.close());
  const document = dom.window.document, state = { exam: exam(availability) }, elements = { editor: document.querySelector('main') };
  const create = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  const input = (path, value, options = {}) => { const node = create('input'); node.type = options.type || 'text'; node.value = value || ''; node.dataset.examPath = path; for (const key of ['step', 'min', 'max']) if (options[key] != null) node[key] = options[key]; return node; };
  const field = (label, node, hint) => { const wrapper = create('label'); wrapper.append(create('span', '', label), node); if (hint) wrapper.append(create('small', '', hint)); return wrapper; };
  const select = (path, value, options) => { const node = create('select'); node.dataset.examPath = path; for (const option of options) { const choice = create('option', '', option.label); choice.value = option.value; node.append(choice); } node.value = value; return node; };
  let ui;
  const render = () => { elements.editor.replaceChildren(ui.availabilityScheduleEditor()); ui.updateAvailabilityFeedback(); };
  const source = fs.readFileSync(path.join(__dirname, '../public/members/module/studio/exam-builder.js'), 'utf8');
  const functions = source.slice(source.indexOf('  function availabilityScheduleEditor('), source.indexOf('  function audiencePicker('))
    + source.slice(source.indexOf('  function dateTimeLocal('), source.indexOf('  function formatDuration('));
  ui = new Function('document', 'window', 'modelApi', 'state', 'elements', 'create', 'field', 'input', 'select', 'saveDrafts', 'renderSummary', 'render', `${functions}; return { availabilityScheduleEditor, updateAvailabilityFeedback, updateAvailabilityPath };`)(
    document, dom.window, model, state, elements, create, field, input, select, () => {}, () => {}, render);
  elements.editor.addEventListener('change', event => { if (event.target.dataset.examPath) ui.updateAvailabilityPath(event.target.dataset.examPath, event.target.value); });
  const change = (path, value) => { const node = elements.editor.querySelector(`[data-exam-path="${path}"]`); node.value = value; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  render(); return { document, state, elements, change, render };
}

test('schedule fields show only relevant dates, reject DST gaps and retain UTC instants when switching the display zone', t => {
  const ui = scheduleEditor(t), { document, state, change } = ui;
  assert.equal(document.querySelector('input[type="datetime-local"]'), null);
  change('availability.mode', 'range');
  assert.equal(document.querySelectorAll('input[type="datetime-local"]').length, 2);
  change('availability.from', '2026-03-29T02:30');
  assert.equal(state.exam.availability.from, '2026-03-29T02:30');
  assert.match(document.querySelector('[data-schedule-date="from"] .exam-schedule-error').textContent, /nie istnieje/);
  assert.equal(document.querySelector('[data-schedule-hours="24"]').disabled, true, 'A shortcut cannot silently replace an invalid chosen opening time with now');
  change('availability.from', '2026-03-29T03:30');
  assert.equal(state.exam.availability.from, '2026-03-29T01:30:00.000Z');
  change('availability.until', '2026-03-29T03:00');
  assert.equal(document.querySelector('[data-exam-path="availability.until"]').getAttribute('aria-invalid'), 'true');
  change('availability.until', '2026-03-29T04:30');
  assert.equal(document.querySelector('.exam-schedule-summary').classList.contains('is-error'), false);
  change('availability.timeZone', 'UTC');
  assert.equal(state.exam.availability.from, '2026-03-29T01:30:00.000Z');
  assert.equal(document.querySelector('[data-exam-path="availability.from"]').value, '2026-03-29T01:30');
  document.querySelector('[data-schedule-hours="24"]').click();
  assert.equal(Date.parse(state.exam.availability.until) - Date.parse(state.exam.availability.from), 86_400_000);
});

test('the editor confirms an offset-free import and lets authors choose the repeated autumn hour explicitly', t => {
  const ui = scheduleEditor(t, { mode: 'from', from: '2026-07-15T12:00' });
  const confirm = ui.document.querySelector('[data-schedule-confirm="from"]');
  assert.equal(confirm.hidden, false); confirm.click();
  assert.equal(ui.state.exam.availability.from, '2026-07-15T10:00:00.000Z');
  ui.change('availability.from', '2026-10-25T02:30');
  let occurrence = ui.document.querySelector('[data-schedule-occurrence="from"]');
  assert.equal(occurrence.hidden, false); assert.equal(occurrence.value, '');
  occurrence.value = '2026-10-25T01:30:00.000Z'; occurrence.dispatchEvent(new ui.document.defaultView.Event('change', { bubbles: true }));
  assert.equal(ui.state.exam.availability.from, '2026-10-25T01:30:00.000Z');
  assert.equal(ui.document.querySelector('[data-exam-path="availability.from"]').hasAttribute('aria-invalid'), false);
  ui.render(); occurrence = ui.document.querySelector('[data-schedule-occurrence="from"]');
  assert.equal(occurrence.value, '2026-10-25T01:30:00.000Z');
});

test('student availability notices and blocked-access errors display the configured zone instead of the device zone', t => {
  const dom = new JSDOM('<section id="start"><div id="facts"></div></section>'); t.after(() => dom.window.close());
  const document = dom.window.document, elements = { start: document.querySelector('#start'), facts: document.querySelector('#facts') };
  const state = { definition: { availability: { mode: 'range', from: '2026-07-15T10:00:00Z', until: '2026-07-15T11:00:00Z', timeZone: 'Europe/Warsaw' } } };
  const source = fs.readFileSync(path.join(__dirname, '../public/members/module/exam/script.js'), 'utf8');
  const functions = source.slice(source.indexOf('  const ERROR_MESSAGES ='), source.indexOf('  function parseReference('))
    + source.slice(source.indexOf('  function errorMessage('), source.indexOf('  async function start('));
  const api = new Function('document', 'state', 'elements', `${functions}; return {renderAvailabilityNotice, errorMessage};`)(document, state, elements);
  api.renderAvailabilityNotice();
  const notice = document.querySelector('.exam-availability-info');
  assert.match(notice.textContent, /12:00.*13:00/);
  assert.match(notice.textContent, /Europe\/Warsaw/);
  assert.match(notice.textContent, /rozpoczęcia i wznowienia/);
  const message = api.errorMessage({ code: 'EXAM_NOT_OPEN_YET', payload: { availableAt: '2026-07-15T10:00:00Z', timeZone: 'America/New_York' } });
  assert.match(message, /06:00.*America\/New_York/);
  assert.match(api.errorMessage({ code: 'EXAM_SCHEDULE_INVALID' }), /wymagają poprawienia/);
  state.definition.availability.mode = 'always'; api.renderAvailabilityNotice();
  assert.equal(notice.hidden, true);
});
