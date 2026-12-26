/** Money to live on, earlier stays in Germany, and a partner who applies too. */

import { anyEntry, given, missing } from '../../../../engine/entries.mjs';
import { experienceYears, getFact, weakestState } from '../../../../engine/facts.mjs';
import { COUNTRY } from './common.mjs';

/**
 * Whether the savings cover a year, the longest a first Opportunity Card lasts. Less is unknown and
 * not a no: the guidance (20a.4.1) also accepts pay from a part-time job and a sponsor's declaration.
 */
function coversYear(facts, { currency, living_costs_month: costs }, asOf) {
  const funds = getFact(facts, 'profile.funds');
  if (!funds.value) return missing();
  const month = costs[asOf.slice(0, 4)]?.amount;
  if (!month) return missing('amount_not_published');
  if (getFact(facts, 'person.partner_accompanying').value === true) return missing('living_costs_one_person');
  const { amount: own, currency: from, equivalents } = funds.value;
  const same = from === currency || own === 0;
  const amount = same ? own : equivalents?.[currency];
  if (!given(amount)) return missing('amount_in_eur_not_stated');
  if (amount < month * 12) return missing('funds_below_a_year');
  return same ? { value: true, state: funds.state }
    : { value: true, state: weakestState([funds.state, 'assumed']), reason: 'exchange_rate' };
}

/** Section 20b (1) no. 11: six months without a break in the last five years. */
function stayedSixMonths(stays, asOf) {
  const years = (list) => experienceYears(list, asOf, { withinYears: 5, section: 'stays' }).value;
  // Checks every stay first, so an error names the right one.
  years(stays);
  return anyEntry(stays, (stay) => {
    if (stay.country !== COUNTRY || stay.lawful === false || years([stay]) < 0.5) return false;
    return stay.lawful ?? 'lawful_stay_not_stated';
  });
}

/** Section 20b (1) no. 12 is for a husband, wife or registered partner, whose own case is not checked. */
function partnerApplies(facts) {
  const status = getFact(facts, 'person.marital_status').value;
  const coming = getFact(facts, 'person.partner_accompanying').value;
  if ((status && status !== 'married') || coming === false) return { value: false, state: 'verified' };
  return missing(status && coming ? 'partner_card_not_checked' : undefined);
}

export function addCircumstances(facts, amounts, asOf) {
  facts.set('de.funds.covers_search_year', coversYear(facts, amounts, asOf));
  facts.set('de.partner.applies_too', partnerApplies(facts));
  const stays = getFact(facts, 'profile.stays').value;
  if (stays) facts.set('de.stay.six_months_in_5', stayedSixMonths(stays, asOf));
}
