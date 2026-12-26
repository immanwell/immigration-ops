import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { buildFacts, getFact } from '../../../engine/facts.mjs';
import { evaluateRule } from '../../../engine/rules.mjs';
import resolve from './resolvers.mjs';

const read = (name) => parse(readFileSync(new URL(`./${name}.yml`, import.meta.url), 'utf8'));
const shared = Object.fromEntries(['language-equivalency', 'work-experience', 'relatives', 'education',
  'high-wage-occupations', 'job-offer', 'settlement-funds', 'nominations'].map((n) => [n, read(n)]));

const ABILITIES = ['listening', 'reading', 'writing', 'speaking'];
const scores = (listening, reading, writing, speaking) => ({ listening, reading, writing, speaking });
const facts = (profile, asOf = '2026-12-01') => resolve(buildFacts(profile, { asOf }), { shared, asOf });
const fact = (profile, path, asOf) => getFact(facts(profile, asOf), path);
const levels = (f, base) => ABILITIES.map((a) => getFact(f, `${base}.clb.${a}`).value);
const MISSING = (reason) => ({ value: undefined, state: 'missing', ...(reason && { reason }) });

const ielts = (s, more) => ({ test: 'ielts-general', date: '2026-03-01', scores: s, ...more });
const tef = (s, more) => ({ test: 'tef-canada', score_column: 'ancien-score', date: '2026-03-01', scores: s, ...more });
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
    assert.deepEqual(getFact(f, 'ca.language.first.clb_min'), { value: 9, state: 'assumed', reason: 'first_language_not_chosen' });
    assert.equal(getFact(f, 'ca.language.first.language').value, 'en');
    assert.equal(getFact(f, 'ca.language.first.clb_min').value, 9);
    assert.equal(getFact(f, 'ca.language.second.language').value, 'fr');
    assert.equal(getFact(f, 'ca.language.second.clb_min').value, 7);
  }
  const french = facts({ languages: [ielts(scores(5, 4, 5, 5)), tef(NCLC7)] });
  assert.equal(getFact(french, 'ca.language.first.language').value, 'fr');
});

test('the language the person names comes first, even when it is the weaker one', () => {
  // English 7, 10, 10, 10 earns more overall than French 8 throughout, but its lowest is lower.
  const english = ielts(scores(6, 8, 7.5, 7.5));
  const french = tef(scores(280, 233, 349, 349));
  const unnamed = facts({ languages: [english, french] });
  assert.deepEqual(getFact(unnamed, 'ca.language.first.language'), { value: 'fr', state: 'assumed', reason: 'first_language_not_chosen' });
  const named = facts({ languages: [{ ...english, first_official_language: true }, french] });
  assert.deepEqual(getFact(named, 'ca.language.first.language'), { value: 'en', state: 'verified' });
  assert.deepEqual(getFact(named, 'ca.language.second.clb_min'), { value: 8, state: 'verified' });
});

test('a named first language that has expired stays first, and is missing', () => {
  const f = facts({ languages: [ielts(CLB9, { date: '2024-01-01', first_official_language: true }), tef(NCLC7)] });
  assert.deepEqual(getFact(f, 'ca.language.first.clb_min'), MISSING('expired'));
  assert.equal(getFact(f, 'ca.language.second.clb_min').value, 7);
});

test('a strong result with one score missing does not lose to a weak complete one', () => {
  const f = facts({ languages: [ielts({ listening: 8.5, reading: 8, writing: 7.5 }), tef(scores(145, 121, 181, 181))] });
  assert.equal(getFact(f, 'ca.language.first.language').value, 'en');
  assert.deepEqual(getFact(f, 'ca.language.first.clb_min'), MISSING('score_not_stated'));
});

test('of two equal results the verified one is used', () => {
  const planned = ielts(CLB9, { state: 'planned', date: undefined });
  for (const languages of [[planned, ielts(CLB9)], [ielts(CLB9), planned]]) {
    assert.deepEqual(fact({ languages }, 'ca.language.first.clb_min'), { value: 9, state: 'verified' });
  }
});

