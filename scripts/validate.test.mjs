import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { validateAll } from './validate.mjs';

const toyRoot = fileURLToPath(new URL('../engine/testdata/routes', import.meta.url));
const script = fileURLToPath(new URL('./validate.mjs', import.meta.url));
const run = promisify(execFile);
const today = '2026-12-01';

/** Copies the toy routes somewhere they can be broken, and returns the new root. */
async function copyToy(t) {
  const dir = await mkdtemp(join(tmpdir(), 'validate-'));
  t.after(() => rm(dir, { recursive: true }));
  const root = join(dir, 'testdata/routes');
  await cp(toyRoot, root, { recursive: true });
  // The toy resolver imports the engine by relative path.
  await cp(join(toyRoot, '../../facts.mjs'), join(dir, 'facts.mjs'));
  return root;
}
async function edit(root, file, from, to) {
  const path = join(root, 'zz', file);
  const text = await readFile(path, 'utf8');
  assert.ok(text.includes(from), `${file} has no "${from}"`);
  await writeFile(path, text.replace(from, to));
}
/** Validates the toy routes after one edit. */
async function after(t, file, from, to) {
  const root = await copyToy(t);
  await edit(root, file, from, to);
  return validateAll(root, { today });
}
async function onlyError(...args) {
  const { ok, errors } = await after(...args);
  assert.equal(ok, false);
  assert.equal(errors.length, 1, errors.join('\n'));
  return errors[0];
}

test('the toy routes pass with nothing to report', async () => {
  assert.deepEqual(await validateAll(toyRoot, { today }), { ok: true, countries: ['zz'], routes: ['zz/toy'], errors: [], warnings: [] });
});

test('an official source must be on one of the country\'s domains', async (t) => {
  const url = 'https://www.gov.example/toy-route';
  assert.match(await onlyError(t, 'toy/route.yml', url, 'https://www.example.org/toy'), /toy-src.*www\.example\.org/);
  // Ending in the same letters is not the same as being a subdomain.
  assert.match(await onlyError(t, 'toy/route.yml', url, 'https://notgov.example/toy'), /notgov\.example/);
  assert.match(await onlyError(t, 'toy/route.yml', url, 'https://gov.example.evil.test/toy'), /evil\.test/);
  assert.equal((await after(t, 'toy/route.yml', url, 'https://gov.example/toy')).ok, true);
});

test('a secondary source cannot carry a value', async (t) => {
  const { errors } = await after(t, 'toy/route.yml', 'kind: official', 'kind: secondary');
  assert.ok(errors.some((e) => /requirements\/lang-min.*secondary/.test(e)));
  assert.ok(errors.some((e) => /toy-grid\/age.*secondary/.test(e)));
});

test('a secondary source may be listed beside an official one', async (t) => {
  const { ok } = await after(t, 'toy/route.yml', 'sources:\n',
    'sources:\n  - { id: blog, url: https://blog.example.org/x, kind: secondary, checked: 2026-11-20 }\n');
  assert.equal(ok, true);
});

test('a persona that expects something else fails, showing both sides', async (t) => {
  assert.match(await onlyError(t, 'toy/fixtures/eligible.yml', 'toy-grid: 63', 'toy-grid: 99'),
    /eligible\.yml.*toy-grid.*expected 99.*got 63/);
  assert.match(await onlyError(t, 'toy/fixtures/edge.yml', 'grid-min: met', 'grid-min: unknown'),
    /edge\.yml.*grid-min.*expected unknown.*got met/);
  assert.match(await onlyError(t, 'toy/fixtures/edge.yml', 'grid-min: met', 'grid-min: met, gone: met'),
    /edge\.yml.*gone.*expected met.*got nothing/);
});

test('every persona gives a total for every grid', async (t) => {
  assert.match(await onlyError(t, 'toy/fixtures/edge.yml', '  points: { toy-grid: 50 }\n', ''),
    /edge\.yml.*no total for toy-grid/);
});

test('a persona the engine cannot read is reported, not thrown', async (t) => {
  assert.match(await onlyError(t, 'toy/fixtures/edge.yml', 'level: master', 'level: phd'), /edge\.yml.*phd/);
});

test('a route needs three personas, one who qualifies and one who does not', async (t) => {
  const root = await copyToy(t);
  await rm(join(root, 'zz/toy/fixtures/not-eligible.yml'));
  const { errors } = await validateAll(root, { today });
  assert.equal(errors.length, 2, errors.join('\n'));
  assert.match(errors[0], /at least 3.*has 2/);
  assert.match(errors[1], /not_met/);
});

