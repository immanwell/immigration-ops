import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runClocks } from './clocks.mjs';
import { loadPack } from './pack.mjs';

const root = fileURLToPath(new URL('./testdata/routes', import.meta.url));
const dates = { asOf: '2026-12-01', today: '2026-12-01' };
let pack;
let profile;
before(async () => {
  pack = await loadPack(root, 'zz/toy');
  profile = pack.fixtures['eligible.yml'].profile;
});

const person = (date_of_birth) => ({ date_of_birth, partner_accompanying: false });
const level = (overall) => [{ ...profile.languages[0], scores: { overall } }];

test('a birthday that costs points is found on the day', () => {
  // 35 until 10 April 2027, then the lower age band.
  assert.deepEqual(runClocks(pack, { ...profile, person: person('1991-04-10') }, dates), [
    { as_of: '2027-04-10', reason: 'birthday', facts: ['person.age'], notes: [], eligibility: 'met', requirements: [],
      points: { 'toy-grid': { total: 57, delta: -6 } } }]);
});

test('a profile whose results do not change has no clocks', () => {
  assert.deepEqual(runClocks(pack, profile, dates), []);
});

test('a job still held reaches a band on the exact day', () => {
  const p = { ...profile, languages: level(7),
    experience: [{ start: '2024-06-01', hours_per_week: 40 }] };
  // Three full years are complete at the end of 31 May 2027.
  assert.deepEqual(runClocks(pack, p, dates), [
    { as_of: '2027-05-31', reason: 'profile', facts: ['experience.years'], notes: [], eligibility: 'met', requirements: [],
      points: { 'toy-grid': { total: 59, delta: 5 } } }]);
});

test('a degree still to come counts from the day it is completed', () => {
  const p = { ...profile, education: [...profile.education,
    { level: 'master', completed: '2027-06-30', state: 'planned' }] };
  const [clock, ...rest] = runClocks(pack, p, dates);
  assert.equal(rest.length, 0);
  assert.equal(clock.as_of, '2027-06-30');
  assert.equal(clock.reason, 'profile');
  assert.ok(clock.facts.includes('education.highest_level'));
  assert.equal(clock.points['toy-grid'].delta, 2);
});

test('a test that expires is found, and the answer becomes unknown', () => {
  const [toyResolver] = pack.resolvers;
  const expiring = { ...pack, resolvers: [(facts, ctx) => (ctx.asOf > '2028-01-15' ? facts : toyResolver(facts, ctx))] };
  const [clock] = runClocks(expiring, profile, dates);
  assert.deepEqual([clock.as_of, clock.reason, clock.facts, clock.eligibility],
    ['2028-01-16', 'profile', ['zz.language.level'], 'unknown']);
});

test('only the facts that caused a change are named, with their reasons', () => {
  const [toyResolver] = pack.resolvers;
  const expired = (facts) => new Map(facts).set('zz.language.level', { value: undefined, state: 'missing', reason: 'expired' });
  const expiring = { ...pack, resolvers: [(facts, ctx) => (ctx.asOf > '2028-01-15' ? expired(facts) : toyResolver(facts, ctx))] };
  // Still employed, so the years of work change every day, this one included.
  const p = { ...profile, experience: [{ start: '2020-01-01', hours_per_week: 40 }] };
  const [clock] = runClocks(expiring, p, dates);
  assert.deepEqual([clock.as_of, clock.facts, clock.notes], ['2028-01-16', ['zz.language.level'], ['expired']]);
});

test('a rule that ends is found the day after its last day', () => {
  const route = structuredClone(pack.route);
  route.requirements[0].effective_until = '2027-03-31';
  route.requirements[1].rule.value = 10;
  assert.deepEqual(runClocks({ ...pack, route }, { ...profile, languages: level(6) }, dates), [
    { as_of: '2027-04-01', reason: 'rule-date', facts: [], notes: [], eligibility: 'met', requirements: [],
      points: { 'toy-grid': { total: 33, delta: 0 } } }]);
});

test('several changes come in date order, each against the one before', () => {
  const p = { ...profile, person: person('1991-04-10'), languages: level(7),
    experience: [{ start: '2024-04-20', hours_per_week: 40 }] };
  assert.deepEqual(runClocks(pack, p, dates).map((c) => [c.as_of, c.points['toy-grid'].total, c.points['toy-grid'].delta]),
    [['2027-04-10', 48, -6], ['2027-04-19', 53, 5]]);
});

test('nothing past the horizon is reported', () => {
  const p = { ...profile, person: person('1991-04-10') };
  assert.deepEqual(runClocks(pack, p, { ...dates, months: 4 }), []);
  assert.equal(runClocks(pack, p, { ...dates, months: 5 }).length, 1);
});
