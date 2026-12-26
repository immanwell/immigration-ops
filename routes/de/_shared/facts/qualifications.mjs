/** Whether a qualification counts in Germany, and how. */

import { anyEntry, countryCode, given } from '../../../../engine/entries.mjs';
import { getFact, monthsAt, parseDate } from '../../../../engine/facts.mjs';
import { COUNTRY, inGroups, iscoOf } from './common.mjs';

/** Finished by the date, or the reason nobody can tell. */
const finished = ({ completed }, asOf) => {
  if (completed === undefined) return 'completion_not_stated';
  return completed !== null && completed <= asOf;
};

export function addQualifications(facts, { degree, vocational, shortage_groups: shortage }, { recent_degree: recent }, asOf) {
  const entries = getFact(facts, 'profile.education').value;
  if (!entries) return;
  const places = entries.map((entry, i) => countryCode(entry.country, `education/${i}/country`));
  const codes = entries.map((entry, i) => iscoOf(entry, `education/${i}`));

  /** `judge` is asked only about a finished qualification of one of the levels. */
  const any = (levels, judge) => anyEntry(entries, (entry, i) => {
    if (!levels.includes(entry.level)) return false;
    const done = finished(entry, asOf);
    return done === true ? judge(entry, i) : done;
  });
  const german = (i) => places[i] === COUNTRY;
  const recognised = (wanted) => (entry, i) => {
    if (german(i)) return wanted === 'full';
    const answer = entry.recognition?.[COUNTRY];
    return given(answer) ? answer === wanted : 'recognition_not_stated';
  };
  const either = [...degree.levels, ...vocational.levels];

  facts.set('de.skilled_worker.degree', any(degree.levels, recognised('full')));
  // The recent degree has to be a recognised one too (guidance 18g.1.2.7).
  const age = ({ completed }) => monthsAt(parseDate(asOf, 'asOf')) - monthsAt(parseDate(completed, 'completed'));
  facts.set('de.skilled_worker.recent_degree', any(degree.levels, (entry, i) =>
    (age(entry) <= recent.years * 12 ? recognised('full')(entry, i) : false)));
  facts.set('de.skilled_worker.vocational', any(vocational.levels, recognised('full')));
  facts.set('de.qualification.partly_recognised', any(either, recognised('partial')));
  facts.set('de.qualification.accepted', any(either, (entry, i) =>
    german(i) || (entry.recognised_where_earned ?? 'home_recognition_not_stated')));
  facts.set('de.qualification.shortage_group', any(either, (entry, i) =>
    (codes[i] ? inGroups(codes[i], shortage.groups) : 'occupation_of_study_not_stated')));
}

/** The day the first qualification was earned, with the state of that entry, or null for none. */
export function firstQualified(entries, { degree, vocational }, asOf) {
  const levels = [...degree.levels, ...vocational.levels];
  const [first] = entries
    .filter((entry) => levels.includes(entry.level) && finished(entry, asOf) === true)
    .sort((a, b) => (a.completed < b.completed ? -1 : 1));
  return first ?? null;
}
