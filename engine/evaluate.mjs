/**
 * Works out one route for one person on one date.
 *
 * Every script and mode gets its numbers from here. The result is plain data, so it can be
 * printed as JSON. This module does no file or network access.
 *
 * @typedef {import('./pack.mjs').Pack} Pack
 * @typedef {import('./rules.mjs').Status} Status
 * @typedef {import('./rules.mjs').RuleResult} RuleResult
 * @typedef {import('./points.mjs').PointsResult} PointsResult
 *
 * @typedef {{ route: string, as_of: string,
 *   pack: { verified: string, review_by: string, overdue: boolean },
 *   availability: { status: 'active'|'pilot'|'paused'|'closed', in_effect: boolean },
 *   eligibility: RuleResult & {
 *     requirements: Array<{ id: string, label: string, source: string,
 *       amounts?: Array<{ label: string, value: number|null, currency: string }> } & RuleResult>,
 *     not_checked: Array<{ id: string, label: string, source: string }> },
 *   points: Record<string, PointsResult>,
 *   competitiveness: null | { grid: string, score: number, missing: string[],
 *     draws: Array<{ date: string, category: string, condition: string|null, cutoff: number,
 *       margin: number, older_scoring: boolean, source: string }> }
 * }} RouteResult
 */

import { buildFacts, getFact, parseDate, withOverrides } from './facts.mjs';
import { scoreGrid } from './points.mjs';
import { combine, evaluateRule } from './rules.mjs';

const DRAWS_PER_CATEGORY = 3;

/** Both days count. ISO dates compare as text. */
const inEffect = ({ effective_from: from, effective_until: until }, asOf) =>
  (from === undefined || from <= asOf) && (until === undefined || asOf <= until);

/** Sets the score against recent draws, newest first. `missing` means the score may still rise. */
function compareWithDraws({ route, shared }, points, asOf) {
  const { grid, program, draws: file } = route.competitiveness ?? {};
  if (!shared[file]) return null;
  const { categories, draws: all, scoring_changed: changed } = shared[file];

  const score = points[grid].total;
  const seen = {};
  const draws = all
    // A cut-off from a round the person could not have been invited in says nothing about them.
    .filter(({ date, category }) => date <= asOf && categories[category].open_to.includes(program))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .filter(({ category }) => {
      seen[category] = (seen[category] ?? 0) + 1;
      return seen[category] <= DRAWS_PER_CATEGORY;
    })
    .map(({ date, category, cutoff, source }) => {
      const { label, condition = null } = categories[category];
      return { date, category: label, condition, cutoff, margin: score - cutoff, older_scoring: date < (changed?.date ?? ''), source };
    });
  return { grid, score, missing: [...new Set(points[grid].lines.flatMap((l) => l.missing))], draws };
}

/**
 * The generic facts plus whatever the country's resolvers add.
 * @param {Pack} pack
 * @param {object} profile
 * @param {string} asOf
 * @returns {import('./facts.mjs').Facts}
 */
export function resolveFacts({ route, shared, resolvers }, profile, asOf) {
  return resolvers.reduce(
    (known, resolve) => resolve(known, { shared, asOf, route }),
    buildFacts(profile, { asOf }),
  );
}

/**
 * @param {Pack} pack
 * @param {object} profile
 * @param {{ asOf: string, today?: string, overrides?: Record<string, any> }} opts `asOf` is the
 *   date to work the route out for. `today` decides whether the pack is overdue for review.
 *   `overrides` replaces facts after the country's resolvers have run.
 * @returns {RouteResult}
 */
export function evaluateRoute(pack, profile, { asOf, today = new Date().toISOString().slice(0, 10), overrides = {} }) {
  parseDate(today, 'today');
  const { route, grids } = pack;
  const facts = withOverrides(resolveFacts(pack, profile, asOf), overrides);

  const points = Object.fromEntries((route.points ?? []).map((id) => [id, scoreGrid(grids[id], id, facts)]));
  const requirements = route.requirements
    .filter((requirement) => inEffect(requirement, asOf))
    .map(({ id, label, source, rule, amounts }) => ({
      id, label, source,
      ...evaluateRule(rule, { facts, scoreGrid: (gridId) => points[gridId] }),
      ...(amounts && { amounts: amounts.map(({ label: what, fact, currency }) => ({ label: what, value: getFact(facts, fact).value ?? null, currency })) }),
    }));

  const eligibility = requirements.length
    ? combine(requirements, 'not_met', 'met')
    // No rule to check is not the same as every rule passed.
    : { status: 'unknown', assumed: false, missing: [] };

  // A route is only as fresh as the oldest shared file it can draw on.
  const reviewBy = [route, ...Object.values(pack.shared)].map((file) => file.review_by).filter(Boolean).sort()[0];

  return {
    route: route.id,
    as_of: asOf,
    pack: { verified: route.verified, review_by: reviewBy, overdue: today > reviewBy },
    availability: { status: route.status, in_effect: inEffect(route, asOf) },
    eligibility: { ...eligibility, requirements, not_checked: route.not_checked ?? [] },
    points,
    competitiveness: compareWithDraws(pack, points, asOf),
  };
}