test('a fact without a plain name is an error', async (t) => {
  assert.match(await onlyError(t, 'country.yml', 'zz.language: your', 'zz.other: your'), /zz\.language\.level.*fact_labels/);
});

test('a past review date is a warning and not an error', async (t) => {
  const result = await after(t, 'toy/route.yml', 'review_by: 2099-12-31', 'review_by: 2026-11-30');
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /zz\/toy.*2026-11-30/);
});

test('the review date has to come after the check', async (t) => {
  assert.match(await onlyError(t, 'toy/route.yml', 'verified: 2026-11-20', 'verified: 2100-01-01'), /review_by.*verified/);
});

test('a schema problem is reported without running the personas', async (t) => {
  assert.match(await onlyError(t, 'toy/route.yml', 'status: active', 'status: open'), /route\.yml.*status/);
});

test('a broken file fails its route and names the file', async (t) => {
  assert.match(await onlyError(t, 'toy/route.yml', 'sources:', 'sources: ['), /zz\/toy.*route\.yml/);
});

test('a folder that would be skipped is an error, so nothing goes unchecked', async (t) => {
  const root = await copyToy(t);
  await rename(join(root, 'zz/toy'), join(root, 'zz/Toy_Route'));
  const { errors } = await validateAll(root, { today });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /zz\/Toy_Route/);
});

test('the country code has to match its folder', async (t) => {
  const root = await copyToy(t);
  await edit(root, 'country.yml', 'code: ZZ', 'code: YY');
  await edit(root, 'toy/route.yml', 'country: ZZ', 'country: YY');
  const { errors } = await validateAll(root, { today });
  assert.deepEqual(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /YY.*zz/);
});

/** Validates the toy routes with one shared file added. */
async function withShared(t, change = (text) => text) {
  const root = await copyToy(t);
  await writeFile(join(root, 'zz/_shared/tables.yml'), change(`verified: 2026-11-20
review_by: 2099-12-31
sources:
  - { id: tables-src, url: https://www.gov.example/tables, kind: official, checked: 2026-11-20 }
levels: { a: { min: 1, source: tables-src } }
`));
  return validateAll(root, { today });
}

test('a country\'s shared files follow the same source rules', async (t) => {
  assert.deepEqual((await withShared(t)).errors, []);
  const cases = [
    [(s) => s.replace('www.gov.example', 'blog.example.org'), /_shared\/tables\.yml.*blog\.example\.org/],
    [(s) => s.replace('kind: official', 'kind: secondary'), /tables\.yml: levels\/a rests on the secondary/],
    [(s) => s.replace('source: tables-src', 'source: gone'), /tables\.yml: levels\/a.*gone/],
    [(s) => s.replace(', source: tables-src', ''), /tables\.yml: nothing in the file cites/],
    [(s) => s.replace('verified: 2026-11-20\n', ''), /tables\.yml.*verified/],
    [(s) => s.replace('review_by: 2099-12-31', 'review_by: 2026-11-01'), /tables\.yml: review_by must be after/],
  ];
  for (const [change, expected] of cases) {
    const { errors } = await withShared(t, change);
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], expected);
  }
  const { ok, warnings } = await withShared(t, (s) => s.replace('2099-12-31', '2026-11-30'));
  assert.equal(ok, true);
  assert.match(warnings.join(), /_shared\/tables\.yml.*2026-11-30/);
});

test('a country with no routes yet is still checked', async (t) => {
  const root = await copyToy(t);
  await rm(join(root, 'zz/toy'), { recursive: true });
  assert.equal((await validateAll(root, { today })).ok, true);
  await edit(root, 'country.yml', 'currency: ZZD', 'currency: dollars');
  assert.match((await validateAll(root, { today })).errors.join(), /country\.yml.*currency/);
});

test('the command exits 0 when all is well and 1 when it is not', async (t) => {
  const { stdout } = await run(process.execPath, [script, '--root', toyRoot]);
  assert.match(stdout, /Countries: 1 \(zz\)\. Routes: 1 \(zz\/toy\)/);

  const root = await copyToy(t);
  await edit(root, 'toy/fixtures/eligible.yml', 'toy-grid: 63', 'toy-grid: 99');
  await assert.rejects(run(process.execPath, [script, '--root', root]),
    (e) => e.code === 1 && /expected 99/.test(e.stderr));

  await assert.rejects(run(process.execPath, [script, '--root', join(root, 'nowhere')]),
    (e) => e.code === 1 && /nowhere/.test(e.stderr));
});
