/**
 * Adds Canada's own facts to the generic ones. Every number comes from the .yml files beside
 * this one, which cite the official pages. The work is done in facts/, one file per subject.
 *
 * Facts it sets, where <a> is listening, reading, writing or speaking:
 *   ca.language.first|second.clb.<a>, .clb_min, .language, and ca.language.en_min, .fr_min
 *   ca.education.level, .canadian_credential, .two_years_in_canada, .in_progress
 *   ca.experience.skilled_years, .foreign_skilled_years, .canadian_skilled_years,
 *     .single_occupation_years, .past_work_in_canada_years, .high_wage_years_2x|1_5x|1_3x
 *   ca.job_offer.qualifying, .high_wage_level
 *   ca.nomination.exists, ca.trade_certificate.exists
 *   ca.family.relative_in_canada, .sibling_in_canada
 *   ca.funds.required, .sufficient, ca.authorised_to_work
 *   ca.partner.language.clb.<a>, .clb_min, ca.partner.education.level, .two_years_in_canada,
 *     ca.partner.experience.canadian_skilled_years, .past_work_in_canada_years
 *
 * Language levels are CLB for English and NCLC for French. Level 0 means below the lowest level
 * in the official table, or no test taken.
 */

import { addFunds, addYesNo } from './facts/circumstances.mjs';
import { addEducation } from './facts/education.mjs';
import { addLanguage, addPartnerLanguage } from './facts/language.mjs';
import { addExperience, addJobOffer } from './facts/work.mjs';

/**
 * @param {import('../../../engine/facts.mjs').Facts} known
 * @param {{ shared: Record<string, object>, asOf: string }} ctx
 * @returns {import('../../../engine/facts.mjs').Facts}
 */
export default function resolve(known, { shared, asOf }) {
  const facts = new Map(known);
  addLanguage(facts, shared['language-equivalency'], asOf);
  addPartnerLanguage(facts, shared['language-equivalency'], asOf);
  addEducation(facts, shared.education, asOf);
  addExperience(facts, shared['work-experience'], shared['high-wage-occupations'], asOf);
  addJobOffer(facts, shared['job-offer'], shared['high-wage-occupations'], shared['work-experience']);
  addYesNo(facts, shared.relatives, shared.nominations, asOf);
  addFunds(facts, shared['settlement-funds']);
  return facts;
}
