import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { assessAll, assessFrom } from './assess.mjs';
import { renderMatrix } from './matrix.mjs';
import { renderReport } from './report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const amara = parse(readFileSync(join(root, 'examples/amara/profile.yml'), 'utf8'));
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'matrix-'));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}
function options(t, change = {}, more = {}) {
  const profile = join(temporary(t), 'profile.yml');
  writeFileSync(profile, stringify({ ...amara, ...change }));
  return { profile, 'as-of': '2026-12-26', 'routes-root': join(root, 'routes'), offline: true, ...more };
}
const both = { preferences: { ...amara.preferences, countries: ['CA', 'DE'], fx: { CAD: 10, EUR: 15 } } };
const rows = (text) => text.split('## The routes')[1].split('\n## ')[0].split('\n').filter((l) => /^\| (Canada|Germany)/.test(l));

test('every route in the chosen countries is there, and the others are named', async (t) => {
  const canada = await assessAll(options(t));
  assert.deepEqual(canada.results.map((r) => r.route.id), ['ca/express-entry-fsw']);
  assert.deepEqual(canada.left_out, ['de/eu-blue-card', 'de/opportunity-card']);
  assert.match(renderMatrix(canada), /Left out.*de\/eu-blue-card, de\/opportunity-card.*--all/);
  const all = await assessAll(options(t, {}, { all: true }));
  assert.equal(all.results.length, 3);
  assert.deepEqual(all.left_out, []);
  // No list of countries means no choice was made.
  assert.equal((await assessAll(options(t, { preferences: undefined }))).results.length, 3);
  assert.equal((await assessAll(options(t, both))).results.length, 3);
});

test('routes closest to a yes come first, and silence is unknown and never no', async (t) => {
  const { job_offers, ...silent } = { ...amara, ...both };
  const all = await assessAll({ ...options(t), profile: (() => {
    const file = join(temporary(t), 'p.yml');
    writeFileSync(file, stringify(silent));
    return file;
  })() });
  const answers = rows(renderMatrix(all)).map((row) => row.split(' | ').slice(0, 2).join(' | '));
  assert.match(answers[0], /Express Entry.*\| Yes, on assumptions/);
  assert.match(answers[1], /EU Blue Card.*\| Unknown/);
  assert.match(answers[2], /Opportunity Card.*\| Unknown/);
  const without = rows(renderMatrix(await assessAll(options(t, both))));
  assert.match(without.at(-1), /EU Blue Card.*\| No \|/);
});

test('every number is the one in the report on that route', async (t) => {
  const shared = options(t, both);
  const matrix = renderMatrix(await assessAll(shared));
  const reports = [];
  for (const route of ['ca/express-entry-fsw', 'de/eu-blue-card', 'de/opportunity-card']) reports.push(renderReport(await assessFrom({ ...shared, route })));
  const known = reports.join('\n');
  const body = matrix.split('## Route by route')[1];
  for (const [figure] of body.matchAll(/\d[\d,.]*\d/g)) assert.ok(known.includes(figure), `${figure} is in no report`);
});

test('the fees are what one person pays in any case', async (t) => {
  const { results } = await assessAll(options(t, both));
  const alone = Object.fromEntries(results.map((r) => [r.route.id, r.costs_alone]));
  // 990 + 600 + 85. Partner, child and family fees are left out.
  assert.deepEqual(alone['ca/express-entry-fsw'], [{ amount: 1675, currency: 'CAD', home: { amount: 16750, currency: 'GHS' } }]);
  // 75 + 100. The statement on a degree is optional.
  assert.deepEqual(alone['de/opportunity-card'], [{ amount: 175, currency: 'EUR', home: { amount: 2625, currency: 'GHS' } }]);
});

test('a change that changes nothing is not offered as help', async (t) => {
  const text = renderMatrix(await assessAll(options(t, both)));
  assert.doesNotMatch(text, /Would help:.*No change/);
  assert.match(text, /Would help:\*\* One level higher in every English ability.*Ranking score \(CRS\) \+51/);
  const gains = [...text.matchAll(/Would help:.*\(CRS\) \+(\d+)/g)].map(([, n]) => Number(n));
  assert.deepEqual(gains, [550, 51, 50]);
});

test('one route that cannot be read does not hide the others', async (t) => {
  const routes = join(temporary(t), 'routes');
  cpSync(join(root, 'routes'), routes, { recursive: true });
  cpSync(join(root, 'engine'), join(routes, '../engine'), { recursive: true });
  writeFileSync(join(routes, 'de/eu-blue-card/route.yml'), 'id: [broken');
  const all = await assessAll({ ...options(t, both), 'routes-root': routes });
  assert.deepEqual(all.failed.map((f) => f.id), ['de/eu-blue-card']);
  assert.equal(all.results.length, 2);
  assert.match(renderMatrix(all), /Could not be worked out:\*\*\n\n- de\/eu-blue-card: /);
  // The same for a value only one country can judge.
  const level = { languages: [{ ...amara.languages[0], level: 'C3' }] };
  const wrong = await assessAll(options(t, { ...both, ...level }));
  assert.deepEqual(wrong.results.map((r) => r.route.id), ['ca/express-entry-fsw']);
  assert.match(wrong.failed[0].reason, /languages\/0\/level.*C3/);
});

test('old rules, an old copy and closed routes are said at the top', async (t) => {
  const all = await assessAll(options(t, both));
  all.updates = { behind: true, current: '0.1.0', latest: 'v0.2.0' };
  all.results[0].result.pack.overdue = true;
  all.results[1].result.availability = { status: 'paused', in_effect: true };
  const [top] = renderMatrix(all).split('## In short');
  for (const said of [/git pull/, /overdue for a check:\*\* Canada/, /Not open on this date:\*\* Germany/]) assert.match(top, said);
});

test('the command writes a file only its owner can read, or JSON', { skip: process.platform === 'win32' }, (t) => {
  const out = join(temporary(t), 'new/matrix.md');
  const args = (more) => [join(root, 'scripts/matrix.mjs'), '--offline', '--all', '--profile', join(root, 'examples/amara/profile.yml'), ...more];
  execFileSync(process.execPath, args(['--out', out]), { stdio: 'pipe' });
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.equal(JSON.parse(execFileSync(process.execPath, args(['--json']), { encoding: 'utf8', maxBuffer: 1e8 })).results.length, 3);
  const none = spawnSync(process.execPath, [join(root, 'scripts/matrix.mjs'), '--offline', '--profile', '/nowhere.yml'], { encoding: 'utf8' });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /There is no profile/);
});

test('a country without routes is said in words', async (t) => {
  await assert.rejects(assessAll(options(t, { preferences: { countries: ['NZ'] } })), /no route yet for NZ.*--all/s);
});
