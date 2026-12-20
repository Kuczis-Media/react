import React, { useState, useEffect, useRef, useCallback } from 'react';
import { register, Widget, LazyImage } from '../shared/runtime.jsx';
import { ModelInput } from './canvases.jsx';

register('studio-exam-list', ({ questions, selected, labels, bank = false, references = [] }) => <>{questions.map(({ question, reference = false, index: originalIndex }, index) => {
  const id = question.questionId;
  const actions = bank ? [references.includes(id) ? ['show-bank-reference', 'Pokaż w egzaminie'] : ['use-bank-question', 'Dodaj do egzaminu'],
    ['duplicate-bank-question', 'Duplikuj'], ['delete-bank-question', 'Usuń z banku']]
    : reference ? [['remove-bank-reference', 'Usuń z egzaminu']] : [['duplicate-question', 'Duplikuj'], ['delete-question', 'Usuń']];
  return <article key={`${id}:${reference}`} className={`exam-question-card${selected.includes(id) ? ' is-selected' : ''}`}>
    <button type="button" className="exam-question-select" data-exam-action={bank ? 'select-bank-question' : reference ? 'select-bank-reference' : 'select-question'} data-question-id={id}>
      <small>{(originalIndex ?? index) + 1}. {labels[question.type] || question.type}{reference ? ' · bank' : ''}</small><strong>{question.prompt || question.template || id}</strong>
    </button><span className="exam-question-actions">{actions.map(([action, label]) => <button key={action} type="button" className={`mini-button${/delete|remove/.test(action) ? ' is-danger' : ''}`}
      data-exam-action={action} data-question-id={id}>{label}</button>)}</span>
  </article>;
})}</>);

