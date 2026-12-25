/** Work experience, counted by the rules of what it is for, and job offers. */

import { experienceYears, getFact, weakestState } from '../../../../engine/facts.mjs';
import { anyEntry, COUNTRY, countryCode, every, given, inCanada, matches, nocOf } from './common.mjs';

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
 * makes them assumed where that would have ruled it out. `wanted` picks occupations by NOC code.
 */
function countYears(entries, where, measure, digit, asOf, wanted = () => true) {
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
    if (measure.full_time_only && given(entry.hours_per_week) && entry.hours_per_week < measure.full_time_hours) return;
    const noc = nocOf(entry, `${where}/${i}`);
    if (measure.teer) {
      if (!noc) {
        open ??= 'occupation_not_stated';
        return;
      }
      if (!measure.teer.includes(Number(noc[digit - 1])) || !wanted(noc)) return;
    }
    if (!measure.full_time_study) {
      if (entry.during_full_time_study) return;
      if (!given(entry.during_full_time_study)) assumed ??= 'study_not_stated';
    }
    if (measure.self_employed !== true) {
      if (entry.self_employed) {
        if (measure.self_employed === 'unclear') open ??= 'self_employment_unclear';
        else if (measure.special_occupations?.includes(noc)) open ??= 'special_rule_not_covered';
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

/**
 * Years in the single occupation that has the most. The program wants its minimum in one
 * occupation, so half a year in each of two must not pass.
 */
function longestOccupation(entries, where, measure, digit, asOf) {
  const codes = [...new Set(entries.map((entry, i) => nocOf(entry, `${where}/${i}`)).filter(given))];
  const byCode = codes.map((code) => countYears(entries, where, measure, digit, asOf, (noc) => noc === code));
  // With no code at all this still reports why.
  const all = byCode.length ? byCode : [countYears(entries, where, measure, digit, asOf)];
  const longest = all.reduce((best, next) => (next.value > best.value ? next : best));
  const open = all.find((fact) => fact.at_least);
  return open ? { ...longest, reason: longest.reason ?? open.reason, at_least: true } : longest;
}

export function addExperience(facts, { teer, measures }, { levels }, asOf) {
  const own = getFact(facts, 'profile.experience').value;
  const partners = getFact(facts, 'partner.experience').value;
  const set = (path, entries, where, measure, wanted) =>
    entries && facts.set(path, countYears(entries, where, measure, teer.digit, asOf, wanted));

  set('ca.experience.skilled_years', own, 'experience', measures.skilled);
  set('ca.experience.foreign_skilled_years', own, 'experience', measures.foreign);
  set('ca.experience.canadian_skilled_years', own, 'experience', measures.canadian);
  set('ca.experience.past_work_in_canada_years', own, 'experience', measures.adaptability_applicant);
  if (own) facts.set('ca.experience.single_occupation_years', longestOccupation(own, 'experience', measures.minimum, teer.digit, asOf));
  set('ca.partner.experience.canadian_skilled_years', partners, 'partner/experience', measures.canadian);
  set('ca.partner.experience.past_work_in_canada_years', partners, 'partner/experience', measures.adaptability_partner);

  // Each level includes the ones above it: a year at twice the median is also a year at 1.3 times.
  const codes = new Set();
  for (const [ratio, path] of [['2x', '2x'], ['1.5x', '1_5x'], ['1.3x', '1_3x']]) {
    for (const code of levels[ratio].occupations) codes.add(code);
    const upTo = new Set(codes);
    set(`ca.experience.high_wage_years_${path}`, own, 'experience', measures.canadian, (noc) => upTo.has(noc));
  }
}

/** The best qualifying job offer, by the wage level of its occupation. */
export function addJobOffer(facts, { qualifying }, { levels }, { teer }) {
  const offers = getFact(facts, 'profile.job_offers').value;
  if (!offers) return;
  const nocs = offers.map((offer, i) => nocOf(offer, `job_offers/${i}`));
  const qualifies = (offer, i) => every([
    inCanada(offer.country, `job_offers/${i}/country`),
    matches(nocs[i], (noc) => qualifying.teer.includes(Number(noc[teer.digit - 1]))),
    matches(offer.hours_per_week, (hours) => hours >= qualifying.hours_per_week),
    matches(offer.lasts_a_year, (yes) => yes === true),
    matches(offer.seasonal, (yes) => yes === false),
  ]);
  const offer = anyEntry(offers, qualifies);
  if (offer.value !== true) {
    facts.set('ca.job_offer.qualifying', offer);
    facts.set('ca.job_offer.high_wage_level', offer.value === false ? { ...offer, value: 'none' } : offer);
    return;
  }
  const level = (noc) => Object.keys(levels).find((ratio) => levels[ratio].occupations.includes(noc)) ?? 'none';
  const order = [...Object.keys(levels), 'none'];
  const found = offers.map((o, i) => (qualifies(o, i) ? level(nocs[i]) : 'none')).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // An officer decides whether an offer is genuine, so it is never certain.
  const doubt = { state: weakestState([offer.state, 'assumed']), reason: 'officer_decides' };
  facts.set('ca.job_offer.qualifying', { value: true, ...doubt });
  facts.set('ca.job_offer.high_wage_level', { value: found[0], ...doubt });
}
