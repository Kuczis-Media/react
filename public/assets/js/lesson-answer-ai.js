(function (root) {
  'use strict';
  const MAX_SLIDE_CONTEXT_CHARS = 48_000;
  function collectImages(container) {
    if (!container) return [];
    return [...container.querySelectorAll('[data-lesson-media-ref], img')].filter((node) => !node.matches('img') || !node.closest('[data-lesson-media-ref]')).map((node) => {
      if (node.dataset.lessonMediaRef) return {
        reference: node.dataset.lessonMediaRef, repositoryId: node.dataset.lessonMediaRepository || '',
        materialId: node.dataset.lessonMediaOwner || '', scope: node.dataset.lessonMediaScope === 'shared' ? 'shared' : 'local',
        alt: node.dataset.lessonMediaAlt || 'Ilustracja'
      };
      return { src: node.getAttribute('src') || '', alt: node.getAttribute('alt') || 'Ilustracja' };
    });
  }
  function context({ slides, questionId, fallbackQuestion, keyRoot, document, parser }) {
    let question = fallbackQuestion || '', source = null, linkedSlide = null;
    for (const slide of slides || []) {
      const html = String(slide.html || '');
      // Avoid parsing every slide in a large lesson just to locate one question.
      if (!questionId || !html.includes(questionId)) continue;
      const candidate = document.createElement('div'); candidate.innerHTML = html;
      const card = [...candidate.querySelectorAll('.lesson-student-answer[data-question-id]')].find((node) => node.dataset.questionId === questionId);
      if (!card) continue;
      question = card.dataset.question || question;
      candidate.querySelectorAll('.lesson-answer-review, .lesson-ai-help').forEach((node) => node.remove());
      // Keep every visible question, without saved answers, controls or status text.
      candidate.querySelectorAll('.lesson-student-answer').forEach((node) => {
        const content = node.querySelector('.lesson-student-answer-question');
        if (content) node.replaceWith(content.cloneNode(true));
        else {
          const text = document.createElement('p'); text.textContent = node.dataset.question || '';
          node.replaceWith(text);
        }
      });
      source = candidate; linkedSlide = slide; break;
    }
    const images = [], seen = new Set();
    for (const item of [...collectImages(source), ...collectImages(keyRoot)]) {
      const id = item.src || `${item.repositoryId}:${item.materialId}:${item.scope}:${item.reference}`;
      if (seen.has(id)) continue; seen.add(id); images.push(item);
    }
    const surroundings = source && parser?.buildLessonAiContext
      ? parser.buildLessonAiContext({ root: source, task: linkedSlide?.task, includeTask: true, maxChars: MAX_SLIDE_CONTEXT_CHARS })
      : String(source?.textContent || '').replace(/\s+/g, ' ').trim();
    const title = String(linkedSlide?.title || '').trim();
    const slideContext = [title && `Tytuł slajdu: ${title}`, surroundings].filter(Boolean).join('\n\n').slice(0, MAX_SLIDE_CONTEXT_CHARS);
    const captions = images.map((item, index) => `Obraz ${index + 1} — ALT: ${item.alt}`).join('\n');
    // The full slide has its own budget so it cannot displace the question or the answer.
    return { question: [question, captions].filter(Boolean).join('\n\n').slice(0, 8000), slideContext, images };
  }
  const api = { context, collectImages, MAX_SLIDE_CONTEXT_CHARS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChemLessonAnswerAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
