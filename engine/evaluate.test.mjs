import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { evaluateRoute } from './evaluate.mjs';
import { loadPack } from './pack.mjs';

const root = fileURLToPath(new URL('./testdata/routes', import.meta.url));
const dates = { asOf: '2026-12-01', today: '2026-12-01' };
let pack;
let profile;
before(async () => {
  pack = await loadPack(root, 'zz/toy');
  profile = pack.fixtures['eligible.yml'].profile;
});

/** The toy pack with its route changed. */
function packWith(change, extra = {}) {
  const route = structuredClone(pack.route);
  change(route);
  return { ...pack, route, ...extra };
}
const requirement = (result, id) => result.eligibility.requirements.find((r) => r.id === id);

test('an eligible profile gets one full result', () => {
  const r = evaluateRoute(pack, profile, dates);
  assert.equal(r.route, 'zz/toy');
  assert.equal(r.as_of, '2026-12-01');
  assert.deepEqual(r.pack, { verified: '2026-11-20', review_by: '2099-12-31', overdue: false });
  assert.deepEqual(r.availability, { status: 'active', in_effect: true });
  assert.equal(r.eligibility.status, 'met');
  assert.equal(r.eligibility.assumed, false);
  assert.deepEqual(requirement(r, 'lang-min'), { id: 'lang-min', label: 'Language level 7 or higher',
    source: 'toy-src', status: 'met', assumed: false, missing: [] });
  assert.equal(r.points['toy-grid'].total, 63);
  assert.equal(r.competitiveness, null);
});

test('every fixture gives the result worked out by hand', () => {
  for (const [name, fixture] of Object.entries(pack.fixtures)) {
    const r = evaluateRoute(pack, fixture.profile, { asOf: fixture.as_of, today: fixture.as_of });
    assert.equal(r.eligibility.status, fixture.expect.eligibility, name);
    for (const [id, total] of Object.entries(fixture.expect.points)) assert.equal(r.points[id].total, total, name);
    for (const [id, status] of Object.entries(fixture.expect.requirements)) {
      assert.equal(requirement(r, id).status, status, `${name} ${id}`);
    }
  }
});

test('a pack past its review date still evaluates and says so', () => {
  const fresh = evaluateRoute(pack, profile, dates);
  const old = packWith((r) => { r.review_by = '2026-12-01'; });
  assert.equal(evaluateRoute(old, profile, dates).pack.overdue, false);
  const late = evaluateRoute(old, profile, { ...dates, today: '2026-12-02' });
  assert.equal(late.pack.overdue, true);
  assert.deepEqual(late.eligibility, fresh.eligibility);
  assert.deepEqual(late.points, fresh.points);
});

test('an overdue shared file makes the route overdue', () => {
  const shared = { tables: { review_by: '2026-11-30' } };
  assert.deepEqual(evaluateRoute({ ...pack, shared }, profile, dates).pack,
    { verified: '2026-11-20', review_by: '2026-11-30', overdue: true });
});

test('looking ahead does not make a pack overdue, because only today counts', () => {
  const soon = packWith((r) => { r.review_by = '2027-01-01'; });
  assert.equal(evaluateRoute(soon, profile, { asOf: '2028-12-01', today: '2026-12-01' }).pack.overdue, false);
});

test('a profile without languages is unknown and names what is missing', () => {
  const { languages, ...rest } = profile;
  const r = evaluateRoute(pack, rest, dates);
  assert.equal(r.eligibility.status, 'unknown');
  assert.deepEqual(r.eligibility.missing, ['zz.language.level']);
  assert.deepEqual(requirement(r, 'lang-min').missing, ['zz.language.level']);
  // 33 points so far, and the language could still add the rest.
  assert.equal(requirement(r, 'grid-min').status, 'unknown');
});

test('an empty profile is unknown and never throws', () => {
  assert.equal(evaluateRoute(pack, {}, dates).eligibility.status, 'unknown');
});

test('a planned test makes the result rest on an assumption', () => {
  const planned = { ...profile, languages: [{ ...profile.languages[0], state: 'planned' }] };
  const r = evaluateRoute(pack, planned, dates);
  assert.equal(r.eligibility.status, 'met');
  assert.equal(r.eligibility.assumed, true);
});

test('overrides replace facts after the country has worked out its own', () => {
  const r = evaluateRoute(pack, profile, { ...dates, overrides: { 'zz.language.level': 6 } });
  assert.equal(r.eligibility.status, 'not_met');
  assert.equal(r.points['toy-grid'].total, 33);
});

