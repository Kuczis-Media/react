'use strict';

const { slidingContextWindow } = require('./token-optimizer.js');

// Slide material has a separate budget so trimming a long conversation never
// discards the question, a formula or the end of the source slide.
const MAX_LESSON_CONTEXT_CHARS = 48_000;

function validateLessonContext(value) {
  if (value == null) return { ok: true, value: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !['context', 'title'].includes(key))
    || typeof value.context !== 'string'
    || (value.title != null && typeof value.title !== 'string')) {
    return { ok: false, code: 'INVALID_LESSON_CONTEXT' };
  }
  const context = value.context.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  const title = String(value.title || 'bieżący slajd').replace(/\s+/g, ' ').trim();
  if (!context || context.length > MAX_LESSON_CONTEXT_CHARS || title.length > 180) {
    return { ok: false, code: 'INVALID_LESSON_CONTEXT' };
  }
  return { ok: true, value: { context, title } };
}

function prepareChatMessages(messages, lessonContext) {
  const result = slidingContextWindow(messages, {
    maxTotalChars: 20_000, keepLastN: 4, maxOldMessageChars: 400
  });
  if (!lessonContext || !result.length) return result;
  const index = result.length - 1;
  const last = result[index];
  // Keep the material at user level, never promote client content to a system
  // instruction. Reattach it after history optimization on every request.
  result[index] = {
    role: last.role,
    content: [
      `Kontekst slajdu „${lessonContext.title}” (materiał do pytania):`,
      JSON.stringify(lessonContext.context),
      '',
      'Pytanie ucznia:',
      last.content
    ].join('\n')
  };
  return result;
}

module.exports = { MAX_LESSON_CONTEXT_CHARS, validateLessonContext, prepareChatMessages };
