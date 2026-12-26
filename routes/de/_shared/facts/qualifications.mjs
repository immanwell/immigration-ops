/** Whether a qualification counts in Germany, and how. */

import { anyEntry, countryCode, given } from '../../../../engine/entries.mjs';
import { getFact, monthsAt, parseDate } from '../../../../engine/facts.mjs';
import { COUNTRY, inGroups, iscoOf } from './common.mjs';

/** Finished by the date, or the reason nobody can tell. */
const finished = ({ completed }, asOf) => {
  if (completed === undefined) return 'completion_not_stated';
  return completed !== null && completed <= asOf;
};

/**
 * Judges each qualification on its own, as true, false or the reason nobody can tell.
 * @returns {{ entries: object[], done: Function, full: Function, partial: Function, counts: Function }}
 *   `counts` is for the Opportunity Card's way with points: the one qualification a person relies on.
 */
export function readQualifications(entries, { degree, vocational, recognised_vocational: recognised }, asOf) {
  const german = entries.map((entry, i) => countryCode(entry.country, `education/${i}/country`) === COUNTRY);
  const isDegree = ({ level }) => degree.levels.includes(level);
  const long = (entry) => isDegree(entry) || vocational.levels.includes(entry.level);
  const any = (entry) => isDegree(entry) || recognised.levels.includes(entry.level);

  /** `judge` is asked only about a finished qualification that `fits`. */
  const when = (fits, judge) => (entry, i) => {
    if (!fits(entry)) return false;
    const done = finished(entry, asOf);
    return done === true ? judge(entry, i) : done;
  };
  const says = (wanted) => (entry, i) => {
    if (german[i]) return wanted === 'full' && long(entry);
    const answer = entry.recognition?.[COUNTRY];
    return given(answer) ? answer === wanted : 'recognition_not_stated';
  };
  const full = when(any, says('full'));
  const partial = when(any, says('partial'));
  const atHome = when(long, (entry) => {
    if (entry.recognised_where_earned) return true;
    // Section 20a (4) sentence 3 no. 1 c: a certificate from a German chamber abroad stands in for it.
    if (!isDegree(entry) && entry.chamber_certificate) return true;
    if (!given(entry.recognised_where_earned)) return 'home_recognition_not_stated';
    return isDegree(entry) || given(entry.chamber_certificate) ? false : 'chamber_certificate_not_stated';
  });
  const counts = (entry, i) => {
    const answers = [full(entry, i), partial(entry, i), atHome(entry, i)];
    if (answers.includes(true)) return true;
    // What is missing at home comes first: it is the easier question to answer.
    return [answers[2], ...answers].find((answer) => answer !== false) ?? false;
  };
  return { entries, done: when(any, () => true), doneDegree: when(isDegree, () => true), isDegree, full, partial, counts };
}

export function addQualifications(facts, qualifications, { recent_degree: recent }, asOf) {
  const entries = getFact(facts, 'profile.education').value;
  if (!entries) return;
  const { shortage_groups: shortage, equal_to_degree: equal } = qualifications;
  const { done, doneDegree, isDegree, full, partial, counts } = readQualifications(entries, qualifications, asOf);
  const codes = entries.map((entry, i) => iscoOf(entry, `education/${i}`));
  const set = (path, judge) => facts.set(path, anyEntry(entries, judge));

  /** A recognised degree, or a longer programme that is officially equal to one. */
  const degree = (entry, i) => {
    if (isDegree(entry)) return full(entry, i);
    if (!equal.levels.includes(entry.level) || entry.equals_degree === false) return false;
    const answer = full(entry, i);
    return answer === true ? entry.equals_degree ?? 'equal_to_degree_not_stated' : answer;
  };
  set('de.skilled_worker.degree', degree);
  set('de.skilled_worker.vocational', (entry, i) => (isDegree(entry) ? false : full(entry, i)));
  // The recent degree has to be a recognised one too (guidance 18g.1.2.7).
  set('de.skilled_worker.recent_degree', (entry, i) => {
    const answer = degree(entry, i);
    if (answer === false || !given(entry.completed)) return answer;
    const age = monthsAt(parseDate(asOf, 'asOf')) - monthsAt(parseDate(entry.completed, `education/${i}/completed`));
    return age <= recent.years * 12 ? answer : false;
  });
  const recentDegree = facts.get('de.skilled_worker.recent_degree');
  if (recentDegree.value) facts.set('de.skilled_worker.recent_degree', { ...recentDegree, reason: 'recent_degree_runs_out' });

  set('de.qualification.finished', done);
  set('de.qualification.degree_finished', doneDegree);
  set('de.qualification.accepted', counts);
  set('de.qualification.partly_recognised', partial);
  // Section 20b (1) no. 8 speaks of the qualification that is relied on, so another one gives no point.
  set('de.qualification.shortage_group', (entry, i) => {
    if (codes[i] && !inGroups(codes[i], shortage.groups)) return false;
    const answer = counts(entry, i);
    if (answer !== true) return answer;
    return codes[i] ? true : 'occupation_of_study_not_stated';
  });
}