test('a test name we do not know is never read as no test taken', () => {
  const typo = { test: 'tef', date: '2026-03-01', scores: NCLC7 };
  assert.deepEqual(fact({ languages: [ielts(CLB9), typo] }, 'ca.language.second.clb_min'), MISSING('test_not_recognised'));
  assert.deepEqual(fact({ languages: [typo] }, 'ca.language.first.clb_min'), MISSING('test_not_recognised'));
  assert.deepEqual(fact({ languages: [{ ...typo, test: 'ielts-academic', language: 'en' }] }, 'ca.language.first.clb_min'), MISSING('test_not_recognised'));
  // A German certificate is for another country and changes nothing here.
  const german = { test: 'goethe-b1', language: 'de', scores: {} };
  assert.equal(fact({ languages: [ielts(CLB9), german] }, 'ca.language.second.clb_min').value, 0);
});

test('TEF scores are assumed until the profile says which column they come from', () => {
  assert.deepEqual(fact({ languages: [tef(NCLC7, { score_column: undefined })] }, 'ca.language.first.clb_min'),
    { value: 7, state: 'assumed', reason: 'score_column_not_stated' });
  assert.throws(() => facts({ languages: [tef(NCLC7, { score_column: '699' })] }), /languages\/0.*699.*ancien score/);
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
  assert.deepEqual(fact({ languages: [{ test: 'goethe-b1', language: 'de', scores: {} }] }, 'ca.language.first.clb_min'), MISSING('no_accepted_test'));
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
  assert.throws(() => facts({ languages: [ielts(scores(-1, 7, 7, 7))] }), /languages\/0.*listening.*-1/);
});

const job = (more) => ({ start: '2021-01-01', end: '2023-12-31', hours_per_week: 40, country: 'ZZ',
  occupation: { CA: '22220' }, self_employed: false,
  during_full_time_study: false, paid: true, authorised: true, ...more });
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

test('self-employment counts for selection, and not for Canadian experience', () => {
  const mixed = [job({ self_employed: true }), job({ start: '2024-01-01', end: '2024-12-31' })];
  assert.deepEqual(work(mixed, 'skilled_years'), { value: 4, state: 'verified' });
  assert.deepEqual(work([job({ self_employed: true, country: 'CA' })], 'canadian_skilled_years'), { value: 0, state: 'verified' });
});

test('self-employment abroad leaves the years as a minimum, because the text is unclear', () => {
  const mixed = [job({ self_employed: true }), job({ start: '2024-01-01', end: '2024-12-31' })];
  assert.deepEqual(work(mixed, 'foreign_skilled_years'),
    { value: 1, state: 'verified', reason: 'self_employment_unclear', at_least: true });
});

test('a self-employed physician or lecturer is left open, not given a zero', () => {
  for (const code of ['31100', '31101', '31102', '41200']) {
    assert.deepEqual(work([job({ self_employed: true, country: 'CA', occupation: { CA: code } })], 'canadian_skilled_years'),
      { value: 0, state: 'verified', reason: 'special_rule_not_covered', at_least: true }, code);
  }
});

test('Canadian work is only assumed until self-employment and study are ruled out', () => {
  const canadian = (more) => work([job({ country: 'CA', ...more })], 'canadian_skilled_years');
  assert.deepEqual(canadian({ during_full_time_study: undefined }), { value: 3, state: 'assumed', reason: 'study_not_stated' });
  assert.deepEqual(canadian({ self_employed: null }), { value: 3, state: 'assumed', reason: 'self_employment_not_stated' });
  assert.deepEqual(work([job({ self_employed: undefined })], 'foreign_skilled_years'),
    { value: 3, state: 'assumed', reason: 'self_employment_not_stated' });
  assert.equal(work([job({ self_employed: undefined })], 'skilled_years').state, 'verified');
});

test('unpaid work never counts, and unauthorised work is not Canadian experience', () => {
  assert.equal(work([job({ paid: false })], 'skilled_years').value, 0);
  assert.equal(work([job({ country: 'CA', authorised: false })], 'canadian_skilled_years').value, 0);
});

