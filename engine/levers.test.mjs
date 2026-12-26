import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runLevers } from './levers.mjs';
import { loadPack } from './pack.mjs';

const root = fileURLToPath(new URL('./testdata/routes', import.meta.url));
const dates = { asOf: '2026-12-01', today: '2026-12-01' };
let pack;
let profile;
before(async () => {
  pack = await loadPack(root, 'zz/toy');
  profile = pack.fixtures['eligible.yml'].profile;
});

const withLevel = (overall, more = {}) =>
  ({ ...profile, languages: [{ ...profile.languages[0], scores: { overall }, ...more }] });
const lever = (id, p = profile, k = pack) => runLevers(k, p, dates).find((l) => l.id === id);
const packWithLevers = (levers) => ({ ...pack, route: { ...pack.route, levers } });

test('a lever reports what one change does', () => {
  assert.deepEqual(lever('masters'), { id: 'masters', label: "Complete a master's degree",
    eligibility: { before: 'met', after: 'met' }, requirements: [],
    points: { 'toy-grid': { before: 63, after: 65, delta: 2 } } });
});

test('a cap holds back what a lever can add', () => {
  // Level 7: 12 + 21 + (16 + 10) = 59. Level 9 would add 18 to the group, but its cap allows 4.
  assert.deepEqual(lever('lang-9', withLevel(7)).points['toy-grid'], { before: 59, after: 63, delta: 4 });
});

test('a lever can turn a no into a yes', () => {
  assert.deepEqual(lever('lang-9', withLevel(6)).eligibility, { before: 'not_met', after: 'met' });
});

test('a lever that settles one requirement is shown even when the overall answer stays open', () => {
  const never = { id: 'open', label: 'Something nobody has said', rule: { fact: 'zz.never', op: 'eq', value: true }, source: 'toy-src' };
  const open = { ...pack, route: { ...pack.route, requirements: [pack.route.requirements[0], never], levers: [{ id: 'lang-8', label: 'Level 8', set: { 'zz.language.level': 8 } }] },
    grids: { 'toy-grid': { factors: pack.grids['toy-grid'].factors.slice(0, 2) } } };
  const found = lever('lang-8', { ...profile, languages: undefined }, open);
  assert.deepEqual(found.eligibility, { before: 'unknown', after: 'unknown' });
  assert.deepEqual(found.requirements, [{ id: 'lang-min', before: 'unknown', after: 'met' }]);
  assert.equal(found.points['toy-grid'].delta, 0);
});

test('a lever already reached or passed is left out', () => {
  assert.equal(lever('lang-9'), undefined);
  const graduate = { ...profile, education: [{ level: 'master', completed: '2018-06-30' }] };
  assert.equal(lever('masters', graduate), undefined);
  const lower = packWithLevers([{ id: 'lower', label: 'Level 7', set: { 'zz.language.level': 7 } }]);
  assert.equal(lever('lower', profile, lower), undefined);
});

test('a lever can be shown only to the people it fits', () => {
  const only = (value) => packWithLevers([{ ...pack.route.levers[1], when: { fact: 'education.highest_level', op: 'eq', value } }]);
  assert.equal(lever('masters', profile, only('bachelor')).points['toy-grid'].delta, 2);
  assert.equal(lever('masters', profile, only('doctorate')), undefined);
});

test('an add lever starts from the number the person has', () => {
  const oneUp = packWithLevers([{ id: 'one-up', label: 'One level higher', add: { 'zz.language.level': 1 } }]);
  assert.equal(lever('one-up', withLevel(8), oneUp).points['toy-grid'].delta, 4);
  // Level 7 to 8 is in the same band, so there is nothing to show.
  assert.equal(lever('one-up', withLevel(7), oneUp), undefined);
  assert.equal(lever('one-up', { ...profile, languages: [] }, oneUp), undefined);
});

test('raising to a level never lowers one that is already higher', () => {
  const raise = packWithLevers([{ id: 'raise', label: 'At least level 7 and four years', raise_to: { 'zz.language.level': 7, 'experience.years': 4 } }]);
  const p = { ...withLevel(9), experience: [{ start: '2022-01-01', end: '2023-12-31', hours_per_week: 40 }], education: [] };
  // Level 9 with two years is 24 + 10, over the cap already, so use a grid without it.
  const grids = structuredClone(raise.grids);
  delete grids['toy-grid'].factors[2].cap;
  assert.deepEqual(lever('raise', p, { ...raise, grids }).points['toy-grid'], { before: 46, after: 56, delta: 10 });
});

test('a planned entry shows what happens without it', () => {
  const l = lever('without:languages/0', withLevel(9, { state: 'planned' }));
  assert.equal(l.label, 'Without this planned entry: toy-test');
  assert.deepEqual(l.eligibility, { before: 'met', after: 'unknown' });
  assert.deepEqual(l.points['toy-grid'], { before: 63, after: 33, delta: -30 });
});

test('without a planned degree the one already held still counts', () => {
  const planned = { ...profile, education: [...profile.education,
    { level: 'master', completed: '2026-01-01', state: 'planned' }] };
  const l = lever('without:education/1', planned);
  assert.deepEqual(l.eligibility, { before: 'met', after: 'met' });
  assert.deepEqual(l.points['toy-grid'], { before: 65, after: 63, delta: -2 });
});

test('verified entries, and assumed ones the route does not use, give no lever', () => {
  const p = { ...profile, funds: { amount: 1, currency: 'ZZD', state: 'assumed' } };
  assert.deepEqual(runLevers(pack, p, dates).map((l) => l.id), ['masters']);
});

test('an assumed entry deep inside a section is found and removed', () => {
  // A stand-in country rule: a relative there counts as language level 9.
  const relativeCounts = (facts) => (facts.get('profile.family')?.value.relatives.length
    ? new Map(facts).set('zz.language.level', { value: 9, state: 'assumed' }) : facts);
  const p = { ...withLevel(6), family: { relatives: [{ kind: 'sibling', state: 'assumed' }] } };
  const l = lever('without:family/relatives/0', p, { ...pack, resolvers: [...pack.resolvers, relativeCounts] });
  assert.deepEqual(l.eligibility, { before: 'met', after: 'not_met' });
  assert.equal(l.points['toy-grid'].delta, -30);
});

test('the profile is not changed', () => {
  const p = withLevel(9, { state: 'planned' });
  const before = JSON.stringify(p);
  runLevers(pack, p, dates);
  assert.equal(JSON.stringify(p), before);
});
