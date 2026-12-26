import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { buildFacts, getFact } from '../../../engine/facts.mjs';
import { prepareProfile, validateProfile } from '../../../engine/profile.mjs';
import resolve from './resolvers.mjs';
import { salaryLimit } from './facts/amounts.mjs';

const read = (name) => parse(readFileSync(new URL(`./${name}.yml`, import.meta.url), 'utf8'));
const shared = Object.fromEntries(['yearly-amounts', 'qualifications', 'language', 'job-offers'].map((n) => [n, read(n)]));
const facts = (profile, asOf = '2026-12-26') => {
  assert.deepEqual(validateProfile(profile), []);
  return resolve(buildFacts(profile, { asOf }), { shared, asOf });
};
const fact = (profile, path, asOf) => getFact(facts(profile, asOf), path);
const MISSING = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });
const YES = { value: true, state: 'verified' };
const NO = { value: false, state: 'verified' };

const degree = (more) => ({ level: 'bachelor', completed: '2018-06-30', country: 'GH', ...more });
const job = (more) => ({ start: '2020-01-01', end: null, hours_per_week: 40, paid: true, self_employed: false, matches_qualification: true, ...more });

// ---- Amounts --------------------------------------------------------------------------------

test('the amounts follow the calendar year', () => {
  const standard = (asOf) => fact({}, 'de.amounts.blue_card_standard', asOf).value;
  assert.equal(standard('2026-12-31'), 50700);
  assert.equal(standard('2027-01-01'), 53100); // 50 percent of 106,200
  assert.equal(fact({}, 'de.amounts.blue_card_lower', '2027-01-01').value, 48108.6); // 45.3 percent
  assert.equal(fact({}, 'de.amounts.over_45', '2026-06-01').value, 55770); // 55 percent of 101,400
  assert.equal(fact({}, 'de.amounts.experienced_worker', '2026-06-01').value, 45630); // 45 percent
});

test('a year with no published amount is unknown, never the year before', () => {
  assert.deepEqual(fact({}, 'de.amounts.blue_card_standard', '2028-01-01'), MISSING('amount_not_published'));
  assert.equal(fact({}, 'de.amounts.living_costs_month', '2026-12-31').value, 1091);
  assert.deepEqual(fact({}, 'de.amounts.living_costs_month', '2027-01-01'), MISSING('amount_not_published'));
});

test('share and ceiling give the salaries the ministry announced', () => {
  const amounts = shared['yearly-amounts'];
  let compared = 0;
  for (const [year, { source, ...limits }] of Object.entries(amounts.published)) {
    for (const [name, amount] of Object.entries(limits)) {
      assert.equal(salaryLimit(amounts, name, year), amount, `${name} ${year}`);
      compared += 1;
    }
  }
  assert.ok(compared >= 2);
});

// ---- Qualifications -------------------------------------------------------------------------

test('a skilled worker has a German qualification or a fully recognised one', () => {
  const academic = (more) => fact({ education: [degree(more)] }, 'de.skilled_worker.degree');
  assert.deepEqual(academic({ recognition: { DE: 'full' } }), YES);
  assert.deepEqual(academic({ recognition: { DE: 'partial' } }), NO);
  assert.deepEqual(academic({ recognition: { DE: 'none' } }), NO);
  assert.deepEqual(academic({ country: 'DE' }), YES);
  assert.deepEqual(academic({}), MISSING('recognition_not_stated'));
  // What another country says about it is no answer for Germany.
  assert.deepEqual(academic({ recognition: { AT: 'full' }, credential_assessment: '2026-01-01' }), MISSING('recognition_not_stated'));
  assert.deepEqual(academic({ recognition: { DE: 'full' }, state: 'assumed' }), { value: true, state: 'assumed' });
});