test('work is only assumed until pay and permission are stated', () => {
  assert.deepEqual(work([job({ paid: undefined })], 'skilled_years'), { value: 3, state: 'assumed', reason: 'pay_not_stated' });
  for (const name of ['canadian_skilled_years', 'past_work_in_canada_years']) {
    assert.deepEqual(work([job({ country: 'CA', authorised: undefined })], name), { value: 3, state: 'assumed', reason: 'authorisation_not_stated' }, name);
  }
});

test('student jobs shorter than a year leave the minimum open, because of the gaps', () => {
  const student = (start, end) => job({ start, end, during_full_time_study: true });
  const short = [student('2021-01-01', '2021-06-30'), student('2022-01-01', '2022-06-30')];
  assert.deepEqual(work(short, 'single_occupation_years'), { value: 0, state: 'verified', reason: 'student_work_continuity', at_least: true });
  assert.equal(work([student('2021-01-01', '2021-12-31')], 'single_occupation_years').value, 1);
  assert.equal(work(short, 'skilled_years').value, 1);
});

test('work during full-time study does not count as Canadian experience', () => {
  const student = [job({ country: 'CA', during_full_time_study: true })];
  assert.equal(work(student, 'canadian_skilled_years').value, 0);
  assert.equal(work(student, 'skilled_years').value, 3);
});

test('a job that does not say enough makes the years a minimum, so no rule fails on it', () => {
  const vague = job({ occupation: undefined, start: '2024-01-01', end: '2024-12-31' });
  assert.deepEqual(work([job(), vague], 'skilled_years'),
    { value: 3, state: 'verified', reason: 'occupation_not_stated', at_least: true });
  assert.deepEqual(work([vague], 'skilled_years'), { value: 0, state: 'verified', reason: 'occupation_not_stated', at_least: true });
  assert.equal(work([job({ country: undefined })], 'canadian_skilled_years').reason, 'country_not_stated');

  const f = facts({ experience: [job({ end: '2021-06-30' }), vague] });
  const rule = (value) => evaluateRule({ fact: 'ca.experience.skilled_years', op: 'gte', value }, { facts: f }).status;
  assert.equal(rule(1), 'unknown');
  assert.equal(rule(0.5), 'met');
});

test('a country written any other way is refused, not taken as abroad', () => {
  for (const country of ['Canada', 'ca']) {
    assert.throws(() => work([job({ country })], 'foreign_skilled_years'), /experience\/0\/country.*two-letter/, country);
    assert.throws(() => facts({ nominations: [{ country }] }), /nominations\/0\/country/);
    assert.throws(() => facts({ family: [relative({ lives_in: country })] }), /family\/0\/lives_in/);
  }
});

test('an error names the right job, for a partner too', () => {
  assert.throws(() => facts({ partner: { experience: [job({ occupation: undefined }), job({ start: 'soon' })] } }),
    /partner\/experience\/1\/start/);
});

test('an occupation code read as a number is refused, because it loses its zeros', () => {
  assert.throws(() => work([job({ occupation: { CA: 10 } })], 'skilled_years'), /experience\/0.*five digits.*quotes/);
});

test('no experience section is unknown and an empty one is none', () => {
  assert.deepEqual(fact({}, 'ca.experience.skilled_years'), MISSING());
  assert.deepEqual(work([], 'skilled_years'), { value: 0, state: 'verified' });
});

test('a nomination is yes, no or unknown', () => {
  const nominated = (nominations) => fact({ nominations }, 'ca.nomination.exists');
  const sk = { country: 'CA', province: 'SK', express_entry_stream: true };
  assert.deepEqual(nominated([{ ...sk, state: 'planned' }]), { value: true, state: 'planned' });
  // Quebec and Nunavut are not in the program, and a base stream does not add the points.
  assert.equal(nominated([{ ...sk, province: 'QC' }]).value, false);
  assert.equal(nominated([{ ...sk, express_entry_stream: false }]).value, false);
  assert.deepEqual(nominated([{ country: 'CA' }]), MISSING('details_not_stated'));
  assert.equal(nominated([{ country: 'AU', province: 'NSW' }]).value, false);
  assert.throws(() => nominated([{ ...sk, province: 'Saskatchewan' }]), /nominations\/0\/province.*SK/);
  assert.deepEqual(nominated([]), { value: false, state: 'verified' });
  assert.deepEqual(nominated(undefined), MISSING());
});

