/**
 * Writes a report on one route for one profile. Every table and number comes from the engine.
 * Only the section "In short" is left for the person's AI assistant, or the person, to write.
 *
 *   node scripts/report.mjs --route ca/express-entry-fsw
 *
 * Takes the options of assess.mjs, and --out <file>. Without it the report goes to reports/ with
 * the next free number. Prints the path of the file.
 */

import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assessFrom, OPTIONS, runCommand } from './assess.mjs';
import { labelOf } from './labels.mjs';
import { REASONS } from './reasons.mjs';

export const TO_WRITE = '_To be written. See modes/route.md._';

export const number = (n) => n.toLocaleString('en-CA');
const signed = (n) => (n > 0 ? `+${number(n)}` : n < 0 ? `-${number(-n)}` : '0');
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
export const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((row) => `| ${row.map(cell).join(' | ')} |`).join('\n');
/** Cents only when there are any. */
export const money = ({ amount, currency }) =>
  `${amount.toLocaleString('en-CA', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })} ${currency}`;
export const duration = (d) => (d ? `${d.min === undefined ? '' : `${d.min} to `}${d.max} ${d.unit}` : '');

const STATUS = { met: 'Yes', not_met: 'No', unknown: 'Unknown' };
export const status = ({ status: s, assumed }) => (assumed && s !== 'unknown' ? `${STATUS[s]}, on assumptions` : STATUS[s]);
/** Facts by name, each name once. One without a name is shown by the end of its path. */
export const named = (paths, { fact_labels: labels }) => [...new Set(paths.map((path) =>
  labelOf(path, labels) ?? path.split('.').slice(-2).join(' ').replace(/_/g, ' ')))];
const firstFew = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}`;

export const outOfDate = (updates) => (updates.behind
  ? [`**This copy is out of date.** You have ${updates.current} and ${updates.latest} is out. Rules may have changed. Run \`git pull\` and make this report again.`] : []);

function warnings({ result, updates, route }) {
  const lines = outOfDate(updates);
  if (result.pack.overdue) lines.push(`**These rules are overdue for a check.** They were due for review by ${result.pack.review_by}. Compare them with the official pages at the end before relying on them.`);
  const { status: open, in_effect: inEffect } = result.availability;
  if (open === 'closed' || open === 'paused') lines.push(`**${route.name} is ${open}.** This shows what the rules would give if it were open.`);
  if (open === 'pilot') lines.push(`**${route.name} is a pilot.** Pilots have an end date or a limit on places.`);
  if (!inEffect) lines.push('**The route is not in effect on this date.**');
  return lines.map((line) => `> ${line}`).join('\n>\n');
}

function eligibilitySection({ result, route }) {
  const { eligibility } = result;
  const rows = eligibility.requirements.map((r) => [r.label, status(r), named(r.missing, route).join(', ')]);
  const amounts = eligibility.requirements.flatMap((r) => r.amounts ?? []).filter((amount) => amount.value !== null);
  return [
    '## Do you qualify?',
    `**${status(eligibility)}** for the requirements this tool can check, on ${result.as_of}.`,
    table(['Requirement', 'Met', 'What is missing'], rows),
    ...amounts.map(({ label, value, currency, home }) =>
      `**${label}:** at least ${money({ amount: value, currency })}${home ? `, about ${money(home)} at the exchange rate in your profile` : ''}.`),
    ...(eligibility.not_checked.length ? ['The tool cannot check these. You also need all of them:',
      eligibility.not_checked.map(({ label }) => `- ${label}`).join('\n')] : []),
  ];
}

function pointRows(lines, depth = 0) {
  return lines.flatMap((line) => {
    // Lines that gave nothing and could give nothing more only add noise below the first level.
    if (depth > 0 && line.points === 0 && line.missing.length === 0) return [];
    const note = [line.assumed && 'on assumptions', line.missing.length && 'could be higher'].filter(Boolean).join(', ');
    return [[`${'&nbsp;&nbsp;'.repeat(depth)}${line.label}`, number(line.points), number(line.max), note, line.source], ...pointRows(line.children ?? [], depth + 1)];
  });
}

function pointsSections({ result }, labels) {
  return Object.values(result.points).flatMap((grid) => [
    `## Points: ${labels[grid.id] ?? grid.id}`,
    `**${number(grid.total)}**${grid.lines.some((l) => l.missing.length) ? ' so far' : ''}${grid.max ? ` out of ${number(grid.max)}` : ''}${grid.assumed ? ', partly on assumptions' : ''}.`,
    table(['Factor', 'Points', 'Most', 'Note', 'Source'], pointRows(grid.lines)),
  ]);
}

