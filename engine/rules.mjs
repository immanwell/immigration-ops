/**
 * Evaluates a route's rules as met, not met or unknown.
 *
 * A missing fact makes a rule unknown, never not met: "you have not told me" is not "you do not
 * qualify". This module does no file or network access.
 *
 * @typedef {import('./facts.mjs').Facts} Facts
 * @typedef {'met'|'not_met'|'unknown'} Status
 *
 * `assumed` is true when the answer rests on an assumed or planned fact. `missing` lists the
 * facts that would settle an unknown answer, and is empty for the other two.
 * @typedef {{ status: Status, assumed: boolean, missing: string[] }} RuleResult
 */

import { getFact } from './facts.mjs';

const ORDER = {
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
};
const OPERATORS = ['eq', 'ne', ...Object.keys(ORDER), 'in', 'exists'];
const SHAPES = ['all', 'any', 'not', 'fact', 'points'];

const show = (value) => JSON.stringify(value);
const unique = (items) => [...new Set(items)];

/** Compares one value, or throws when the comparison would mean nothing. */
function compare(name, actual, op, expected) {
  if (expected === undefined) throw new Error(`Rule on ${name}: ${op} needs a value`);
  if (op in ORDER) {
    if (typeof actual !== 'number' || typeof expected !== 'number') {
      throw new Error(`Rule on ${name}: ${op} compares a number with a number, got ${show(actual)} and ${show(expected)}`);
    }
    return ORDER[op](actual, expected);
  }
  if (typeof actual === 'object') {
    throw new Error(`Rule on ${name}: ${op} compares a single value, got ${show(actual)}`);
  }
  if (op === 'in') {
    if (!Array.isArray(expected)) throw new Error(`Rule on ${name}: in needs a list, got ${show(expected)}`);
    return expected.includes(actual);
  }
  return op === 'eq' ? actual === expected : actual !== expected;
}

/**
 * Whether a comparison still stands if the number turns out higher. A minimum already reached
 * stays reached, a maximum already passed stays passed, and anything else is open.
 */
const settled = (op, holds) => (holds ? op === 'gte' || op === 'gt' : op === 'lte' || op === 'lt');

const answer = (met, assumed) => ({ status: met ? 'met' : 'not_met', assumed, missing: [] });

function evaluateFact({ fact: path, op, value }, { facts }) {
  const fact = getFact(facts, path);
  const present = fact.state !== 'missing';
  const assumed = fact.state === 'assumed' || fact.state === 'planned';
  if (op === 'exists') return answer(present, assumed);
  if (!present) return { status: 'unknown', assumed: false, missing: [path] };
  const holds = compare(path, fact.value, op, value);
  if (fact.at_least && !settled(op, holds)) return { status: 'unknown', assumed, missing: [path] };
  return answer(holds, assumed);
}

function evaluatePoints({ points: gridId, op, value }, { scoreGrid }) {
  if (op === 'exists') throw new Error(`Rule on points ${gridId}: exists applies to facts only`);
  if (!scoreGrid) throw new Error(`Rule on points ${gridId}: no scoreGrid was given`);
  const { total, assumed, lines } = scoreGrid(gridId);
  const holds = compare(`points ${gridId}`, total, op, value);
  const missing = unique(lines.flatMap((l) => l.missing));
  // A missing fact can only add points.
  if (missing.length && !settled(op, holds)) return { status: 'unknown', assumed, missing };
  return answer(holds, assumed);
}

/**
 * Joins several results into one. `decisive` is the status that settles it whatever the others
 * say: `not_met` when all are needed, `met` when any will do.
 * @param {RuleResult[]} results
 * @param {Status} decisive
 * @param {Status} otherwise
 * @returns {RuleResult}
 */
export function combine(results, decisive, otherwise) {
  const deciding = results.filter((r) => r.status === decisive);
  if (deciding.length) {
    // One child is enough, so one that needs no assumption makes the answer solid.
    return { status: decisive, assumed: deciding.every((r) => r.assumed), missing: [] };
  }
  const missing = unique(results.flatMap((r) => r.missing));
  const unknown = results.some((r) => r.status === 'unknown');
  return { status: unknown ? 'unknown' : otherwise, assumed: results.some((r) => r.assumed), missing };
}

const OPPOSITE = { met: 'not_met', not_met: 'met', unknown: 'unknown' };

/**
 * @param {object} rule `{ all }`, `{ any }`, `{ not }`, `{ fact, op, value }` or
 *   `{ points, op, value }`
 * @param {{ facts: Facts, scoreGrid?: (gridId: string) => object }} ctx
 * @returns {RuleResult}
 */
export function evaluateRule(rule, ctx) {
  const shapes = SHAPES.filter((key) => rule?.[key] !== undefined);
  if (shapes.length !== 1) {
    throw new Error(`Rule must have exactly one of ${SHAPES.join(', ')}, got ${show(rule)}`);
  }
  const [shape] = shapes;

  if (shape === 'all' || shape === 'any') {
    const children = rule[shape];
    if (!Array.isArray(children) || children.length === 0) {
      throw new Error(`Rule ${shape} needs a list of rules, got ${show(children)}`);
    }
    const results = children.map((child) => evaluateRule(child, ctx));
    return shape === 'all' ? combine(results, 'not_met', 'met') : combine(results, 'met', 'not_met');
  }
  if (shape === 'not') {
    const result = evaluateRule(rule.not, ctx);
    return { ...result, status: OPPOSITE[result.status] };
  }

  if (!OPERATORS.includes(rule.op)) {
    throw new Error(`Rule on ${rule[shape]}: unknown operator ${show(rule.op)}, expected one of ${OPERATORS.join(', ')}`);
  }
  return shape === 'fact' ? evaluateFact(rule, ctx) : evaluatePoints(rule, ctx);
}
