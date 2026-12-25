/**
 * Scores a points grid that is written as data.
 *
 * Every line says how many points it gave, which source the table came from, and which missing
 * facts could still add to it. This module does no file or network access.
 *
 * @typedef {import('./facts.mjs').Facts} Facts
 *
 * `missing` on a line lists the facts that could still change its points. A group's line speaks
 * for its children, and lists nothing once the group has reached its cap.
 * @typedef {{ id: string, label: string, points: number, max: number|null, assumed: boolean,
 *   missing: string[], source: string|null, children?: PointsLine[] }} PointsLine
 * @typedef {{ id: string, total: number, max: number|null, assumed: boolean,
 *   lines: PointsLine[] }} PointsResult
 *
 * What a factor works out before it becomes a line.
 * @typedef {{ points: number, max: number, assumed: boolean, missing: string[],
 *   children?: PointsLine[] }} Score
 */

import { getFact } from './facts.mjs';
import { evaluateRule } from './rules.mjs';

const show = (value) => JSON.stringify(value);
const unique = (items) => [...new Set(items)];
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);

function read(facts, path) {
  const { value, state, at_least: atLeast = false } = getFact(facts, path);
  return { path, value, atLeast, missing: state === 'missing', assumed: state === 'assumed' || state === 'planned' };
}

/** Reads one input, or several added together. */
function readNumber(factor, spec, facts) {
  const inputs = (spec.inputs ?? [spec.input]).map((path) => read(facts, path));
  for (const { path, value, missing } of inputs) {
    if (!missing && typeof value !== 'number') {
      throw new Error(`Factor ${factor.id}: ${path} must be a number, got ${show(value)}`);
    }
  }
  return {
    value: sum(inputs.map((i) => i.value)),
    missing: inputs.filter((i) => i.missing).map((i) => i.path),
    // Known only as a minimum, so the true value may reach a higher band.
    minimums: inputs.filter((i) => i.atLeast).map((i) => i.path),
    assumed: inputs.some((i) => i.assumed),
  };
}

/**
 * A band runs from `min` up to and including `max`, or up to but not including `below`. With
 * neither it has no upper end. `below` is for values that are not whole numbers, where a `max`
 * of 2.999 would leave a gap before 3.
 */
function findBand(factor, bands, value) {
  const hits = bands.filter(({ min = -Infinity, max = Infinity, below = Infinity }) =>
    value >= min && value <= max && value < below);
  if (hits.length > 1) throw new Error(`Factor ${factor.id}: bands overlap at ${value}`);
  return hits[0];
}

/** The points for a value the table does not list. The pack has to say what that means. */
function fallback(factor, value) {
  if (factor.default === undefined) {
    throw new Error(`Factor ${factor.id}: no entry for ${show(value)} and no default`);
  }
  return factor.default;
}

const open = (factor, max, missing, assumed) => ({ points: factor.default ?? 0, max, assumed, missing });

/** @type {Record<string, (factor: object, facts: Facts) => Score>} */
const KINDS = {
  bands(factor, facts) {
    const { value, missing, minimums, assumed } = readNumber(factor, factor, facts);
    const max = Math.max(...factor.bands.map((b) => b.points));
    if (missing.length) return open(factor, max, missing, assumed);
    const points = findBand(factor, factor.bands, value)?.points ?? fallback(factor, value);
    return { points, max, assumed, missing: points < max ? minimums : [] };
  },

  lookup(factor, facts) {
    const { path, value, missing, assumed } = read(facts, factor.input);
    const max = Math.max(...Object.values(factor.map));
    if (missing) return open(factor, max, [path], assumed);
    if (typeof value === 'object') {
      throw new Error(`Factor ${factor.id}: ${path} must be a single value, got ${show(value)}`);
    }
    const points = Object.hasOwn(factor.map, value) ? factor.map[value] : fallback(factor, value);
    return { points, max, assumed, missing: [] };
  },

  matrix(factor, facts) {
    const axes = [factor.rows, factor.cols].map((axis) => {
      const input = readNumber(factor, axis, facts);
      const known = input.missing.length === 0;
      const fixed = known && input.minimums.length === 0;
      return { ...input, known, fixed, key: known ? findBand(factor, axis.bands, input.value)?.key : undefined };
    });
    const max = Math.max(...Object.values(factor.cells).flatMap((row) => Object.values(row)));

    // A known value outside every band settles the cell, whatever the other axis turns out to be.
    const outside = axes.filter((a) => a.fixed && a.key === undefined);
    if (outside.length) {
      const points = fallback(factor, outside[0].value);
      return { points, max, assumed: outside.every((a) => a.assumed), missing: [] };
    }
    const assumed = axes.some((a) => a.assumed);
    const missing = unique(axes.flatMap((a) => a.missing));
    if (missing.length) return open(factor, max, missing, assumed);
    const [row, col] = axes.map((a) => a.key);
    const points = factor.cells[row]?.[col] ?? fallback(factor, [row, col]);
    return { points, max, assumed, missing: points < max ? unique(axes.flatMap((a) => a.minimums)) : [] };
  },

  group(factor, facts) {
    const { cap = Infinity } = factor;
    const { lines, assumed } = scoreFactors(factor.factors, facts);
    // "The greater of" two things, where the usual rule is their sum.
    const join = factor.take === 'highest' ? (numbers) => Math.max(0, ...numbers) : sum;
    const points = Math.min(cap, join(lines.map((l) => l.points)));
    return {
      points,
      // Factors that do not apply have no line, so their sum can fall short of the official limit.
      max: factor.cap ?? join(lines.map((l) => l.max)),
      assumed,
      missing: points === cap ? [] : unique(lines.flatMap((l) => l.missing)),
      children: lines,
    };
  },
};

/** @returns {{ lines: PointsLine[], assumed: boolean }} */
function scoreFactors(factors, facts) {
  const lines = [];
  let assumed = false;
  for (const factor of factors) {
    const kind = Object.hasOwn(KINDS, factor.kind) && KINDS[factor.kind];
    if (!kind) throw new Error(`Factor ${factor.id}: unknown kind ${show(factor.kind)}`);

    const applies = factor.when ? evaluateRule(factor.when, { facts }) : { status: 'met', assumed: false };
    // This covers a factor left out below: the total still rests on the assumption that it does
    // not apply.
    if (applies.assumed) assumed = true;
    if (applies.status === 'not_met') continue;

    const score = kind(factor, facts);
    if (applies.status === 'unknown') Object.assign(score, { points: 0, missing: applies.missing });
    if (score.assumed) assumed = true;

    lines.push({
      id: factor.id,
      label: factor.label,
      points: score.points,
      max: score.max,
      assumed: score.assumed || applies.assumed,
      missing: score.missing,
      source: factor.source ?? null,
      ...(score.children && { children: score.children }),
    });
  }
  return { lines, assumed };
}

/**
 * @param {{ max?: number, factors: object[] }} grid
 * @param {string} gridId
 * @param {Facts} facts
 * @returns {PointsResult}
 */
export function scoreGrid(grid, gridId, facts) {
  const { lines, assumed } = scoreFactors(grid.factors, facts);
  const total = Math.min(grid.max ?? Infinity, sum(lines.map((l) => l.points)));
  return { id: gridId, total, max: grid.max ?? null, assumed, lines };
}
