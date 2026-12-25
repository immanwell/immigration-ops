/**
 * Checks every route pack: `npm run validate`, or `npm run validate -- --root <folder>`.
 *
 * This is what enforces the project's one rule, that no number enters the repository without an
 * official source. It runs in CI and exits 1 on any error.
 */

import { readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluateRoute } from '../engine/evaluate.mjs';
import { listRoutes, loadPack, validatePack } from '../engine/pack.mjs';

const MIN_FIXTURES = 3;

const withFactors = (factors, path) =>
  factors.flatMap((f) => [{ where: `${path}/${f.id}`, source: f.source }, ...withFactors(f.factors ?? [], path)]);

/** Everything in a pack that states a value, with the source it cites. */
function citations({ route, grids }) {
  const inRoute = ['requirements', 'documents', 'fees', 'timeline'].flatMap((list) =>
    (route[list] ?? []).map(({ id, source }) => ({ where: `route.yml: ${list}/${id}`, source })));
  const inGrids = Object.entries(grids).flatMap(([id, grid]) => withFactors(grid.factors, `points.yml: ${id}`));
  return [...inRoute, ...inGrids];
}

function sourceProblems(pack) {
  const { route, country } = pack;
  const offDomain = route.sources
    .filter(({ kind }) => kind === 'official')
    .map(({ id, url }) => ({ id, host: new URL(url).hostname }))
    .filter(({ host }) => !country.official_domains.some((d) => host === d || host.endsWith(`.${d}`)))
    .map(({ id, host }) => `route.yml: sources/${id} is marked official but ${host} is not in official_domains`);
  const secondary = new Set(route.sources.filter(({ kind }) => kind === 'secondary').map(({ id }) => id));
  const unsupported = citations(pack)
    .filter(({ source }) => secondary.has(source))
    .map(({ where, source }) => `${where} rests on the secondary source "${source}". It needs an official one`);
  return [...offDomain, ...unsupported];
}

/** Runs one persona and compares the result with what was worked out by hand. */
function fixtureProblems(pack, { as_of: asOf, profile, expect }) {
  const missing = (pack.route.points ?? []).filter((id) => expect.points?.[id] === undefined);
  if (missing.length) return [`expect.points has no total for ${missing.join(', ')}`];

  let result;
  try {
    result = evaluateRoute(pack, profile, { asOf, today: asOf });
  } catch (error) {
    return [error.message];
  }
  const { eligibility, points } = result;
  const pairs = [
    ['eligibility', expect.eligibility, eligibility.status],
    ...Object.entries(expect.points ?? {}).map(([id, total]) => [`points ${id}`, total, points[id]?.total]),
    ...Object.entries(expect.requirements ?? {}).map(([id, status]) =>
      [`requirement ${id}`, status, eligibility.requirements.find((r) => r.id === id)?.status]),
  ];
  return pairs
    .filter(([, expected, actual]) => expected !== actual)
    .map(([what, expected, actual]) => `${what}: expected ${expected}, got ${actual ?? 'nothing'}`);
}

function personaProblems(pack) {
  const problems = [];
  const fixtures = Object.entries(pack.fixtures);
  if (fixtures.length < MIN_FIXTURES) {
    problems.push(`fixtures: a route needs at least ${MIN_FIXTURES} test personas, this one has ${fixtures.length}`);
  }
  for (const status of ['met', 'not_met']) {
    if (!fixtures.some(([, { expect }]) => expect.eligibility === status)) {
      problems.push(`fixtures: no test persona expects eligibility ${status}`);
    }
  }
  for (const [name, fixture] of fixtures) {
    problems.push(...fixtureProblems(pack, fixture).map((text) => `fixtures/${name}: ${text}`));
  }
  return problems;
}

/** Folders `listRoutes` skips because of their name. Their contents would never be checked. */
async function misnamedFolders(routesRoot, routes) {
  const folders = async (dir) =>
    (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  const found = [];
  for (const country of await folders(routesRoot)) {
    for (const name of await folders(join(routesRoot, country))) {
      if (name !== '_shared' && !routes.includes(`${country}/${name}`)) found.push(`${country}/${name}`);
    }
  }
  return found;
}

/**
 * @param {string} routesRoot
 * @param {{ today?: string }} [opts]
 * @returns {Promise<{ ok: boolean, routes: string[], errors: string[], warnings: string[] }>}
 */
export async function validateAll(routesRoot, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const routes = await listRoutes(routesRoot);
  const errors = (await misnamedFolders(routesRoot, routes)).map((folder) =>
    `${folder}: not a valid route folder. Use a two-letter country and lower-case words joined by hyphens`);
  const warnings = [];

  for (const id of routes) {
    let pack;
    try {
      pack = await loadPack(routesRoot, id);
    } catch (error) {
      errors.push(`${id}: could not be loaded. ${error.message}`);
      continue;
    }
    const malformed = validatePack(pack);
    if (malformed.length) {
      errors.push(...malformed);
      continue;
    }

    const { route, country } = pack;
    const folder = basename(dirname(pack.dir));
    if (country.code.toLowerCase() !== folder) {
      errors.push(`${folder}/country.yml: code ${country.code} does not match its folder ${folder}`);
    }
    if (route.review_by <= route.verified) errors.push(`${id}/route.yml: review_by must be after verified`);
    errors.push(...[...sourceProblems(pack), ...personaProblems(pack)].map((text) => `${id}/${text}`));
    if (route.review_by < today) warnings.push(`${id}/route.yml: was due for review by ${route.review_by}`);
  }
  return { ok: errors.length === 0, routes, errors, warnings };
}

async function main() {
  const { values } = parseArgs({ options: { root: { type: 'string' } } });
  const root = values.root ?? fileURLToPath(new URL('../routes', import.meta.url));
  const { ok, routes, errors, warnings } = await validateAll(root);
  for (const line of warnings) console.warn(`warning  ${line}`);
  for (const line of errors) console.error(`error    ${line}`);
  console.log(`${routes.length} route pack${routes.length === 1 ? '' : 's'} checked${routes.length ? `: ${routes.join(', ')}` : ''}. ${errors.length} errors, ${warnings.length} warnings.`);
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`error    ${error.message}`);
    process.exitCode = 1;
  });
}