const degree = (more) => ({ level: 'bachelor', completed: '2014-06-01', country: 'ZZ', credential_assessment: '2025-06-01', ...more });
const level = (education, asOf) => fact({ education }, 'ca.education.level', asOf);

test('each level of education has its place in the official scale', () => {
  const cases = { secondary: 'secondary', 'post-secondary-1y': 'one-year', 'post-secondary-2y': 'two-year',
    'post-secondary-3y': 'three-year', bachelor: 'three-year', master: 'master', professional: 'professional', doctorate: 'doctorate' };
  for (const [name, expected] of Object.entries(cases)) {
    assert.deepEqual(level([degree({ level: name })]), { value: expected, state: 'verified' }, name);
  }
  assert.deepEqual(level([]), { value: 'none', state: 'verified' });
});

test('two credentials count as two or more only when one took three years', () => {
  const year = degree({ level: 'post-secondary-1y' });
  assert.equal(level([degree(), year]).value, 'two-or-more');
  assert.equal(level([year, degree({ level: 'post-secondary-2y' })]).value, 'two-year');
  assert.equal(level([degree(), degree({ level: 'secondary' })]).value, 'three-year');
  assert.equal(level([degree(), degree({ level: 'master' })]).value, 'master');
  assert.deepEqual(level([degree(), { ...year, state: 'planned' }]), { value: 'two-or-more', state: 'planned' });
});

test('a foreign credential needs an assessment less than five years old', () => {
  const old = [degree({ credential_assessment: '2021-12-02' })];
  assert.equal(level(old, '2026-12-01').value, 'three-year');
  assert.deepEqual(level(old, '2026-12-02'), MISSING('assessment_expired'));
  assert.deepEqual(level([degree({ credential_assessment: undefined })]), { value: 'three-year', state: 'assumed', reason: 'assessment_not_stated' });
  assert.deepEqual(level([degree({ credential_assessment: undefined, country: 'CA' })]), { value: 'three-year', state: 'verified' });
  assert.deepEqual(level([degree({ completed: '2027-06-01' })]), MISSING('not_completed'));
  // The points stand on the degree that counts, and the reason says a new report would add more.
  assert.deepEqual(level([degree(), degree({ level: 'master', credential_assessment: '2020-01-01' })]),
    { value: 'three-year', state: 'verified', reason: 'assessment_expired' });
});

test('a higher credential with no completion date leaves the level unknown', () => {
  const masters = (completed) => level([degree(), degree({ level: 'master', completed })]);
  assert.deepEqual(masters(undefined), MISSING('completion_not_stated'));
  assert.deepEqual(masters(null), { value: 'three-year', state: 'verified' });
  assert.equal(level([degree(), degree({ level: 'secondary', completed: undefined })]).value, 'three-year');
});

test('a credential earned in Canada is sorted by length, and never certain', () => {
  const earned = (more) => fact({ education: [degree(more)] }, 'ca.education.canadian_credential');
  assert.deepEqual(earned({ country: 'CA' }), { value: 'three-or-more-years', state: 'assumed', reason: 'study_conditions_not_checked' });
  assert.equal(earned({ country: 'CA', level: 'post-secondary-2y' }).value, 'one-or-two-years');
  assert.deepEqual(earned({ country: 'CA', level: 'secondary' }), { value: 'none', state: 'verified' });
  assert.deepEqual(earned({}), { value: 'none', state: 'verified' });
  assert.deepEqual(earned({ country: undefined }), MISSING('details_not_stated'));
  assert.deepEqual(earned({ country: 'CA', completed: undefined }), MISSING('details_not_stated'));
});

