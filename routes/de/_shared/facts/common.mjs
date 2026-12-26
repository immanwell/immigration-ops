/** What the other files here share, on top of the helpers in the engine. */

import { occupationCode } from '../../../../engine/entries.mjs';

export const COUNTRY = 'DE';

const ISCO = { pattern: /^\d{4}$/, expected: 'a four-digit ISCO-08 code in quotes, such as "2513"' };

/** The ISCO-08 code of an entry, or undefined when it is not stated. */
export const iscoOf = (entry, where) => occupationCode(entry, COUNTRY, ISCO, where);
export const inGroups = (code, groups) => groups.some((group) => code.startsWith(group));
