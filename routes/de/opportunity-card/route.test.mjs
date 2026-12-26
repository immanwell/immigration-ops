import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runClocks } from '../../../engine/clocks.mjs';
import { evaluateRoute } from '../../../engine/evaluate.mjs';
import { runLevers } from '../../../engine/levers.mjs';
import { loadPack } from '../../../engine/pack.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dates = { asOf: '2026-12-26', today: '2026-12-26' };
let pack;
let edge; // six points, on the last day before turning 35
before(async () => {
  pack = await loadPack(root, 'de/opportunity-card');
  edge = pack.fixtures['edge-six-points.yml'].profile;
});
const run = (profile, opts = dates) => evaluateRoute(pack, profile, opts);
const points = (profile, opts) => run(profile, opts).points['opportunity-points'].total;
const statuses = (profile, opts) => Object.fromEntries(run(profile, opts).eligibility.requirements.map((r) => [r.id, r.status]));
const studied = (more) => [{ ...edge.education[0], ...more }];
const german = (level) => ({ test: 'goethe', language: 'de', date: '2026-02-01', level });

test('a skilled worker needs no points, no language and no proof from home', () => {
  const bare = { ...edge, languages: [], experience: [] };
  const full = statuses({ ...bare, education: studied({ recognition: { DE: 'full' }, recognised_where_earned: false }) });
  assert.deepEqual(full, { points: 'met', qualification: 'met', language: 'met', livelihood: 'met' });
  assert.equal(run({ ...bare, education: studied({ level: 'post-secondary-2y', recognition: { DE: 'full' } }) }).eligibility.status, 'met');
});

test('anyone else needs the points, the qualification and the language', () => {
  assert.equal(run(edge).eligibility.status, 'met');
  assert.deepEqual(statuses({ ...edge, education: studied({ recognised_where_earned: false }) }).qualification, 'not_met');
  const withoutEnglish = statuses({ ...edge, languages: [] });
  assert.deepEqual([withoutEnglish.points, withoutEnglish.language], ['not_met', 'not_met']);
  assert.equal(run({ ...edge, languages: [] }).eligibility.status, 'not_met');
});

test('English at B2 is enough for the language, and B1 is not', () => {
  const language = (level) => statuses({ ...edge, languages: [{ ...edge.languages[0], level }] }).language;
  assert.deepEqual([language('B1'), language('B2')], ['not_met', 'met']);
  assert.equal(statuses({ ...edge, languages: [german('A1')] }).language, 'met');
});

test('not knowing whether Germany recognises a degree is unknown, not a no', () => {
  const unsure = { ...edge, languages: [], education: studied({ recognition: undefined }) };
  assert.deepEqual(statuses(unsure), { points: 'unknown', qualification: 'met', language: 'unknown', livelihood: 'met' });
  assert.ok(run(unsure).eligibility.missing.includes('de.skilled_worker.degree'));
});

test('age points end the day before the birthday', () => {
  const age = (asOf) => run(edge, { ...dates, asOf }).points['opportunity-points'].lines.find((l) => l.id === 'age').points;
  // Born on 27 December 1991.
  assert.deepEqual(['2026-12-26', '2026-12-27', '2031-12-26', '2031-12-27'].map(age), [2, 1, 1, 0]);
});

test('German counts once, at the highest level, and adds to English', () => {
  const total = (...levels) => points({ ...edge, languages: [...edge.languages, ...levels.map(german)] }) - points(edge);
  assert.deepEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => total(l)), [0, 1, 2, 3, 3, 3]);
  assert.equal(total('A2', 'B1'), 2);
  const english = (level) => points({ ...edge, languages: [{ ...edge.languages[0], level }] });
  assert.deepEqual([english('B2'), english('C1'), english('C2')], [5, 6, 6]);
});