test('two years of study in Canada have to be stated', () => {
  const studied = (more) => fact({ education: [degree(more)] }, 'ca.education.two_years_in_canada');
  assert.equal(studied({ country: 'CA', two_years_full_time: true }).value, true);
  assert.deepEqual(studied({ country: 'CA' }), MISSING('details_not_stated'));
  assert.equal(studied({}).value, false);
});

test('the minimum year has to be in a single occupation', () => {
  const half = (CA, start, end) => job({ occupation: { CA }, start, end });
  const two = [half('22220', '2021-01-01', '2021-06-30'), half('21311', '2021-07-01', '2021-12-31')];
  assert.equal(work(two, 'skilled_years').value, 1);
  assert.deepEqual(work(two, 'single_occupation_years'), { value: 0.5, state: 'verified' });
  // Self-employment is not mentioned for the minimum, so it leaves the answer open.
  assert.deepEqual(work([job({ self_employed: true })], 'single_occupation_years'),
    { value: 0, state: 'verified', reason: 'self_employment_unclear', at_least: true });
  assert.equal(work([job(), job({ occupation: undefined })], 'single_occupation_years').at_least, true);
});

test('past work in Canada for adaptability is full-time work of any age', () => {
  const past = (more) => work([job({ country: 'CA', start: '2005-01-01', end: '2006-12-31', ...more })], 'past_work_in_canada_years').value;
  assert.equal(past({}), 2);
  assert.equal(past({ occupation: { CA: '65100' } }), 0);
  // The page asks for full-time work and does not say whether two part-time jobs make it up.
  assert.deepEqual(work([job({ country: 'CA', hours_per_week: 20 })], 'past_work_in_canada_years'),
    { value: 0, state: 'verified', reason: 'part_time_unclear', at_least: true });
  const f = facts({ partner: { experience: [job({ country: 'CA', occupation: { CA: '65100' } })] } });
  assert.equal(getFact(f, 'ca.partner.experience.past_work_in_canada_years').value, 3);
});

test('a year in a high-wage occupation counts at its level and every level below', () => {
  // 21231 pays at least 1.5 times the median wage, and 22220 is not on the list.
  const at = (code) => ['2x', '1_5x', '1_3x'].map((l) => work([job({ country: 'CA', occupation: { CA: code } })], `high_wage_years_${l}`).value);
  const ratio = Object.keys(shared['high-wage-occupations'].levels).find((l) => shared['high-wage-occupations'].levels[l].occupations.includes('21231'));
  assert.deepEqual(at('21231'), { '2x': [3, 3, 3], '1.5x': [0, 3, 3], '1.3x': [0, 0, 3] }[ratio]);
  assert.deepEqual(at('22220'), [0, 0, 0]);
});

const offer = (more) => ({ country: 'CA', occupation: { CA: '22220' }, hours_per_week: 40, lasts_a_year: true, seasonal: false, ...more });
const offers = (list, name) => fact({ job_offers: list }, `ca.job_offer.${name}`);

test('a job offer qualifies when every condition holds, and an officer still decides', () => {
  assert.deepEqual(offers([offer()], 'qualifying'), { value: true, state: 'assumed', reason: 'officer_decides' });
  for (const wrong of [{ country: 'ZZ' }, { occupation: { CA: '65100' } }, { hours_per_week: 20 }, { lasts_a_year: false }, { seasonal: true }]) {
    assert.equal(offers([offer(wrong)], 'qualifying').value, false, JSON.stringify(wrong));
    assert.equal(offers([offer(wrong)], 'high_wage_level').value, 'none');
  }
  assert.deepEqual(offers([offer({ lasts_a_year: undefined })], 'qualifying'), MISSING('details_not_stated'));
  assert.deepEqual(offers([], 'high_wage_level'), { value: 'none', state: 'verified' });
});

test('the best qualifying offer sets the wage level', () => {
  const [top] = shared['high-wage-occupations'].levels['2x'].occupations;
  assert.equal(offers([offer(), offer({ occupation: { CA: top } })], 'high_wage_level').value, '2x');
  assert.equal(offers([offer(), offer({ occupation: { CA: top }, seasonal: true })], 'high_wage_level').value, 'none');
});

