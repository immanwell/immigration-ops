/**
 * Works out one route for one profile and prints everything as JSON:
 *
 *   node scripts/assess.mjs --route ca/express-entry-fsw
 *
 *   --profile <file>      config/profile.yml unless given
 *   --as-of <YYYY-MM-DD>  the date to work it out for, today unless given
 *   --routes-root <dir>   routes/ unless given
 *   --offline             do not ask the git remote whether there is a newer release
 *
 * Exits 2, with the reason on stderr, when the profile or the route cannot be used.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { runClocks } from '../engine/clocks.mjs';
import { evaluateRoute, resolveFacts } from '../engine/evaluate.mjs';
import { parseDate } from '../engine/facts.mjs';
import { runLevers } from '../engine/levers.mjs';
import { listRoutes, loadPack } from '../engine/pack.mjs';
import { convert, prepareProfile, validateProfile } from '../engine/profile.mjs';
import { FACT_LABELS, factsRead } from './labels.mjs';
import { checkUpdates } from './updates.mjs';

const DISCLAIMER = 'This is general information worked out from published official rules. It can be out of date '
  + 'or wrong, and it is not legal or immigration advice. Check the official source before you act, and use a '
  + 'licensed adviser when you need one.';

/** Something the person can fix. Shown without a stack trace. */
export class UsageError extends Error {}

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));

/** Today where the person is, not in UTC. */
function localToday() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

async function readProfile(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new UsageError(`There is no profile at ${file}. Start from the template:\n  mkdir -p config && cp templates/profile.example.yml config/profile.yml`);
  }
  let profile;
  try {
    profile = parse(text);
  } catch (error) {
    throw new UsageError(`${file} is not valid YAML: ${error.message}`);
  }
  const problems = validateProfile(profile);
  if (problems.length) throw new UsageError(problems.join('\n'));
  return prepareProfile(profile);
}

/**
 * What the facts say about themselves, gathered by reason. A country works out facts for all its
 * routes, so only those this route reads are kept, and any that a person should always hear about.
 */
function notesFrom(facts, { route, grids }) {
  const read = new Set(factsRead([route.requirements, grids]));
  const groups = new Map();
  for (const [fact, { state, reason, at_least: atLeast = false, always_note: always }] of facts) {
    if (!reason || !(always || read.has(fact))) continue;
    const key = `${reason} ${state} ${atLeast}`;
    if (!groups.has(key)) groups.set(key, { reason, state, at_least: atLeast, facts: [] });
    groups.get(key).facts.push(fact);
  }
  return [...groups.values()];
}

/** All sources behind a result, each page once. */
function sourcesOf({ route, shared }) {
  const all = [route, ...Object.values(shared)].flatMap((file) => file.sources ?? []);
  return all.filter(({ url }, i) => all.findIndex((s) => s.url === url) === i)
    .map(({ id, title, url, checked }) => ({ id, title: title ?? id, url, checked }));
}

/** The fees one person pays in any case, added up by currency. */
function totals(fees) {
  const sums = new Map();
  for (const { per, amount, currency, optional } of fees) {
    if (optional || !['applicant', 'person'].includes(per)) continue;
    sums.set(currency, (sums.get(currency) ?? 0) + amount);
  }
  return [...sums].map(([currency, amount]) => ({ amount, currency }));
}

/**
 * @param {import('../engine/pack.mjs').Pack} pack
 * @param {object} profile a valid profile, from `prepareProfile`
 * @param {{ asOf: string, today: string }} dates
 */
export function assess(pack, profile, dates) {
  const { route, country } = pack;
  const home = profile.preferences?.home_currency;
  const atHome = (amount, currency) => {
    const converted = home && home !== currency && amount !== null ? convert(amount, currency, home, profile.preferences) : null;
    return converted === null ? null : { amount: converted, currency: home };
  };
  const result = evaluateRoute(pack, profile, dates);
  for (const amount of result.eligibility.requirements.flatMap((r) => r.amounts ?? [])) {
    amount.home = atHome(amount.value, amount.currency);
  }
  return {
    route: {
      id: route.id,
      name: route.name,
      country: country.name,
      authority: route.authority,
      leads_to: route.leads_to,
      grids: Object.fromEntries(Object.entries(pack.grids).map(([id, grid]) => [id, grid.label ?? id])),
      documents: route.documents ?? [],
      timeline: route.timeline ?? [],
      next: route.next ?? [],
      sources: sourcesOf(pack),
      adviser_register: country.adviser_register,
      fact_labels: { ...FACT_LABELS, ...country.fact_labels },
    },
    result,
    levers: runLevers(pack, profile, dates),
    clocks: runClocks(pack, profile, dates),
    costs: (route.fees ?? []).map(({ id, label, per, amount, currency, optional, source }) =>
      ({ id, label, per, amount, currency, home: atHome(amount, currency), ...(optional && { optional }), source })),
    // What every applicant pays, before a family or anything only some people need.
    costs_alone: totals(route.fees ?? []).map((sum) => ({ ...sum, home: atHome(sum.amount, sum.currency) })),
    notes: notesFrom(resolveFacts(pack, profile, dates.asOf), pack),
    disclaimer: DISCLAIMER,
  };
}

