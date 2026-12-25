import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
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
const crs = (languages) => evaluateRoute(pack, { ...base, languages }, dates).points.crs.total;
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

test('unstated permission to work in Canada never gives a certain yes', () => {
  const person = { ...base.person, date_of_birth: '1986-06-15' };
  const inCanada = { ...base.experience[0], country: 'CA' };
  const at = (job) => evaluateRoute(pack, { ...base, person, languages: [english([7, 7, 7, 7], FIRST)], experience: [job] }, dates).eligibility;
  assert.deepEqual([at(inCanada).status, at(inCanada).assumed], ['met', true]);
  assert.equal(at({ ...inCanada, authorised: false }).status, 'not_met');
});

test('only rounds this program could enter are compared', () => {
  const { draws } = evaluateRoute(pack, base, dates).competitiveness;
  assert.ok(draws.every((d) => !/^(Canadian Experience Class|Provincial Nominee)/.test(d.category)));
  assert.equal(draws.find((d) => d.date === '2024-04-23').older_scoring, true);
  assert.equal(draws.find((d) => d.date === '2026-12-16').older_scoring, false);
});
