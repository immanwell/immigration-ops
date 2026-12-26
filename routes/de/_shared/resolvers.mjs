/**
 * Adds Germany's own facts to the generic ones. Every number comes from the .yml files beside this
 * one, which cite the official pages. The work is done in facts/, one file per subject.
 *
 * Facts it sets:
 *   de.skilled_worker.degree, .vocational         recognised in full, or earned in Germany
 *   de.qualification.accepted                     recognised by the state where it was earned
 *   de.qualification.partly_recognised, .shortage_group
 *   de.language.german, .english                  0 for none, 1 (A1) to 6 (C2)
 *   de.experience.related_years_in_5, .related_years_in_7
 *   de.funds.covers_search_year, de.stay.six_months_in_5, de.partner.applies_too
 *   de.amounts.blue_card_standard, .blue_card_lower, .experienced_worker, .over_45,
 *     .living_costs_month                         in euros, for the year of the assessment
 */

import { addAmounts } from './facts/amounts.mjs';
import { addCircumstances } from './facts/circumstances.mjs';
import { addExperience } from './facts/experience.mjs';
import { addLanguages } from './facts/language.mjs';
import { addQualifications } from './facts/qualifications.mjs';

/**
 * @param {import('../../../engine/facts.mjs').Facts} known
 * @param {{ shared: Record<string, object>, asOf: string }} ctx
 * @returns {import('../../../engine/facts.mjs').Facts}
 */
export default function resolve(known, { shared, asOf }) {
  const facts = new Map(known);
  addAmounts(facts, shared['yearly-amounts'], asOf);
  addQualifications(facts, shared.qualifications, asOf);
  addExperience(facts, shared.qualifications, asOf);
  addLanguages(facts, shared.language, asOf);
  addCircumstances(facts, shared['yearly-amounts'], asOf);
  return facts;
}
