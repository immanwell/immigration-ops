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

/** A copy whose funds are also given in every currency the person has a rate for. */
export function prepareProfile(profile) {
  const { funds, preferences } = profile;
  if (!funds || !preferences?.fx) return profile;
  const converted = Object.keys(preferences.fx)
    .filter((currency) => currency !== funds.currency)
    .map((currency) => [currency, convert(funds.amount, funds.currency, currency, preferences)])
    .filter(([, amount]) => amount !== null);
  // An amount the person wrote down themselves comes first.
  return { ...profile, funds: { ...funds, equivalents: { ...Object.fromEntries(converted), ...funds.equivalents } } };
}
