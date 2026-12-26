/** Education as Canada counts it, for the applicant and for a partner. */

import { getFact, monthsAt, parseDate, weakestState } from '../../../../engine/facts.mjs';
import { anyEntry, countryCode, COUNTRY, every, given, inCanada, matches, missing, stateOf } from './common.mjs';

/** Lowest first. The names are the values of the fact. */
const RANKS = ['none', 'secondary', 'one-year', 'two-year', 'three-year', 'two-or-more', 'master', 'professional', 'doctorate'];
const RANK_OF = {
  secondary: 'secondary',
  'post-secondary-1y': 'one-year',
  'post-secondary-2y': 'two-year',
  'post-secondary-3y': 'three-year',
  bachelor: 'three-year',
  master: 'master',
  professional: 'professional',
  doctorate: 'doctorate',
};
const SOLID_FIRST = ['verified', 'assumed', 'planned'];
const solidity = (a, b) => SOLID_FIRST.indexOf(a.state) - SOLID_FIRST.indexOf(b.state);

/** A completed credential with its standing, or with the `problem` that stops it counting. */
function readCredential(entry, where, { assessment }, asOf) {
  const base = { level: entry.level, rank: RANK_OF[entry.level], state: stateOf(entry) };
  if (countryCode(entry.country, `${where}/country`) === COUNTRY) return base;
  if (!given(entry.credential_assessment)) {
    return { ...base, state: weakestState([base.state, 'assumed']), reason: 'assessment_not_stated' };
  }
  const issued = monthsAt(parseDate(entry.credential_assessment, `${where}/credential_assessment`));
  const age = monthsAt(parseDate(asOf, 'asOf')) - issued;
  if (age < 0) return { ...base, problem: 'assessment_not_done_yet' };
  return age >= assessment.valid_months ? { ...base, problem: 'assessment_expired' } : base;
}

function levelOf(entries, where, tables, asOf) {
  if (entries.length === 0) return { value: 'none', state: 'verified' };
  // `completed` is a date, or null for a credential not finished. Left out, it could be either.
  const undated = entries.filter((entry) => entry.completed === undefined);
  const above = (list, rank) => list.some((entry) => RANKS.indexOf(RANK_OF[entry.level]) > RANKS.indexOf(rank));
  const completed = entries
    .map((entry, i) => [entry, `${where}/${i}`])
    .filter(([entry]) => given(entry.completed) && entry.completed <= asOf)
    .map(([entry, path]) => readCredential(entry, path, tables, asOf));
  const valid = completed.filter((c) => !c.problem).sort(solidity);
  if (valid.length === 0) return missing(completed[0]?.problem ?? (undated.length ? 'completion_not_stated' : 'not_completed'));

  const top = valid.reduce((best, next) => (RANKS.indexOf(next.rank) > RANKS.indexOf(best.rank) ? next : best));
  if (above(undated, top.rank)) return missing('completion_not_stated');
  // A higher credential whose assessment has run out would count again with a new one.
  const lapsed = completed.filter((c) => c.problem);
  const why = top.reason ?? (above(lapsed, top.rank) ? lapsed[0].problem : undefined);
  const single = { value: top.rank, state: top.state, ...(why && { reason: why }) };
  const long = valid.find((c) => tables.two_or_more.needs_one_of.includes(c.level));
  const other = valid.find((c) => c !== long && c.level !== 'secondary');
  if (!long || !other || RANKS.indexOf(top.rank) > RANKS.indexOf('two-or-more')) return single;
  const reason = long.reason ?? other.reason;
  return { value: 'two-or-more', state: weakestState([long.state, other.state]), ...(reason && { reason }) };
}

/** Length of the best credential earned in Canada. */
function canadianCredential(entries, { canadian_credential: groups }, asOf) {
  const earned = (levels) => anyEntry(entries, ({ country, completed, level }, i) => every([
    levels.includes(level),
    matches(completed, (day) => day <= asOf),
    inCanada(country, `education/${i}/country`),
  ]));
  for (const length of ['three-or-more-years', 'one-or-two-years']) {
    const { value, state, reason } = earned(groups[length]);
    if (value === undefined) return missing(reason);
    // The credential also has to meet conditions the profile does not ask about, such as eight
    // months of full-time study in Canada (Instructions, section 30).
    if (value) return { value: length, state: weakestState([state, 'assumed']), reason: 'study_conditions_not_checked' };
  }
  return { value: 'none', state: 'verified' };
}

/** "At least 2 academic years of full-time study" at a school in Canada, for adaptability. */
const studiedTwoYears = (entries, where) => anyEntry(entries, (entry, i) => every([
  inCanada(entry.country, `${where}/${i}/country`),
  matches(entry.two_years_full_time, (yes) => yes === true),
]));

export function addEducation(facts, tables, asOf) {
  for (const [from, to, where] of [['profile', 'ca', 'education'], ['partner', 'ca.partner', 'partner/education']]) {
    const entries = getFact(facts, `${from}.education`).value;
    if (!entries) continue;
    facts.set(`${to}.education.level`, levelOf(entries, where, tables, asOf));
    facts.set(`${to}.education.two_years_in_canada`, studiedTwoYears(entries, where));
    // With a date it would start to count on that day. Without one it never does, so say so.
    if (entries.some(({ completed }) => completed === null)) {
      facts.set(`${to}.education.in_progress`, { value: true, state: 'planned', reason: 'no_expected_date', always_note: true });
    }
    if (from === 'profile') facts.set('ca.education.canadian_credential', canadianCredential(entries, tables, asOf));
  }
}
