import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, buildFacts, experienceYears, getFact, weakestState, withOverrides } from './facts.mjs';

const person = { date_of_birth: '1990-03-10' };
const job = (over) => ({ start: '2021-01-01', end: '2023-12-31', hours_per_week: 40, ...over });
const years = (experience, asOf = '2026-12-01') =>
  getFact(buildFacts({ person, experience }, { asOf }), 'experience.years');

test('ageOn handles the birthday boundary', () => {
  assert.equal(ageOn('1990-03-10', '2027-03-09'), 36);
  assert.equal(ageOn('1990-03-10', '2027-03-10'), 37);
});

test('ageOn handles a 29 February birth date', () => {
  assert.equal(ageOn('1992-02-29', '2027-02-28'), 34);
  assert.equal(ageOn('1992-02-29', '2027-03-01'), 35);
  assert.equal(ageOn('1992-02-29', '2028-02-29'), 36);
});

test('weakestState follows missing < planned < assumed < verified', () => {
  assert.equal(weakestState(['verified', 'assumed']), 'assumed');
  assert.equal(weakestState(['assumed', 'planned', 'verified']), 'planned');
  assert.equal(weakestState(['verified', 'missing']), 'missing');
  assert.equal(weakestState([]), 'missing');
});

test('a derived fact takes the weakest input state', () => {
  const f = buildFacts({ person,
    education: [{ level: 'bachelor', completed: '2014-06-01' },
      { level: 'master', completed: '2026-01-01', state: 'planned' }] },
  { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'education.highest_level'), { value: 'master', state: 'planned' });
  assert.deepEqual(getFact(f, 'education.credential_count'), { value: 2, state: 'planned' });
});

test('education completing after asOf is not counted', () => {
  const f = buildFacts({ person,
    education: [{ level: 'bachelor', completed: '2014-06-01' },
      { level: 'master', completed: '2026-01-01', state: 'planned' }] },
  { asOf: '2025-12-01' });
  assert.deepEqual(getFact(f, 'education.highest_level'), { value: 'bachelor', state: 'verified' });
  assert.deepEqual(getFact(f, 'education.credential_count'), { value: 1, state: 'verified' });
});

test('a lower credential does not weaken the state of the highest one', () => {
  const f = buildFacts({ person,
    education: [{ level: 'bachelor', completed: '2014-06-01', state: 'assumed' },
      { level: 'master', completed: '2016-06-01' }] },
  { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'education.highest_level'), { value: 'master', state: 'verified' });
  assert.equal(getFact(f, 'education.credential_count').state, 'assumed');
});

test('education without a completion date is not counted as completed', () => {
  const f = buildFacts({ person, education: [{ level: 'master' }] }, { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'education.highest_level'),
    { value: undefined, state: 'missing', reason: 'not_completed' });
});

test('secondary school sets the level but is not a post-secondary credential', () => {
  const f = buildFacts({ person, education: [{ level: 'secondary', completed: '2008-12-01' }] },
    { asOf: '2026-12-01' });
  assert.equal(getFact(f, 'education.highest_level').value, 'secondary');
  assert.equal(getFact(f, 'education.credential_count').value, 0);
});

test('an absent section gives missing facts and does not throw', () => {
  const f = buildFacts({ person }, { asOf: '2026-12-01' });
  for (const path of ['education.highest_level', 'education.credential_count', 'experience.years',
    'funds.amount', 'profile.languages', 'person.partner_accompanying']) {
    assert.deepEqual(getFact(f, path), { value: undefined, state: 'missing' }, path);
  }
  assert.equal(getFact(buildFacts({}, { asOf: '2026-12-01' }), 'person.age').state, 'missing');
});

test('an empty experience list means none, which is not the same as unknown', () => {
  assert.deepEqual(years([]), { value: 0, state: 'verified' });
});

test('person and funds facts keep false and zero as real values', () => {
  const f = buildFacts({
    person: { ...person, citizenships: ['ZZ'], residence: 'ZZ', marital_status: 'single',
      partner_accompanying: false },
    funds: { amount: 0, currency: 'ZZD', state: 'assumed' } }, { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'person.partner_accompanying'), { value: false, state: 'verified' });
  assert.deepEqual(getFact(f, 'person.citizenships').value, ['ZZ']);
  assert.deepEqual(getFact(f, 'person.age'), { value: 36, state: 'verified' });
  assert.deepEqual(getFact(f, 'funds.amount'), { value: 0, state: 'assumed' });
  assert.deepEqual(getFact(f, 'funds.currency'), { value: 'ZZD', state: 'assumed' });
});

