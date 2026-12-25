/**
 * Loads a route pack from disk and checks that it is well formed.
 *
 * This is the only engine module that reads files. A pack is data a contributor wrote, so
 * `validatePack` looks for the mistakes that would otherwise show up as a wrong number.
 *
 * @typedef {{ route: object, grids: Record<string, object>, country: object,
 *   shared: Record<string, object>, resolvers: Function[], fixtures: Record<string, object>,
 *   dir: string }} Pack
 */

import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { parseDate } from './facts.mjs';

const ROUTE_ID = /^[a-z]{2}\/[a-z0-9]+(-[a-z0-9]+)*$/;

/** Runs a read and gives `fallback` when the file or folder is not there. */
async function orElse(fallback, reading) {
  try {
    return await reading;
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

/** Dates stay text, because the `yaml` package's default schema has no date type. */
async function readYaml(path) {
  const text = await readFile(path, 'utf8');
  try {
    return parse(text);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
}

/** Every .yml file in a folder, by file name. */
async function readYamlFolder(dir) {
  const names = (await orElse([], readdir(dir))).filter((name) => name.endsWith('.yml')).sort();
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readYaml(join(dir, name))])));
}

/**
 * @param {string} routesRoot
 * @returns {Promise<string[]>} route ids such as `zz/toy`, sorted
 */
export async function listRoutes(routesRoot) {
  const folders = async (dir) =>
    (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  const ids = [];
  for (const country of await folders(routesRoot)) {
    for (const route of await folders(join(routesRoot, country))) {
      const id = `${country}/${route}`;
      if (ROUTE_ID.test(id)) ids.push(id);
    }
  }
  return ids.sort();
}

/**
 * What every route in a country uses.
 * @param {string} countryDir
 * @returns {Promise<{ country: object, shared: Record<string, object>, resolvers: Function[] }>}
 */
export async function loadCountry(countryDir) {
  const sharedDir = join(countryDir, '_shared');
  const [country, shared, files] = await Promise.all([
    readYaml(join(countryDir, 'country.yml')),
    readYamlFolder(sharedDir),
    orElse([], readdir(sharedDir)),
  ]);
  return {
    country,
    shared: Object.fromEntries(Object.entries(shared).map(([name, data]) => [basename(name, '.yml'), data])),
    resolvers: files.includes('resolvers.mjs')
      ? [(await import(pathToFileURL(join(sharedDir, 'resolvers.mjs')).href)).default]
      : [],
  };
}

/**
 * @param {string} routesRoot
 * @param {string} routeId such as `zz/toy`
 * @returns {Promise<Pack>}
 */
export async function loadPack(routesRoot, routeId) {
  if (!ROUTE_ID.test(routeId)) {
    throw new Error(`Not a route id: ${JSON.stringify(routeId)}. Expected <country>/<route>, for example zz/toy`);
  }
  const dir = join(routesRoot, routeId);
  const route = await orElse(null, readYaml(join(dir, 'route.yml')));
  if (route === null) throw new Error(`No route called ${routeId} in ${routesRoot}`);

  const [points, fixtures, forCountry] = await Promise.all([
    orElse({ grids: {} }, readYaml(join(dir, 'points.yml'))),
    readYamlFolder(join(dir, 'fixtures')),
    loadCountry(dirname(dir)),
  ]);
  return { route, grids: points?.grids, fixtures, dir, ...forCountry };
}

const ajv = new Ajv({ allErrors: true, discriminator: true, strictTypes: false });
ajv.addFormat('iso-date', (text) => {
  try {
    return Boolean(parseDate(text, ''));
  } catch {
    return false;
  }
});
for (const name of ['route', 'points', 'country', 'fixture', 'shared', 'draws']) {
  ajv.addSchema(JSON.parse(readFileSync(new URL(`./schema/${name}.schema.json`, import.meta.url), 'utf8')));
}

/** One readable line per schema error. */
function schemaErrors(schema, data, file) {
  const check = ajv.getSchema(schema);
  if (check(data)) return [];
  const lines = check.errors
    // An "exactly one of" failure also reports each option it tried, and "if" repeats "then".
    .filter((e) => e.keyword !== 'if' && !/\/oneOf\/\d+\/required$/.test(e.schemaPath))
    .map(({ instancePath, keyword, message, params }) => {
      const where = instancePath.slice(1) || '(top level)';
      if (keyword === 'additionalProperties') return `${where} has an unknown field "${params.additionalProperty}"`;
      if (keyword === 'enum') return `${where} must be one of ${params.allowedValues.join(', ')}`;
      if (keyword === 'format') return `${where} must be a real date as YYYY-MM-DD`;
      if (keyword === 'discriminator') return `${where} has an unknown kind ${JSON.stringify(params.tagValue)}`;
      if (keyword === 'oneOf') return `${where} must have exactly one of ${oneOfOptions(instancePath)}`;
      if (keyword === 'not') return `${where} can have max or below, not both`;
      return `${where} ${message}`;
    });
  return [...new Set(lines)].map((line) => `${file}: ${line}`);
}

/** The places where a schema offers a choice of fields. */
function oneOfOptions(path) {
  if (/\/(rule|when|not|all\/\d+|any\/\d+)$/.test(path)) return 'all, any, not, fact with op, points with op';
  return /^\/levers\//.test(path) ? 'set, add, raise_to' : 'input, inputs';
}

const flatten = (factors) => factors.flatMap((f) => [f, ...flatten(f.factors ?? [])]);
const gridsInRule = (rule) =>
  [rule.points, ...[...(rule.all ?? []), ...(rule.any ?? []), ...(rule.not ? [rule.not] : [])].flatMap(gridsInRule)]
    .filter((id) => id !== undefined);

/** Two bands that both hold some value would leave the points to chance. */
function overlaps(bands) {
  const sorted = [...bands].sort((a, b) => (a.min ?? -Infinity) - (b.min ?? -Infinity));
  return sorted.slice(1).some(({ min = -Infinity }, i) => {
    const { max = Infinity, below } = sorted[i];
    return below === undefined ? min <= max : min < below;
  });
}

function factorProblems(factor) {
  const problems = [];
  const tables = factor.kind === 'matrix' ? [factor.rows.bands, factor.cols.bands] : [factor.bands ?? []];
  if (tables.some(overlaps)) problems.push('bands overlap');
  if (factor.kind === 'matrix') {
    const [rows, cols] = tables.map((bands) => bands.map((b) => b.key));
    for (const [row, cells] of Object.entries(factor.cells)) {
      if (!rows.includes(row)) problems.push(`cells has a row "${row}" that no row band leads to`);
      for (const col of Object.keys(cells)) {
        if (!cols.includes(col)) problems.push(`cells has a column "${col}" that no column band leads to`);
      }
    }
  }
  return problems;
}

/** Checks that need more than one part of the pack. The schemas have passed by now. */
function linkProblems({ route, grids, country, shared, dir }, at) {
  const problems = [];
  const report = (file, text) => problems.push(`${file}: ${text}`);

  const folder = `${basename(dirname(dir))}/${basename(dir)}`;
  if (route.id !== folder) report(at.route, `id ${route.id} does not match its folder ${folder}`);
  if (route.country !== country.code) report(at.route, `country ${route.country} does not match ${country.code} in country.yml`);

  const sources = route.sources.map((s) => s.id);
  const lists = ['sources', 'requirements', 'not_checked', 'levers', 'documents', 'fees', 'timeline'];
  for (const list of lists) {
    const ids = (route[list] ?? []).map((item) => item.id);
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) report(at.route, `${list}: ${id} is there twice`);
    if (list === 'sources' || list === 'levers') continue;
    for (const { id, source } of route[list] ?? []) {
      if (!sources.includes(source)) report(at.route, `${list}/${id}: no source called "${source}"`);
    }
  }

  const known = Object.keys(grids);
  const listed = route.points ?? [];
  for (const id of listed.filter((x) => !known.includes(x))) report(at.route, `points: no grid called "${id}" in points.yml`);
  for (const id of known.filter((x) => !listed.includes(x))) report(at.route, `points: does not list "${id}" from points.yml`);
  for (const { id, rule } of route.requirements) {
    for (const grid of gridsInRule(rule)) {
      if (!known.includes(grid)) report(at.route, `requirements/${id}: no grid called "${grid}" in points.yml`);
    }
  }
  if (route.competitiveness) {
    const { grid, draws } = route.competitiveness;
    if (!known.includes(grid)) report(at.route, `competitiveness: no grid called "${grid}" in points.yml`);
    if (!shared[draws]) report(at.route, `competitiveness: no file _shared/${draws}.yml`);
    else {
      const file = `${basename(dirname(dir))}/_shared/${draws}.yml`;
      const malformed = schemaErrors('draws', shared[draws], file);
      problems.push(...malformed);
      if (malformed.length === 0) {
        const { categories, draws: rounds } = shared[draws];
        for (const { number, category } of rounds) {
          if (!categories[category]) report(file, `draw ${number}: no category called "${category}"`);
        }
        if (!Object.values(categories).some((c) => c.open_to.includes(route.competitiveness.program))) {
          report(at.route, `competitiveness: no category is open to "${route.competitiveness.program}"`);
        }
      }
    }
  }

  for (const [gridId, grid] of Object.entries(grids)) {
    for (const factor of flatten(grid.factors)) {
      const where = `${gridId}/${factor.id}`;
      if (!sources.includes(factor.source)) report(at.points, `${where}: no source called "${factor.source}" in route.yml`);
      for (const problem of factorProblems(factor)) report(at.points, `${where}: ${problem}`);
    }
  }
  return problems;
}

