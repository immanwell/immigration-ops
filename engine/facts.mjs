/**
 * Turns a profile into facts: named values that rules and points grids read.
 *
 * Every fact carries a state, so a result can say what it rests on. This module does no file
 * or network access and never modifies the profile it is given.
 *
 * @typedef {'verified'|'assumed'|'planned'|'missing'} FactState
 * `at_least` marks a number that can only turn out higher, such as years of work when one job
 * does not say enough to be counted. `reason` says why a fact is assumed, missing or a minimum.
 * `always_note` is for a reason the person should see even when no rule of the route reads the fact.
 * @typedef {{ value: any, state: FactState, reason?: string, at_least?: boolean, always_note?: boolean }} Fact
 * @typedef {Map<string, Fact>} Facts keys are dotted paths
 */

/** Weakest first. */
const STATES = Object.freeze(['missing', 'planned', 'assumed', 'verified']);

/** Lowest first. */
export const EDUCATION_LEVELS = Object.freeze([
  'secondary',
  'post-secondary-1y',
  'post-secondary-2y',
  'post-secondary-3y',
  'bachelor',
  'master',
  'professional',
  'doctorate',
]);

/**
 * The unit `experience.years` is measured in: a year at this many hours a week counts as one.
 * It is not an immigration rule. A country that defines full time differently, or counts only
 * some occupations, works from `profile.experience` in its own resolver.
 */
const FULL_TIME_HOURS = 30;

/** A partner's details have the same shape as the applicant's. */
const PARTNER_SECTIONS = ['languages', 'experience', 'education'];

/** Kept whole for country resolvers, which read the detail of each entry. */
const RAW_SECTIONS = ['languages', 'experience', 'education', 'nominations', 'job_offers', 'family',
  'certificates', 'funds', 'stays'];

const PERSON_FIELDS = ['citizenships', 'residence', 'marital_status', 'partner_accompanying', 'family_size',
  'authorised_to_work_in'];

const given = (value) => value !== undefined && value !== null;

/**
 * Parses an ISO date strictly. `path` names the field in the error.
 * @param {unknown} value
 * @param {string} path
 * @returns {{ y: number, m: number, d: number }}
 */
export function parseDate(value, path) {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const [y, m, d] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() === m - 1 && date.getUTCDate() === d) return { y, m, d };
  }
  throw new Error(`${path}: expected a date as YYYY-MM-DD, got ${JSON.stringify(value)}`);
}

/** @returns {FactState} the entry's state, `verified` when it does not give one */
function stateOf(entry, path) {
  const state = entry?.state ?? 'verified';
  if (!STATES.includes(state)) {
    throw new Error(`${path}/state: expected one of ${STATES.join(', ')}, got ${JSON.stringify(state)}`);
  }
  return state;
}

/**
 * The weakest of the given states. With no states there is nothing to rest on: `missing`.
 * @param {FactState[]} states
 * @returns {FactState}
 */
export function weakestState(states) {
  if (states.length === 0) return 'missing';
  return STATES[Math.min(...states.map((s) => STATES.indexOf(s)))];
}

/**
 * Age in whole years. Someone born on 29 February turns a year older on 1 March in a year
 * without that day.
 * @param {string} dateOfBirth YYYY-MM-DD
 * @param {string} asOf YYYY-MM-DD
 * @returns {number}
 */
export function ageOn(dateOfBirth, asOf) {
  const born = parseDate(dateOfBirth, 'person/date_of_birth');
  const now = parseDate(asOf, 'asOf');
  const hadBirthday = now.m > born.m || (now.m === born.m && now.d >= born.d);
  return now.y - born.y - (hadBirthday ? 0 : 1);
}

// February is always 29 here, so the same day in two different years is a whole number of
// months apart. Counting days and dividing by 365.25 would put exactly three years at 2.998
// and drop a person into the band below.
const MONTH_LENGTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** A date's position on a line measured in months. */
export const monthsAt = ({ y, m, d }) => y * 12 + (m - 1) + (d - 1) / MONTH_LENGTH[m - 1];

function dayAfter({ y, m, d }) {
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return { y: next.getUTCFullYear(), m: next.getUTCMonth() + 1, d: next.getUTCDate() };
}

/** @returns {{ level: Fact, count: Fact }} */
function educationFacts(entries, asOf, section) {
  const held = entries
    .map((entry, i) => {
      const path = `${section}/${i}`;
      const rank = EDUCATION_LEVELS.indexOf(entry.level);
      if (rank === -1) {
        throw new Error(`${path}/level: expected one of ${EDUCATION_LEVELS.join(', ')}, got ${JSON.stringify(entry.level)}`);
      }
      if (given(entry.completed)) parseDate(entry.completed, `${path}/completed`);
      return { rank, state: stateOf(entry, path), completed: entry.completed };
    })
    // ISO dates sort as text.
    .filter(({ completed }) => given(completed) && completed <= asOf);

  const credentials = held.filter(({ rank }) => rank > EDUCATION_LEVELS.indexOf('secondary'));
  const count = {
    value: credentials.length,
    state: credentials.length ? weakestState(credentials.map((c) => c.state)) : 'verified',
  };
  if (held.length === 0) {
    return { level: { value: undefined, state: 'missing', reason: 'not_completed' }, count };
  }

  // Only the entries at the top level decide the answer, and one solid entry is enough.
  const top = Math.max(...held.map(({ rank }) => rank));
  const states = held.filter(({ rank }) => rank === top).map(({ state }) => STATES.indexOf(state));
  return { level: { value: EDUCATION_LEVELS[top], state: STATES[Math.max(...states)] }, count };
}