test('training of two years or more is the other kind of skilled worker', () => {
  const both = (more) => {
    const f = facts({ education: [degree({ recognition: { DE: 'full' }, ...more })] });
    return ['degree', 'vocational'].map((kind) => getFact(f, `de.skilled_worker.${kind}`).value);
  };
  assert.deepEqual(both({ level: 'post-secondary-2y' }), [false, true]);
  assert.deepEqual(both({ level: 'post-secondary-1y' }), [false, false]);
  assert.deepEqual(both({ level: 'secondary' }), [false, false]);
  assert.deepEqual(both({ level: 'master' }), [true, false]);
});

test('an unfinished qualification does not count, and one without a date is unknown', () => {
  const recognised = { recognition: { DE: 'full' } };
  assert.deepEqual(fact({ education: [degree({ ...recognised, completed: null })] }, 'de.skilled_worker.degree'), NO);
  assert.deepEqual(fact({ education: [degree({ ...recognised, completed: '2026-12-27' })] }, 'de.skilled_worker.degree'), NO);
  assert.deepEqual(fact({ education: [degree({ ...recognised, completed: '2026-12-26' })] }, 'de.skilled_worker.degree'), YES);
  assert.deepEqual(fact({ education: [] }, 'de.skilled_worker.degree'), NO);
  assert.deepEqual(fact({}, 'de.skilled_worker.degree'), MISSING());
});

test('the weaker test asks only about the state where it was earned', () => {
  const accepted = (more) => fact({ education: [degree(more)] }, 'de.qualification.accepted');
  assert.deepEqual(accepted({ recognised_where_earned: true }), YES);
  assert.deepEqual(accepted({ recognised_where_earned: false }), NO);
  assert.deepEqual(accepted({}), MISSING('home_recognition_not_stated'));
  assert.deepEqual(accepted({ level: 'post-secondary-1y', recognised_where_earned: true }), NO);
});

test('recognition in part and the listed occupation groups are facts of their own', () => {
  const of = (more, path) => fact({ education: [degree(more)] }, path);
  assert.deepEqual(of({ recognition: { DE: 'partial' } }, 'de.qualification.partly_recognised'), YES);
  assert.deepEqual(of({ recognition: { DE: 'full' } }, 'de.qualification.partly_recognised'), NO);
  assert.deepEqual(of({ country: 'DE' }, 'de.qualification.partly_recognised'), NO);
  const listed = (code) => of({ occupation: { DE: code } }, 'de.qualification.shortage_group').value;
  // 25 and 222 are on the list. 24 and 223 are not.
  assert.deepEqual(['2513', '2221', '2411', '2230', '1330', '1340', '1311'].map(listed), [true, true, false, false, true, true, false]);
  assert.deepEqual(of({}, 'de.qualification.shortage_group'), MISSING('occupation_of_study_not_stated'));
  assert.throws(() => of({ occupation: { DE: '25' } }, 'de.qualification.shortage_group'), /education\/0.*four-digit ISCO/);
});

// ---- Experience -----------------------------------------------------------------------------

const related = (jobs, years = 5, education = [degree()]) => fact({ education, experience: jobs }, `de.experience.related_years_in_${years}`);

test('only work after the qualification and inside the window counts', () => {
  // Seven years at work, five of them in each window at most.
  assert.deepEqual(related([job({ start: '2019-01-01' })]), { value: 5, state: 'verified' });
  assert.equal(related([job({ start: '2019-12-27' })], 7).value, 7);
  // The degree came in the middle: 2024-12-27 to 2026-12-26 is two years.
  assert.equal(related([job()], 5, [degree({ completed: '2024-12-27' })]).value, 2);
  assert.equal(related([job({ end: '2024-12-27' })], 5, [degree({ completed: '2024-12-27' })]).value, 0);
  // The first qualification starts the clock, not the latest one.
  assert.equal(related([job()], 5, [degree({ level: 'master', completed: '2025-06-30' }), degree()]).value, 5);
  assert.deepEqual(related([job()], 5, []), { value: 0, state: 'verified' });
});

