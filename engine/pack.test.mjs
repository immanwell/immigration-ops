import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFacts } from './facts.mjs';
import { listRoutes, loadPack, validatePack } from './pack.mjs';
import { scoreGrid } from './points.mjs';

const root = fileURLToPath(new URL('./testdata/routes', import.meta.url));
let pack;
before(async () => { pack = await loadPack(root, 'zz/toy'); });

/** Errors after changing a copy of one part of the toy pack. */
function errorsAfter(part, change) {
  const copy = structuredClone(pack[part]);
  change(copy);
  return validatePack({ ...pack, [part]: copy });
}
const onlyError = (part, change) => {
  const errors = errorsAfter(part, change);
  assert.equal(errors.length, 1, errors.join('\n'));
  return errors[0];
};

test('listRoutes finds route folders and skips shared data', async () => {
  assert.deepEqual(await listRoutes(root), ['zz/toy']);
});

test('loadPack reads the route, its grids, its country, its resolver and its fixtures', () => {
  assert.equal(pack.route.id, 'zz/toy');
  assert.deepEqual(Object.keys(pack.grids), ['toy-grid']);
  assert.equal(pack.country.code, 'ZZ');
  assert.equal(pack.resolvers.length, 1);
  assert.deepEqual(Object.keys(pack.fixtures).sort(), ['edge.yml', 'eligible.yml', 'not-eligible.yml']);
});

test('dates stay text', () => {
  assert.equal(pack.route.verified, '2026-11-20');
  assert.equal(pack.fixtures['edge.yml'].profile.person.date_of_birth, '1988-06-01');
});

test('the toy pack is valid', () => {
  assert.deepEqual(validatePack(pack), []);
});

test('the points worked by hand in each fixture match the grid', () => {
  for (const [name, { as_of: asOf, profile, expect }] of Object.entries(pack.fixtures)) {
    const facts = pack.resolvers.reduce((f, resolve) => resolve(f, { asOf }), buildFacts(profile, { asOf }));
    assert.equal(scoreGrid(pack.grids['toy-grid'], 'toy-grid', facts).total, expect.points['toy-grid'], name);
  }
});

test('an unknown route is refused, and so is a path that leaves the folder', async () => {
  await assert.rejects(loadPack(root, 'zz/nope'), /zz\/nope/);
  await assert.rejects(loadPack(root, '../secrets'), /route id/);
  await assert.rejects(loadPack(root, 'zz/_shared'), /route id/);
});

test('files are read from disk as written, and a broken one is named', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pack-'));
  t.after(() => rm(dir, { recursive: true }));
  await cp(join(root, 'zz'), join(dir, 'zz'), { recursive: true });
  await rm(join(dir, 'zz/_shared'), { recursive: true });
  await rm(join(dir, 'zz/toy/points.yml'));
  await rm(join(dir, 'zz/toy/fixtures'), { recursive: true });
  // Older YAML reads Norway's country code as "false".
  await writeFile(join(dir, 'zz/country.yml'), 'code: NO\n');
  const bare = await loadPack(dir, 'zz/toy');
  assert.equal(bare.country.code, 'NO');
  assert.deepEqual([bare.grids, bare.shared, bare.resolvers, bare.fixtures], [{}, {}, [], {}]);

  await writeFile(join(dir, 'zz/toy/route.yml'), 'id: [unclosed');
  await assert.rejects(loadPack(dir, 'zz/toy'), /toy[/\\]route\.yml/);
});

test('a missing field, a misspelt field and a bad date are each named with the file', () => {
  assert.match(onlyError('route', (r) => { delete r.verified; }), /zz\/toy\/route\.yml.*verified/);
  assert.match(onlyError('route', (r) => { r.reveiw_by = '2027-01-01'; }), /reveiw_by/);
  assert.match(onlyError('route', (r) => { r.verified = '2026-02-30'; }), /verified.*date/);
  assert.match(onlyError('country', (c) => { delete c.currency; }), /zz\/country\.yml.*currency/);
  assert.match(onlyError('fixtures', (f) => { delete f['edge.yml'].as_of; }), /fixtures\/edge\.yml.*as_of/);
});

