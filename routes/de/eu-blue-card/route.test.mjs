import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runClocks } from '../../../engine/clocks.mjs';
import { evaluateRoute, resolveFacts } from '../../../engine/evaluate.mjs';
import { runLevers } from '../../../engine/levers.mjs';
import { loadPack } from '../../../engine/pack.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dates = { asOf: '2026-12-26', today: '2026-12-26' };
let pack;
let base; // an old, recognised degree and an offer in marketing at the standard salary
let itWorker; // no degree
before(async () => {
  pack = await loadPack(root, 'de/eu-blue-card');
  base = pack.fixtures['standard-salary.yml'].profile;
  itWorker = pack.fixtures['it-without-degree.yml'].profile;
});
const run = (profile, asOf = dates.asOf) => evaluateRoute(pack, profile, { ...dates, asOf }).eligibility;
const status = (profile, id, asOf) => run(profile, asOf).requirements.find((r) => r.id === id).status;
const offer = (more, profile = base) => ({ ...profile, job_offers: [{ ...profile.job_offers[0], ...more }] });
const euros = (amount, per = 'year') => ({ amount, currency: 'EUR', per });
const fact = (profile, path) => resolveFacts(pack, profile, dates.asOf).get(path);

test('the lower salary is only for listed occupations, recent degrees and IT without a degree', () => {
  const low = { salary: euros(46000) };
  assert.equal(status(offer(low), 'salary'), 'not_met');
  assert.equal(status(offer({ ...low, occupation: { DE: '2512' } }), 'salary'), 'met');
  const degree = (completed) => ({ ...offer(low), education: [{ ...base.education[0], completed }] });
  assert.equal(status(degree('2023-12-26'), 'salary'), 'met');
  assert.equal(status(degree('2023-12-25'), 'salary'), 'not_met');
});

test('a recent degree has to be recognised too, and can come on top of an older one', () => {
  const two = (recognition) => ({ ...offer({ salary: euros(46000) }),
    education: [base.education[0], { level: 'master', completed: '2025-06-30', country: 'ZZ', recognition }] });
  assert.equal(status(two({ DE: 'full' }), 'salary'), 'met');
  assert.equal(status(two({ DE: 'none' }), 'salary'), 'not_met');
  assert.equal(status(two(undefined), 'salary'), 'unknown');
});

test('salary, occupation and length are judged on one offer, never pieced together', () => {
  const [good] = base.job_offers;
  const wellPaidButShort = { ...good, permanent: undefined, months: 5, salary: euros(90000) };
  const listedButBadlyPaid = { ...good, occupation: { DE: '2512' }, salary: euros(40000) };
  const longButLow = { ...good, salary: euros(46000) };
  const mixed = { ...base, job_offers: [wellPaidButShort, listedButBadlyPaid, longButLow] };
  assert.deepEqual([status(mixed, 'offer'), status(mixed, 'salary')], ['met', 'not_met']);
  assert.equal(run({ ...mixed, job_offers: [...mixed.job_offers, good] }).status, 'met');
});

test('IT work without a degree opens only IT jobs', () => {
  assert.equal(run(itWorker).status, 'met');
  assert.equal(run(itWorker).assumed, true); // the agency judges the level
  // A higher salary in another field does not help someone without a degree, even in a listed occupation.
  assert.equal(status(offer({ occupation: { DE: '2431' }, salary: euros(90000) }, itWorker), 'salary'), 'not_met');
  assert.equal(status(offer({ occupation: { DE: '2142' }, salary: euros(90000) }, itWorker), 'salary'), 'not_met');
  assert.equal(status(offer({ occupation: { DE: '1330' } }, itWorker), 'salary'), 'met');
});

test('IT work takes the place of a degree that is not recognised or does not fit', () => {
  const it = { ...itWorker, job_offers: [{ ...itWorker.job_offers[0], matches_qualification: false }] };
  const biology = { level: 'bachelor', completed: '2014-06-30', country: 'ZZ' };
  assert.equal(run({ ...it, education: [{ ...biology, recognition: { DE: 'none' } }] }).status, 'met');
  assert.equal(run({ ...it, education: [{ ...biology, recognition: { DE: 'full' } }] }).status, 'met');
  // The same offer without the IT work does not fit, and that is a no.
  assert.equal(run({ ...it, experience: [], education: [{ ...biology, recognition: { DE: 'full' } }] }).status, 'not_met');
});

test('a programme that may equal a degree is open, not a no', () => {
  const training = (more) => run({ ...base, education: [{ level: 'post-secondary-3y', completed: '2014-06-30', country: 'ZZ', recognition: { DE: 'full' }, ...more }] }).status;
  assert.deepEqual([training({}), training({ equals_degree: true }), training({ equals_degree: false })], ['unknown', 'met', 'not_met']);
});

test('the report says that the right of a recent degree runs out', () => {
  const recent = { ...base, education: [{ ...base.education[0], completed: '2024-06-30' }] };
  assert.equal(fact(recent, 'de.skilled_worker.recent_degree').reason, 'recent_degree_runs_out');
  assert.equal(fact(base, 'de.skilled_worker.recent_degree').value, false);
});