/** The options every command that works out a route shares. */
export const OPTIONS = {
  route: { type: 'string' },
  profile: { type: 'string', default: here('../config/profile.yml') },
  'as-of': { type: 'string' },
  'routes-root': { type: 'string', default: here('../routes') },
  offline: { type: 'boolean', default: false },
};

/** Reads the dates, the routes there are and the profile that the options name. */
async function prepare(values) {
  const root = values['routes-root'];
  const today = localToday();
  const asOf = values['as-of'] ?? today;
  try {
    parseDate(asOf, '--as-of');
  } catch (error) {
    throw new UsageError(error.message);
  }
  return { root, routes: await listRoutes(root), dates: { asOf, today } };
}

/** Works out one route, and names the field when the engine cannot use a value in the profile. */
async function workOut(root, id, profile, dates) {
  const pack = await loadPack(root, id);
  try {
    return assess(pack, profile, dates);
  } catch (error) {
    // The engine throws a plain Error for a value it cannot use. Anything else is our own bug.
    if (error.constructor !== Error) throw error;
    throw new UsageError(`profile: ${error.message}`);
  }
}

const updatesFor = ({ offline }) => checkUpdates({ cwd: here('..'), ...(offline && { listRemoteTags: () => [] }) });

/**
 * Reads the files the options name and works the route out.
 * @param {Record<string, any>} values parsed from OPTIONS
 */
export async function assessFrom(values) {
  const { root, routes, dates } = await prepare(values);
  if (!routes.includes(values.route)) {
    const what = values.route ? `There is no route called ${values.route}.` : 'Say which route with --route.';
    throw new UsageError(`${what} The routes are:\n  ${routes.join('\n  ')}`);
  }
  const profile = await readProfile(values.profile);
  return { ...await workOut(root, values.route, profile, dates), updates: updatesFor(values) };
}

/**
 * Works out every route in the countries the person chose, or in all of them.
 * @param {Record<string, any>} values parsed from OPTIONS, and `all`
 * @returns {Promise<{ as_of: string, results: object[], failed: Array<{ id: string, reason: string }>,
 *   left_out: string[], updates: object, disclaimer: string }>} `left_out` are routes in other countries
 */
export async function assessAll(values) {
  const { root, routes, dates } = await prepare(values);
  const profile = await readProfile(values.profile);
  const chosen = values.all ? [] : (profile.preferences?.countries ?? []).map((code) => code.toLowerCase());
  const wanted = (id) => chosen.length === 0 || chosen.includes(id.split('/')[0]);
  const results = [];
  const failed = [];
  for (const id of routes.filter(wanted)) {
    // One route that cannot be read must not hide the others.
    try {
      results.push(await workOut(root, id, profile, dates));
    } catch (error) {
      failed.push({ id, reason: error.message });
    }
  }
  if (!results.length && failed.length) throw new UsageError(failed.map(({ id, reason }) => `${id}: ${reason}`).join('\n'));
  if (!results.length) {
    throw new UsageError(`There is no route yet for ${chosen.join(', ').toUpperCase()}. Use --all to see every route there is:\n  ${routes.join('\n  ')}`);
  }
  return { as_of: dates.asOf, results, failed, left_out: routes.filter((id) => !wanted(id)), updates: updatesFor(values), disclaimer: DISCLAIMER };
}

/** Runs a command, and shows a mistake the person can fix without a stack trace. */
export async function runCommand(command) {
  try {
    await command();
  } catch (error) {
    const known = error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS');
    console.error(known ? error.message : error);
    process.exitCode = known ? 2 : 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runCommand(async () => {
    const { values } = parseArgs({ options: OPTIONS });
    console.log(JSON.stringify(await assessFrom(values), null, 2));
  });
}
