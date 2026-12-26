import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { loadPack } from '../engine/pack.mjs';
import { prepareProfile } from '../engine/profile.mjs';
import { assess, assessFrom } from '../scripts/assess.mjs';
import { REASONS } from '../scripts/reasons.mjs';
import { renderReport, TO_WRITE } from '../scripts/report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const modes = readdirSync(join(root, 'modes')).filter((name) => !name.startsWith('_')).map((name) => name.replace('.md', ''));

test('every mode is listed for every AI tool, and every listed mode exists', () => {
  const linked = (text) => [...text.matchAll(/\| `(\w[\w-]*)` \| `modes\/([\w-]+)\.md` \|/g)].map(([, name, file]) => {
    assert.equal(name, file);
    return name;
  }).sort();
  assert.deepEqual(modes.sort(), ['assess', 'onboard', 'route']);
  assert.deepEqual(linked(read('AGENTS.md')), modes);
  assert.deepEqual(linked(read('.claude/skills/immigration-ops/SKILL.md')), modes);
});

test('every mode sends the reader to the shared rules', () => {
  for (const mode of modes) assert.match(read(`modes/${mode}.md`), /Read \[`_shared\.md`\]\(_shared\.md\) first/, mode);
});

test('the shared rules name fields that the output really has', async () => {
  const output = await example();
  const has = (path) => path.split('.').reduce((node, key) => node?.[key], output) !== undefined;
  for (const path of ['updates.behind', 'result.pack.overdue', 'result.eligibility.not_checked', 'route.adviser_register.url']) {
    assert.ok(has(path), path);
  }
  const shared = read('modes/_shared.md');
  for (const name of ['updates.behind', 'result.pack.overdue', 'eligibility.not_checked', 'older_scoring', 'at_least']) {
    assert.ok(shared.includes(`\`${name}\``), name);
  }
});

test('every reason the code can give is explained in plain words', () => {
  const files = ['engine', 'routes'].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true }).map((n) => join(dir, n)))
    .filter((n) => n.endsWith('.mjs') && !n.includes('.test.') && !n.includes('testdata'));
  // A reason is written as words joined by underscores. "expired" is the only single word.
  const used = new Set(files.flatMap((file) =>
    [...read(file).matchAll(/(?:missing\(|doubt\(|return |reason: |problem: |= |\?\? |\? |: )'(expired|[a-z]+(?:_[a-z]+)+)'/g)]
      .map(([, reason]) => reason)));
  for (const status of ['not_met']) used.delete(status);
  assert.ok(used.size > 25, `found only ${used.size}`);
  assert.deepEqual([...used].filter((reason) => !REASONS[reason]), []);
  assert.deepEqual(Object.keys(REASONS).filter((reason) => !used.has(reason)), []);
});

// ---- The worked example ---------------------------------------------------------------------

const REPORT = 'examples/amara/report-ca-express-entry-fsw.md';
const example = () => assessFrom({ route: 'ca/express-entry-fsw', profile: join(root, 'examples/amara/profile.yml'),
  'as-of': '2026-12-25', 'routes-root': join(root, 'routes'), offline: true });
/** The text between "In short" and the next heading. */
const summaryOf = (report) => /## In short\n\n([\s\S]*?)\n\n## /.exec(report)[1];
let output;
/** Amara before any language test. */
let untested;
before(async () => {
  output = await example();
  const profile = parse(read('examples/amara/profile.yml'));
  const pack = await loadPack(join(root, 'routes'), 'ca/express-entry-fsw');
  const dates = { asOf: '2026-12-25', today: '2026-12-25' };
  untested = { ...assess(pack, prepareProfile({ ...profile, languages: [] }), dates), updates: output.updates };
  // The example shows the day it was made, so it does not turn overdue as time passes.
  output.result.pack.overdue = false;
});

test('the example report is exactly what the tool produces, apart from its summary', () => {
  const report = read(REPORT);
  // To refresh it: npm run report -- --route ca/express-entry-fsw --profile examples/amara/profile.yml
  //   --as-of 2026-12-25 --offline --out examples/amara/report-ca-express-entry-fsw.md
  assert.equal(report, renderReport(output, summaryOf(report)));
});

test('the summary of the example uses only numbers that are in the report', () => {
  const report = read(REPORT);
  const summary = summaryOf(report);
  assert.notEqual(summary, TO_WRITE);
  const tables = report.replace(summary, '');
  for (const [figure] of summary.matchAll(/\d[\d,.-]*\d/g)) assert.ok(tables.includes(figure), `${figure} is not in the report`);
  // No promise, and no order.
  assert.doesNotMatch(summary, /guarantee|will be invited|will be accepted|you should/i);
});

test('a report opens with a warning when the copy or the rules are old', () => {
  const old = structuredClone(output);
  old.updates = { current: '0.1.0', latest: 'v0.2.0', behind: true };
  old.result.pack.overdue = true;
  old.result.availability = { status: 'paused', in_effect: false };
  const [top] = renderReport(old).split('## In short');
  for (const expected of [/git pull/, /overdue/, /is paused/, /not in effect/]) assert.match(top, expected);
  assert.doesNotMatch(renderReport(output).split('## In short')[0], /git pull|overdue|paused/);
});

test('with no language score the report says what a test would give and does not call the gap real', () => {
  const report = renderReport(untested);
  assert.match(report, /\| English at CLB 7 in every ability.*\| Unknown to /);
  assert.match(report, /\| English at CLB 9 in every ability/);
  assert.match(report, /The score is not complete.*your test scores in your first official language/);
  assert.match(report, /\*\*\d+\*\* so far out of 100/);
  assert.match(report, /\| up to \d+ below \|/);
  assert.doesNotMatch(report, /\| \d+ below \|/);
  assert.doesNotMatch(renderReport(output), /not complete|so far|up to \d+ below/);
});

test('what is missing is named in plain words, once each', () => {
  const [, section] = renderReport(untested).split('## Do you qualify?');
  const rows = section.split('\n## ')[0].split('\n').filter((line) => /\| Unknown \|/.test(line));
  assert.equal(rows.length, 2);
  for (const row of rows) assert.equal(row.match(/your test scores in your first official language/g).length, 1, row);
  assert.doesNotMatch(renderReport(untested), /clb|_years|\bca\./);
});

test('the money to show is in the report, in both currencies', () => {
  assert.match(renderReport(output), /Money to show.*at least 15,263 CAD, about 152,630 GHS/);
});

test('a new report can be read only by its owner', { skip: process.platform === 'win32' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'report-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'new/report.md');
  execFileSync(process.execPath, [join(root, 'scripts/report.mjs'), '--route', 'ca/express-entry-fsw', '--offline',
    '--profile', join(root, 'examples/amara/profile.yml'), '--out', file], { stdio: 'pipe' });
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('every round in the report comes with its condition', () => {
  const report = renderReport(output);
  for (const { date, condition } of output.result.competitiveness.draws) {
    const row = report.split('\n').find((line) => line.startsWith(`| ${date}`) && line.includes(condition ?? 'None'));
    assert.ok(row, date);
  }
});
