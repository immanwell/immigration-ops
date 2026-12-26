/** Years of work since qualifying, in the last so many years. */

import { given, missing, stateOf } from '../../../../engine/entries.mjs';
import { experienceYears, getFact, weakestState } from '../../../../engine/facts.mjs';
import { firstQualified } from './qualifications.mjs';

/** Below this a week is part-time work, which the Act does not mention. Not an immigration rule. */
const FULL_TIME_HOURS = 30;

/**
 * Section 20b (1) asks for work "in connection with" the qualification, done after earning it. It
 * says nothing about self-employed, part-time or unpaid work. Self-employed work is counted and
 * marked assumed. Part-time work is counted by its hours and unpaid work is left out, so either
 * makes the years a minimum.
 */
function relatedYears(jobs, qualified, withinYears, asOf) {
  // Checks every job first, so an error names the right one.
  experienceYears(jobs, asOf);
  let open;
  let doubt;
  const counted = [];
  for (const job of jobs) {
    if (given(job.end) && job.end <= qualified.completed) continue;
    if (job.matches_qualification === false) continue;
    if (job.paid === false) {
      open ??= 'unpaid_work_unclear';
      continue;
    }
    if (given(job.hours_per_week) && job.hours_per_week < FULL_TIME_HOURS) open ??= 'part_time_not_addressed';
    if (job.self_employed) doubt ??= 'self_employment_not_addressed';
    if (!given(job.matches_qualification)) doubt ??= 'relation_not_stated';
    counted.push(job.start < qualified.completed ? { ...job, start: qualified.completed } : job);
  }
  const years = experienceYears(counted, asOf, { withinYears, fullTimeHours: FULL_TIME_HOURS });
  const reason = open ?? doubt ?? years.reason;
  const states = [years.state, ...(counted.length ? [stateOf(qualified)] : []), ...(doubt ? ['assumed'] : [])];
  return { value: years.value, state: weakestState(states), ...(reason && { reason }), ...(open && { at_least: true }) };
}

export function addExperience(facts, qualifications, asOf) {
  const jobs = getFact(facts, 'profile.experience').value;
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