function Field({ label, children, className, math = false, hidden = false }) {
  const field = <label className={className} hidden={hidden}><span>{label}</span>{children}</label>;
  return math ? <div className="quiz-math-field">{field}<button type="button" className="mini-button assessment-equation-trigger" aria-label={`Dodaj równanie: ${label}`}
    onMouseDown={(e) => e.preventDefault()} onClick={(e) => window.ChemAssessmentEditor?.openFor(e.currentTarget.parentElement.querySelector('textarea,input'))}>fx · Dodaj równanie</button></div> : field;
}
function QuizCard({ question, index, count, renderOptions, renderFlashcard, renderOcclusion, renderAiSettings, deck, focusQuestionId, getUrl }) {
  const [open, setOpen] = useState(index < 3 || question.questionId === focusQuestionId);
  const revision = JSON.stringify(question);
  const optionsFactory = useCallback(() => renderOptions(question, index), [question, revision, index, renderOptions]);
  const flashcardFactory = useCallback(() => renderFlashcard(question), [question, revision, renderFlashcard]);
  const occlusionFactory = useCallback(() => renderOcclusion(question), [question, revision, renderOcclusion]);
  const aiFactory = useCallback(() => renderAiSettings?.(question), [question, revision, renderAiSettings]);
  useEffect(() => { if (question.questionId === focusQuestionId) setOpen(true); }, [focusQuestionId, question.questionId]);
  return <article className="quiz-question-card" data-question-id={question.questionId}>
    <header className="quiz-question-card-heading"><div><small>{question.type === 'flashcard' ? 'Fiszka' : 'Pytanie'} {index + 1}</small><strong>{['flashcard', 'image_occlusion'].includes(question.type) || deck ? 'Nauka bez punktów' : `${question.points} ${question.points === 1 ? 'punkt' : 'pkt'}`}</strong></div>
      <div className="quiz-question-actions"><button type="button" className="mini-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Zwiń' : 'Edytuj'}</button>
        {[['preview-question', 'Podgląd', 'Podgląd tej karty', false], ['up', '↑', 'Przenieś wyżej', index === 0], ['down', '↓', 'Przenieś niżej', index === count - 1], ['duplicate', 'Duplikuj', 'Duplikuj', false], ['delete', 'Usuń', 'Usuń', count === 1]].map(([action, text, label, disabled]) =>
          <button type="button" key={action} className={`mini-button${action === 'delete' ? ' is-danger' : ''}`} data-quiz-action={action} aria-label={label} disabled={disabled}>{text}</button>)}
      </div></header>
    {!open ? <p>{question.type === 'flashcard' ? question.front?.text || 'Fiszka z ilustracją' : question.prompt || 'Nowe pytanie'}</p> : question.type === 'image_occlusion' ? <Widget factory={occlusionFactory} revision={revision} /> : question.type === 'flashcard' ? <Widget factory={flashcardFactory} revision={revision} /> : <>
      <div className="quiz-question-controls"><Field label="Rodzaj"><ModelInput as="select" className="quiz-question-type" data-quiz-field="type" value={question.type}>
        {[['single', 'Jedna odpowiedź'], ['multiple', 'Wiele odpowiedzi'], ['true_false', 'Prawda / fałsz'], ['text', 'Odpowiedź tekstowa'], ['open', 'Pytanie otwarte'], ['flashcard', 'Fiszka'], ['image_occlusion', 'Obraz z maskami']].filter(([value]) => !deck || window.ChemQuizPractice.DECK_TYPES.includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </ModelInput></Field><Field label="Punkty" hidden={deck}><ModelInput type="number" min="0" max="10000" step="0.1" value={question.points} data-quiz-field="points" /></Field>
        <Field label="Wymagane" className="quiz-inline-check" hidden={deck}><input type="checkbox" defaultChecked={question.required} key={String(question.required)} data-quiz-field="required" /></Field></div>
      <Field label="Treść pytania" math><ModelInput as="textarea" rows="3" maxLength="3000" value={question.prompt} data-quiz-field="prompt" /></Field>
      <div className="quiz-question-media"><div><small>Obraz do pytania</small><code>{question.image.ref || question.image.alt || 'Brak obrazu'}</code></div>
        <button className="mini-button" type="button" data-quiz-action="select-media">{!question.image.ref && question.image.alt ? '＋ Dodaj obraz' : 'Wybierz obraz'}</button><button className="mini-button is-danger" type="button" data-quiz-action="remove-media" disabled={!question.image.ref && !question.image.alt}>Usuń obraz z pytania</button>
        {question.image.ref && getUrl && <LazyImage image={question.image} getUrl={getUrl} />}</div>
      <Widget factory={optionsFactory} revision={revision} />
      <Field label="Informacja zwrotna / wyjaśnienie" math><ModelInput as="textarea" rows="2" maxLength="3000" value={question.explanation} data-quiz-field="explanation" placeholder="Opcjonalne wyjaśnienie po sprawdzeniu" /></Field>
    </>}
    {open && renderAiSettings && <Widget factory={aiFactory} revision={revision} />}
  </article>;
}
register('studio-quiz', ({ questions, renderOptions, renderFlashcard, renderOcclusion, renderAiSettings, deck, focusQuestionId, getUrl }) => <>{questions.map((question, index) => <QuizCard key={question.questionId} question={question} index={index} count={questions.length} renderOptions={renderOptions} renderFlashcard={renderFlashcard} renderOcclusion={renderOcclusion} renderAiSettings={renderAiSettings} deck={deck} focusQuestionId={focusQuestionId} getUrl={getUrl} />)}</>);

function SlideThumbnailImage({ reference, repositoryId, presentationId, fit = 'cover' }) {
  const ref = useRef(null), [url, setUrl] = useState('');
  useEffect(() => {
    let active = true, objectUrl = '', observer, started = false;
    setUrl('');
    if (!reference || !window.ChemContentLibrary?.readMediaBlob) return undefined;
    const load = () => {
      if (started) return; started = true;
      observer?.disconnect();
      const shared = reference.startsWith('assets/shared/');
      window.ChemContentLibrary.readMediaBlob({ scope: shared ? 'shared' : 'local', materialKind: shared ? '' : 'presentation',
        materialId: shared ? '' : presentationId, repositoryId, reference, variant: 'thumbnail' }).then(blob => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob); setUrl(objectUrl);
      }).catch(() => {});
    };
    if (window.IntersectionObserver) { observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) load(); }, { rootMargin: '120px' }); observer.observe(ref.current); }
    else load();
    return () => { active = false; observer?.disconnect(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [reference, repositoryId, presentationId]);
  return <span ref={ref} className="presentation-thumb-image">{url && <img src={url} alt="" style={{ objectFit: fit }} />}</span>;
}
function SlideThumbnail({ slide, presentationId, repositoryId, aspectRatio }) {
  return <span className="presentation-slide-thumb-elements" aria-hidden="true">
    {slide.backgroundType === 'image' && slide.backgroundRef && <SlideThumbnailImage reference={slide.backgroundRef} repositoryId={slide.backgroundRepositoryId || repositoryId} presentationId={presentationId} />}
    {(slide.elements || []).slice(0, 40).map((el, index) => <span key={el.elementId || index} className={`presentation-thumb-el presentation-thumb-el-${el.type}`} style={{ left: `${el.x}%`, top: `${el.y}%`, width: `${el.width}%`, height: `${el.height}%`, zIndex: el.z, transform: `rotate(${el.rotation || 0}deg)`,
      ...(el.type === 'shape' ? { background: el.fill, borderColor: el.border, borderRadius: el.shape === 'circle' ? '50%' : undefined } : {}),
      ...(['text', 'heading'].includes(el.type) ? { color: el.color, fontSize: `${Math.max(3, (el.fontSize || 18) / 960 * 100)}cqw`, textAlign: el.align || 'left', fontWeight: el.fontWeight || (el.bold ? 700 : 400) } : {}) }}>
      {['text', 'heading'].includes(el.type) ? String(el.content || '').replace(/<[^>]*>/g, '')
        : el.type === 'image' ? <SlideThumbnailImage reference={el.ref} repositoryId={el.repositoryId || repositoryId} presentationId={presentationId} fit={el.fit} />
          : el.type === 'quiz' ? <span className="presentation-thumb-quiz">{({multiple_choice:'Wiele odpowiedzi',short_text:'Krótka odpowiedź',open_answer:'Pytanie otwarte'})[el.quizType] || 'Quiz'}<br />{['short_text','open_answer'].includes(el.quizType) ? '________________' : '☐ ☐ ☐'}</span>
            : el.type === 'formula' ? el.expression : el.type === 'icon' ? el.symbol : null}
    </span>)}
  </span>;
}
register('studio-presentation-slides', ({ slides, selected, onAction, onMove, presentationId, repositoryId, aspectRatio }) => <>{slides.map((slide, index) => <article key={slide.slideId} className={`presentation-slide-row${selected === slide.slideId ? ' is-selected' : ''}`}
  data-slide-id={slide.slideId} data-slide-index={index} draggable onDragStart={(event) => event.dataTransfer.setData('text/presentation-slide', slide.slideId)} onDragOver={(event) => event.preventDefault()}
  onDrop={(event) => { event.preventDefault(); onMove(event.dataTransfer.getData('text/presentation-slide'), index); }}>
  <span className="presentation-slide-number">{index + 1}</span><button type="button" className="presentation-slide-thumb" aria-current={selected === slide.slideId ? 'step' : undefined} aria-label={`Slajd ${index + 1}: ${slide.title}`} title={slide.title} style={{ aspectRatio: aspectRatio === '4:3' ? '4 / 3' : '16 / 9', background: slide.backgroundType === 'gradient' ? `linear-gradient(${slide.gradientAngle}deg, ${slide.gradientFrom}, ${slide.gradientTo})` : slide.background }}
    onClick={() => onAction('select', slide.slideId)}><SlideThumbnail slide={slide} presentationId={presentationId} repositoryId={repositoryId} aspectRatio={aspectRatio} /></button>
  <span className="presentation-slide-caption" title={slide.title}>{slide.title || `Slajd ${index + 1}`}</span>
  <div className="presentation-slide-actions">{[['up', '↑', 'Przesuń wyżej', !index], ['down', '↓', 'Przesuń niżej', index === slides.length - 1], ['duplicate', '⧉', 'Duplikuj', false], ['delete', '×', 'Usuń', slides.length < 2]].map(([action, text, label, disabled]) =>
    <button type="button" key={action} aria-label={label} title={label} className={action === 'delete' ? 'is-danger' : ''} disabled={disabled} onClick={() => onAction(action, slide.slideId)}>{text}</button>)}</div>
</article>)}</>);

register('studio-landing-sections', ({ sections, selected, labels, onSelect, onMove, onReorder }) => <>{sections.map((section, index) => <article key={section.id} className={`section-item${section.id === selected ? ' is-selected' : ''}${section.enabled ? '' : ' is-disabled'}`}
  data-section-id={section.id} draggable onDragStart={(event) => event.dataTransfer?.setData('text/nextmed-section', section.id)} onDragOver={(event) => event.preventDefault()}
  onDrop={(event) => { event.preventDefault(); onReorder(event.dataTransfer?.getData('text/nextmed-section'), section.id); }}>
  <span className="section-drag" title="Przeciągnij sekcję">⠿</span><button type="button" className="section-select" onClick={() => onSelect(section.id)}><strong>{labels[section.id] || section.id}</strong><small>{section.title || 'Bez tytułu'}</small></button>
  <span className="section-order">{[-1, 1].map((offset) => <button type="button" key={offset} aria-label={offset < 0 ? 'Przenieś wyżej' : 'Przenieś niżej'} disabled={index + offset < 0 || index + offset >= sections.length} onClick={() => onMove(index, index + offset)}>{offset < 0 ? '↑' : '↓'}</button>)}</span>
</article>)}</>);
