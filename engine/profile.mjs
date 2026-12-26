/** Checks a person's profile and gets it ready for the engine. */

import { schemaErrors } from './schema.mjs';

/**
 * @param {unknown} profile
 * @returns {string[]} one line per problem, each naming the field. Empty when valid.
 */
export function validateProfile(profile) {
  if (profile === null || typeof profile !== 'object') return ['profile: is empty'];
  return schemaErrors('profile', profile, 'profile');
}

/**
 * Converts an amount using the person's own rates, where `fx.CAD` is what one Canadian dollar
 * costs in their home currency.
 * @returns {number|null} null when there is no rate for it
 */
export function convert(amount, from, to, { home_currency: home, fx = {} } = {}) {
  if (from === to) return amount;
  const inHome = from === home ? amount : amount * fx[from];
  const result = to === home ? inHome : inHome / fx[to];
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : null;
}

/** The same money in every currency the person has a rate for. */
function withEquivalents(money, preferences) {
  const converted = Object.keys(preferences.fx)
    .filter((currency) => currency !== money.currency)
    .map((currency) => [currency, convert(money.amount, money.currency, currency, preferences)])
    .filter(([, amount]) => amount !== null);
  // An amount the person wrote down themselves comes first.
  return { ...money, equivalents: { ...Object.fromEntries(converted), ...money.equivalents } };
}

/** A copy whose funds and salaries are also given in every currency the person has a rate for. */
export function prepareProfile(profile) {
  const { funds, job_offers: offers, preferences } = profile;
  if (!preferences?.fx) return profile;
  return {
    ...profile,
    ...(funds && { funds: withEquivalents(funds, preferences) }),
    ...(offers && { job_offers: offers.map((offer) =>
      (offer.salary ? { ...offer, salary: withEquivalents(offer.salary, preferences) } : offer)) }),
  };
}
