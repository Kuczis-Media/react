const test = require('node:test');
const assert = require('node:assert/strict');

const promptModel = require('../public/members/module/studio/prompt-model.js');

test('a plain TXT instruction imports as one editable point without losing its numbered list', () => {
  const text = 'Pomagaj uczniowi.\n1. Zapytaj o dane.\n2. Sprawdź jednostki.';
  const model = promptModel.parsePrompt(text, 'guide.txt');
  assert.equal(model.points.length, 1);
  assert.equal(model.points[0].content, text);
  assert.match(promptModel.serializePrompt(model), /::punkt 1\nPomagaj uczniowi/);
});

test('prompt builder round-trips a JSON instruction', () => {
  const model = promptModel.createPrompt({
    filename: 'egzaminator.json',
    format: 'json',
    instruction: 'Sprawdzaj odpowiedź według kryteriów maturalnych.'
  });
  const source = promptModel.serializePrompt(model);
  const parsed = promptModel.parsePrompt(source, model.filename);

  assert.match(source, /"prompt": "Sprawdzaj odpowiedź/);
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.instruction, model.instruction);
  assert.equal(promptModel.validatePrompt(parsed).valid, true);
});

test('prompt builder imports, edits and serializes numbered TXT points', () => {
  const source = [
    '::punkt 1',
    'Naprowadzaj ucznia pytaniami.',
    '',
    '::punkt 3',
    'Sprawdź jednostki i cyfry znaczące.'
  ].join('\n');
  const model = promptModel.parsePrompt(source, 'pomoc.txt');
  model.points.push(promptModel.createPoint({
    number: 7,
    content: 'Na końcu podaj modelową odpowiedź.'
  }, 2));
  const output = promptModel.serializePrompt(model);

  assert.deepEqual(model.points.map((point) => point.number), [1, 3, 7]);
  assert.match(output, /::punkt 7\nNa końcu podaj modelową odpowiedź\./);
  assert.equal(promptModel.parsePrompt(output, 'pomoc.txt').points.length, 3);
});

test('prompt builder validates filenames, duplicate points and reserved headers', () => {
  const invalid = promptModel.createPrompt({
    filename: 'pomoc.txt',
    format: 'txt',
    points: [
      { number: 1, content: 'Pierwsza instrukcja.' },
      { number: 1, content: '::punkt 4\nZagnieżdżona instrukcja.' }
    ]
  });
  const result = promptModel.validatePrompt(invalid);

  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.code === 'DUPLICATE_POINT_NUMBER'));
  assert.ok(result.errors.some((error) => error.code === 'NESTED_POINT_HEADER'));
  assert.equal(promptModel.validateFilename('../sekret.json'), '');
  assert.equal(promptModel.filenameForFormat('pomoc.json', 'txt'), 'pomoc.txt');
});

test('prompt builder accepts legacy JSON prompt field names but exports a canonical prompt field', () => {
  const model = promptModel.parsePrompt(
    JSON.stringify({ system: ['Pierwsza linia.', 'Druga linia.'] }),
    'legacy.json'
  );
  const output = promptModel.serializePrompt(model);

  assert.equal(model.instruction, 'Pierwsza linia.\nDruga linia.');
  assert.deepEqual(Object.keys(JSON.parse(output)), ['prompt']);
});

