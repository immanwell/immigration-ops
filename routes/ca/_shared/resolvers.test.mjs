import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { buildFacts, getFact } from '../../../engine/facts.mjs';
import resolve from './resolvers.mjs';

const read = (name) => parse(readFileSync(new URL(`./${name}.yml`, import.meta.url), 'utf8'));
const shared = Object.fromEntries(['language-equivalency', 'work-experience', 'relatives'].map((n) => [n, read(n)]));

const ABILITIES = ['listening', 'reading', 'writing', 'speaking'];
const scores = (listening, reading, writing, speaking) => ({ listening, reading, writing, speaking });
const facts = (profile, asOf = '2026-12-01') => resolve(buildFacts(profile, { asOf }), { shared, asOf });
const fact = (profile, path, asOf) => getFact(facts(profile, asOf), path);
const levels = (f, base) => ABILITIES.map((a) => getFact(f, `${base}.clb.${a}`).value);
const MISSING = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });

const ielts = (s, more) => ({ test: 'ielts-general', date: '2026-03-01', scores: s, ...more });
const tef = (s, more) => ({ test: 'tef-canada', date: '2026-03-01', scores: s, ...more });
const CLB9 = scores(8, 7, 7, 7);
const NCLC7 = scores(249, 207, 310, 310);

test('scores become the levels in the official tables', () => {
  // Listening, reading, writing, speaking, each read off a row of the official page.
  const cases = [
    ['ielts-general', scores(6, 6, 6, 6), [7, 7, 7, 7]],
    ['ielts-general', scores(8, 7, 7, 7), [9, 9, 9, 9]],
    ['ielts-general', scores(7.5, 8, 6.5, 5.5), [8, 10, 8, 6]],
    ['tef-canada', scores(249, 207, 310, 310), [7, 7, 7, 7]],
    ['tef-canada', scores(297, 247, 370, 370), [8, 8, 8, 8]],
    ['tef-canada', scores(316, 180, 392, 226), [10, 5, 9, 5]],
    ['celpip-general', scores(12, 10, 9, 4), [10, 10, 9, 4]],
    ['pte-core', scores(88, 88, 87, 89), [9, 10, 8, 10]],
    ['tcf-canada', scores(522, 524, 14, 6), [8, 9, 9, 5]],
  ];
  for (const [name, s, expected] of cases) {
    const f = facts({ languages: [{ test: name, date: '2026-03-01', scores: s }] });
    assert.deepEqual(levels(f, 'ca.language.first'), expected, name);
    assert.equal(getFact(f, 'ca.language.first.clb_min').value, Math.min(...expected), name);
  }
});

test('a score between two rows earns the lower level, and one below every row earns 0', () => {
  // IELTS listening 7.0 is above level 7 (6.0) and short of level 8 (7.5).
  const f = facts({ languages: [ielts(scores(7, 3, 6, 6))] });
  assert.deepEqual(levels(f, 'ca.language.first'), [7, 0, 7, 7]);
});

test('results count while they are less than two years old', () => {
  const profile = { languages: [ielts(CLB9, { date: '2025-01-15' })] };
  assert.equal(fact(profile, 'ca.language.first.clb_min', '2027-01-14').value, 9);
  assert.deepEqual(fact(profile, 'ca.language.first.clb_min', '2027-01-15'), MISSING('expired'));
  assert.deepEqual(fact(profile, 'ca.language.first.clb.reading', '2027-01-15'), MISSING('expired'));
  assert.deepEqual(fact(profile, 'ca.language.first.language', '2027-01-15'), MISSING('expired'));
});

test('a newer result replaces an expired one', () => {
  const languages = [ielts(CLB9, { date: '2023-01-15' }), ielts(scores(6, 6, 6, 6))];
  assert.deepEqual(fact({ languages }, 'ca.language.first.clb_min'), { value: 7, state: 'verified' });
});

test('a planned test gives planned facts', () => {
  const languages = [ielts(CLB9, { state: 'planned', date: undefined })];
  assert.deepEqual(fact({ languages }, 'ca.language.first.clb_min'), { value: 9, state: 'planned' });
  assert.deepEqual(fact({ languages }, 'ca.language.first.language'), { value: 'en', state: 'planned' });
});

test('a planned test with a date counts from that date', () => {
  const languages = [ielts(CLB9, { state: 'planned', date: '2027-02-01' })];
  assert.deepEqual(fact({ languages }, 'ca.language.first.clb_min'), MISSING('not_taken_yet'));
  assert.equal(fact({ languages }, 'ca.language.first.clb_min', '2027-02-01').value, 9);
});

test('a result with no date is used but marked assumed', () => {
  assert.deepEqual(fact({ languages: [ielts(CLB9, { date: undefined })] }, 'ca.language.first.clb_min'),
    { value: 9, state: 'assumed', reason: 'date_not_stated' });
});

