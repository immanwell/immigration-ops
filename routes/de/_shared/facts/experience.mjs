/** Years of work in the last so many years. */

import { given, missing, stateOf } from '../../../../engine/entries.mjs';
import { experienceYears, getFact, weakestState } from '../../../../engine/facts.mjs';
import { inGroups, iscoOf } from './common.mjs';
import { firstQualified } from './qualifications.mjs';

/** Below this a week is part-time work. The Act gives no number, so this is not an immigration rule. */
const FULL_TIME_HOURS = 30;

/**
 * Adds up the jobs that count. `judge` says for each job whether it does: true, false, or a reason
 * why nobody can tell, which makes the years a minimum. `from` cuts off work before a day.
 *
 * The laws here speak of work experience and say nothing about self-employed or unpaid work. The
 * first is counted and marked assumed, and the second is left out. The ministry's guidance says that
 * part-time work can count when it was the person's main work (20b.1.1.6.2). That is a judgement, so
 * it is counted by its hours and the years are a minimum.
 */
function countYears(jobs, asOf, { withinYears, from = '', judge, doubtOf = () => undefined }) {
  // Checks every job first, so an error names the right one.
  experienceYears(jobs, asOf);
  let open;
  let doubt;
  const counted = [];
  jobs.forEach((job, i) => {
    if (given(job.end) && job.end <= from) return;
    const answer = job.paid === false ? 'unpaid_work_unclear' : judge(job, i);
    if (answer === false) return;
    if (answer !== true) {
      open ??= answer;
      return;
    }
    if (given(job.hours_per_week) && job.hours_per_week < FULL_TIME_HOURS) open ??= 'part_time_not_addressed';
    if (job.self_employed) doubt ??= 'self_employment_not_addressed';
    doubt ??= doubtOf(job);
    counted.push(job.start < from ? { ...job, start: from } : job);
  });
  const years = experienceYears(counted, asOf, { withinYears, fullTimeHours: FULL_TIME_HOURS });
  const reason = open ?? doubt ?? years.reason;
  const state = doubt ? weakestState([years.state, 'assumed']) : years.state;
  return { value: years.value, state, ...(reason && { reason }), ...(open && { at_least: true }) };
}

/**
 * Section 20b (1): work "in connection with" the qualification, done after earning it. Unskilled work
 * in the same field does not count (guidance 20b.1.1.6.1).
 */
function relatedYears(jobs, qualified, withinYears, asOf) {
  const years = countYears(jobs, asOf, {
    withinYears,
    from: qualified.completed,
    judge: (job) => job.matches_qualification !== false,
    doubtOf: (job) => (given(job.matches_qualification) ? undefined : 'relation_not_stated'),
  });
  return years.value > 0 ? { ...years, state: weakestState([years.state, stateOf(qualified)]) } : years;
}

/**
 * Section 18g (2): work in an IT occupation, before or after any qualification. It also has to be at
 * the level of a degree, which the Federal Employment Agency judges, so it is never certain.
 */
function itYears(jobs, { groups, within_years: withinYears }, asOf) {
  const years = countYears(jobs, asOf, {
    withinYears,
    judge: (job, i) => {
      const code = iscoOf(job, `experience/${i}`);
      return code ? inGroups(code, groups) : 'occupation_not_stated';
    },
  });
  if (years.value === 0) return years;
  return { ...years, state: weakestState([years.state, 'assumed']), reason: years.reason ?? 'agency_judges_level' };
}

export function addExperience(facts, qualifications, { it_without_degree: it }, asOf) {
  const jobs = getFact(facts, 'profile.experience').value;
  if (jobs) facts.set('de.experience.it_years_in_7', itYears(jobs, it, asOf));
  const education = getFact(facts, 'profile.education').value;
  if (!jobs || !education) return;
  const qualified = firstQualified(education, qualifications, asOf);
  const undated = education.some(({ completed }) => completed === undefined);
  for (const years of [5, 7]) {
    let fact = { value: 0, state: 'verified' };
    if (qualified) fact = relatedYears(jobs, qualified, years, asOf);
    else if (undated) fact = missing('completion_not_stated');
    facts.set(`de.experience.related_years_in_${years}`, fact);
  }
}
