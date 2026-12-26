import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runClocks } from '../../../engine/clocks.mjs';
import { evaluateRoute } from '../../../engine/evaluate.mjs';
import { runLevers } from '../../../engine/levers.mjs';
import { loadPack } from '../../../engine/pack.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dates = { asOf: '2026-12-25', today: '2026-12-25' };
let pack;
let base;
before(async () => {
  pack = await loadPack(root, 'ca/express-entry-fsw');
  base = pack.fixtures['eligible-single.yml'].profile;
});

const ABILITIES = ['speaking', 'listening', 'reading', 'writing'];
/** A result at the lowest score for each level. */
function result(name, levels, more) {
  const rows = pack.shared['language-equivalency'].tests[name].levels;
  const scores = Object.fromEntries(ABILITIES.map((a, i) => [a, rows.find((r) => r.level === levels[i])[a]]));
  return { test: name, date: '2026-05-10', scores, ...more };
}
const english = (levels, more) => result('celpip-general', levels, more);
const french = (levels, more) => result('tef-canada', levels, { score_column: 'ancien-score', ...more });
const FIRST = { first_official_language: true };
const evaluated = (languages) => evaluateRoute(pack, { ...base, languages }, dates);
const crs = (languages) => evaluated(languages).points.crs.total;
const lever = (languages, id) => runLevers(pack, { ...base, languages }, dates).find((l) => l.id === id);

test('a language lever promises what the person would really gain', () => {
  const same = (n) => [n, n, n, n];
  const cases = [
    ['english-one-level', [english(same(8), FIRST)], [english(same(9), FIRST)]],
    ['french-one-level', [french(same(6), FIRST)], [french(same(7), FIRST)]],
    ['french-one-level', [french(same(6), FIRST), english(same(5))], [french(same(7), FIRST), english(same(5))]],
    ['english-one-level', [english(same(4), FIRST), french(same(8))], [english(same(5), FIRST), french(same(8))]],
    ['french', [english(same(9), FIRST)], [english(same(9), FIRST), french(same(7))]],
    ['french', [english(same(9), FIRST), french([9, 9, 9, 6])], [english(same(9), FIRST), french([9, 9, 9, 7])]],
    ['english', [french(same(8), FIRST)], [french(same(8), FIRST), english(same(7))]],
  ];
  for (const [id, now, then] of cases) {
    assert.equal(lever(now, id).points.crs.delta, crs(then) - crs(now), `${id} from ${JSON.stringify(now.map((l) => l.scores))}`);
  }
});

test('a lever for the other first language is not shown', () => {
  assert.equal(lever([english([8, 8, 8, 8], FIRST)], 'french-one-level'), undefined);
  assert.equal(lever([english([10, 10, 10, 10], FIRST)], 'english-one-level'), undefined);
});

test('someone with no complete result sees what a test would give', () => {
  const same = (n) => [n, n, n, n];
  const planned = { test: 'ielts-general', state: 'planned', date: null, first_official_language: true };
  const partly = { ...english(same(8), FIRST), scores: { ...english(same(8)).scores, writing: null } };
  const expired = english(same(8), { ...FIRST, date: '2020-01-01' });
  const cases = [
    ['english-first-7', [planned], [english(same(7), FIRST)]],
    ['english-first-9', [planned], [english(same(9), FIRST)]],
    ['english-first-9', [planned, french(same(7))], [english(same(9), FIRST), french(same(7))]],
    ['english-first-7', [partly], [english([8, 8, 8, 7], FIRST)]],
    ['english-first-9', [expired], [english(same(9), FIRST)]],
    ['english-first-9', [], [english(same(9), FIRST)]],
    ['french-first-7', [], [french(same(7), FIRST)]],
    ['french-first-9', [], [french(same(9), FIRST)]],
  ];
  for (const [id, now, then] of cases) {
    const found = lever(now, id);
    assert.ok(found, `${id} is shown for ${JSON.stringify(now)}`);
    assert.equal(found.points.crs.delta, crs(then) - crs(now), id);
    assert.deepEqual(found.eligibility, { before: 'unknown', after: evaluated(then).eligibility.status }, id);
  }
});

test('the levels for a first result are shown only when they apply', () => {
  const chose = (name) => [{ test: name, state: 'planned', date: null, first_official_language: true }];
  assert.equal(lever(chose('ielts-general'), 'french-first-7'), undefined);
  assert.equal(lever(chose('tef-canada'), 'english-first-7'), undefined);
  assert.ok(lever(chose('tef-canada'), 'french-first-7'));
  for (const id of ['english-first-7', 'english-first-9', 'french-first-9']) {
    assert.equal(lever([english([5, 5, 5, 5], FIRST)], id), undefined, id);
  }
});

test('a credential with an expected date starts to count on that day', () => {
  const studying = (completed) => ({ ...base, education: [...base.education, { level: 'master', completed, country: 'GH', state: 'planned' }] });
  const gain = (profile) => runClocks(pack, profile, dates).find((c) => c.facts.includes('ca.education.level'));
  const found = gain(studying('2027-06-30'));
  assert.equal(found.as_of, '2027-06-30');
  assert.ok(found.points.crs.delta > 0);
  assert.equal(gain(studying(null)), undefined);
});

test('unstated permission to work in Canada never gives a certain yes', () => {
  const person = { ...base.person, date_of_birth: '1986-06-15' };
  const inCanada = { ...base.experience[0], country: 'CA' };
  const at = (job) => evaluateRoute(pack, { ...base, person, languages: [english([7, 7, 7, 7], FIRST)], experience: [job] }, dates).eligibility;
  assert.deepEqual([at(inCanada).status, at(inCanada).assumed], ['met', true]);
  assert.equal(at({ ...inCanada, authorised: false }).status, 'not_met');
});

test('answers given for Germany change nothing here', () => {
  const answered = {
    ...base,
    education: base.education.map((e) => ({ ...e, recognition: { DE: 'partial' }, recognised_where_earned: true, occupation: { DE: '2513' } })),
    languages: base.languages.map((l) => ({ ...l, level: 'C1' })).concat({ test: 'goethe', language: 'de', date: '2026-05-01', level: 'B1' }),
    experience: base.experience.map((j) => ({ ...j, matches_qualification: true })),
    job_offers: [...(base.job_offers ?? []), { country: 'DE', salary: { amount: 60000, currency: 'EUR', per: 'year' }, permanent: true }],
  };
  assert.deepEqual(evaluateRoute(pack, answered, dates), evaluateRoute(pack, base, dates));
});

test('only rounds this program could enter are compared', () => {
  const { draws } = evaluateRoute(pack, base, dates).competitiveness;
  assert.ok(draws.every((d) => !/^(Canadian Experience Class|Provincial Nominee)/.test(d.category)));
  assert.equal(draws.find((d) => d.date === '2024-04-23').older_scoring, true);
  assert.equal(draws.find((d) => d.date === '2026-12-16').older_scoring, false);
});
