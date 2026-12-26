/**
 * Small helpers for a country's resolvers, which read the entries of a profile.
 *
 * They hold one rule in common: something the person did not say is never turned into "no". This
 * module does no file or network access.
 */

import { weakestState } from './facts.mjs';

export const given = (value) => value !== undefined && value !== null;
export const missing = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });
export const stateOf = (entry) => entry.state ?? 'verified';
export const strongest = (states) => ['verified', 'assumed', 'planned'].find((state) => states.includes(state));

/** A two-letter country code. "Canada" or "ca" would otherwise pass as somewhere abroad. */
export function countryCode(value, where) {
  if (!given(value)) return undefined;
  if (typeof value !== 'string' || !/^[A-Z]{2}$/.test(value)) {
    throw new Error(`${where}: expected a two-letter country code in capitals, such as "CA", got ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * True when any entry passes. `test` answers true or false, undefined when the entry does not say
 * enough, or a reason in words when a rule is not covered. Either of the last two makes the whole
 * fact unknown, unless another entry passes.
 */
export function anyEntry(entries, test) {
  const answers = entries.map((entry, i) => [test(entry, i), stateOf(entry)]);
  const yes = answers.filter(([answer]) => answer === true).map(([, state]) => state);
  if (yes.length) return { value: true, state: strongest(yes) };
  const open = answers.find(([answer]) => answer !== false);
  if (open) return missing(open[0] ?? 'details_not_stated');
  return { value: false, state: answers.length ? weakestState(answers.map(([, state]) => state)) : 'verified' };
}

/** All conditions together: false if any fails, undefined if any is not stated. */
export function every(conditions) {
  if (conditions.includes(false)) return false;
  return conditions.includes(undefined) ? undefined : true;
}
export const matches = (value, check) => (given(value) ? check(value) : undefined);

/** Whether a value is on a list, refusing one that is not a known choice. */
export function oneOf(value, wanted, choices, where) {
  if (!given(value)) return undefined;
  if (![...choices, 'other'].includes(value)) {
    throw new Error(`${where}: expected one of ${[...choices, 'other'].join(', ')}, got ${JSON.stringify(value)}`);
  }
  return wanted.includes(value);
}

/** The occupation code an entry gives for one country, or undefined when it gives none. */
export function occupationCode(entry, country, { pattern, expected }, where) {
  const code = entry.occupation?.[country];
  if (!given(code)) return undefined;
  if (typeof code !== 'string' || !pattern.test(code)) {
    throw new Error(`${where}: occupation ${country} must be ${expected}, got ${JSON.stringify(code)}`);
  }
  return code;
}