test('a requirement counts only between its dates, both days included', () => {
  const ending = packWith((r) => { r.requirements[0].effective_until = '2026-06-30'; });
  const starting = packWith((r) => { r.requirements[0].effective_from = '2027-01-01'; });
  const has = (p, asOf) => requirement(evaluateRoute(p, profile, { ...dates, asOf }), 'lang-min') !== undefined;
  assert.equal(has(ending, '2026-06-01'), true);
  assert.equal(has(ending, '2026-06-30'), true);
  assert.equal(has(ending, '2026-12-01'), false);
  assert.equal(has(starting, '2026-12-31'), false);
  assert.equal(has(starting, '2027-01-01'), true);
});

test('with no requirement in effect the answer is unknown, never met', () => {
  const none = packWith((r) => { for (const q of r.requirements) q.effective_from = '2030-01-01'; });
  assert.equal(evaluateRoute(none, profile, dates).eligibility.status, 'unknown');
});

test('a requirement can show the amount it asks for, or that it is not known', () => {
  const amount = { label: 'Money to show', fact: 'zz.money', currency: 'ZZD' };
  const asking = packWith((r) => { r.requirements[0].amounts = [amount]; });
  const shown = (overrides) => requirement(evaluateRoute(asking, profile, { ...dates, overrides }), 'lang-min').amounts[0];
  assert.deepEqual(shown({ 'zz.money': 500 }), { label: 'Money to show', value: 500, currency: 'ZZD' });
  assert.equal(shown({}).value, null);
  assert.equal('amounts' in requirement(evaluateRoute(asking, profile, dates), 'grid-min'), false);
});

test('a closed route still evaluates and carries its status and dates', () => {
  const closed = evaluateRoute(packWith((r) => { r.status = 'closed'; }), profile, dates);
  assert.deepEqual(closed.availability, { status: 'closed', in_effect: true });
  assert.equal(closed.eligibility.status, 'met');
  const later = evaluateRoute(packWith((r) => { r.effective_from = '2027-01-01'; }), profile, dates);
  assert.equal(later.availability.in_effect, false);
});

test('the score is set against the three newest draws of each category the route can enter', () => {
  const draw = (date, category, cutoff) => ({ number: 1, date, category, cutoff, source: 'draws-src' });
  const category = (label, open_to, condition) => ({ label, open_to, ...(condition && { condition }), source: 'draws-src' });
  const shared = { draws: {
    categories: { general: category('General', ['toy', 'other']), trades: category('Trades', ['toy'], 'A trade'), closed: category('Closed', ['other']) },
    draws: [
      draw('2026-08-01', 'general', 50), draw('2026-11-01', 'general', 65), draw('2026-09-01', 'general', 60),
      draw('2026-10-01', 'general', 63), draw('2026-10-15', 'trades', 40), draw('2026-12-20', 'general', 10),
      draw('2026-11-20', 'closed', 5)] } };
  const drawn = packWith((r) => {
    r.competitiveness = { kind: 'draw-cutoffs', grid: 'toy-grid', draws: 'draws', program: 'toy' };
  }, { shared });
  const { competitiveness } = evaluateRoute(drawn, profile, dates);
  assert.equal(competitiveness.grid, 'toy-grid');
  assert.equal(competitiveness.score, 63);
  assert.deepEqual(competitiveness.missing, []);
  // Newest first, nothing from after the date being evaluated, and nothing closed to the route.
  assert.deepEqual(competitiveness.draws.map((d) => [d.date, d.category, d.cutoff, d.margin]), [
    ['2026-11-01', 'General', 65, -2], ['2026-10-15', 'Trades', 40, 23],
    ['2026-10-01', 'General', 63, 0], ['2026-09-01', 'General', 60, 3]]);
  assert.equal(competitiveness.draws[0].source, 'draws-src');
  assert.deepEqual(competitiveness.draws.slice(0, 2).map((d) => d.condition), [null, 'A trade']);
  assert.ok(competitiveness.draws.every((d) => d.older_scoring === false));
  const changed = { draws: { ...shared.draws, scoring_changed: { date: '2026-10-15', source: 'draws-src' } } };
  assert.deepEqual(evaluateRoute({ ...drawn, shared: changed }, profile, dates).competitiveness.draws.map((d) => d.older_scoring),
    [false, false, true, true]);

  const { languages, ...rest } = profile;
  assert.deepEqual(evaluateRoute(drawn, rest, dates).competitiveness.missing, ['zz.language.level']);
});

test('conditions the engine cannot check are listed with every result', () => {
  const extra = [{ id: 'health', label: 'Pass a medical exam', source: 'toy-src' }];
  assert.deepEqual(evaluateRoute(packWith((r) => { r.not_checked = extra; }), profile, dates).eligibility.not_checked, extra);
  assert.deepEqual(evaluateRoute(pack, profile, dates).eligibility.not_checked, []);
});

test('neither the pack nor the profile is changed', () => {
  const before = JSON.stringify([pack.route, pack.grids, profile]);
  evaluateRoute(pack, profile, { ...dates, overrides: { 'person.age': 50 } });
  assert.equal(JSON.stringify([pack.route, pack.grids, profile]), before);
});
