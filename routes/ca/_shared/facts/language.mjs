/** Language levels from test results: CLB for English, NCLC for French. */

import { getFact, monthsAt, parseDate, weakestState } from '../../../../engine/facts.mjs';
import { given, missing, stateOf } from './common.mjs';

const ABILITIES = ['listening', 'reading', 'writing', 'speaking'];
const OFFICIAL_LANGUAGES = ['en', 'fr'];

function levelFor(testInfo, ability, score, where) {
  if (!given(score)) return undefined;
  if (typeof score !== 'number' || score < 0) {
    throw new Error(`${where}: ${ability} must be a number of 0 or more, got ${JSON.stringify(score)}`);
  }
  if (score > testInfo.max[ability]) {
    const hint = testInfo.hint ? `. ${testInfo.hint}` : '';
    throw new Error(`${where}: ${ability} is ${score}, but ${testInfo.name} goes up to ${testInfo.max[ability]}${hint}`);
  }
  const reached = testInfo.levels.filter((row) => score >= row[ability]);
  return Math.max(0, ...reached.map((row) => row.level));
}

/** Reads one test result on a date. `problem` says why it does not count on that date. */
function readTest(entry, where, { tests, validity }, asOf) {
  const info = tests[entry.test];
  if (given(entry.score_column) && entry.score_column !== info.score_column) {
    throw new Error(`${where}: score_column ${JSON.stringify(entry.score_column)} cannot be used. ${info.hint ?? `${info.name} has only one`}`);
  }
  const levels = Object.fromEntries(ABILITIES.map((a) => [a, levelFor(info, a, entry.scores?.[a], where)]));
  const known = Object.values(levels).filter((level) => level !== undefined);
  const result = {
    language: info.language,
    chosen: entry.first_official_language === true,
    levels,
    complete: known.length === ABILITIES.length,
    lowest: known.length ? Math.min(...known) : -1,
    total: known.reduce((sum, level) => sum + level, 0),
    state: stateOf(entry),
  };
  const doubt = (reason) => {
    result.state = weakestState([result.state, 'assumed']);
    result.reason = reason;
  };
  if (info.score_column && !given(entry.score_column)) doubt('score_column_not_stated');
  if (!given(entry.date)) {
    // A test still to be sat has no date yet. A result already in hand should have one.
    if (stateOf(entry) === 'verified') doubt('date_not_stated');
    return result;
  }
  const taken = monthsAt(parseDate(entry.date, `${where}/date`));
  const now = monthsAt(parseDate(asOf, 'asOf'));
  if (taken > now) return { ...result, problem: 'not_taken_yet' };
  if (now - taken >= validity.months) return { ...result, problem: 'expired' };
  return result;
}

const bySolidity = (a, b) => {
  const rank = ({ state }) => ['verified', 'assumed', 'planned'].indexOf(state);
  return rank(a) - rank(b);
};
/** Highest in the weakest ability, then overall. A first language has a minimum in every one. */
const byWeakest = (a, b) => b.lowest - a.lowest || b.total - a.total || bySolidity(a, b);
/** Highest overall. A partner's points are given ability by ability. */
const byTotal = (a, b) => b.total - a.total || b.lowest - a.lowest || bySolidity(a, b);

/**
 * The best usable result in each language. The person has to name their first official language.
 * When both languages are usable and none is named, the stronger one is put first and marked
 * assumed, because the other order can score higher.
 */
function readTests(entries, where, tables, asOf, order) {
  const results = [];
  const unrecognised = [];
  entries.forEach((entry, i) => {
    if (Object.hasOwn(tables.tests, entry.test)) results.push(readTest(entry, `${where}/${i}`, tables, asOf));
    // A German certificate says `language: de` and is for another country. Anything else may be
    // a misspelt name, and must not be read as "took no test".
    else if (!given(entry.language) || OFFICIAL_LANGUAGES.includes(entry.language)) unrecognised.push(entry);
  });

  const usable = results.filter((r) => !r.problem).sort(order);
  const chosen = results.find((r) => r.chosen)?.language;
  const language = chosen ?? usable[0]?.language;
  const inLanguage = (list, same) => list.filter((r) => (r.language === language) === same);
  const pick = (same) => {
    const [best] = inLanguage(usable, same);
    const problem = inLanguage(results, same).find((r) => r.problem)?.problem
      ?? (unrecognised.length ? 'test_not_recognised' : undefined);
    return { best, problem };
  };
  const [first, second] = language ? [pick(true), pick(false)]
    : [{ problem: results[0]?.problem ?? (unrecognised.length ? 'test_not_recognised' : 'no_accepted_test') },
      { problem: unrecognised.length ? 'test_not_recognised' : undefined }];

  if (!chosen && first.best && second.best) {
    for (const side of [first, second]) {
      side.best = { ...side.best, state: weakestState([side.best.state, 'assumed']), reason: side.best.reason ?? 'first_language_not_chosen' };
    }
  }
  return { first, second };
}

const levelFact = ({ state, reason }, value) =>
  (value === undefined ? missing('score_not_stated') : { value, state, ...(reason && { reason }) });

function setLevels(facts, base, result) {
  const { levels, complete, lowest } = result;
  const fact = (value) => levelFact(result, value);
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact(levels[ability]));
  facts.set(`${base}.clb_min`, fact(complete ? lowest : undefined));
}

function setAll(facts, base, fact) {
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact);
  facts.set(`${base}.clb_min`, fact);
}

const NOT_TESTED = { value: 0, state: 'verified' };

/** The lowest ability in English and in French, whichever of them comes first. */
function addByLanguage(facts, entries, tables, asOf) {
  for (const language of OFFICIAL_LANGUAGES) {
    const same = entries.filter((entry) => (tables.tests[entry.test]?.language ?? entry.language ?? language) === language);
    const { first } = readTests(same, 'languages', tables, asOf, byWeakest);
    const fact = first.best ? levelFact(first.best, first.best.complete ? first.best.lowest : undefined)
      : first.problem === 'no_accepted_test' ? NOT_TESTED : missing(first.problem);
    facts.set(`ca.language.${language}_min`, fact);
  }
}

export function addLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'profile.languages').value;
  if (!entries) return;
  addByLanguage(facts, entries, tables, asOf);
  const { first, second } = readTests(entries, 'languages', tables, asOf, byWeakest);
  for (const [name, { best, problem }] of [['first', first], ['second', second]]) {
    const base = `ca.language.${name}`;
    if (best) {
      setLevels(facts, base, best);
      facts.set(`${base}.language`, { value: best.language, state: best.state, ...(best.reason && { reason: best.reason }) });
    } else {
      // Nobody has to take a second test, so having none is a known zero. A first one is needed.
      setAll(facts, base, problem ? missing(problem) : NOT_TESTED);
      facts.set(`${base}.language`, missing(problem));
    }
  }
}

export function addPartnerLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'partner.languages').value;
  if (!entries) return;
  const { first } = readTests(entries, 'partner/languages', tables, asOf, byTotal);
  if (first.best) setLevels(facts, 'ca.partner.language', first.best);
  else setAll(facts, 'ca.partner.language', entries.length ? missing(first.problem) : NOT_TESTED);
}
