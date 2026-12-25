/**
 * Adds Canada's own facts to the generic ones. Every number comes from the .yml files beside
 * this one, which cite the official pages.
 *
 * Facts it sets, where <a> is listening, reading, writing or speaking:
 *   ca.language.first|second.clb.<a>, .clb_min, .language
 *   ca.experience.skilled_years, .foreign_skilled_years, .canadian_skilled_years
 *   ca.education.canadian_credential, ca.nomination.exists
 *   ca.family.relative_in_canada, .sibling_in_canada
 *   ca.partner.language.clb.<a>, .clb_min, ca.partner.experience.canadian_skilled_years
 *
 * Language levels are CLB for English and NCLC for French. Level 0 means below the lowest level
 * in the official table, or no test taken.
 */

import { experienceYears, getFact, monthsAt, parseDate, weakestState } from '../../../engine/facts.mjs';

const ABILITIES = ['listening', 'reading', 'writing', 'speaking'];
const COUNTRY = 'CA';

const given = (value) => value !== undefined && value !== null;
const missing = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });
const stateOf = (entry) => entry.state ?? 'verified';

// ---- Language -------------------------------------------------------------------------------

function levelFor(testInfo, ability, score, where) {
  if (!given(score)) return undefined;
  if (typeof score !== 'number') throw new Error(`${where}: ${ability} must be a number, got ${JSON.stringify(score)}`);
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
  const levels = Object.fromEntries(ABILITIES.map((a) => [a, levelFor(info, a, entry.scores?.[a], where)]));
  const known = Object.values(levels).filter((level) => level !== undefined);
  const result = {
    language: info.language,
    levels,
    min: known.length === ABILITIES.length ? Math.min(...known) : undefined,
    total: known.reduce((sum, level) => sum + level, 0),
    state: stateOf(entry),
  };
  if (!given(entry.date)) {
    // A test still to be sat has no date yet. A result already in hand should have one.
    return result.state === 'verified' ? { ...result, state: 'assumed', reason: 'date_not_stated' } : result;
  }
  const taken = monthsAt(parseDate(entry.date, `${where}/date`));
  const now = monthsAt(parseDate(asOf, 'asOf'));
  if (taken > now) return { ...result, problem: 'not_taken_yet' };
  if (now - taken >= validity.months) return { ...result, problem: 'expired' };
  return result;
}

/** The better of two results: higher in the weakest ability, then higher overall. */
const byStrength = (a, b) => (b.min ?? -1) - (a.min ?? -1) || b.total - a.total;

/** The best usable result in each language, strongest language first. */
function readTests(entries, where, tables, asOf) {
  const results = entries
    .map((entry, i) => [entry, `${where}/${i}`])
    .filter(([entry]) => Object.hasOwn(tables.tests, entry.test))
    .map(([entry, path]) => readTest(entry, path, tables, asOf));
  const usable = results.filter((r) => !r.problem).sort(byStrength);
  const first = usable[0];
  const others = results.filter((r) => r.language !== first?.language);
  return {
    first,
    second: usable.find((r) => r.language !== first.language),
    // Why there is no usable result, when a test exists but does not count today.
    firstProblem: results.find((r) => r.problem)?.problem ?? 'no_accepted_test',
    secondProblem: others.find((r) => r.problem)?.problem,
  };
}

function setLevels(facts, base, result) {
  const { state, reason, levels, min } = result;
  const fact = (value) => (value === undefined ? missing('score_not_stated') : { value, state, ...(reason && { reason }) });
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact(levels[ability]));
  facts.set(`${base}.clb_min`, fact(min));
}

function setAll(facts, base, fact) {
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact);
  facts.set(`${base}.clb_min`, fact);
}

const NOT_TESTED = { value: 0, state: 'verified' };

function addLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'profile.languages').value;
  if (!entries) return;
  const { first, second, firstProblem, secondProblem } = readTests(entries, 'languages', tables, asOf);

  for (const [name, result, problem] of [['first', first, firstProblem], ['second', second, secondProblem]]) {
    const base = `ca.language.${name}`;
    if (result) {
      setLevels(facts, base, result);
      facts.set(`${base}.language`, { value: result.language, state: result.state });
    } else {
      // Nobody has to take a second test, so having none is a known zero. A first one is needed.
      setAll(facts, base, problem ? missing(problem) : NOT_TESTED);
      facts.set(`${base}.language`, missing(problem));
    }
  }
}

function addPartnerLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'partner.languages').value;
  if (!entries) return;
  const { first, firstProblem } = readTests(entries, 'partner/languages', tables, asOf);
  if (first) setLevels(facts, 'ca.partner.language', first);
  else setAll(facts, 'ca.partner.language', entries.length ? missing(firstProblem) : NOT_TESTED);
}

// ---- Work experience ------------------------------------------------------------------------