function drawsSection({ result, route }) {
  const compared = result.competitiveness;
  if (!compared) return [];
  // A missing detail can only add points, so a gap can still close and a lead can still grow.
  const open = compared.missing.length > 0;
  const margin = (m) => {
    if (m === 0) return open ? 'the same or above' : 'the same';
    if (m > 0) return `${number(m)}${open ? ' or more' : ''} above`;
    return `${open ? 'up to ' : ''}${number(-m)} below`;
  };
  const rows = compared.draws.map((d) => [
    `${d.date}${d.older_scoring ? ' *' : ''}`, d.category, d.condition ?? 'None', number(d.cutoff), margin(d.margin)]);
  return [
    '## How your score compares',
    `Your score ${open ? 'so far ' : ''}is **${number(compared.score)}**. These are the latest rounds this route could enter.`,
    ...(open ? [`**The score is not complete, so do not read the last column as your real gap yet.** Still missing: ${named(compared.missing, route).join(', ')}.`] : []),
    '**Look at the condition first.** A score above the cut-off means nothing if you did not meet the condition of that round.',
    table(['Date', 'Round', 'Condition', 'Lowest score invited', 'You are'], rows),
    ...(compared.draws.some((d) => d.older_scoring) ? ['\\* The way scores are worked out changed after this round, so the comparison is rough.'] : []),
  ];
}

const total = (points) => Object.values(points).reduce((sum, { delta }) => sum + delta, 0);
const changes = (points, labels) => Object.entries(points).map(([id, { delta }]) => `${labels[id] ?? id} ${signed(delta)}`).join(', ');
/** Conditions a change meets that were not met before, less the ones it loses. */
const gained = ({ requirements }) => requirements.reduce((n, { before, after }) => n + (after === 'met') - (before === 'met'), 0);
export function becomes(lever) {
  const { eligibility: { before, after } } = lever;
  if (before !== after) return `${STATUS[before]} to ${STATUS[after]}`;
  const n = gained(lever);
  if (n === 0) return 'No change';
  return `${before === 'met' ? '' : `Still ${STATUS[before].toLowerCase()}, `}${Math.abs(n)} ${n > 0 ? 'more' : 'fewer'} condition${Math.abs(n) === 1 ? '' : 's'} met`;
}
export const byEffect = (a, b) => (b.eligibility.before !== b.eligibility.after) - (a.eligibility.before !== a.eligibility.after)
  || gained(b) - gained(a) || total(b.points) - total(a.points);

/** A route without points gets no column for them. */
const effects = (head, rows, labels) => (Object.keys(labels).length ? table([...head, 'Points'], rows) : table(head, rows.map((row) => row.slice(0, -1))));

function assumptionsSection({ notes, levers, route }, labels) {
  const without = levers.filter((l) => l.id.startsWith('without:'));
  if (!notes.length && !without.length) return ['## What this rests on', 'Everything used here is marked as verified in your profile.'];
  return [
    '## What this rests on',
    ...(notes.length ? [notes.map(({ reason, facts }) => `- ${REASONS[reason] ?? reason} (${firstFew(named(facts, route))})`).join('\n')] : []),
    ...(without.length ? ['If something you only assume or plan does not happen:',
      effects(['Without', 'Qualifying'], without.map((l) => [l.label.replace('Without this ', '').replace(' entry: ', ': '), becomes(l), changes(l.points, labels)]), labels)] : []),
  ];
}

function leversSection({ levers }, labels) {
  const own = levers.filter((l) => !l.id.startsWith('without:')).sort(byEffect);
  if (!own.length) return [];
  return ['## What would change it', 'Each line is one change on its own. Gains do not simply add up, because some factors have a limit.',
    effects(['Change', 'Qualifying'], own.map((l) => [l.label, becomes(l), changes(l.points, labels)]), labels)];
}

/** The answer from that day on. When it stays the same, the conditions that changed are counted. */
function standing(clock, before) {
  const n = clock.eligibility === before ? gained(clock) : 0;
  return `${STATUS[clock.eligibility]}${n ? `, ${Math.abs(n)} ${n > 0 ? 'more' : 'fewer'} condition${Math.abs(n) === 1 ? '' : 's'} met` : ''}`;
}