test('a rule the engine could not run is caught here', () => {
  const rule = (value) => (r) => { r.requirements[0].rule = value; };
  assert.match(onlyError('route', rule({ fact: 'a', op: 'approx', value: 1 })), /requirements\/0\/rule\/op/);
  assert.match(onlyError('route', rule({ fact: 'a', op: 'gte' })), /requirements\/0\/rule.*value/);
  assert.match(onlyError('route', rule({ fact: 'a', op: 'gte', value: 'high' })), /rule\/value.*number/);
  assert.match(onlyError('route', rule({ op: 'exists' })), /requirements\/0\/rule.*exactly one of/);
  assert.deepEqual(errorsAfter('route', rule({ any: [{ fact: 'a', op: 'exists' }, { not: { fact: 'b', op: 'in', value: [1] } }] })), []);
});

test('a lever says what to set or what to add, and not both', () => {
  assert.match(onlyError('route', (r) => { r.levers[0].add = { x: 1 }; }), /levers\/0.*set, add/);
  assert.match(onlyError('route', (r) => { delete r.levers[0].set; }), /levers\/0.*set, add/);
});

test('every value cites a source the route lists', () => {
  assert.match(onlyError('route', (r) => { r.requirements[0].source = 'gone'; }), /lang-min.*gone/);
  assert.match(onlyError('route', (r) => { r.fees[0].source = 'gone'; }), /application.*gone/);
  assert.match(onlyError('grids', (g) => { g['toy-grid'].factors[2].factors[0].source = 'gone'; }), /language.*gone/);
  assert.match(onlyError('grids', (g) => { delete g['toy-grid'].factors[2].source; }), /factors\/2.*source/);
});

test('names that point at something else have to exist', () => {
  assert.match(onlyError('route', (r) => { r.id = 'zz/other'; }), /zz\/other.*folder/);
  assert.match(onlyError('route', (r) => { r.country = 'YY'; }), /YY.*ZZ/);
  assert.match(onlyError('route', (r) => { r.points = []; }), /toy-grid/);
  assert.match(onlyError('route', (r) => { r.requirements[1].rule.points = 'gone'; }), /grid-min.*gone/);
  assert.match(onlyError('route', (r) => { r.requirements[1].id = 'lang-min'; }), /lang-min.*twice/);
  const draws = { kind: 'draw-cutoffs', grid: 'toy-grid', draws: 'gone', program: 'toy' };
  assert.match(onlyError('route', (r) => { r.competitiveness = draws; }), /_shared\/gone\.yml/);
});

test('a draws file is checked with the route that uses it', () => {
  const route = { ...pack.route, competitiveness: { kind: 'draw-cutoffs', grid: 'toy-grid', draws: 'draws', program: 'toy' } };
  const src = { id: 's', url: 'https://www.gov.example/d', kind: 'official', checked: '2026-11-20' };
  const errors = (change = {}) => validatePack({ ...pack, route, shared: { draws: {
    verified: '2026-11-20', review_by: '2099-12-31', sources: [src],
    categories: { general: { label: 'General', open_to: ['toy'], source: 's' } },
    draws: [{ number: 1, date: '2026-11-01', category: 'general', cutoff: 50, source: 's' }], ...change } } });
  assert.deepEqual(errors(), []);
  assert.match(errors({ draws: [{ number: 7, date: '2026-11-01', category: 'gone', cutoff: 50, source: 's' }] }).join(), /draw 7.*gone/);
  assert.match(errors({ draws: [{ number: 7, date: '2026-11-01', category: 'general', source: 's' }] }).join(), /draws\.yml.*cutoff/);
  assert.match(errors({ categories: { general: { label: 'General', open_to: ['other'], source: 's' } } }).join(), /open to "toy"/);
});

test('a grid that would score someone wrongly is caught before anyone is scored', () => {
  const factor = (g, i) => g['toy-grid'].factors[i];
  assert.match(onlyError('grids', (g) => { factor(g, 0).kind = 'magic'; }), /factors\/0.*kind/);
  assert.match(onlyError('grids', (g) => { factor(g, 0).bands[1].min = 35; }), /age.*overlap/);
  assert.match(onlyError('grids', (g) => { delete factor(g, 0).bands[0].max; }), /age.*overlap/);
  const cells = (g) => factor(g, 2).factors[1].cells;
  assert.match(onlyError('grids', (g) => { cells(g).hihg = cells(g).high; delete cells(g).high; }), /lang-x-exp.*hihg/);
  assert.match(onlyError('grids', (g) => { cells(g).mid.lost = 1; }), /lang-x-exp.*lost/);
});
