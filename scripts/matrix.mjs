/**
 * Compares every route for one profile in one table. Every number comes from the engine.
 *
 *   node scripts/matrix.mjs
 *
 * Takes the options of assess.mjs except --route, and:
 *   --all          every route there is, and not only the countries in the profile
 *   --json         print the results as JSON and write no file
 *   --out <file>   without it the table goes to reports/ with the next free number
 */

import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assessAll, OPTIONS, runCommand } from './assess.mjs';
import { becomes, byEffect, duration, money, named, number, outOfDate, saveReport, status, table } from './report.mjs';

export const TO_WRITE = '_To be written. See modes/assess.md._';

/** Closest to a yes first. There is no score across routes: they measure different things. */
const RANK = { met: 0, unknown: 2, not_met: 3 };
const rank = ({ result: { eligibility: e } }) => (e.status === 'met' && e.assumed ? 1 : RANK[e.status]);
const byStanding = (a, b) => rank(a) - rank(b)
  || a.route.country.localeCompare(b.route.country) || a.route.name.localeCompare(b.route.name);

const open = (output, wanted) => output.result.eligibility.requirements.filter((r) => r.status === wanted);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function standsInTheWay(output) {
  const [no, unknown] = [open(output, 'not_met').length, open(output, 'unknown').length];
  return [no && count(no, 'condition not met', 'conditions not met'), unknown && count(unknown, 'open question', 'open questions')]
    .filter(Boolean).join(', ') || 'Nothing the tool can check';
}

const scores = ({ route, result }) => Object.values(result.points).map((grid) =>
  `${route.grids[grid.id]}: ${number(grid.total)}${grid.lines.some((l) => l.missing.length) ? ' so far' : ''}`).join('. ') || 'No points';

const STATUSES = { 'permanent-residence': 'Permanent residence', 'temporary-residence': 'Temporary residence' };
function leadsTo({ route }) {
  const { status: now } = route.leads_to;
  const [soonest] = route.next.filter((n) => n.after).sort((a, b) => a.after.max - b.after.max);
  return `${STATUSES[now] ?? now}${soonest ? `. ${soonest.label.split(',')[0]} after ${duration(soonest.after)} at the earliest` : ''}`;
}

const fees = ({ costs_alone: sums }) => sums.map((sum) => `${money(sum)}${sum.home ? ` (about ${money(sum.home)})` : ''}`).join(', ');

const link = ({ route }) => `${route.country}: ${route.name}`;

/**
 * The three changes that help most. Someone who qualifies gains only from a better score, and only
 * where people are ranked. Before that, a change that meets no condition is not worth a line.
 */
function helps({ route, result, levers }) {
  const ranked = result.eligibility.status === 'met' && result.competitiveness?.grid;
  const own = levers.filter((l) => !l.id.startsWith('without:')).sort(byEffect);
  if (ranked) {
    return own.filter((l) => l.points[ranked].delta > 0)
      .sort((a, b) => b.points[ranked].delta - a.points[ranked].delta).slice(0, 3)
      .map((l) => `${l.label}. ${route.grids[ranked]} +${number(l.points[ranked].delta)}`);
  }
  return own.filter((l) => becomes(l) !== 'No change').slice(0, 3).map((l) => `${l.label}. ${becomes(l)}`);
}

/** The sums behind the conditions that are not met yet. */
const sums = ({ result }) => result.eligibility.requirements.filter((r) => r.status !== 'met')
  .flatMap((r) => r.amounts ?? []).filter(({ value }) => value !== null)
  .map(({ label, value, currency, home }) => `${label}: ${money({ amount: value, currency })}${home ? ` (about ${money(home)})` : ''}`);

/** One route in a few lines: what is in the way, what helps most, and the next date. */
function detail(output) {
  const { route, result, clocks } = output;
  const missing = named(result.eligibility.missing, route);
  const [clock] = clocks;
  return [
    `### ${link(output)}`,
    [
      `- **Qualify:** ${status(result.eligibility)}${result.eligibility.assumed ? '. See what it rests on in the full report' : ''}.`,
      ...open(output, 'not_met').map((r) => `- **Not met:** ${r.label}.`),
      ...open(output, 'unknown').map((r) => `- **Open:** ${r.label}.`),
      ...(missing.length ? [`- **Would settle it:** ${missing.join(', ')}.`] : []),
      ...sums(output).map((sum) => `- **Amount:** ${sum}.`),
      ...helps(output).map((line) => `- **Would help:** ${line}.`),
      ...(clock ? [`- **Next change if you do nothing:** ${clock.as_of}.`] : []),
      `- **Also needed:** ${count(result.eligibility.not_checked.length, 'condition', 'conditions')} the tool cannot check.`,
      `- **Full report:** \`/immigration-ops route ${route.id}\``,
    ].join('\n'),
  ];
}

/**
 * @param {Awaited<ReturnType<typeof assessAll>>} all
 * @param {string} [summary] the text for "In short"
 * @returns {string} Markdown
 */
export function renderMatrix({ as_of: asOf, results, failed, left_out: leftOut, updates, disclaimer }, summary = TO_WRITE) {
  const sorted = [...results].sort(byStanding);
  const overdue = sorted.filter(({ result }) => result.pack.overdue).map(link);
  const closed = sorted.filter(({ result }) => ['closed', 'paused'].includes(result.availability.status) || !result.availability.in_effect).map(link);
  const warned = [
    ...outOfDate(updates),
    ...(overdue.length ? [`**Rules overdue for a check:** ${overdue.join(', ')}. Compare them with the official pages before relying on them.`] : []),
    ...(closed.length ? [`**Not open on this date:** ${closed.join(', ')}.`] : []),
  ];
  return `${[
    '# Your routes side by side',
    `Worked out for ${asOf}. This is information, not advice.`,
    ...(warned.length ? [warned.map((line) => `> ${line}`).join('\n>\n')] : []),
    '## In short',
    summary.trim(),
    '## The routes',
    table(['Route', 'Do you qualify?', 'In the way', 'Points', 'Official fees, you alone', 'Leads to', 'Rules checked'],
      sorted.map((o) => [link(o), status(o.result.eligibility), standsInTheWay(o), scores(o), fees(o), leadsTo(o), o.result.pack.verified])),
    'Routes closest to a yes come first. **There is no overall score**, because points on one route mean nothing on another. To qualify is not to be invited or accepted. The fees leave out family, tests, translations and anything only some people need.',
    ...(failed.length ? ['**Could not be worked out:**', failed.map(({ id, reason }) => `- ${id}: ${reason}`).join('\n')] : []),
    ...(leftOut.length ? [`Left out, because the countries are not on your list: ${leftOut.join(', ')}. Add \`--all\` to see them.`] : []),
    '## Route by route',
    ...sorted.flatMap(detail),
    '## Before you act',
    disclaimer,
  ].join('\n\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runCommand(async () => {
    const { route, ...shared } = OPTIONS;
    const { values } = parseArgs({ options: { ...shared, all: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, out: { type: 'string' } } });
    const all = await assessAll(values);
    if (values.json) console.log(JSON.stringify(all, null, 2));
    else await saveReport(renderMatrix(all), { out: values.out, slug: 'matrix', asOf: all.as_of });
  });
}
