/** Relatives, nominations, trade certificates, and the money to settle. */

import { getFact, weakestState } from '../../../../engine/facts.mjs';
import { anyEntry, COUNTRY, countryCode, every, given, inCanada, matches, missing, oneOf } from './common.mjs';

export function addYesNo(facts, relatives, nominations, asOf) {
  const set = (path, section, test) => {
    const entries = getFact(facts, `profile.${section}`).value;
    if (entries) facts.set(path, anyEntry(entries, test));
  };
  const { provinces, others } = nominations.express_entry;
  set('ca.nomination.exists', 'nominations', ({ country, province, express_entry_stream: stream }, i) => {
    const here = inCanada(country, `nominations/${i}/country`);
    // Another country's nominations name their own regions.
    return here === false ? false : every([
      here,
      oneOf(province, provinces, [...provinces, ...others], `nominations/${i}/province`),
      matches(stream, (yes) => yes === true),
    ]);
  });
  // `valid_until` is a date, or null for a certificate that does not expire.
  set('ca.trade_certificate.exists', 'certificates', ({ kind, country, valid_until: until }, i) => every([
    oneOf(kind, ['trade-qualification'], ['trade-qualification'], `certificates/${i}/kind`),
    inCanada(country, `certificates/${i}/country`),
    until === null ? true : matches(until, (day) => asOf <= day),
  ]));

  const partnerComing = getFact(facts, 'person.partner_accompanying').value;
  const { relations, status: statuses } = relatives.relative;
  for (const [name, rule] of [['relative_in_canada', relatives.relative], ['sibling_in_canada', relatives.sibling]]) {
    set(`ca.family.${name}`, 'family', (entry, i) => every([
      entry.of === 'partner' ? partnerComing : true,
      oneOf(entry.relation, rule.relations, relations, `family/${i}/relation`),
      inCanada(entry.lives_in, `family/${i}/lives_in`),
      oneOf(entry.status, rule.status, statuses, `family/${i}/status`),
      matches(entry.adult, (adult) => adult === true),
    ]));
  }

  const places = getFact(facts, 'person.authorised_to_work_in');
  if (places.value) {
    places.value.forEach((code, i) => countryCode(code, `person/authorised_to_work_in/${i}`));
    facts.set('ca.authorised_to_work', { value: places.value.includes(COUNTRY), state: places.state });
  }
}

/** What a family of this size has to show. */
function fundsRequired(facts, size, required) {
  if (!Number.isInteger(size) || size < 1) throw new Error(`person/family_size: expected a whole number from 1, got ${JSON.stringify(size)}`);

  const coming = getFact(facts, 'person.partner_accompanying').value === true;
  const together = ['married', 'common-law'].includes(getFact(facts, 'person.marital_status').value);
  if (size < 2 && (coming || together)) {
    throw new Error('person/family_size: is 1, but the profile has a partner. The family includes a partner and dependent children, even those not coming');
  }

  const table = required.by_family_size;
  return table[Math.min(size, table.length) - 1] + Math.max(0, size - table.length) * required.each_further_person;
}

/** The amount to show for the family's size, and whether the funds reach it. */
export function addFunds(facts, { currency, required }) {
  const size = getFact(facts, 'person.family_size').value;
  const needed = given(size) ? fundsRequired(facts, size, required) : undefined;
  if (given(needed)) facts.set('ca.funds.required', { value: needed, state: 'verified' });

  const funds = getFact(facts, 'profile.funds').value;
  if (!funds) return;
  const set = (fact) => facts.set('ca.funds.sufficient', fact);
  const inCurrency = funds.currency === currency;
  // Nothing is nothing at any exchange rate.
  const amount = inCurrency || funds.amount === 0 ? funds.amount : funds.equivalents?.[currency];
  if (!given(amount)) return void set(missing('amount_in_cad_not_stated'));
  if (!given(needed)) return void set(missing('family_size_not_stated'));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`funds: the amount in ${currency} must be a number of 0 or more, got ${amount}`);
  }
  const { state } = getFact(facts, 'profile.funds');
  // An amount converted from another currency moves with the exchange rate.
  set(inCurrency || amount === 0 ? { value: amount >= needed, state }
    : { value: amount >= needed, state: weakestState([state, 'assumed']), reason: 'exchange_rate' });
}