test('an unclear or planned offer never lends its level to another one', () => {
  const [top] = shared['high-wage-occupations'].levels['2x'].occupations;
  const high = (more) => offer({ occupation: { CA: top }, ...more });
  assert.deepEqual(offers([offer(), high({ hours_per_week: undefined })], 'high_wage_level'), MISSING('details_not_stated'));
  assert.equal(offers([offer(), high({ hours_per_week: undefined })], 'qualifying').value, true);
  assert.deepEqual(offers([offer(), high({ state: 'planned' })], 'high_wage_level'), { value: '2x', state: 'planned', reason: 'officer_decides' });
  // An unclear ordinary offer cannot raise the level already reached.
  assert.equal(offers([high(), offer({ hours_per_week: undefined })], 'high_wage_level').value, '2x');
});

test("a physician's offer that fails the usual conditions is left open", () => {
  const short = offer({ occupation: { CA: '31102' }, lasts_a_year: false });
  assert.deepEqual(offers([short], 'qualifying'), MISSING('special_rule_not_covered'));
  assert.equal(offers([offer({ occupation: { CA: '31102' }, country: 'ZZ' })], 'qualifying').value, false);
});

test('a family of one is refused when there is a partner', () => {
  const funds = { amount: 15263, currency: 'CAD' };
  for (const person of [{ partner_accompanying: true }, { marital_status: 'married' }, { marital_status: 'common-law' }]) {
    assert.throws(() => facts({ person: { ...person, family_size: 1 }, funds }), /family_size.*partner/, JSON.stringify(person));
    assert.equal(fact({ person: { ...person, family_size: 2 }, funds }, 'ca.funds.sufficient').value, false);
  }
  assert.throws(() => facts({ person: { family_size: 1 }, funds: { amount: -5, currency: 'CAD' } }), /funds.*-5/);
  assert.throws(() => facts({ person: { family_size: 1 }, funds: { amount: NaN, currency: 'CAD' } }), /funds.*NaN/);
});

test('funds are compared with the amount for the family', () => {
  const enough = (family_size, funds) => fact({ person: { family_size }, funds }, 'ca.funds.sufficient');
  assert.deepEqual(enough(1, { amount: 15263, currency: 'CAD' }), { value: true, state: 'verified' });
  assert.equal(enough(1, { amount: 15262, currency: 'CAD' }).value, false);
  assert.equal(enough(9, { amount: 48616, currency: 'CAD' }).value, true); // 40,392 + 2 x 4,112
  assert.equal(enough(9, { amount: 48615, currency: 'CAD' }).value, false);
  assert.deepEqual(enough(1, { amount: 1, currency: 'ZZD', equivalents: { CAD: 20000 } }), { value: true, state: 'assumed', reason: 'exchange_rate' });
  assert.deepEqual(enough(1, { amount: 1, currency: 'ZZD' }), MISSING('amount_in_cad_not_stated'));
  assert.deepEqual(enough(undefined, { amount: 1, currency: 'CAD' }), MISSING('family_size_not_stated'));
});

test('no savings is a certain no, whatever the exchange rate', () => {
  const none = (funds) => fact({ person: { family_size: 1 }, funds }, 'ca.funds.sufficient');
  assert.deepEqual(none({ amount: 0, currency: 'ZZD', equivalents: { CAD: 0 } }), { value: false, state: 'verified' });
  assert.deepEqual(none({ amount: 0, currency: 'ZZD' }), { value: false, state: 'verified' });
});

test('the amount to show is known from the family alone', () => {
  const required = (person) => fact({ person }, 'ca.funds.required');
  assert.deepEqual(required({ family_size: 1 }), { value: 15263, state: 'verified' });
  assert.equal(required({ family_size: 9 }).value, 48616);
  assert.deepEqual(required({}), MISSING());
});

