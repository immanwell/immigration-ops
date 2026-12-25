import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { scoreGrid } from './points.mjs';
import { evaluateRule } from './rules.mjs';

const file = new URL('./testdata/routes/zz/toy/points.yml', import.meta.url);
const toy = parse(readFileSync(file, 'utf8')).grids['toy-grid'];

/** Facts for the base persona. `undefined` removes one; `[value, state]` sets a state. */
function factsWith(changes = {}) {
  const base = { 'person.age': 30, 'education.highest_level': 'bachelor', 'zz.language.level': 9,
    'experience.years': 4, 'person.partner_accompanying': false };
  return new Map(Object.entries({ ...base, ...changes })
    .filter(([, v]) => v !== undefined)
    .map(([path, v]) => [path, Array.isArray(v) ? { value: v[0], state: v[1] } : { value: v, state: 'verified' }]));
}
const score = (changes) => scoreGrid(toy, 'toy-grid', factsWith(changes));
const line = (result, id) => result.lines.flatMap((l) => [l, ...(l.children ?? [])]).find((l) => l.id === id);
/** Scores a grid holding a single factor. */
const one = (factor, facts) =>
  scoreGrid({ factors: [{ id: 'f', label: 'F', source: 's', ...factor }] }, 'g', factsWith(facts));

test('the base persona scores 63, with the group held at its cap', () => {
  const r = score();
  assert.equal(r.id, 'toy-grid');
  assert.equal(r.total, 63);
  assert.equal(r.max, 100);
  assert.equal(r.assumed, false);
  assert.deepEqual(r.lines.map((l) => [l.id, l.points, l.max]), [['age', 12, 12], ['education', 21, 23], ['skills', 30, 30]]);
  assert.deepEqual(line(r, 'skills').children.map((l) => [l.id, l.points, l.max]), [['language', 24, 24], ['lang-x-exp', 20, 20]]);
});

test('other values pick other bands and cells', () => {
  const r = score({ 'zz.language.level': 7, 'experience.years': 1.5 });
  assert.equal(line(r, 'skills').points, 21);
  assert.equal(r.total, 54);
  assert.equal(line(score({ 'person.age': 35 }), 'age').points, 12);
  assert.equal(line(score({ 'person.age': 36 }), 'age').points, 6);
  assert.equal(line(score({ 'person.age': 41 }), 'age').points, 0);
});

test('a value just under a band start stays in the band below, with no gap between', () => {
  const at = (years) => line(score({ 'experience.years': years }), 'lang-x-exp').points;
  assert.equal(at(2.9999), 10);
  assert.equal(at(3), 20);
  assert.equal(at(60), 20);
});

test('a factor that does not apply is left out, and one that does is added', () => {
  assert.equal(line(score(), 'partner'), undefined);
  const r = score({ 'person.partner_accompanying': true, 'partner.education.highest_level': 'bachelor' });
  assert.equal(line(r, 'partner').points, 5);
  assert.equal(r.total, 68);
});

test('a factor that may apply scores nothing and says what would settle it', () => {
  const r = score({ 'person.partner_accompanying': undefined, 'partner.education.highest_level': 'bachelor' });
  assert.equal(line(r, 'partner').points, 0);
  assert.deepEqual(line(r, 'partner').missing, ['person.partner_accompanying']);
  assert.equal(r.total, 63);
});

test('a missing input scores the default and is named, on the group as well', () => {
  const r = score({ 'zz.language.level': undefined });
  assert.equal(r.total, 33);
  assert.deepEqual(line(r, 'language').missing, ['zz.language.level']);
  assert.deepEqual(line(r, 'skills').missing, ['zz.language.level']);
});

test('a missing fact that cannot change the score is not reported as open', () => {
  // The language level is known and earns no cell, whatever the experience.
  const low = score({ 'zz.language.level': 3, 'experience.years': undefined });
  assert.deepEqual(line(low, 'lang-x-exp').missing, []);

  const capped = one({ kind: 'group', cap: 10, factors: [
    { id: 'x', label: 'X', kind: 'bands', input: 'person.age', bands: [{ min: 18, points: 10 }], default: 0, source: 's' },
    { id: 'y', label: 'Y', kind: 'bands', input: 'gone', bands: [{ min: 1, points: 10 }], default: 0, source: 's' }] });
  assert.deepEqual(line(capped, 'y').missing, ['gone']);
  assert.deepEqual(line(capped, 'f').missing, []);
  const rule = { points: 'g', op: 'gte', value: 20 };
  assert.equal(evaluateRule(rule, { facts: factsWith(), scoreGrid: () => capped }).status, 'not_met');
});

