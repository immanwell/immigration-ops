/** Salary limits and living costs for the year of the assessment, and the limits for the next one. */

import { missing } from '../../../../engine/entries.mjs';

const toCents = (amount) => Math.round(amount * 100) / 100;

/** One salary limit for a year, or undefined when the year's ceiling is not known. */
export function salaryLimit({ pension_ceiling: ceilings, salary_limits: limits }, name, year) {
  const ceiling = ceilings[year];
  return ceiling && toCents((ceiling.amount * limits[name].percent) / 100);
}

export function addAmounts(facts, amounts, asOf) {
  const year = asOf.slice(0, 4);
  const set = (name, value) => facts.set(`de.amounts.${name}`,
    value === undefined ? missing('amount_not_published') : { value, state: 'verified' });
  for (const name of Object.keys(amounts.salary_limits)) {
    set(name, salaryLimit(amounts, name, year));
    set(`${name}_next_year`, salaryLimit(amounts, name, Number(year) + 1));
  }
  set('living_costs_month', amounts.living_costs_month[year]?.amount);
}