test('five years of work give three points and never five', () => {
  const years = (start) => run({ ...edge, experience: [{ ...edge.experience[0], start, end: '2026-12-26' }] })
    .points['opportunity-points'].lines.find((l) => l.id === 'experience').points;
  assert.deepEqual(['2025-01-01', '2024-12-27', '2021-12-28', '2021-12-27', '2015-01-01'].map(years), [0, 2, 2, 3, 3]);
});

test('a finding of partial recognition gives points and replaces the proof from home', () => {
  const partial = { ...edge, education: studied({ recognition: { DE: 'partial' }, recognised_where_earned: false }) };
  assert.equal(points(partial), points(edge) + 4);
  assert.equal(statuses(partial).qualification, 'met');
});

test('too little money is open, because the law accepts other proof', () => {
  const money = (amount, more) => statuses({ ...edge, funds: { amount, currency: 'EUR' }, ...more }).livelihood;
  assert.deepEqual([money(13092), money(13091), money(0)], ['met', 'unknown', 'unknown']);
  assert.equal(statuses(edge, { ...dates, asOf: '2027-01-01' }).livelihood, 'unknown');
});

test('the money is a yes only for one person living alone', () => {
  const money = (person) => statuses({ ...edge, person: { ...edge.person, ...person } }).livelihood;
  assert.equal(money({}), 'met');
  assert.equal(money({ family_size: 3 }), 'unknown'); // a single parent
  assert.equal(money({ family_size: undefined }), 'unknown');
  assert.equal(money({ marital_status: 'married', partner_accompanying: undefined, family_size: 4 }), 'unknown');
});

test('short training counts once a German authority has recognised it in part', () => {
  const profile = { ...edge, person: { ...edge.person, date_of_birth: '1995-04-04' }, experience: [], languages: [{ ...edge.languages[0], level: 'B2' }],
    education: studied({ level: 'post-secondary-1y', recognised_where_earned: false, recognition: { DE: 'partial' }, occupation: { DE: '7115' } }) };
  assert.equal(points(profile), 6);
  assert.equal(run(profile).eligibility.status, 'met');
});

test('part-time work gives points only on assumptions', () => {
  const profile = { ...edge, languages: [...edge.languages, german('B1')], experience: [{ ...edge.experience[0], start: '2021-01-01', end: null, hours_per_week: 15 }] };
  assert.equal(points(profile), 8);
  assert.equal(run({ ...profile, languages: [...edge.languages, german('A2')] }).points['opportunity-points'].assumed, true);
});

test('levers need a finished qualification to recognise', () => {
  const ids = (education) => runLevers(pack, { ...edge, education }, dates).map((l) => l.id).filter((id) => id.startsWith('recognised'));
  assert.deepEqual(ids([]), []);
  assert.deepEqual(ids(studied({ level: 'secondary' })), []);
  assert.deepEqual(ids(studied({})), ['recognised-in-part']);
});

test('a stay counts only when it is long enough, recent, lawful and in Germany', () => {
  const stay = (more) => points({ ...edge, stays: [{ country: 'DE', start: '2025-01-01', end: '2025-06-30', lawful: true, ...more }] }) - points(edge);
  assert.equal(stay({}), 1);
  assert.equal(stay({ end: '2025-06-29' }), 0);
  assert.equal(stay({ start: '2020-01-01', end: '2020-12-31' }), 0);
  assert.equal(stay({ lawful: false }), 0);
  assert.equal(stay({ country: 'AT' }), 0);
  const short = { country: 'DE', start: '2025-01-01', end: '2025-04-30', lawful: true };
  assert.equal(points({ ...edge, stays: [short, { ...short, start: '2025-08-01', end: '2025-11-30' }] }), points(edge));
  assert.throws(() => run({ ...edge, stays: [short, { ...short, end: '2024-01-01' }] }), /stays\/1\/end/);
});

