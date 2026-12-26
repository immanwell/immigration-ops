import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parse, stringify } from 'yaml';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const toyRoot = path('../engine/testdata/routes');
const template = path('../templates/profile.example.yml');
const run = promisify(execFile);
const assess = async (...args) => JSON.parse((await run(process.execPath, [path('./assess.mjs'), '--offline', ...args])).stdout);
const failure = async (...args) => {
  const error = await assess(...args).then(() => assert.fail('it should have failed'), (e) => e);
  assert.equal(error.code, 2, error.stderr);
  assert.equal(error.stdout, '');
  return error.stderr;
};

/** Writes a profile to a temporary file. */
async function save(t, profile) {
  const dir = await mkdtemp(join(tmpdir(), 'assess-'));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, 'profile.yml');
  await writeFile(file, typeof profile === 'string' ? profile : stringify(profile));
  return file;
}
const toyProfile = async () => parse(await readFile(join(toyRoot, 'zz/toy/fixtures/eligible.yml'), 'utf8')).profile;

test('one command gives the result, levers, clocks and disclaimer', async (t) => {
  const profile = await save(t, { ...(await toyProfile()), preferences: { home_currency: 'KES', fx: { ZZD: 10 } } });
  const out = await assess('--route', 'zz/toy', '--profile', profile, '--routes-root', toyRoot, '--as-of', '2026-12-01');
  assert.equal(out.result.points['toy-grid'].total, 63);
  assert.equal(out.result.as_of, '2026-12-01');
  assert.deepEqual(out.levers.map((l) => l.id), ['masters']);
  assert.deepEqual(out.clocks, []);
  assert.match(out.disclaimer, /not legal or immigration advice/);
  assert.equal(out.route.name, 'Toy skilled route');
  assert.equal(out.route.adviser_register.name, 'Testland Register of Advisers');
  assert.deepEqual(out.route.sources.map((s) => s.id), ['toy-src']);
  assert.equal(out.route.documents[0].id, 'toy-certificate');
  // Fees come in both currencies, so nobody has to multiply.
  assert.deepEqual(out.costs[0], { id: 'application', label: 'Application fee', per: 'applicant', amount: 100, currency: 'ZZD',
    home: { amount: 1000, currency: 'KES' }, source: 'toy-src' });
  assert.deepEqual(out.updates, { current: out.updates.current, latest: null, behind: false });
});

test('the template runs on the real route, and says what its result rests on', async () => {
  const out = await assess('--route', 'ca/express-entry-fsw', '--profile', template, '--as-of', '2026-12-25');
  assert.deepEqual(Object.keys(out.result.points), ['fsw-grid', 'crs']);
  assert.equal(out.result.eligibility.status, 'met');
  assert.ok(out.levers.some((l) => l.id === 'without:languages/1'));
  assert.deepEqual(out.notes.find((n) => n.reason === 'exchange_rate'),
    { reason: 'exchange_rate', state: 'assumed', at_least: false, facts: ['ca.funds.sufficient'] });
});

test('the money to show comes in both currencies', async () => {
  const out = await assess('--route', 'ca/express-entry-fsw', '--profile', template, '--as-of', '2026-12-25');
  const { amounts: [amount] } = out.result.eligibility.requirements.find((r) => r.id === 'settlement-funds');
  assert.deepEqual([amount.value, amount.currency, amount.home], [19001, 'CAD', { amount: 19001 * 95, currency: 'KES' }]);
});

test('notes gather the facts that share a reason', async (t) => {
  const profile = parse(await readFile(template, 'utf8'));
  profile.languages = [{ ...profile.languages[0], date: '2024-01-01' }];
  const out = await assess('--route', 'ca/express-entry-fsw', '--profile', await save(t, profile), '--as-of', '2026-12-25');
  const expired = out.notes.filter((n) => n.reason === 'expired');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].state, 'missing');
  assert.ok(expired[0].facts.includes('ca.language.first.clb_min'));
});

test('a report on one route leaves out what only another route needs', async (t) => {
  const profile = parse(await readFile(template, 'utf8'));
  const file = await save(t, { ...profile, job_offers: [] });
  const reasons = async (route) => (await assess('--route', route, '--profile', file, '--as-of', '2026-12-26')).notes.map((n) => n.reason);
  assert.ok((await reasons('de/opportunity-card')).includes('cefr_level_not_stated'));
  assert.ok(!(await reasons('de/eu-blue-card')).includes('cefr_level_not_stated'));
  // An unfinished credential is worth knowing about whatever the rules read.
  const studying = await save(t, { ...profile, education: [...profile.education, { level: 'master', completed: null, state: 'planned' }] });
  const out = await assess('--route', 'ca/express-entry-fsw', '--profile', studying, '--as-of', '2026-12-26');
  assert.ok(out.notes.some((n) => n.reason === 'no_expected_date'));
});

test('a bad profile exits 2 and names every field', async (t) => {
  const profile = await toyProfile();
  profile.languages[0].scores.overall = '9';
  profile.experience[0].startt = '2020-01-01';
  const errors = await failure('--route', 'zz/toy', '--profile', await save(t, profile), '--routes-root', toyRoot);
  assert.match(errors, /languages\/0\/scores\/overall/);
  assert.match(errors, /startt/);
});

test('a profile the engine cannot use exits 2 with the reason', async (t) => {
  const profile = await toyProfile();
  profile.experience[0].end = '2019-01-01';
  const errors = await failure('--route', 'zz/toy', '--profile', await save(t, profile), '--routes-root', toyRoot);
  assert.match(errors, /experience\/0\/end/);
  assert.doesNotMatch(errors, /at .*\.mjs/);
  assert.match(await failure('--route', 'zz/toy', '--profile', await save(t, 'person: [unclosed'), '--routes-root', toyRoot), /profile\.yml/);
});

test('an unknown route exits 2 and lists the ones there are', async () => {
  assert.match(await failure('--route', 'zz/nope', '--profile', template, '--routes-root', toyRoot), /zz\/nope.*zz\/toy/s);
  assert.match(await failure('--profile', template, '--routes-root', toyRoot), /--route.*zz\/toy/s);
});

test('a missing profile says how to make one, and a bad date is named', async () => {
  assert.match(await failure('--route', 'zz/toy', '--profile', '/nowhere/profile.yml', '--routes-root', toyRoot), /cp templates\/profile\.example\.yml/);
  assert.match(await failure('--route', 'zz/toy', '--profile', template, '--routes-root', toyRoot, '--as-of', 'soon'), /--as-of.*soon/);
});