/**
 * Full-time-equivalent years up to and including `asOf`. First and last days both count. At any
 * moment the hours of all jobs held are added together and capped at full time, so two jobs at
 * once are never two years in one.
 * @param {object[]} entries
 * @param {string} asOf
 * @param {{ withinYears?: number, fullTimeHours?: number, section?: string }} [opts] `withinYears`
 *   counts only the last so many years. `section` names the entries in an error.
 * @returns {Fact}
 */
export function experienceYears(entries, asOf, { withinYears = Infinity, fullTimeHours = FULL_TIME_HOURS, section = 'experience' } = {}) {
  const limit = monthsAt(dayAfter(parseDate(asOf, 'asOf')));
  const earliest = limit - withinYears * 12;
  let hoursAssumed = false;
  const jobs = [];

  entries.forEach((entry, i) => {
    const path = `${section}/${i}`;
    const from = monthsAt(parseDate(entry.start, `${path}/start`));
    const to = given(entry.end) ? monthsAt(dayAfter(parseDate(entry.end, `${path}/end`))) : limit;
    if (given(entry.end) && to <= from) throw new Error(`${path}/end: is before the start date`);
    const hours = entry.hours_per_week ?? fullTimeHours;
    if (typeof hours !== 'number' || hours < 0) {
      throw new Error(`${path}/hours_per_week: expected a number of 0 or more, got ${JSON.stringify(hours)}`);
    }
    const state = stateOf(entry, path);
    if (from >= limit || to <= earliest) return;
    const stated = given(entry.hours_per_week);
    if (!stated) hoursAssumed = true;
    jobs.push({ from: Math.max(from, earliest), to: Math.min(to, limit), hours, state: stated ? state : weakestState([state, 'assumed']) });
  });

  const edges = [...new Set(jobs.flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b);
  let months = 0;
  for (let i = 1; i < edges.length; i += 1) {
    const hours = jobs
      .filter(({ from, to }) => from <= edges[i - 1] && to >= edges[i])
      .reduce((sum, j) => sum + j.hours, 0);
    months += (edges[i] - edges[i - 1]) * (Math.min(hours, fullTimeHours) / fullTimeHours);
  }

  return {
    // Four decimals is finer than a day and clears floating-point dust at whole years.
    value: Math.round((months / 12) * 1e4) / 1e4,
    state: jobs.length ? weakestState(jobs.map((j) => j.state)) : 'verified',
    ...(hoursAssumed && { reason: 'hours_not_stated' }),
  };
}

/**
 * Builds the country-neutral facts. A section the profile leaves out produces no facts, and
 * `getFact` reports those as missing. A value that cannot be read throws an error naming the
 * field.
 * @param {object} profile
 * @param {{ asOf: string }} opts the date to evaluate at, YYYY-MM-DD
 * @returns {Facts}
 */
export function buildFacts(profile, { asOf }) {
  parseDate(asOf, 'asOf');
  /** @type {Facts} */
  const facts = new Map();
  const { person, experience, funds, partner } = profile;

  if (given(person?.date_of_birth)) {
    facts.set('person.age', { value: ageOn(person.date_of_birth, asOf), state: 'verified' });
  }
  for (const field of PERSON_FIELDS) {
    if (given(person?.[field])) facts.set(`person.${field}`, { value: person[field], state: 'verified' });
  }

  for (const [owner, prefix] of [[profile, ''], [partner, 'partner.']]) {
    if (!given(owner?.education)) continue;
    const { level, count } = educationFacts(owner.education, asOf, `${prefix.replace('.', '/')}education`);
    facts.set(`${prefix}education.highest_level`, level);
    facts.set(`${prefix}education.credential_count`, count);
  }
  if (given(experience)) facts.set('experience.years', experienceYears(experience, asOf));

  for (const field of ['amount', 'currency']) {
    if (given(funds?.[field])) {
      facts.set(`funds.${field}`, { value: funds[field], state: stateOf(funds, 'funds') });
    }
  }

  const keepRaw = (owner, name, sections) => {
    for (const section of sections) {
      const raw = owner?.[section];
      if (!given(raw)) continue;
      const entries = Array.isArray(raw) ? raw : [raw];
      const states = entries.map((entry, i) => stateOf(entry, `${section}/${i}`));
      facts.set(`${name}.${section}`, { value: raw, state: states.length ? weakestState(states) : 'verified' });
    }
  };
  keepRaw(profile, 'profile', RAW_SECTIONS);
  keepRaw(partner, 'partner', PARTNER_SECTIONS);
  return facts;
}

/**
 * @param {Facts} facts
 * @param {string} path
 * @returns {Fact} a missing fact when the path is not there
 */
export function getFact(facts, path) {
  return facts.get(path) ?? { value: undefined, state: 'missing' };
}

/**
 * A copy of the facts with some replaced. An override of `undefined` removes the fact.
 * @param {Facts} facts
 * @param {Record<string, any>} overrides
 * @param {FactState} [state]
 * @returns {Facts}
 */
export function withOverrides(facts, overrides, state = 'assumed') {
  const copy = new Map(facts);
  for (const [path, value] of Object.entries(overrides)) {
    if (value === undefined) copy.delete(path);
    else copy.set(path, { value, state });
  }
  return copy;
}