const WHY = { birthday: 'Your birthday', 'rule-date': 'A rule starts or ends', profile: 'Something in your profile' };
function clocksSection({ clocks, route, result }, labels) {
  if (!clocks.length) return ['## What time will do', 'Your answer does not change in the next two years if your profile stays as it is. The official rules and amounts still can.'];
  const what = ({ reason, facts, notes }) => {
    if (reason !== 'profile') return WHY[reason];
    return notes.length ? notes.map((n) => REASONS[n] ?? n).join(' ') : `${WHY.profile}: ${firstFew(named(facts, route))}`;
  };
  return ['## What time will do', 'If nothing else changes. Each line is compared with the one before it.',
    effects(['Date', 'Why', 'Qualifying'], clocks.map((c, i) => [c.as_of, what(c), standing(c, (clocks[i - 1] ?? { eligibility: result.eligibility.status }).eligibility), changes(c.points, labels)]), labels)];
}

const PER = { applicant: 'You', partner: 'Partner', child: 'Each child', person: 'Each person', family: 'Whole family' };
function practicalSections({ route, costs }) {
  const home = costs.find((c) => c.home)?.home.currency;
  return [
    ...(route.documents.length ? ['## Documents', table(['Document', 'From', 'Usually takes', 'Valid for'],
      route.documents.map((d) => [d.label, d.issued_by, duration(d.lead_time), duration(d.valid_for)]))] : []),
    ...(costs.length ? ['## Official fees', table(['Fee', 'For', 'Amount', ...(home ? [`About, in ${home}`] : [])],
      costs.map((c) => [c.label, PER[c.per], money(c), ...(home ? [c.home ? money(c.home) : ''] : [])])),
    `Tests, assessments, translations and medical exams cost extra.${home ? ' The converted amounts use the exchange rate in your profile.' : ''}`] : []),
    ...(route.next.length ? ['## What it can lead to', table(['What', 'Not before'], route.next.map((n) => [n.label, n.after ? duration(n.after) : '']))] : []),
    ...(route.timeline.length ? ['## Time limits', table(['What', 'How long'], route.timeline.map((t) => [t.label, duration(t.duration)]))] : []),
  ];
}

/**
 * @param {object} output from assess.mjs
 * @param {string} [summary] the text for "In short"
 * @returns {string} Markdown
 */
export function renderReport(output, summary = TO_WRITE) {
  const { route, result, disclaimer } = output;
  const labels = route.grids;
  const warned = warnings(output);
  return `${[
    `# ${route.country}: ${route.name}`,
    `Worked out for ${result.as_of}, with rules checked on ${result.pack.verified}. This is information, not advice.`,
    ...(warned ? [warned] : []),
    '## In short',
    summary.trim(),
    ...eligibilitySection(output),
    ...pointsSections(output, labels),
    ...drawsSection(output),
    ...assumptionsSection(output, labels),
    ...leversSection(output, labels),
    ...clocksSection(output, labels),
    ...practicalSections(output),
    '## Official sources',
    table(['Name', 'Page', 'Checked'], route.sources.map((s) => [s.id, `[${s.title}](${s.url})`, s.checked])),
    '## Before you act',
    disclaimer,
    `To check someone who offers paid advice: [${route.adviser_register.name}](${route.adviser_register.url}).`,
  ].join('\n\n')}\n`;
}

/** reports/007-ca-express-entry-fsw-2026-12-25.md, one after the highest number there. */
async function nextReport(slug, asOf) {
  const dir = fileURLToPath(new URL('../reports', import.meta.url));
  const names = await readdir(dir).catch(() => []);
  const highest = Math.max(0, ...names.map((name) => Number(/^(\d{3,})-/.exec(name)?.[1] ?? 0)));
  return join(dir, `${String(highest + 1).padStart(3, '0')}-${slug}-${asOf}.md`);
}

/** A report holds the same details as the profile, so only its owner can read it. */
export async function saveReport(text, { out, slug, asOf }) {
  const file = out ?? await nextReport(slug, asOf);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, text, { mode: 0o600 });
  console.log(relative(process.cwd(), file));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runCommand(async () => {
    const { values } = parseArgs({ options: { ...OPTIONS, out: { type: 'string' } } });
    const output = await assessFrom(values);
    await saveReport(renderReport(output), { out: values.out, slug: output.route.id.replace('/', '-'), asOf: output.result.as_of });
  });
}
