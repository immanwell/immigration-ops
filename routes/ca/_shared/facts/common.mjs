/** What the other files here share, on top of the helpers in the engine. */

import { countryCode, matches, occupationCode } from '../../../../engine/entries.mjs';

export { anyEntry, countryCode, every, given, matches, missing, oneOf, stateOf, strongest } from '../../../../engine/entries.mjs';

export const COUNTRY = 'CA';

/** Whether a country field is Canada. Undefined when it is not stated. */
export const inCanada = (value, where) => matches(countryCode(value, where), (code) => code === COUNTRY);

const NOC = { pattern: /^\d{5}$/, expected: 'five digits in quotes, such as "22220"' };

/** The five-digit NOC code of an entry, or undefined when it is not stated. */
export const nocOf = (entry, where) => occupationCode(entry, COUNTRY, NOC, where);