test("a partner's point is open for a couple and closed for everyone else", () => {
  const line = (marital_status, partner_accompanying) => run({ ...edge, person: { ...edge.person, marital_status, partner_accompanying } })
    .points['opportunity-points'].lines.find((l) => l.id === 'partner').missing.length > 0;
  assert.deepEqual([line('married', true), line('married', false), line('common-law', true), line('single', false)], [true, false, true, false]);
  // Guidance 20b.1.1.12: not for an application inside Germany.
  const inGermany = run({ ...edge, person: { ...edge.person, marital_status: 'married', partner_accompanying: true, residence: 'DE' } });
  assert.deepEqual(inGermany.points['opportunity-points'].lines.find((l) => l.id === 'partner').missing, []);
});

test('each lever gives what the real thing would', () => {
  const base = { ...edge, languages: [] };
  const lever = (id) => runLevers(pack, base, dates).find((l) => l.id === id);
  const then = {
    'german-a2': { languages: [german('A2')] },
    'german-b1': { languages: [german('B1')] },
    'german-b2': { languages: [german('B2')] },
    'english-b2': { languages: [{ ...edge.languages[0], level: 'B2' }] },
    'english-c1': { languages: edge.languages },
    'recognised-in-part': { education: studied({ recognition: { DE: 'partial' } }) },
    'recognised-in-full': { education: studied({ recognition: { DE: 'full' } }) },
  };
  for (const [id, change] of Object.entries(then)) {
    const real = run({ ...base, ...change });
    const found = lever(id);
    if (!found) {
      assert.deepEqual([real.eligibility.status, points({ ...base, ...change })], [run(base).eligibility.status, points(base)], id);
      continue;
    }
    assert.equal(found.points['opportunity-points'].after, points({ ...base, ...change }), id);
    assert.equal(found.eligibility.after, real.eligibility.status, id);
  }
});

test('full recognition is shown even when it gives no points and the money is still open', () => {
  const unsure = { ...edge, funds: { amount: 0, currency: 'EUR' }, languages: [], education: studied({ recognition: undefined, recognised_where_earned: undefined }) };
  const found = runLevers(pack, unsure, dates).find((l) => l.id === 'recognised-in-full');
  assert.deepEqual(found.requirements.map((r) => [r.id, r.after]), [['points', 'met'], ['qualification', 'met'], ['language', 'met']]);
});

test('savings in another currency are converted with the person\'s own rate', () => {
  const funds = { amount: 3000000, currency: 'KES' };
  const livelihood = (equivalents) => run({ ...edge, funds: { ...funds, ...(equivalents && { equivalents }) } }).eligibility.requirements.find((r) => r.id === 'livelihood');
  assert.deepEqual([livelihood({ EUR: 20000 }).status, livelihood({ EUR: 20000 }).assumed], ['met', true]);
  assert.equal(livelihood().status, 'unknown');
});

test('the clocks show the birthday and the end of the published amount', () => {
  const [first, second] = runClocks(pack, edge, { ...dates, months: 2 });
  assert.deepEqual([first.as_of, first.reason, first.eligibility], ['2026-12-27', 'birthday', 'not_met']);
  // Already a no, and one more condition opens up when the year has no amount.
  assert.deepEqual([second.as_of, second.eligibility, second.requirements], ['2027-01-01', 'not_met', [{ id: 'livelihood', before: 'met', after: 'unknown' }]]);
  const skilled = runClocks(pack, pack.fixtures['skilled-worker.yml'].profile, { ...dates, months: 2 });
  assert.deepEqual([skilled[0].as_of, skilled[0].eligibility, skilled[0].notes], ['2027-01-01', 'unknown', ['amount_not_published']]);
});

test('years of work that slide out of the window are on the clock', () => {
  const profile = { ...edge, person: { ...edge.person, date_of_birth: '1990-04-04' }, experience: [{ ...edge.experience[0], start: '2020-01-01' }], education: studied({ occupation: { DE: '2411' } }), languages: [edge.languages[0], german('A2')] };
  assert.equal(points(profile), 6);
  const lost = runClocks(pack, profile, dates).find((c) => c.eligibility === 'not_met');
  assert.deepEqual([lost.as_of, lost.facts.includes('de.experience.related_years_in_7')], ['2027-01-01', true]);
});
