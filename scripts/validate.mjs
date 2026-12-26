/**
 * Checks every route pack: `npm run validate`, or `npm run validate -- --root <folder>`.
 *
 * This is what enforces the project's one rule, that no number enters the repository without an
 * official source. It runs in CI and exits 1 on any error.
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluateRoute } from '../engine/evaluate.mjs';
import { listRoutes, loadCountry, loadPack, validateCountry, validatePack } from '../engine/pack.mjs';
import { FACT_LABELS, factsRead, labelOf } from './labels.mjs';

const MIN_FIXTURES = 3;

const withFactors = (factors, path) =>
  factors.flatMap((f) => [{ where: `${path}/${f.id}`, source: f.source }, ...withFactors(f.factors ?? [], path)]);

/** Everything in a pack that states a value, with the source it cites. */
function citations({ route, grids }) {
  const inRoute = ['requirements', 'not_checked', 'documents', 'fees', 'timeline', 'next'].flatMap((list) =>
    (route[list] ?? []).map(({ id, source }) => ({ where: `route.yml: ${list}/${id}`, source })));
  const inGrids = Object.entries(grids).flatMap(([id, grid]) => withFactors(grid.factors, `points.yml: ${id}`));
  return [...inRoute, ...inGrids];
}

/** Every `source` named anywhere in a shared file, with the path to it. */
function sharedCitations(node, path = []) {
  if (node === null || typeof node !== 'object') return [];
  const own = typeof node.source === 'string' ? [{ where: path.join('/'), source: node.source }] : [];
  return [...own, ...Object.entries(node)
    .filter(([key]) => path.length > 0 || key !== 'sources')
    .flatMap(([key, child]) => sharedCitations(child, [...path, key]))];
}

/** Sources that claim to be official and are not, and values that rest on an unofficial one. */
function sourceProblems(sources, cited, country) {
  const offDomain = sources
    .filter(({ kind }) => kind === 'official')
    .map(({ id, url }) => ({ id, host: new URL(url).hostname }))
    .filter(({ host }) => !country.official_domains.some((d) => host === d || host.endsWith(`.${d}`)))
    .map(({ id, host }) => `sources/${id} is marked official but ${host} is not in official_domains`);
  const secondary = new Set(sources.filter(({ kind }) => kind === 'secondary').map(({ id }) => id));
  const unsupported = cited
    .filter(({ source }) => secondary.has(source))
    .map(({ where, source }) => `${where} rests on the secondary source "${source}". It needs an official one`);
  return [...offDomain, ...unsupported];
}

/** The same rules for the files a whole country shares. */
function sharedProblems({ country, shared }) {
  return Object.entries(shared).flatMap(([name, data]) => {
    const known = data.sources.map(({ id }) => id);
    const cited = sharedCitations(data);
    const problems = [
      ...cited.filter(({ source }) => !known.includes(source)).map(({ where, source }) => `${where}: no source called "${source}"`),
      ...sourceProblems(data.sources, cited, country),
    ];
    if (cited.length === 0) problems.push('nothing in the file cites one of its sources');
    if (data.review_by <= data.verified) problems.push('review_by must be after verified');
    return problems.map((text) => `_shared/${name}.yml: ${text}`);
  });
}

/** Facts a report would have to name by their path, because nobody gave them a name. */
function labelProblems({ route, grids, country }) {
  const labels = { ...FACT_LABELS, ...country.fact_labels };
  return factsRead([route.requirements, grids])
    .filter((path) => !labelOf(path, labels))
    .map((path) => `the fact ${path} has no plain name. Add one to fact_labels in country.yml`);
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

const foldersIn = async (dir) =>
  (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();

/**
 * @param {string} routesRoot
 * @param {{ today?: string }} [opts]
 * @returns {Promise<{ ok: boolean, countries: string[], routes: string[], errors: string[], warnings: string[] }>}
 */
export async function validateAll(routesRoot, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const countries = await foldersIn(routesRoot);
  const routes = await listRoutes(routesRoot);
  const errors = [];
  const warnings = [];
  const warnIfDue = (file, { review_by: due }) => {
    if (due < today) warnings.push(`${file}: was due for review by ${due}`);
  };

  // Countries first, whether or not they have a route yet.
  const broken = new Set();
  for (const folder of countries) {
    // `listRoutes` skips a badly named folder, so its contents would never be checked.
    for (const name of await foldersIn(join(routesRoot, folder))) {
      if (name !== '_shared' && !routes.includes(`${folder}/${name}`)) {
        errors.push(`${folder}/${name}: not a valid route folder. Use a two-letter country and lower-case words joined by hyphens`);
      }
    }
    let problems;
    try {
      const loaded = await loadCountry(join(routesRoot, folder));
      problems = validateCountry(loaded, folder);
      if (problems.length === 0) {
        errors.push(...sharedProblems(loaded).map((text) => `${folder}/${text}`));
        for (const [name, data] of Object.entries(loaded.shared)) warnIfDue(`${folder}/_shared/${name}.yml`, data);
      }
    } catch (error) {
      problems = [`${folder}: could not be loaded. ${error.message}`];
    }
    if (problems.length) broken.add(folder);
    errors.push(...problems);
  }

  // A route cannot be judged while the files it shares are broken.
  for (const id of routes.filter((route) => !broken.has(route.split('/')[0]))) {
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
    if (route.review_by <= route.verified) errors.push(`${id}/route.yml: review_by must be after verified`);
    errors.push(...[...sourceProblems(route.sources, citations(pack), country), ...labelProblems(pack), ...personaProblems(pack)].map((text) => `${id}/${text}`));
    warnIfDue(`${id}/route.yml`, route);
  }
  return { ok: errors.length === 0, countries, routes, errors, warnings };
}

async function main() {
  const { values } = parseArgs({ options: { root: { type: 'string' } } });
  const root = values.root ?? fileURLToPath(new URL('../routes', import.meta.url));
  const { ok, countries, routes, errors, warnings } = await validateAll(root);
  for (const line of warnings) console.warn(`warning  ${line}`);
  for (const line of errors) console.error(`error    ${line}`);
  const list = (what, names) => `${what}: ${names.length}${names.length ? ` (${names.join(', ')})` : ''}`;
  console.log(`${list('Countries', countries)}. ${list('Routes', routes)}. ${errors.length} errors, ${warnings.length} warnings.`);
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`error    ${error.message}`);
    process.exitCode = 1;
  });
}