test('two jobs at once are not two years in one', () => {
  const year = { start: '2025-01-01', end: '2025-12-31' };
  assert.equal(related([job(year), job(year)]).value, 1);
});

test('what the law does not mention is never a certain answer', () => {
  const year = { start: '2025-01-01', end: '2025-12-31' };
  const one = (more) => related([job({ ...year, ...more })]);
  assert.deepEqual(one({ self_employed: true }), { value: 1, state: 'assumed', reason: 'self_employment_not_addressed' });
  assert.deepEqual(one({ matches_qualification: undefined }), { value: 1, state: 'assumed', reason: 'relation_not_stated' });
  assert.deepEqual(one({ hours_per_week: undefined }), { value: 1, state: 'assumed', reason: 'hours_not_stated' });
  assert.deepEqual(one({ hours_per_week: 15 }), { value: 0.5, state: 'verified', reason: 'part_time_not_addressed', at_least: true });
  assert.deepEqual(one({ paid: false }), { value: 0, state: 'verified', reason: 'unpaid_work_unclear', at_least: true });
  assert.deepEqual(one({ matches_qualification: false }), { value: 0, state: 'verified' });
});

test('experience is unknown without the education it follows', () => {
  assert.deepEqual(fact({ experience: [job()] }, 'de.experience.related_years_in_5'), MISSING());
  assert.throws(() => related([job({ end: '2019-01-01' })]), /experience\/0\/end/);
});

// ---- Languages ------------------------------------------------------------------------------

const german = (level, more) => ({ test: 'goethe', language: 'de', date: '2026-05-01', level, ...more });

test('the level on the certificate counts, from A1 to C2', () => {
  const level = (languages, name = 'german') => fact({ languages }, `de.language.${name}`);
  assert.deepEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => level([german(l)]).value), [1, 2, 3, 4, 5, 6]);
  assert.equal(level([german('A2'), german('B1')]).value, 3);
  assert.deepEqual(level([german('B1', { state: 'planned', date: null })]), { value: 3, state: 'planned' });
  assert.deepEqual(level([]), { value: 0, state: 'verified' });
  assert.deepEqual(level([german('B1')], 'english'), { value: 0, state: 'verified' });
  assert.throws(() => level([german('b1')]), /languages\/0\/level.*A1.*"b1"/);
});

test('scores are not turned into a level, and an unknown test is not "none"', () => {
  const ielts = { test: 'ielts-general', date: '2026-05-01', scores: { listening: 8, reading: 7, writing: 7, speaking: 7 } };
  assert.deepEqual(fact({ languages: [ielts] }, 'de.language.english'), MISSING('cefr_level_not_stated'));
  assert.equal(fact({ languages: [{ ...ielts, level: 'C1' }] }, 'de.language.english').value, 5);
  assert.deepEqual(fact({ languages: [ielts] }, 'de.language.german'), { value: 0, state: 'verified' });
  assert.deepEqual(fact({ languages: [{ test: 'goethe-b1', date: '2026-05-01', level: 'B1' }] }, 'de.language.german'), MISSING('test_language_not_stated'));
  // One result is known and another could be higher, so the known one is a minimum.
  assert.deepEqual(fact({ languages: [german('A2'), german(undefined)] }, 'de.language.german'),
    { value: 2, state: 'verified', reason: 'cefr_level_not_stated', at_least: true });
  assert.deepEqual(fact({ languages: [german('B1', { date: '2027-05-01' })] }, 'de.language.german'), MISSING('not_taken_yet'));
});

// ---- The profile ----------------------------------------------------------------------------

test('a profile written for Canada can be read for Germany', () => {
  for (const file of ['templates/profile.example.yml', 'examples/amara/profile.yml']) {
    const profile = parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));
    assert.doesNotThrow(() => facts(prepareProfile(profile)), file);
  }
});