test('the three years of IT work are in IT, recent, and never fewer', () => {
  const years = (more) => status({ ...itWorker, experience: [{ ...itWorker.experience[0], ...more }] }, 'qualification');
  assert.equal(years({ start: '2023-12-28' }), 'not_met');
  assert.equal(years({ occupation: { DE: '2431' } }), 'not_met');
  assert.equal(years({ occupation: undefined }), 'unknown');
  // Four years of work, of which only two and a half are in the last seven.
  assert.equal(years({ start: '2018-06-27', end: '2022-06-26' }), 'not_met');
  const freelance = { ...itWorker, experience: [{ ...itWorker.experience[0], self_employed: true }] };
  assert.deepEqual([fact(freelance, 'de.experience.it_years_in_7').value, fact(freelance, 'de.experience.it_years_in_7').reason], [3, 'self_employment_not_addressed']);
});

test('an offer has to be in Germany, last six months and fit', () => {
  const suits = (more) => status(offer(more), 'offer');
  assert.equal(suits({ permanent: undefined, months: 6 }), 'met');
  assert.equal(suits({ permanent: undefined, months: 5.9 }), 'not_met');
  assert.equal(suits({ permanent: undefined, lasts_a_year: true }), 'met');
  assert.equal(suits({ country: 'AT' }), 'not_met');
  assert.equal(suits({ matches_qualification: false }), 'not_met');
  for (const unsaid of ['permanent', 'matches_qualification', 'country']) assert.equal(suits({ [unsaid]: undefined }), 'unknown', unsaid);
  const { job_offers, ...silent } = base;
  assert.equal(status(silent, 'offer'), 'unknown');
});

test('what an offer does not say leaves the salary open', () => {
  assert.equal(status(offer({ salary: undefined }), 'salary'), 'unknown');
  assert.equal(status(offer({ salary: { amount: 9000000, currency: 'KES', per: 'year' } }), 'salary'), 'unknown');
  const converted = offer({ salary: { amount: 9000000, currency: 'KES', per: 'year', equivalents: { EUR: 60000 } } });
  assert.deepEqual([run(converted).status, run(converted).assumed], ['met', true]);
  // No occupation matters only below the standard salary.
  assert.equal(status(offer({ occupation: undefined }), 'salary'), 'met');
  assert.equal(status(offer({ occupation: undefined, salary: euros(46000) }), 'salary'), 'unknown');
});

test('a monthly salary counts twelve times', () => {
  const monthly = (amount) => status(offer({ occupation: { DE: '2512' }, salary: euros(amount, 'month') }), 'salary');
  assert.deepEqual([monthly(3827.85), monthly(3827.84)], ['met', 'not_met']);
});

test('part-time pay is taken as it is and not scaled up', () => {
  assert.equal(status(offer({ hours_per_week: 20, salary: euros(30000) }), 'salary'), 'not_met');
  assert.equal(status(offer({ hours_per_week: 20 }), 'salary'), 'met');
});

test('the limits rise on 1 January, and the clocks say so', () => {
  assert.equal(status(base, 'salary', '2026-12-31'), 'met');
  assert.equal(status(base, 'salary', '2027-01-01'), 'not_met');
  assert.equal(status(offer({ salary: euros(53100) }), 'salary', '2027-01-01'), 'met');
  assert.equal(status(base, 'salary', '2028-01-01'), 'unknown');
  const [first] = runClocks(pack, base, { ...dates, months: 2 });
  assert.deepEqual([first.as_of, first.eligibility, first.facts], ['2027-01-01', 'not_met', ['de.offer.at_standard']]);
});

test('the limits of the next year are shown once they are known', () => {
  const amounts = (asOf) => run(base, asOf).requirements.find((r) => r.id === 'salary').amounts.map((a) => a.value);
  assert.deepEqual(amounts('2026-12-26'), [50700, 45934.2, 53100, 48108.6]);
  assert.deepEqual(amounts('2027-01-01'), [53100, 48108.6, null, null]);
});

test('without an offer, the levers show what one would do', () => {
  const none = { ...base, job_offers: [] };
  const levers = Object.fromEntries(runLevers(pack, none, dates).map((l) => [l.id, l.eligibility.after]));
  assert.deepEqual(levers, { 'offer-standard': 'met', 'offer-listed': 'met' });
  const noDegree = Object.fromEntries(runLevers(pack, { ...itWorker, job_offers: [] }, dates).map((l) => [l.id, l.eligibility.after]));
  assert.equal(noDegree['offer-it'], 'met');
});

test('looking a degree up shows what it would settle', () => {
  const unsure = pack.fixtures['degree-not-looked-up.yml'].profile;
  const found = runLevers(pack, unsure, dates).find((l) => l.id === 'recognised-degree');
  assert.deepEqual(found.eligibility, { before: 'unknown', after: 'met' });
  // A school certificate or training is not a degree that could be recognised as one.
  for (const level of ['secondary', 'post-secondary-2y']) {
    const other = { ...unsure, education: [{ ...unsure.education[0], level }] };
    assert.equal(runLevers(pack, other, dates).some((l) => l.id === 'recognised-degree'), false, level);
  }
});
