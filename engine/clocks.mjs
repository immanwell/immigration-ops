/**
 * Shows what time alone does to a result: a birthday, an expiring test, a degree being
 * completed, a rule starting or ending.
 *
 * @typedef {import('./rules.mjs').Status} Status
 * `facts` are the ones that caused the change, and `notes` the reasons they give for it.
 * @typedef {{ as_of: string, reason: 'birthday'|'rule-date'|'profile', facts: string[],
 *   notes: string[], eligibility: Status, requirements: Array<{ id: string, before: Status, after: Status }>,
 *   points: Record<string, { total: number, delta: number }> }} ClockResult
 */

import { evaluateRoute, resolveFacts } from './evaluate.mjs';
import { parseDate } from './facts.mjs';

const DAY = 86_400_000;
/** Days between looks. A change that comes and goes inside one step is not seen. */
const STEP = 28;

const toIso = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/** What has to differ for a day to count as a change. */
const outcome = (result) => JSON.stringify([
  result.eligibility.status,
  result.eligibility.requirements.map(({ id, status }) => [id, status]),
  result.availability.in_effect,
  Object.values(result.points).map(({ total }) => total),
]);

const rulesInForce = (result) =>
  JSON.stringify([result.availability.in_effect, result.eligibility.requirements.map(({ id }) => id)]);

function changedFacts(before, after) {
  const value = (facts, path) => JSON.stringify(facts.get(path)?.value);
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => value(before, path) !== value(after, path))
    .sort();
}

/**
 * @param {import('./pack.mjs').Pack} pack
 * @param {object} profile
 * @param {{ asOf: string, today?: string, months?: number }} opts how far ahead to look, 24
 *   months unless given
 * @returns {ClockResult[]} one entry for each day the result changes, in date order. `delta` is
 *   against the entry before it, and the first is against `asOf`.
 */
export function runClocks(pack, profile, { asOf, today, months = 24 }) {
  const { y, m, d } = parseDate(asOf, 'asOf');
  const start = Date.UTC(y, m - 1, d) / DAY;
  const horizon = Date.UTC(y, m - 1 + months, d) / DAY;
  const resultOn = (day) => evaluateRoute(pack, profile, { asOf: toIso(day), today });

  const clocks = [];
  let day = start;
  let current = resultOn(day);
  while (day < horizon) {
    const ahead = Math.min(day + STEP, horizon);
    if (outcome(resultOn(ahead)) === outcome(current)) {
      day = ahead;
      continue;
    }
    // Something changed in this step. Halve it until only the first changed day is left.
    let [same, changed] = [day, ahead];
    while (changed - same > 1) {
      const middle = Math.floor((same + changed) / 2);
      if (outcome(resultOn(middle)) === outcome(current)) same = middle;
      else changed = middle;
    }

    const next = resultOn(changed);
    const [factsBefore, factsAfter] = [changed - 1, changed].map((at) => resolveFacts(pack, profile, toIso(at)));
    // Years of work grow every day. A fact is a cause only if putting it back changes the outcome.
    const facts = changedFacts(factsBefore, factsAfter).filter((path) => outcome(evaluateRoute(pack, profile, {
      asOf: toIso(changed), today, overrides: { [path]: factsBefore.get(path)?.value } })) !== outcome(next));
    let reason = 'profile';
    if (facts.includes('person.age')) reason = 'birthday';
    else if (rulesInForce(resultOn(changed - 1)) !== rulesInForce(next)) reason = 'rule-date';

    clocks.push({
      as_of: toIso(changed),
      reason,
      facts,
      notes: [...new Set(facts.map((path) => factsAfter.get(path)?.reason).filter(Boolean))],
      eligibility: next.eligibility.status,
      requirements: next.eligibility.requirements
        .map(({ id, status }) => ({ id, before: current.eligibility.requirements.find((r) => r.id === id)?.status, after: status }))
        .filter(({ before, after }) => before !== undefined && before !== after),
      points: Object.fromEntries(Object.entries(next.points).map(([id, { total }]) =>
        [id, { total, delta: total - current.points[id].total }])),
    });
    day = changed;
    current = next;
  }
  return clocks;
}