function teerOf(entry, where, digit) {
  const code = entry.occupation?.[COUNTRY];
  if (!given(code)) return undefined;
  if (typeof code !== 'string' || !/^\d{5}$/.test(code)) {
    throw new Error(`${where}: occupation ${COUNTRY} must be five digits in quotes, such as "22220", got ${JSON.stringify(code)}`);
  }
  return Number(code[digit - 1]);
}

const PLACES = {
  anywhere: () => true,
  'in-country': (country) => country === COUNTRY,
  abroad: (country) => country !== COUNTRY,
};

/** Years of work that count for one measure in work-experience.yml. */
function countYears(entries, where, measure, digit, asOf) {
  const counted = [];
  let unstated;
  let unclear;
  entries.forEach((entry, i) => {
    if (measure.where !== 'anywhere' && !entry.country) {
      unstated ??= 'country_not_stated';
      return;
    }
    if (!PLACES[measure.where](entry.country)) return;
    const teer = teerOf(entry, `${where}/${i}`, digit);
    if (teer === undefined) {
      unstated ??= 'occupation_not_stated';
      return;
    }
    if (!measure.teer.includes(teer)) return;
    if (entry.during_full_time_study && !measure.full_time_study) return;
    if (entry.self_employed && measure.self_employed !== true) {
      if (measure.self_employed === 'unclear') unclear = 'self_employment_unclear';
      return;
    }
    counted.push(entry);
  });

  // With nothing to count and a job that does not say enough, there is no figure to give.
  if (unstated && counted.length === 0) return missing(unstated);
  const years = experienceYears(counted, asOf,
    { withinYears: measure.within_years, fullTimeHours: measure.full_time_hours, section: where });
  const doubt = unstated ?? unclear;
  return doubt ? { ...years, state: weakestState([years.state, 'assumed']), reason: doubt } : years;
}

function addExperience(facts, { teer, measures }, asOf) {
  const own = getFact(facts, 'profile.experience').value;
  const partners = getFact(facts, 'partner.experience').value;
  const set = (path, entries, where, measure) =>
    entries && facts.set(path, countYears(entries, where, measure, teer.digit, asOf));
  set('ca.experience.skilled_years', own, 'experience', measures.skilled);
  set('ca.experience.foreign_skilled_years', own, 'experience', measures.foreign);
  set('ca.experience.canadian_skilled_years', own, 'experience', measures.canadian);
  set('ca.partner.experience.canadian_skilled_years', partners, 'partner/experience', measures.canadian);
}

// ---- Yes or no facts ------------------------------------------------------------------------

/**
 * True when any entry passes. `test` answers true, false, or undefined when the entry does not
 * say enough, and one undefined answer makes the whole fact unknown unless another entry passes.
 */
function anyEntry(entries, test) {
  const answers = entries.map((entry) => [test(entry), stateOf(entry)]);
  const yes = answers.filter(([answer]) => answer === true).map(([, state]) => state);
  if (yes.length) return { value: true, state: yes.includes('verified') ? 'verified' : weakestState(yes) };
  if (answers.some(([answer]) => answer === undefined)) return missing('details_not_stated');
  return { value: false, state: 'verified' };
}

/** All conditions together: false if any fails, undefined if any is not stated. */
function every(conditions) {
  if (conditions.includes(false)) return false;
  return conditions.includes(undefined) ? undefined : true;
}
const matches = (value, check) => (given(value) ? check(value) : undefined);

function addYesNo(facts, relatives, asOf) {
  const set = (path, section, test) => {
    const entries = getFact(facts, `profile.${section}`).value;
    if (entries) facts.set(path, anyEntry(entries, test));
  };
  set('ca.nomination.exists', 'nominations', ({ country }) => matches(country, (c) => c === COUNTRY));
  set('ca.education.canadian_credential', 'education', ({ country, completed, level }) => every([
    level !== 'secondary',
    given(completed) && completed <= asOf,
    matches(country, (c) => c === COUNTRY),
  ]));

  const partnerComing = getFact(facts, 'person.partner_accompanying').value;
  for (const [name, rule] of [['relative_in_canada', relatives.relative], ['sibling_in_canada', relatives.sibling]]) {
    set(`ca.family.${name}`, 'family', (entry) => every([
      entry.of === 'partner' ? partnerComing : true,
      matches(entry.relation, (r) => rule.relations.includes(r)),
      matches(entry.lives_in, (c) => c === COUNTRY),
      matches(entry.status, (s) => rule.status.includes(s)),
      matches(entry.adult, (a) => a === true),
    ]));
  }
}

/**
 * @param {import('../../../engine/facts.mjs').Facts} known
 * @param {{ shared: Record<string, object>, asOf: string }} ctx
 * @returns {import('../../../engine/facts.mjs').Facts}
 */
export default function resolve(known, { shared, asOf }) {
  const facts = new Map(known);
  addLanguage(facts, shared['language-equivalency'], asOf);
  addPartnerLanguage(facts, shared['language-equivalency'], asOf);
  addExperience(facts, shared['work-experience'], asOf);
  addYesNo(facts, shared.relatives, asOf);
  return facts;
}