test('the stronger language comes first, whichever order they are listed in', () => {
  for (const languages of [[ielts(CLB9), tef(NCLC7)], [tef(NCLC7), ielts(CLB9)]]) {
    const f = facts({ languages });
    assert.equal(getFact(f, 'ca.language.first.language').value, 'en');
    assert.equal(getFact(f, 'ca.language.first.clb_min').value, 9);
    assert.equal(getFact(f, 'ca.language.second.language').value, 'fr');
    assert.equal(getFact(f, 'ca.language.second.clb_min').value, 7);
  }
  const french = facts({ languages: [ielts(scores(5, 4, 5, 5)), tef(NCLC7)] });
  assert.equal(getFact(french, 'ca.language.first.language').value, 'fr');
});

test('someone tested in one language has level 0 in the other, not an unknown', () => {
  const f = facts({ languages: [ielts(CLB9)] });
  assert.deepEqual(getFact(f, 'ca.language.second.clb_min'), { value: 0, state: 'verified' });
  assert.deepEqual(levels(f, 'ca.language.second'), [0, 0, 0, 0]);
  assert.equal(getFact(f, 'ca.language.second.language').state, 'missing');
});

test('an expired second language is missing, because it can be retaken', () => {
  const f = facts({ languages: [ielts(CLB9), tef(NCLC7, { date: '2024-01-01' })] });
  assert.equal(getFact(f, 'ca.language.first.clb_min').value, 9);
  assert.deepEqual(getFact(f, 'ca.language.second.clb_min'), MISSING('expired'));
});

test('no languages section gives missing facts without throwing', () => {
  assert.deepEqual(fact({}, 'ca.language.first.clb_min'), MISSING());
  assert.deepEqual(fact({}, 'ca.language.second.clb_min'), MISSING());
  // Tests Canada does not accept, such as a German certificate, are for other countries.
  assert.deepEqual(fact({ languages: [{ test: 'goethe-b1', scores: {} }] }, 'ca.language.first.clb_min'), MISSING('no_accepted_test'));
});

test('a missing ability leaves the minimum unknown', () => {
  const f = facts({ languages: [ielts({ listening: 8, reading: 7, writing: 7 })] });
  assert.equal(getFact(f, 'ca.language.first.clb.listening').value, 9);
  assert.deepEqual(getFact(f, 'ca.language.first.clb.speaking'), MISSING('score_not_stated'));
  assert.deepEqual(getFact(f, 'ca.language.first.clb_min'), MISSING('score_not_stated'));
});

test('a score the test cannot give is refused, with the TEF column named', () => {
  assert.throws(() => facts({ languages: [tef(scores(249, 207, 520, 310))] }), /languages\/0.*writing.*520.*450.*ancien score/);
  assert.throws(() => facts({ languages: [ielts(scores('8', 7, 7, 7))] }), /languages\/0.*listening.*"8"/);
});

const job = (more) => ({ start: '2021-01-01', end: '2023-12-31', hours_per_week: 40, country: 'ZZ',
  occupation: { CA: '22220' }, ...more });
const work = (experience, name, asOf) => fact({ experience }, `ca.experience.${name}`, asOf);

test('skilled work is split between Canada and abroad', () => {
  const experience = [job(), job({ country: 'CA', start: '2024-01-01', end: '2025-12-31' })];
  assert.deepEqual(work(experience, 'foreign_skilled_years'), { value: 3, state: 'verified' });
  assert.deepEqual(work(experience, 'canadian_skilled_years'), { value: 2, state: 'verified' });
  assert.deepEqual(work(experience, 'skilled_years'), { value: 5, state: 'verified' });
});

test('only occupations in TEER 0 to 3 count', () => {
  for (const [code, expected] of [['00010', 3], ['21311', 3], ['22220', 3], ['73200', 3], ['64100', 0], ['75110', 0]]) {
    assert.equal(work([job({ occupation: { CA: code } })], 'skilled_years').value, expected, code);
  }
});

test('only the last ten years count', () => {
  const old = [job({ start: '2010-01-01', end: '2018-12-31' })];
  assert.equal(work(old, 'skilled_years', '2026-12-31').value, 2);
  assert.equal(work(old, 'foreign_skilled_years', '2026-12-31').value, 2);
});

test('self-employment counts for selection, not for Canadian experience, and is unclear abroad', () => {
  const mixed = [job({ self_employed: true }), job({ start: '2024-01-01', end: '2024-12-31' })];
  assert.deepEqual(work(mixed, 'skilled_years'), { value: 4, state: 'verified' });
  assert.deepEqual(work(mixed, 'foreign_skilled_years'), { value: 1, state: 'assumed', reason: 'self_employment_unclear' });
  assert.deepEqual(work([job({ self_employed: true, country: 'CA' })], 'canadian_skilled_years'), { value: 0, state: 'verified' });
});

test('work during full-time study does not count as Canadian experience', () => {
  const student = [job({ country: 'CA', during_full_time_study: true })];
  assert.equal(work(student, 'canadian_skilled_years').value, 0);
  assert.equal(work(student, 'skilled_years').value, 3);
});

