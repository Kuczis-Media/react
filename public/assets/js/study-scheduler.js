(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ChemStudyScheduler = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000, MINUTE = 60000;
  const MODES = Object.freeze({ all: 'Wszystkie karty', due: 'Do powtórzenia dzisiaj', new: 'Nowe', failed: 'Błędne', hard: 'Trudne' });
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
  const DEFAULT_SETTINGS = Object.freeze({ againMinutes: 1, hardMinutes: 240, goodDays: 1, easyDays: 3, intervalMultiplier: 1, maxIntervalDays: 365 });
  const SETTINGS_LIMITS = Object.freeze({ againMinutes: [1, 60], hardMinutes: [10, 720], goodDays: [1, 30], easyDays: [1, 90], intervalMultiplier: [.5, 2], maxIntervalDays: [30, 3650] });
  function normalizeSettings(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const settings = {};
    for (const [key, [min, max]] of Object.entries(SETTINGS_LIMITS)) {
      const number = typeof source[key] === 'number' && Number.isFinite(source[key]) ? source[key] : DEFAULT_SETTINGS[key];
      settings[key] = key === 'intervalMultiplier' ? Math.round(clamp(number, min, max) * 100) / 100 : Math.round(clamp(number, min, max));
    }
    settings.hardMinutes = Math.max(settings.againMinutes, settings.hardMinutes);
    settings.easyDays = Math.max(settings.goodDays, settings.easyDays);
    settings.maxIntervalDays = Math.max(settings.easyDays, settings.maxIntervalDays);
    return settings;
  }
  function validSettings(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !Object.hasOwn(DEFAULT_SETTINGS, key))) return false;
    const settings = { ...DEFAULT_SETTINGS, ...value };
    for (const [key, [min, max]] of Object.entries(SETTINGS_LIMITS)) {
      const number = settings[key];
      if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max || (key !== 'intervalMultiplier' && !Number.isInteger(number))) return false;
    }
    return settings.againMinutes <= settings.hardMinutes && settings.hardMinutes / 1440 <= settings.goodDays
      && settings.goodDays <= settings.easyDays && settings.easyDays <= settings.maxIntervalDays;
  }
  // NextMed interval ladder; four ratings resemble Anki, not SM-2 or FSRS.
  function fuzzInterval(interval, random = Math.random, maximum = 365) {
    if (interval < 3) return interval;
    const fuzzRange = Math.min(1, interval * 0.05);
    const rnd = clamp(typeof random === 'function' ? random() : Number(random) || 0.5, 0, 1);
    const delta = (rnd * 2 - 1) * fuzzRange;
    return Math.max(1, Math.min(maximum, Math.round((interval + delta) * 100) / 100));
  }

  function formatInterval(intervalInDays) {
    if (!Number.isFinite(intervalInDays) || intervalInDays <= 0) return '1 min';
    if (intervalInDays < 1 / 24) return `${Math.max(1, Math.round(intervalInDays * 1440))} min`;
    if (intervalInDays < 1) {
      const hours = Math.round(intervalInDays * 24);
      return hours <= 1 ? '1 godz.' : `${hours} godz.`;
    }
    const days = Math.round(intervalInDays);
    if (days === 1) return '1 dzień';
    if (days < 30) return `${days} dni`;
    if (days < 365) {
      const months = Math.round(days / 30);
      return months === 1 ? '1 mies.' : `${months} mies.`;
    }
    const years = (days / 365).toFixed(1);
    return `${years} r.`;
  }

  function review(previous, grade, now = Date.now(), answer = null, correct = null, options = {}) {
    if (![1, 2, 3, 4].includes(grade) || !Number.isFinite(now)) throw new Error('INVALID_REVIEW');
    const settings = normalizeSettings(options?.schedule);
    const p = previous || {}, interval = clamp(p.interval, 0, settings.maxIntervalDays), ease = clamp(p.ease || 1, .65, 1.6);
    const nextEase = Math.round(clamp(ease + ({ 1: -.15, 2: -.05, 3: .03, 4: .08 })[grade], .65, 1.6) * 100) / 100;
    let nextInterval = grade === 1 ? settings.againMinutes * MINUTE / DAY
      : grade === 2 ? Math.max(settings.hardMinutes / 1440, Math.min(2, interval * .6 * settings.intervalMultiplier))
        : grade === 3 ? Math.max(settings.goodDays, interval * (1.5 + nextEase * .35) * settings.intervalMultiplier)
          : Math.max(settings.easyDays, interval * (2 + nextEase * .6) * settings.intervalMultiplier);
    if (options && options.fuzz) {
      nextInterval = fuzzInterval(nextInterval, options.random, settings.maxIntervalDays);
    }
    const ms = Math.min(settings.maxIntervalDays * DAY, Math.round(nextInterval * DAY));
    const wasCorrect = typeof correct === 'boolean' ? correct : grade !== 1;
    const repetitions = Math.min(1e6, (p.repetitions || 0) + 1);
    const intervalDays = ms / DAY;
    const status = grade === 1 || intervalDays < 1 ? 'learning' : repetitions >= 2 ? 'review' : 'learning';
    const dueTime = now + ms;
    const dueIso = new Date(dueTime).toISOString();
    return {
      status,
      easeFactor: nextEase,
      dueDate: dueIso.split('T')[0],
      repetitions,
      interval: intervalDays,
      ease: nextEase,
      dueAt: dueIso,
      lastReviewedAt: new Date(now).toISOString(),
      lastGrade: grade,
      attempts: Math.min(1e6, (p.attempts || 0) + 1),
      correct: Math.min(1e6, (p.correct || 0) + Number(wasCorrect)),
      hardMarks: Math.min(1e6, (p.hardMarks || 0) + Number(grade === 2)),
      incorrect: Math.min(1e6, (p.incorrect || 0) + Number(!wasCorrect)),
      lastCorrect: wasCorrect,
      lastAnswer: Array.isArray(answer) ? answer.slice(0, 12).map((a) => String(a).slice(0, 500)) : answer == null ? null : String(answer).slice(0, 500)
    };
  }

  function predictIntervals(previous, now = Date.now(), options = {}) {
    const predictions = {};
    [1, 2, 3, 4].forEach((grade) => {
      const next = review(previous, grade, now, null, null, options);
      predictions[grade] = {
        interval: next.interval,
        dueAt: next.dueAt,
        timeLabel: formatInterval(next.interval),
        status: next.status,
        ease: next.ease
      };
    });
    return predictions;
  }

  function cards(questions) {
    return questions.flatMap((q) => {
      if (q.type !== 'image_occlusion') return [{ ...q, studyKey: q.questionId }];
      if (q.occlusion.mode === 'all') return [{ ...q, studyKey: `${q.questionId}/all`, activeMaskIds: q.occlusion.masks.map((m) => m.maskId) }];
      return q.occlusion.masks.map((m) => ({ ...q, studyKey: `${q.questionId}/${m.maskId}`, activeMaskIds: [m.maskId] }));
    });
  }
  function matches(state, mode, now = Date.now()) {
    if (mode === 'new') return !state?.attempts;
    if (mode === 'failed') return state?.lastGrade === 1 || state?.lastCorrect === false;
    if (mode === 'hard') return state?.lastGrade === 2;
    if (mode === 'due') return Boolean(state?.dueAt && Date.parse(state.dueAt) <= now);
    return true;
  }
  function select(all, records, mode, now = Date.now(), random = Math.random) {
    const selected = all.filter((q) => matches(records[q.studyKey], mode, now)), groups = new Map();
    const output = selected.filter((q) => {
      if (q.type !== 'image_occlusion' || q.occlusion.mode !== 'random') return true;
      if (!groups.has(q.questionId)) groups.set(q.questionId, []);
      groups.get(q.questionId).push(q); return false;
    });
    groups.forEach((group) => output.push(group[Math.min(group.length - 1, Math.floor(clamp(random(), 0, 1) * group.length))]));
    return output;
  }
  function stats(all, records, now = Date.now()) {
    const result = { total: all.length, new: 0, due: 0, failed: 0, hard: 0, hardMarks: 0, attempts: 0, correct: 0, incorrect: 0 };
    all.forEach((q) => { const s = records[q.studyKey]; for (const mode of ['new', 'due', 'failed', 'hard']) if (matches(s, mode, now)) result[mode]++;
      for (const key of ['attempts', 'correct', 'incorrect', 'hardMarks']) result[key] += Number(s?.[key]) || 0;
    }); return result;
  }
  return Object.freeze({
    DAY, MINUTE, MODES, review, cards, select, matches, stats,
    fuzzInterval, formatInterval, predictIntervals, DEFAULT_SETTINGS, SETTINGS_LIMITS, normalizeSettings, validSettings
  });
});
