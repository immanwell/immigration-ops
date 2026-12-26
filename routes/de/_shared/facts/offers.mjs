/** Job offers in Germany. Salary, occupation and length are always judged on the same offer. */

import { anyEntry, countryCode, every, given } from '../../../../engine/entries.mjs';
import { getFact, weakestState } from '../../../../engine/facts.mjs';
import { COUNTRY, inGroups, iscoOf } from './common.mjs';
import { salaryLimit } from './amounts.mjs';

/** False if any fails, otherwise the first thing not known, otherwise true. */
function all(answers) {
  if (every(answers) === false) return false;
  return answers.find((answer) => answer !== true) ?? true;
}

function lastsLongEnough({ permanent, lasts_a_year: aYear, months }, least) {
  if (permanent || aYear) return true;
  return given(months) ? months >= least : 'contract_length_not_stated';
}

/** Pay for a year in euros, and whether an exchange rate was needed. Part-time pay is not scaled up. */
function yearlyPay({ salary }, currency) {
  if (!given(salary)) return { reason: 'salary_not_stated' };
  const converted = salary.currency !== currency;
  const amount = converted ? salary.equivalents?.[currency] : salary.amount;
  if (!given(amount)) return { reason: 'salary_in_eur_not_stated' };
  return { pay: Math.round(amount * (salary.per === 'month' ? 12 : 1) * 100) / 100, converted };
}

export function addOffers(facts, { least_months: least, it_without_degree: it }, { shortage_groups: shortage }, amounts, asOf) {
  const offers = getFact(facts, 'profile.job_offers').value;
  if (!offers) return;
  const codes = offers.map((offer, i) => iscoOf(offer, `job_offers/${i}`));
  const pays = offers.map((offer) => yearlyPay(offer, amounts.currency));
  const year = asOf.slice(0, 4);

  const inOccupation = (i, groups) => (codes[i] ? inGroups(codes[i], groups) : 'offer_occupation_not_stated');
  const real = (offer, i) => all([
    given(offer.country) ? countryCode(offer.country, `job_offers/${i}/country`) === COUNTRY : 'details_not_stated',
    lastsLongEnough(offer, least.months),
  ]);
  const suits = (offer, i) => all([real(offer, i), offer.matches_qualification ?? 'offer_fit_not_stated']);
  // On the strength of IT work, the job has to fit that work and not a degree (guidance 18g.2.1).
  const suitsIt = (offer, i) => all([real(offer, i), inOccupation(i, it.groups)]);
  const reaches = (i, limit) => {
    if (limit === undefined) return 'amount_not_published';
    return pays[i].reason ?? pays[i].pay >= limit;
  };
  /** One offer that passes the test and reaches the limit. */
  const reaching = (limitName, passes) => {
    const limit = salaryLimit(amounts, limitName, year);
    const judge = (offer, i) => all([passes(offer, i), reaches(i, limit)]);
    const fact = anyEntry(offers, judge);
    // One such offer paid in euros is enough for an answer that no exchange rate can change.
    const solid = offers.some((offer, i) => judge(offer, i) === true && !pays[i].converted);
    return fact.value && !solid ? { value: true, state: weakestState([fact.state, 'assumed']), reason: 'salary_exchange_rate' } : fact;
  };

  facts.set('de.offer.suitable', anyEntry(offers, suits));
  facts.set('de.offer.suitable_it', anyEntry(offers, suitsIt));
  facts.set('de.offer.at_standard', reaching('blue_card_standard', suits));
  facts.set('de.offer.at_lower', reaching('blue_card_lower', suits));
  facts.set('de.offer.at_lower_listed', reaching('blue_card_lower',
    (offer, i) => all([suits(offer, i), inOccupation(i, shortage.groups)])));
  facts.set('de.offer.at_lower_it', reaching('blue_card_lower', suitsIt));
}