test('a number known only as a minimum scores what is sure and stays open for more', () => {
  const facts = factsWith({ 'zz.language.level': 7 });
  const atLeast = (value) => new Map(facts).set('experience.years', { value, state: 'verified', at_least: true });
  const lines = (value) => line(scoreGrid(toy, 'toy-grid', atLeast(value)), 'lang-x-exp');
  assert.deepEqual([lines(1.5).points, lines(1.5).missing], [5, ['experience.years']]);
  // Below every column today, but more experience would reach one.
  assert.deepEqual([lines(0).points, lines(0).missing], [0, ['experience.years']]);

  const bands = { kind: 'bands', input: 'experience.years', bands: [{ min: 1, below: 3, points: 5 }, { min: 3, points: 9 }], default: 0 };
  const grid = { factors: [{ id: 'f', label: 'F', source: 's', ...bands }] };
  assert.deepEqual(scoreGrid(grid, 'g', atLeast(2)).lines[0].missing, ['experience.years']);
  assert.deepEqual(scoreGrid(grid, 'g', atLeast(4)).lines[0].missing, []);
});

test('assumed facts mark the lines and the grid that rest on them', () => {
  const r = score({ 'education.highest_level': ['master', 'planned'] });
  assert.equal(r.assumed, true);
  assert.equal(line(r, 'education').assumed, true);
  assert.equal(line(r, 'age').assumed, false);
  const language = score({ 'zz.language.level': [9, 'assumed'] });
  assert.equal(line(language, 'skills').assumed, true);
});

test('leaving a factor out on an assumption still marks the grid', () => {
  const r = score({ 'person.partner_accompanying': [false, 'assumed'] });
  assert.equal(line(r, 'partner'), undefined);
  assert.equal(r.assumed, true);
});

test('every line carries its source', () => {
  const r = score({ 'person.partner_accompanying': true });
  for (const l of r.lines.flatMap((x) => [x, ...(x.children ?? [])])) assert.equal(l.source, 'toy-src', l.id);
});

test('several inputs are added together before the band is chosen', () => {
  const factor = { kind: 'bands', inputs: ['x', 'y'], bands: [{ min: 3, points: 7 }], default: 0 };
  assert.equal(one(factor, { x: 1, y: 2 }).total, 7);
  assert.equal(one(factor, { x: 1, y: 1 }).total, 0);
  assert.deepEqual(one(factor, { x: 1 }).lines[0].missing, ['y']);
});

test('a group can count only its highest factor', () => {
  const band = (id, input, points) => ({ id, label: id, kind: 'bands', input, bands: [{ min: 1, points }], default: 0, source: 's' });
  const group = { kind: 'group', take: 'highest', factors: [band('a', 'x', 70), band('b', 'y', 50)] };
  const r = one(group, { x: 1, y: 1 });
  assert.deepEqual([r.lines[0].points, r.lines[0].max], [70, 70]);
  // Still open, because the unknown factor is worth more.
  const partial = one(group, { y: 1 });
  assert.deepEqual([partial.lines[0].points, partial.lines[0].missing], [50, ['x']]);
});

test('a capped group shows the official limit, whatever applies to this person', () => {
  const band = { id: 'x', label: 'X', kind: 'bands', input: 'person.age', bands: [{ min: 18, points: 5 }], default: 0, source: 's' };
  assert.equal(one({ kind: 'group', cap: 50, factors: [band] }).lines[0].max, 50);
  assert.equal(one({ kind: 'group', factors: [band] }).lines[0].max, 5);
});

test('the total never passes the grid maximum', () => {
  assert.equal(scoreGrid({ ...toy, max: 50 }, 'toy-grid', factsWith()).total, 50);
});

test('a lookup matches true and false, and never an inherited name', () => {
  const factor = { kind: 'lookup', input: 'x', map: { true: 5, false: 1 }, default: 0 };
  assert.equal(one(factor, { x: true }).total, 5);
  assert.equal(one(factor, { x: false }).total, 1);
  assert.equal(one(factor, { x: 'constructor' }).total, 0);
});

test('a grid the engine cannot read throws and names the factor', () => {
  const bands = [{ min: 1, points: 1 }];
  assert.throws(() => one({ kind: 'magic' }), /f.*magic/);
  assert.throws(() => one({ kind: 'bands', input: 'x', bands, default: 0 }, { x: '7' }), /f.*x.*number/);
  assert.throws(() => one({ kind: 'lookup', input: 'x', map: { a: 1 }, default: 0 }, { x: { a: 1 } }), /f.*x.*single value/);
  assert.throws(() => one({ kind: 'bands', input: 'x', bands: [{ min: 1, points: 1 }, { min: 2, points: 2 }], default: 0 }, { x: 5 }), /f.*overlap/);
  // A known value the table forgot, with no default to say that nothing is meant.
  assert.throws(() => one({ kind: 'lookup', input: 'x', map: { a: 1 } }, { x: 'b' }), /f.*"b".*default/);
});
