/** German and English, from the level on a certificate. 0 means none, 1 is A1 and 6 is C2. */

import { given, missing, stateOf } from '../../../../engine/entries.mjs';
import { getFact, weakestState } from '../../../../engine/facts.mjs';

/** Tests whose name says the language. For any other the profile gives `language`. */
const LANGUAGE_OF = { 'celpip-general': 'en', 'ielts-general': 'en', 'pte-core': 'en', 'tef-canada': 'fr', 'tcf-canada': 'fr' };
const SOLID_FIRST = ['verified', 'assumed', 'planned'];

export function addLanguages(facts, { scale }, asOf) {
  const entries = getFact(facts, 'profile.languages').value;
  if (!entries) return;
  for (const [name, language] of [['german', 'de'], ['english', 'en']]) {
    let open;
    const known = [];
    entries.forEach((entry, i) => {
      const spoken = entry.language ?? LANGUAGE_OF[entry.test];
      // A name nobody knows could be a German test, so it must not be read as "took none".
      if (!spoken) open ??= 'test_language_not_stated';
      if (spoken !== language) return;
      if (given(entry.date) && entry.date > asOf) open ??= 'not_taken_yet';
      else if (!given(entry.level)) open ??= 'cefr_level_not_stated';
      else {
        const value = scale.levels.indexOf(entry.level) + 1;
        if (value === 0) {
          throw new Error(`languages/${i}/level: expected one of ${scale.levels.join(', ')}, got ${JSON.stringify(entry.level)}`);
        }
        // null is a test still to be taken. No date at all is a result nobody can place.
        const state = entry.date === null ? weakestState([stateOf(entry), 'planned']) : stateOf(entry);
        const undated = entry.date === undefined && state === 'verified';
        known.push(undated ? { value, state: 'assumed', reason: 'date_not_stated' } : { value, state });
      }
    });
    known.sort((a, b) => b.value - a.value || SOLID_FIRST.indexOf(a.state) - SOLID_FIRST.indexOf(b.state));
    let fact = known[0] ?? { value: 0, state: 'verified' };
    if (open) fact = known.length ? { ...fact, reason: open, at_least: true } : missing(open);
    facts.set(`de.language.${name}`, fact);
  }
}
