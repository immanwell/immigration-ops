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
const OFFICIAL_LANGUAGES = ['en', 'fr'];

const given = (value) => value !== undefined && value !== null;
const missing = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });
const stateOf = (entry) => entry.state ?? 'verified';
const strongest = (states) => ['verified', 'assumed', 'planned'].find((state) => states.includes(state));

/** A two-letter country code. "Canada" or "ca" would otherwise pass as somewhere abroad. */
function countryCode(value, where) {
  if (!given(value)) return undefined;
  if (typeof value !== 'string' || !/^[A-Z]{2}$/.test(value)) {
    throw new Error(`${where}: expected a two-letter country code in capitals, such as "CA", got ${JSON.stringify(value)}`);
  }
  return value;
}

// ---- Language -------------------------------------------------------------------------------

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

function setLevels(facts, base, result) {
  const { state, reason, levels, complete, lowest } = result;
  const fact = (value) => (value === undefined ? missing('score_not_stated') : { value, state, ...(reason && { reason }) });
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact(levels[ability]));
  facts.set(`${base}.clb_min`, fact(complete ? lowest : undefined));
}

function setAll(facts, base, fact) {
  for (const ability of ABILITIES) facts.set(`${base}.clb.${ability}`, fact);
  facts.set(`${base}.clb_min`, fact);
}

const NOT_TESTED = { value: 0, state: 'verified' };

function addLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'profile.languages').value;
  if (!entries) return;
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

function addPartnerLanguage(facts, tables, asOf) {
  const entries = getFact(facts, 'partner.languages').value;
  if (!entries) return;
  const { first } = readTests(entries, 'partner/languages', tables, asOf, byTotal);
  if (first.best) setLevels(facts, 'ca.partner.language', first.best);
  else setAll(facts, 'ca.partner.language', entries.length ? missing(first.problem) : NOT_TESTED);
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

/**
 * Years of work that count for one measure in work-experience.yml.
 *
 * A job that does not say enough to be counted makes the years a minimum, not a final figure. A
 * job that is counted without saying it was not self-employed, or not during full-time study,
 * makes them assumed where that would have ruled it out.
 */
function countYears(entries, where, measure, digit, asOf) {
  // Checks every entry first, so an error names the right one.
  experienceYears(entries, asOf, { section: where });
  const counted = [];
  let open;
  let assumed;
  entries.forEach((entry, i) => {
    const country = countryCode(entry.country, `${where}/${i}/country`);
    if (measure.where !== 'anywhere' && !country) {
      open ??= 'country_not_stated';
      return;
    }
    if (!PLACES[measure.where](country)) return;
    if (entry.paid === false || (measure.authorised_only && entry.authorised === false)) return;
    const teer = teerOf(entry, `${where}/${i}`, digit);
    if (teer === undefined) {
      open ??= 'occupation_not_stated';
      return;
    }
    if (!measure.teer.includes(teer)) return;
    if (!measure.full_time_study) {
      if (entry.during_full_time_study) return;
      if (!given(entry.during_full_time_study)) assumed ??= 'study_not_stated';
    }
    if (measure.self_employed !== true) {
      if (entry.self_employed) {
        if (measure.self_employed === 'unclear') open ??= 'self_employment_unclear';
        else if (measure.special_occupations?.includes(entry.occupation[COUNTRY])) open ??= 'special_rule_not_covered';
        return;
      }
      if (!given(entry.self_employed)) assumed ??= 'self_employment_not_stated';
    }
    counted.push(entry);
  });

  const years = experienceYears(counted, asOf,
    { withinYears: measure.within_years, fullTimeHours: measure.full_time_hours, section: where });
  const reason = open ?? assumed ?? years.reason;
  return {
    value: years.value,
    state: assumed ? weakestState([years.state, 'assumed']) : years.state,
    ...(reason && { reason }),
    ...(open && { at_least: true }),
  };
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
  const answers = entries.map((entry, i) => [test(entry, i), stateOf(entry)]);
  const yes = answers.filter(([answer]) => answer === true).map(([, state]) => state);
  if (yes.length) return { value: true, state: strongest(yes) };
  if (answers.some(([answer]) => answer === undefined)) return missing('details_not_stated');
  return { value: false, state: answers.length ? weakestState(answers.map(([, state]) => state)) : 'verified' };
}

/** All conditions together: false if any fails, undefined if any is not stated. */
function every(conditions) {
  if (conditions.includes(false)) return false;
  return conditions.includes(undefined) ? undefined : true;
}
const matches = (value, check) => (given(value) ? check(value) : undefined);

/** Whether a value is on a list, refusing one that is not a known choice. */
function oneOf(value, wanted, choices, where) {
  if (!given(value)) return undefined;
  if (![...choices, 'other'].includes(value)) {
    throw new Error(`${where}: expected one of ${[...choices, 'other'].join(', ')}, got ${JSON.stringify(value)}`);
  }
  return wanted.includes(value);
}

function addYesNo(facts, relatives, asOf) {
  const set = (path, section, test) => {
    const entries = getFact(facts, `profile.${section}`).value;
    if (entries) facts.set(path, anyEntry(entries, test));
  };
  const inCountry = (value, where) => matches(countryCode(value, where), (c) => c === COUNTRY);

  set('ca.nomination.exists', 'nominations', ({ country }, i) => inCountry(country, `nominations/${i}/country`));

  set('ca.education.canadian_credential', 'education', ({ country, completed, level }, i) => every([
    level !== 'secondary',
    matches(completed, (day) => day <= asOf),
    inCountry(country, `education/${i}/country`),
  ]));
  const credential = getFact(facts, 'ca.education.canadian_credential');
  if (credential.value) {
    // The credential also has to meet conditions the profile does not ask about, such as eight
    // months of full-time study in Canada (Instructions, section 30).
    facts.set('ca.education.canadian_credential', { value: true,
      state: weakestState([credential.state, 'assumed']), reason: 'study_conditions_not_checked' });
  }

  const partnerComing = getFact(facts, 'person.partner_accompanying').value;
  const { relations, status: statuses } = relatives.relative;
  for (const [name, rule] of [['relative_in_canada', relatives.relative], ['sibling_in_canada', relatives.sibling]]) {
    set(`ca.family.${name}`, 'family', (entry, i) => every([
      entry.of === 'partner' ? partnerComing : true,
      oneOf(entry.relation, rule.relations, relations, `family/${i}/relation`),
      inCountry(entry.lives_in, `family/${i}/lives_in`),
      oneOf(entry.status, rule.status, statuses, `family/${i}/status`),
      matches(entry.adult, (adult) => adult === true),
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
