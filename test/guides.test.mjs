import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateAll } from '../scripts/validate.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const guide = read('docs/guides/adding-a-route.md');

/** The files the guide tells the reader to make: a path in bold, then a code block. */
const files = Object.fromEntries([...guide.matchAll(/\*\*`(routes\/yy\/[^`]+)`\*\*\n\n```\w+\n([\s\S]*?)```/g)]
  .map(([, path, text]) => [path, text]));

function build(t, changed = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'guide-'));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, 'engine'));
  cpSync(join(root, 'engine/facts.mjs'), join(dir, 'engine/facts.mjs'));
  for (const [path, text] of Object.entries({ ...files, ...changed })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return validateAll(join(dir, 'routes'), { today: '2027-01-15' });
}

test('the pack in the guide is valid, exactly as printed', async (t) => {
  assert.equal(Object.keys(files).length, 8);
  assert.deepEqual(await build(t), { ok: true, countries: ['yy'], routes: ['yy/skilled-worker'], errors: [], warnings: [] });
});

test('the rule with a start date in the other guide fits the same pack', async (t) => {
  const [, dated] = /## Rules with a start date[\s\S]*?```yaml\n([\s\S]*?)```/.exec(read('docs/guides/verifying-a-rule.md'));
  const path = 'routes/yy/skilled-worker/route.yml';
  const route = parse(files[path]);
  route.requirements = [...route.requirements.filter(({ id }) => id !== 'language'), ...parse(dated)];
  assert.deepEqual((await build(t, { [path]: JSON.stringify(route) })).errors, []);
});

test('the tables in the README come from the example report', () => {
  const [, section] = read('README.md').split('## What a report looks like');
  const rows = section.split('\n## ')[0].split('\n').filter((line) => line.startsWith('|'));
  assert.equal(rows.length, 10);
  const report = read('examples/amara/report-ca-express-entry-fsw.md').split('\n');
  assert.deepEqual(rows.filter((row) => !report.includes(row)), []);
});

test('the guide explains every field a route or a grid can have', () => {
  const names = (node) => (node === null || typeof node !== 'object' ? [] : [
    ...Object.keys(node.properties ?? {}), ...Object.values(node).flatMap(names)]);
  for (const schema of ['route', 'points']) {
    const fields = new Set(names(JSON.parse(read(`engine/schema/${schema}.schema.json`))));
    fields.delete('grids'); // shown in the example, and there is only one
    // In backticks, alone or at the start of a short example.
    const absent = [...fields].filter((name) => !new RegExp(`\`(\\{ )?([\\w, ]*\\W)?${name}\\b[^\`\\n]*\``).test(guide));
    assert.deepEqual(absent, [], schema);
  }
});