test('work with no occupation code is unknown, and never counted as skilled', () => {
  assert.deepEqual(work([job({ occupation: undefined })], 'skilled_years'), MISSING('occupation_not_stated'));
  assert.deepEqual(work([job(), job({ occupation: undefined, start: '2024-01-01', end: '2024-12-31' })], 'skilled_years'),
    { value: 3, state: 'assumed', reason: 'occupation_not_stated' });
  assert.deepEqual(work([job({ country: undefined })], 'canadian_skilled_years'), MISSING('country_not_stated'));
});

test('a job that says nothing outweighs unclear self-employment, so the answer is unknown', () => {
  const experience = [job({ self_employed: true }), job({ occupation: undefined })];
  assert.deepEqual(work(experience, 'foreign_skilled_years'), MISSING('occupation_not_stated'));
});

test('an occupation code read as a number is refused, because it loses its zeros', () => {
  assert.throws(() => work([job({ occupation: { CA: 10 } })], 'skilled_years'), /experience\/0.*five digits.*quotes/);
});

test('no experience section is unknown and an empty one is none', () => {
  assert.deepEqual(fact({}, 'ca.experience.skilled_years'), MISSING());
  assert.deepEqual(work([], 'skilled_years'), { value: 0, state: 'verified' });
});

test('a nomination and a Canadian credential are yes, no or unknown', () => {
  const nominated = (nominations) => fact({ nominations }, 'ca.nomination.exists');
  assert.deepEqual(nominated([{ country: 'CA', state: 'planned' }]), { value: true, state: 'planned' });
  assert.deepEqual(nominated([]), { value: false, state: 'verified' });
  assert.deepEqual(nominated(undefined), MISSING());

  const studied = (education) => fact({ education }, 'ca.education.canadian_credential');
  const degree = { level: 'bachelor', completed: '2014-06-01' };
  assert.deepEqual(studied([{ ...degree, country: 'CA' }]), { value: true, state: 'verified' });
  assert.deepEqual(studied([{ ...degree, country: 'ZZ' }]), { value: false, state: 'verified' });
  assert.deepEqual(studied([degree]), MISSING('details_not_stated'));
  assert.equal(studied([{ ...degree, country: 'CA', completed: '2027-06-01' }]).value, false);
  assert.equal(studied([{ ...degree, country: 'CA', level: 'secondary' }]).value, false);
});

const relative = (more) => ({ relation: 'sibling', lives_in: 'CA', status: 'citizen', adult: true, ...more });
const family = (entries, name = 'relative_in_canada', partner_accompanying = false) =>
  fact({ person: { partner_accompanying }, family: entries }, `ca.family.${name}`);

test('a relative counts only when every condition holds', () => {
  assert.deepEqual(family([relative()]), { value: true, state: 'verified' });
  assert.equal(family([relative({ relation: 'niece-or-nephew' })]).value, true);
  for (const wrong of [{ relation: 'cousin' }, { lives_in: 'ZZ' }, { status: 'visitor' }, { adult: false }]) {
    assert.equal(family([relative(wrong)]).value, false, JSON.stringify(wrong));
  }
  assert.deepEqual(family([relative({ status: undefined })]), MISSING('details_not_stated'));
  assert.equal(family([relative({ status: undefined }), relative()]).value, true);
  assert.deepEqual(family([]), { value: false, state: 'verified' });
});

test('only a brother or sister counts as a sibling', () => {
  assert.equal(family([relative()], 'sibling_in_canada').value, true);
  assert.equal(family([relative({ relation: 'parent' })], 'sibling_in_canada').value, false);
});

test('a partner\'s relative counts only when the partner is coming', () => {
  const theirs = [relative({ of: 'partner' })];
  assert.equal(family(theirs, 'sibling_in_canada', true).value, true);
  assert.equal(family(theirs, 'sibling_in_canada', false).value, false);
  assert.deepEqual(family(theirs, 'sibling_in_canada', null), MISSING('details_not_stated'));
});

test('a partner section gives the partner\'s language, education and Canadian work', () => {
  const f = facts({ person: { partner_accompanying: true }, partner: {
    education: [{ level: 'master', completed: '2016-06-01' }],
    languages: [ielts(scores(5, 4, 5, 5.5))],
    experience: [job({ country: 'CA' })] } });
  assert.equal(getFact(f, 'partner.education.highest_level').value, 'master');
  assert.deepEqual(levels(f, 'ca.partner.language'), [5, 5, 5, 6]);
  assert.deepEqual(getFact(f, 'ca.partner.language.clb_min'), { value: 5, state: 'verified' });
  assert.deepEqual(getFact(f, 'ca.partner.experience.canadian_skilled_years'), { value: 3, state: 'verified' });
});

test('an accompanying partner with no details is missing, never a silent zero', () => {
  const f = facts({ person: { partner_accompanying: true } });
  for (const path of ['partner.education.highest_level', 'ca.partner.language.clb_min', 'ca.partner.experience.canadian_skilled_years']) {
    assert.deepEqual(getFact(f, path), MISSING(), path);
  }
});

test('a partner known to have taken no test has level 0', () => {
  assert.deepEqual(fact({ partner: { languages: [] } }, 'ca.partner.language.clb_min'), { value: 0, state: 'verified' });
});