test('saving rejects the filename actually typed instead of replacing it with a draft default', () => {
  for (const filename of ['', ' ', 'nazwa ze spacją.json', '../inna.json', 'instrukcja.md']) {
    const model = { filename, format: 'json', instruction: 'Zachowaj moją instrukcję.' };
    const validation = promptModel.validatePrompt(model);
    assert.equal(validation.valid, false, JSON.stringify(filename));
    assert.ok(validation.errors.some(error => error.code === 'INVALID_FILENAME'));
    assert.throws(() => promptModel.serializePrompt(model), /Nazwa musi/);
    assert.equal(model.filename, filename);
  }
  const valid = promptModel.validatePrompt({
    filename: '  moja-instrukcja.json  ', format: 'json', instruction: 'Treść.'
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.prompt.filename, 'moja-instrukcja.json');
});

test('saving rejects invalid edited point numbers without silently renumbering the instruction', () => {
  for (const number of [0, -1, 10000, 1.5, NaN, Infinity, '', null, true, undefined]) {
    const model = {
      filename: 'punkty.txt', format: 'txt',
      points: [{ id: 'preserved-id', number, content: 'Instrukcja powiązana z numerem.' }]
    };
    const validation = promptModel.validatePrompt(model);
    assert.equal(validation.valid, false, String(number));
    assert.ok(validation.errors.some(error => error.code === 'INVALID_POINT_NUMBER'));
    assert.throws(() => promptModel.serializePrompt(model), /nieprawidłowy numer/);
    assert.ok(Object.is(model.points[0].number, number));
  }
  const boundary = {
    filename: 'punkty.txt', format: 'txt',
    points: [{ number: 1, content: 'Pierwszy.' }, { number: '9999', content: 'Ostatni.' }]
  };
  assert.equal(promptModel.validatePrompt(boundary).valid, true);
  assert.deepEqual(promptModel.parsePrompt(promptModel.serializePrompt(boundary), boundary.filename)
    .points.map(point => point.number), [1, 9999]);
});

test('draft defaults remain available while oversized point sets stay intact for correction', () => {
  const fallback = promptModel.createPrompt({ filename: '../błąd.txt', format: 'txt' });
  assert.equal(fallback.filename, 'nowy-prompt.txt');
  assert.equal(fallback.points[0].number, 1);
  assert.equal(promptModel.createPoint({ number: 0 }, 3).number, 4);
  const points = Array.from({ length: 101 }, (_, index) => ({
    number: index + 1, content: `Instrukcja ${index + 1}.`
  }));
  const draft = promptModel.createPrompt({ filename: 'punkty.txt', format: 'txt', points });
  assert.equal(draft.points.length, 101);
  assert.equal(draft.points[100].content, 'Instrukcja 101.');
  for (const model of [{ filename: 'punkty.txt', format: 'txt', points }, draft]) {
    const validation = promptModel.validatePrompt(model);
    assert.equal(validation.valid, false);
    assert.ok(validation.errors.some(error => error.code === 'TOO_MANY_POINTS'));
    assert.throws(() => promptModel.serializePrompt(model), /maksymalnie 100 punktów/);
  }
});

test('TXT imports accept exactly 100 points and reject the 101st instead of discarding it', () => {
  const source = Array.from({ length: 100 }, (_, index) =>
    `::punkt ${index + 1}\nInstrukcja ${index + 1}.`).join('\n\n');
  const model = promptModel.parsePrompt(source, 'sto-punktow.txt');
  assert.equal(model.points.length, 100);
  assert.match(promptModel.serializePrompt(model), /::punkt 100\nInstrukcja 100\./);
  const oversized = `${source}\n\n::punkt 101\nTa instrukcja nie może zniknąć.`;
  assert.throws(() => promptModel.parsePrompt(oversized, 'punkty.txt'), /maksymalnie 100 punktów/);
  assert.throws(() => promptModel.parseTxt(oversized), /maksymalnie 100 punktów/);
});

test('import enforces the same instruction and UTF-8 file limits as save and copy', () => {
  const boundary = 'a'.repeat(promptModel.MAX_PROMPT_CHARS);
  for (const [source, filename] of [[JSON.stringify({ prompt: boundary }), 'tekst.json'], [boundary, 'tekst.txt']]) {
    const model = promptModel.parsePrompt(source, filename);
    assert.equal(promptModel.validatePrompt(model).valid, true);
  }
  assert.throws(() => promptModel.parsePrompt(JSON.stringify({ prompt: `${boundary}a` }), 'tekst.json'), /10000 znaków/);
  assert.throws(() => promptModel.parsePrompt(`${boundary}a`, 'tekst.txt'), /10000 znaków/);
  assert.throws(() => promptModel.parsePrompt(' '.repeat(promptModel.MAX_FILE_BYTES) + '{}', 'duzy.json'), /256 KiB/);
  assert.throws(() => promptModel.parsePrompt('\r\n'.repeat(promptModel.MAX_FILE_BYTES / 2) + '{"prompt":"Treść."}', 'crlf.json'), /256 KiB/);

  const model = {
    filename: 'unicode.txt', format: 'txt',
    points: Array.from({ length: 100 }, (_, index) => ({ number: index + 1, content: '€'.repeat(1000) }))
  };
  const source = model.points.map(point => `::punkt ${point.number}\n${point.content}`).join('\n\n');
  assert.ok(source.length < promptModel.MAX_FILE_BYTES);
  assert.ok(Buffer.byteLength(source, 'utf8') > promptModel.MAX_FILE_BYTES);
  assert.throws(() => promptModel.parsePrompt(source, model.filename), /256 KiB/);
  assert.ok(promptModel.validatePrompt(model).errors.some(error => error.code === 'FILE_TOO_LARGE'));
  assert.throws(() => promptModel.serializePrompt(model), /256 KiB/);
});
