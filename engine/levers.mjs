/**
 * Shows what one change would do to a result.
 *
 * Two kinds: the levers a route declares (a higher language level, a further degree), and one
 * for each assumed or planned entry in the profile, showing what happens without it.
 *
 * @typedef {import('./rules.mjs').Status} Status
 * `requirements` lists the ones whose answer changes, even when the overall answer does not.
 * @typedef {{ id: string, label: string, eligibility: { before: Status, after: Status },
 *   requirements: Array<{ id: string, before: Status, after: Status }>,
 *   points: Record<string, { before: number, after: number, delta: number }> }} LeverResult
 */

import { evaluateRoute, resolveFacts } from './evaluate.mjs';
import { getFact } from './facts.mjs';
import { evaluateRule } from './rules.mjs';

function compare(before, after) {
  const now = Object.fromEntries(after.eligibility.requirements.map(({ id, status }) => [id, status]));
  return {
    eligibility: { before: before.eligibility.status, after: after.eligibility.status },
    requirements: before.eligibility.requirements
      .filter(({ id, status }) => now[id] !== status)
      .map(({ id, status }) => ({ id, before: status, after: now[id] })),
    points: Object.fromEntries(Object.entries(before.points).map(([id, { total }]) => [
      id, { before: total, after: after.points[id].total, delta: after.points[id].total - total }])),
  };
}

const changesNothing = ({ eligibility, requirements, points }) =>
  eligibility.before === eligibility.after && requirements.length === 0 && Object.values(points).every(({ delta }) => delta === 0);

/** The facts a lever changes, or null when it needs a number the profile does not have. */
function changesOf({ set, add, raise_to: floors }, facts) {
  if (set) return set;
  if (floors) {
    return Object.fromEntries(Object.entries(floors).map(([path, value]) =>
      [path, Math.max(value, getFact(facts, path).value ?? value)]));
  }
  const paths = Object.keys(add);
  if (paths.some((path) => typeof getFact(facts, path).value !== 'number')) return null;
  return Object.fromEntries(paths.map((path) => [path, getFact(facts, path).value + add[path]]));
}

/** Finds every assumed or planned entry, however deep, as a list of keys. */
function uncertainEntries(node, keys = []) {
  if (node === null || typeof node !== 'object') return [];
  if (node.state === 'assumed' || node.state === 'planned') return [{ keys, state: node.state, entry: node }];
  return Object.entries(node).flatMap(([key, child]) => uncertainEntries(child, [...keys, key]));
}

function without(profile, keys) {
  const copy = structuredClone(profile);
  const parent = keys.slice(0, -1).reduce((node, key) => node[key], copy);
  const last = keys.at(-1);
  if (Array.isArray(parent)) parent.splice(Number(last), 1);
  else delete parent[last];
  return copy;
}

/**
 * @param {import('./pack.mjs').Pack} pack
 * @param {object} profile
 * @param {{ asOf: string, today?: string }} opts
 * @returns {LeverResult[]} the route's levers, then one `without:<path>` per uncertain entry.
 *   A lever the person has already reached or passed is left out, and so is anything that makes
 *   no difference.
 */
export function runLevers(pack, profile, opts) {
  const before = evaluateRoute(pack, profile, opts);
  const facts = resolveFacts(pack, profile, opts.asOf);
  const results = [];

  for (const lever of pack.route.levers ?? []) {
    if (lever.when && evaluateRule(lever.when, { facts }).status !== 'met') continue;
    const changes = changesOf(lever, facts);
    if (!changes) continue;
    if (Object.entries(changes).every(([path, value]) => getFact(facts, path).value === value)) continue;
    const effect = compare(before, evaluateRoute(pack, profile, { ...opts, overrides: changes }));
    // Losing points means the person is already past this step.
    if (Object.values(effect.points).some(({ delta }) => delta < 0)) continue;
    if (changesNothing(effect)) continue;
    results.push({ id: lever.id, label: lever.label, ...effect });
  }

  for (const { keys, state, entry } of uncertainEntries(profile)) {
    const path = keys.join('/');
    const effect = compare(before, evaluateRoute(pack, without(profile, keys), opts));
    if (changesNothing(effect)) continue;
    results.push({ id: `without:${path}`, label: `Without this ${state} entry: ${entry.test ?? entry.title ?? entry.level ?? entry.relation ?? path}`, ...effect });
  }
  return results;
}