test('a credential with no finishing date says that it is never counted', () => {
  const degree = (completed) => ({ level: 'master', completed, country: 'GH', state: 'planned' });
  assert.deepEqual(fact({ education: [degree(null)] }, 'ca.education.in_progress'), { value: true, state: 'planned', reason: 'no_expected_date', always_note: true });
  assert.deepEqual(fact({ education: [degree('2027-06-30')] }, 'ca.education.in_progress'), MISSING());
  assert.equal(fact({ partner: { education: [degree(null)] } }, 'ca.partner.education.in_progress').value, true);
});

test('the lowest level in each language is there whichever comes first', () => {
  const f = facts({ languages: [ielts(CLB9), tef(NCLC7)] });
  assert.equal(getFact(f, 'ca.language.en_min').value, 9);
  assert.equal(getFact(f, 'ca.language.fr_min').value, 7);
  const english = facts({ languages: [ielts(CLB9)] });
  assert.deepEqual(getFact(english, 'ca.language.fr_min'), { value: 0, state: 'verified' });
  assert.deepEqual(getFact(facts({ languages: [ielts(CLB9), { test: 'tef', scores: {} }] }), 'ca.language.fr_min'), MISSING('test_not_recognised'));
});

test('a trade certificate and permission to work are read from the profile', () => {
  const f = facts({ certificates: [{ kind: 'trade-qualification', country: 'CA', valid_until: null }], person: { authorised_to_work_in: ['CA'] } });
  assert.equal(getFact(f, 'ca.trade_certificate.exists').value, true);
  const until = (valid_until) => fact({ certificates: [{ kind: 'trade-qualification', country: 'CA', valid_until }] }, 'ca.trade_certificate.exists');
  assert.equal(until('2026-11-30').value, false);
  assert.deepEqual(until(undefined), MISSING('details_not_stated'));
  assert.equal(getFact(f, 'ca.authorised_to_work').value, true);
  assert.equal(getFact(facts({ person: { authorised_to_work_in: [] } }), 'ca.authorised_to_work').value, false);
});

const relative = (more) => ({ relation: 'sibling', lives_in: 'CA', status: 'citizen', adult: true, ...more });
const family = (entries, name = 'relative_in_canada', partner_accompanying = false) =>
  fact({ person: { partner_accompanying }, family: entries }, `ca.family.${name}`);

test('a relative counts only when every condition holds', () => {
  assert.deepEqual(family([relative()]), { value: true, state: 'verified' });
  assert.equal(family([relative({ relation: 'niece-or-nephew' })]).value, true);
  for (const wrong of [{ relation: 'other' }, { lives_in: 'ZZ' }, { status: 'other' }, { adult: false }]) {
    assert.equal(family([relative(wrong)]).value, false, JSON.stringify(wrong));
  }
  assert.deepEqual(family([relative({ status: undefined })]), MISSING('details_not_stated'));
  assert.equal(family([relative({ status: undefined }), relative()]).value, true);
  assert.deepEqual(family([relative({ lives_in: 'ZZ', state: 'assumed' })]), { value: false, state: 'assumed' });
  assert.deepEqual(family([]), { value: false, state: 'verified' });
  assert.throws(() => family([relative({ status: 'pr' })]), /family\/0\/status.*permanent-resident.*"pr"/);
  assert.throws(() => family([relative({ relation: 'brother' })]), /family\/0\/relation.*sibling.*"brother"/);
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

test('a partner\'s first language is the one that is stronger overall', () => {
  // English 4, 9, 9, 9 against French 5 throughout.
  const languages = [ielts(scores(4.5, 7, 7, 7)), tef(scores(181, 151, 226, 226))];
  const f = facts({ partner: { languages } });
  assert.deepEqual(levels(f, 'ca.partner.language'), [4, 9, 9, 9]);
  assert.equal(getFact(f, 'ca.partner.language.clb_min').reason, 'first_language_not_chosen');
});

test('a partner known to have taken no test has level 0', () => {
  assert.deepEqual(fact({ partner: { languages: [] } }, 'ca.partner.language.clb_min'), { value: 0, state: 'verified' });
});
