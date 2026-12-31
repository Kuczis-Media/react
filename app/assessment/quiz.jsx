import React, { useState, useEffect, useCallback } from 'react';
import { register, LazyImage, LimitedList, Widget } from '../shared/runtime.jsx';

import { ScoredAnswer } from './scored.jsx';

function EducationalText({ value, getUrl }) {
  const factory = useCallback(() => window.ChemQuizFlashcards.text(value, getUrl), [value, getUrl]);
  return window.ChemQuizFlashcards ? <Widget factory={factory} revision={value} /> : <span>{value}</span>;
}
function Flashcard({ question, getUrl, askAi }) {
  const factory = useCallback(() => window.ChemQuizFlashcards.card(question, getUrl, { askAi }), [question, getUrl, askAi]);
  return <Widget factory={factory} revision={question.questionId} />;
}
function ImageOcclusion({ question, getUrl, askAi }) {
  // Loading more quiz questions must not redraw a random mask or hide an
  // answer already uncovered in this card.
  const factory = useCallback(() => window.ChemQuizOcclusion.player(question, getUrl, { askAi }), [question, getUrl, askAi]);
  return <Widget factory={factory} revision={question.questionId} />;
}
function QuestionHelp({ question, getUrl, askAi }) {
  const factory = useCallback(() => window.ChemQuizFlashcards.aiHelp(question, getUrl, { askAi }), [question, getUrl, askAi]);
  return <Widget factory={factory} revision={question.questionId} />;
}
function QuizQuestion({ question: q, index, answers, results, locked, onAnswer, getUrl, showExplanation = true, askAi, notebook }) {
  const factory = useCallback(()=>notebook?.(q),[notebook,q]);
  const save = notebook && <Widget factory={factory} revision={q.questionId} />;
  const incoming = answers[q.questionId] ?? (['open', 'text'].includes(q.type) ? '' : []);
  const [value, setValue] = useState(incoming);
  const signature = JSON.stringify(incoming);
  useEffect(() => setValue(incoming), [signature]);
  const result = results[q.questionId];
  const pending = result?.reviewStatus === 'pending', ungraded = result?.reviewStatus === 'not_scored';
  const tone = result && !pending && !ungraded ? result.correct ? 'is-correct' : 'is-wrong' : '';
  function change(next) { if (locked) return; setValue(next); onAnswer(q.questionId, next); }
  const text = ['open', 'text'].includes(q.type);
  const Tag = q.type === 'text' || (q.type === 'open' && q.multiline !== false) ? 'textarea' : 'input';
  if (q.type === 'image_occlusion') return <div data-question-id={q.questionId}><ImageOcclusion question={q} getUrl={getUrl} askAi={askAi} />{save}</div>;
  if (q.type === 'flashcard') return <div data-question-id={q.questionId}><Flashcard question={q} getUrl={getUrl} askAi={askAi} />{save}</div>;
  return <fieldset className={`quiz-player-question ${tone}`} data-question-id={q.questionId}>
    <div className="quiz-player-question-heading"><span>Pytanie {index + 1}</span><span>{q.type === 'open' && q.gradingMode === 'ungraded' ? 'bez punktów' : `${q.points} pkt`}</span></div>
    {save}<div className="quiz-player-prompt"><EducationalText value={q.prompt} getUrl={getUrl} /></div>
    {q.image?.ref && <LazyImage image={q.image} getUrl={getUrl} />}
    {window.ChemScored?.quiz.includes(q.type) ? <ScoredAnswer question={q} value={value} change={change} disabled={locked} /> : text ? <Tag className={`quiz-player-text${q.type === 'open' ? ' quiz-player-open-answer' : ''}`} type={Tag === 'input' ? 'text' : undefined}
      rows={Tag === 'textarea' ? q.type === 'open' ? 7 : 2 : undefined} value={value} maxLength={q.type === 'open' ? 8000 : 500} disabled={locked}
      autoComplete="off" data-answer-text="1" aria-label={`Odpowiedź: ${q.prompt}`} placeholder="Wpisz odpowiedź…" onChange={(e) => change(e.target.value)} />
      : q.options.map((option) => <label className="quiz-player-option" key={option.optionId}>
        <input type={q.type === 'multiple' ? 'checkbox' : 'radio'} name={`quiz-answer-${q.questionId}`} value={option.optionId} disabled={locked}
          checked={Array.isArray(value) && value.includes(option.optionId)} onChange={(e) => change(q.type === 'multiple' ? e.target.checked ? [...value, option.optionId] : value.filter((id) => id !== option.optionId) : [option.optionId])} />
        <EducationalText value={option.text} getUrl={getUrl} />{option.image?.ref && <LazyImage image={option.image} getUrl={getUrl} />}</label>)}
    {text && window.ChemAssessmentEditor && <button type="button" disabled={locked} className="quiz-player-button is-secondary assessment-equation-trigger"
      onMouseDown={(e) => e.preventDefault()} onClick={(e) => window.ChemAssessmentEditor.openFor(e.currentTarget.closest('fieldset').querySelector('[data-answer-text]'))}>fx · Dodaj równanie</button>}
    <p className={`quiz-player-feedback ${tone}`} hidden={!result}>{result && (pending ? 'Odpowiedź zapisana — oczekuje na ocenę.' : ungraded ? 'Odpowiedź zapisana — to pytanie nie wpływa na wynik.'
      : result.message || `${result.correct ? 'Poprawnie' : 'Ocena częściowa lub niepoprawna'} · ${result.points}/${result.maximum} pkt${result.feedback ? ` — ${result.feedback}` : result.explanation ? ` — ${result.explanation}` : ''}`)}</p>
    {result && q.type !== 'open' && window.ChemQuizFlashcards && window.ChemQuizPractice ? <Widget factory={() => window.ChemQuizFlashcards.feedback(q, result.practice || (result.comparison || result.optionStates ? result : window.ChemQuizPractice.evaluate(q, value)), getUrl, showExplanation)} revision={JSON.stringify([result, value])} /> : result?.correctAnswers?.length > 0 && <div className="quiz-player-answer-key" data-local-answer-key="1">
      <strong>{q.type === 'text' ? 'Akceptowane odpowiedzi' : 'Poprawne odpowiedzi'}</strong>
      <ul>{result.correctAnswers.map((answer, index) => <li key={index}>{answer}</li>)}</ul>
    </div>}
    {q.aiHelpEnabled === true && <QuestionHelp question={q} getUrl={getUrl} askAi={askAi} />}
  </fieldset>;
}
register('quiz-questions', ({ questions, revealId, ...props }) => {
  const minimum = revealId ? Math.ceil((questions.findIndex((q) => q.questionId === revealId) + 1) / 24) * 24 : 24;
  return <LimitedList items={questions} minimum={minimum} pageSize={24} label="pytań" renderItem={(q, index) => <QuizQuestion key={q.questionId} question={q} index={index} {...props} />} />;
});
register('quiz-result', ({ score, title, message, onRefresh }) => <><strong>{score}</strong><div><h2>{title}</h2><p>{message}</p>
  {onRefresh && <button type="button" className="quiz-player-button is-secondary" onClick={(event) => onRefresh(event.currentTarget)}>Odśwież wynik</button>}
</div></>);
register('quiz-deck', (props) => <Widget factory={() => window.ChemQuizFlashcards.study(props)} revision={props.questions} />);