test('a partner section gives the partner\'s education and raw lists', () => {
  const languages = [{ test: 'zz-a', state: 'planned' }];
  const f = buildFacts({ person, partner: { education: [{ level: 'master', completed: '2016-06-01' }], languages } },
    { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'partner.education.highest_level'), { value: 'master', state: 'verified' });
  assert.deepEqual(getFact(f, 'partner.languages'), { value: languages, state: 'planned' });
  assert.equal(getFact(f, 'education.highest_level').state, 'missing');
  assert.equal(getFact(f, 'partner.experience').state, 'missing');
  assert.throws(() => buildFacts({ partner: { education: [{ level: 'phd' }] } }, { asOf: '2026-12-01' }), /partner\/education\/0/);
});

test('experience can be limited to the last so many years', () => {
  const entries = [job({ start: '2010-01-01', end: '2020-12-31' })];
  assert.equal(experienceYears(entries, '2026-12-31').value, 11);
  assert.equal(experienceYears(entries, '2026-12-31', { withinYears: 10 }).value, 4);
  assert.equal(experienceYears([job({ start: '2010-01-01', end: '2012-12-31' })], '2026-12-31', { withinYears: 10 }).value, 0);
});

test('raw lists are kept for country resolvers with the weakest entry state', () => {
  const languages = [{ test: 'zz-a' }, { test: 'zz-b', state: 'planned' }];
  const f = buildFacts({ person, languages }, { asOf: '2026-12-01' });
  assert.deepEqual(getFact(f, 'profile.languages'), { value: languages, state: 'planned' });
});

test('experience.years counts part-time pro rata', () => {
  const { value } = years([{ start: '2020-01-01', end: '2022-01-01', hours_per_week: 15 }]);
  assert.ok(Math.abs(value - 1) < 0.01, `got ${value}`);
});

test('whole years of experience are exact, whatever leap years they span', () => {
  assert.equal(years([job()]).value, 3);
  assert.equal(years([job({ start: '2023-02-15', end: '2024-02-14' })]).value, 1);
  assert.equal(years([job({ start: '2020-07-01', end: '2023-06-30' })]).value, 3);
  assert.equal(years([job({ end: '2022-07-31' }), job({ start: '2022-08-01' })]).value, 3);
  assert.ok(years([job({ end: '2023-12-30' })]).value < 3);
});

test('jobs held at the same time never count for more than full time', () => {
  assert.equal(years([job(), job()]).value, 3);
  assert.equal(years([job({ hours_per_week: 15 }), job({ hours_per_week: 15 })]).value, 3);
});

test('an open or future end stops at asOf, and a job not yet started is ignored', () => {
  assert.equal(years([job({ end: undefined })], '2022-12-31').value, 2);
  assert.equal(years([job()], '2022-12-31').value, 2);
  assert.deepEqual(years([job(), job({ start: '2027-01-01', end: undefined, state: 'planned' })]),
    { value: 3, state: 'verified' });
});

test('hours that were not given are counted as full time but marked assumed', () => {
  assert.deepEqual(years([job({ hours_per_week: undefined })]),
    { value: 3, state: 'assumed', reason: 'hours_not_stated' });
});

test('values the engine cannot read are rejected by name, not guessed', () => {
  const build = (extra) => () => buildFacts({ person, ...extra }, { asOf: '2026-12-01' });
  assert.throws(build({ education: [{ level: 'phd', completed: '2014-06-01' }] }), /education\/0\/level.*phd/);
  assert.throws(build({ experience: [job({ start: '2021-02-30' })] }), /experience\/0\/start.*2021-02-30/);
  assert.throws(build({ experience: [job({ end: '2020-01-01' })] }), /experience\/0\/end/);
  assert.throws(build({ experience: [job({ hours_per_week: '15' })] }), /experience\/0\/hours_per_week/);
  assert.throws(build({ experience: [job({ hours_per_week: -10 })] }), /experience\/0\/hours_per_week.*-10/);
  assert.throws(build({ funds: { amount: 1, state: 'maybe' } }), /funds\/state.*maybe/);
  assert.throws(() => buildFacts({ person }, { asOf: 'today' }), /asOf.*today/);
});

test('withOverrides returns a new map and marks overrides assumed', () => {
  const f = buildFacts({ person }, { asOf: '2026-12-01' });
  const g = withOverrides(f, { 'zz.language.level': 9 });
  assert.deepEqual(getFact(g, 'zz.language.level'), { value: 9, state: 'assumed' });
  assert.equal(getFact(f, 'zz.language.level').state, 'missing');
  assert.equal(getFact(g, 'person.age').value, 36);
  assert.equal(getFact(withOverrides(f, { x: 1 }, 'verified'), 'x').state, 'verified');
});

test('overriding a fact with undefined removes it', () => {
  const f = buildFacts({ person }, { asOf: '2026-12-01' });
  assert.deepEqual(getFact(withOverrides(f, { 'person.age': undefined }), 'person.age'),
    { value: undefined, state: 'missing' });
});