/**
 * @param {{ country: object, shared: Record<string, object> }} loaded
 * @param {string} folder the country's folder name, such as `zz`
 * @returns {string[]} one line per problem. Empty when valid.
 */
export function validateCountry({ country, shared }, folder) {
  const errors = schemaErrors('country', country, `${folder}/country.yml`);
  if (errors.length === 0 && country.code.toLowerCase() !== folder) {
    errors.push(`${folder}/country.yml: code ${country.code} does not match its folder ${folder}`);
  }
  for (const [name, data] of Object.entries(shared)) {
    errors.push(...schemaErrors('shared', data, `${folder}/_shared/${name}.yml`));
  }
  return errors;
}

/**
 * @param {Pack} pack
 * @returns {string[]} one line per problem, each naming the file and field. Empty when valid.
 */
export function validatePack(pack) {
  const country = basename(dirname(pack.dir));
  const folder = `${country}/${basename(pack.dir)}`;
  const at = { route: `${folder}/route.yml`, points: `${folder}/points.yml` };
  const errors = [
    ...schemaErrors('country', pack.country, `${country}/country.yml`),
    ...schemaErrors('route', pack.route, at.route),
    ...schemaErrors('points', { grids: pack.grids }, at.points),
  ];
  // With a field missing or of the wrong type, the checks between files would only add noise.
  if (errors.length === 0) errors.push(...linkProblems(pack, at));
  for (const [name, fixture] of Object.entries(pack.fixtures)) {
    errors.push(...schemaErrors('fixture', fixture, `${folder}/fixtures/${name}`));
  }
  return errors;
}
