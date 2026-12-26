# Adding a route

This guide builds a small route pack from nothing. You need to be comfortable editing text files.
You need JavaScript only if the route uses facts the engine does not know yet, and that step is
marked.

The example is an invented country, Exampleland, with the code `yy`. Its rules mean nothing. A test
takes the files out of this page and validates them, so what you read here works.

## Before you write anything

1. **Open an issue** with the [route request form](https://github.com/immanwell/immigration-ops/issues/new/choose) and say you want to build it. That stops two people building the same pack.
2. **Collect the official pages.** You need the government page for eligibility, points, documents, fees and time limits. If a value has no official page, leave it out and say so in the pull request.
3. **Read the pages yourself.** A blog or an AI assistant can help you find a page. Neither can be the source.

## The files

```
routes/yy/country.yml                        the country, once
routes/yy/_shared/language-levels.yml        data several routes use, if any
routes/yy/_shared/resolvers.mjs              code for the country's own facts, if any
routes/yy/skilled-worker/route.yml           the rules
routes/yy/skilled-worker/points.yml          the points grids, if the route has them
routes/yy/skilled-worker/fixtures/*.yml      at least three invented people
routes/yy/skilled-worker/README.md           the route in plain words
```

Folder names are lower-case words joined by hyphens. The country folder is its two-letter ISO code.

## Step 1: the country

Skip this if the country already has a folder.

**`routes/yy/country.yml`**

```yaml
code: YY
name: Exampleland
official_domains: [gov.example] # an official source has to be on one of these, or a subdomain
currency: YYD
occupation_classification: Exampleland Occupation List
adviser_register: # the official list of people allowed to give paid advice
  name: Exampleland Register of Migration Advisers
  url: https://advisers.gov.example/register
fact_labels: # plain names for the country's own facts, see step 4
  yy.language: your Exampleland language test
```

List only domains the government controls. A private visa centre is not one.

## Step 2: the rules

**`routes/yy/skilled-worker/route.yml`**

```yaml
id: yy/skilled-worker # the same as the folder
name: Skilled Worker Permit
country: YY
authority: Exampleland Migration Office
kind: points-threshold
leads_to: { status: temporary-residence, on_grant: true }
status: active
verified: 2027-01-10 # the day you compared the whole file with its sources
review_by: 2027-04-10 # the day somebody has to do that again

sources:
  - id: eligibility
    title: "Skilled Worker Permit: who can apply"
    url: https://www.gov.example/skilled-worker/eligibility
    kind: official
    checked: 2027-01-10
  - id: fees
    title: Fee list
    url: https://www.gov.example/fees
    kind: official
    checked: 2027-01-10

requirements:
  - id: degree
    label: A bachelor's degree or higher
    rule: { fact: education.highest_level, op: in, value: [bachelor, master, professional, doctorate] }
    source: eligibility
  - id: language
    label: Exampleland language level 2 or higher
    rule: { fact: yy.language.level, op: gte, value: 2 }
    source: eligibility
  - id: pass-mark
    label: At least 65 points
    rule: { points: points-test, op: gte, value: 65 }
    source: eligibility

not_checked:
  - id: health
    label: You pass a medical exam
    source: eligibility

points: [points-test]

levers:
  - id: language-3
    label: Language level 3
    raise_to: { yy.language.level: 3 }

documents:
  - id: passport
    label: Passport
    issued_by: Your country's passport office
    source: eligibility

fees:
  - { id: application, label: Application fee, amount: 300, currency: YYD, per: applicant, source: fees }

timeline:
  - { id: decision, label: Time to a decision, duration: { min: 4, max: 8, unit: weeks }, source: eligibility }
```

### Writing a rule

| Shape | Means |
|---|---|
| `{ fact, op, value }` | Compare one fact about the person |
| `{ points, op, value }` | Compare the total of a grid |
| `{ all: [...] }` | Every rule in the list |
| `{ any: [...] }` | At least one of them |
| `{ not: ... }` | The opposite |

`op` is `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in` or `exists`. The first two take one value, the
next four take a number, `in` takes a list, and `exists` takes none.

You never write what happens when a fact is missing. The engine answers "unknown" and names it.

Put a condition you cannot express as a rule under `not_checked`. Every result lists those, so
nobody takes "yes" for more than it is.

## Step 3: the points

Skip this if the route has no points.

**`routes/yy/skilled-worker/points.yml`**

```yaml
grids:
  points-test:
    label: Points test
    max: 100
    factors:
      - id: age
        label: Age
        kind: bands
        input: person.age
        bands: [{ min: 18, max: 34, points: 30 }, { min: 35, max: 44, points: 15 }]
        default: 0
        source: eligibility
      - id: education
        label: Education
        kind: lookup
        input: education.highest_level
        map: { bachelor: 20, master: 30, professional: 30, doctorate: 30 }
        default: 0
        source: eligibility
      - id: work
        label: Years of work
        kind: bands
        input: experience.years
        bands: [{ min: 1, below: 3, points: 10 }, { min: 3, points: 20 }]
        default: 0
        source: eligibility
      - id: language
        label: Language
        kind: bands
        input: yy.language.level
        bands: [{ min: 2, below: 3, points: 10 }, { min: 3, points: 20 }]
        default: 0
        source: eligibility
```

| `kind` | Use it for | Fields |
|---|---|---|
| `bands` | A number in a range | `input`, or `inputs` to add several numbers up. `bands` with `points` |
| `lookup` | A word from a list | `input`, `map` |
| `matrix` | A table with two sides | `rows` and `cols`, each with an input and `bands` that lead to a `key`. `cells` |
| `group` | Factors with a shared limit | `factors`, `cap`, `take: highest` to count only the best one |

- A band includes its `min` and its `max`. Use `below` in place of `max` for numbers that are not whole, such as years: `below: 3` leaves no gap before 3.
- `default` is what a known value outside the table gets. Without it, such a value stops with an error.
- `when` takes a rule and drops the factor for people it does not fit.

## Step 4: facts of the country's own

Some facts come ready from the profile:

| Fact | Is |
|---|---|
| `person.age` | Whole years on the date of the assessment |
| `person.family_size`, `person.marital_status`, `person.partner_accompanying`, `person.residence` | As in the profile |
| `education.highest_level` | The highest finished level, from `secondary` to `doctorate` |
| `experience.years` | Years of work, where 30 hours a week counts as full time |
| `funds.amount`, `funds.currency` | As in the profile |

`experience.years` is a rough count of all work. Most countries count only some occupations, some
years or a different full-time week. Check the official page before you use it.

**Anything else needs code.** Exampleland has its own language test, so it needs the official table
and a function that reads it.

**`routes/yy/_shared/language-levels.yml`**

```yaml
verified: 2027-01-10
review_by: 2027-04-10
sources:
  - id: language
    title: Accepted language tests
    url: https://www.gov.example/language-tests
    kind: official
    checked: 2027-01-10
yy-test:
  source: language
  levels: [{ level: 1, from: 40 }, { level: 2, from: 60 }, { level: 3, from: 80 }]
```

**`routes/yy/_shared/resolvers.mjs`**

```js
import { getFact } from '../../../engine/facts.mjs';

/** Adds `yy.language.level`, from 0 to 3. */
export default function resolve(known, { shared }) {
  const facts = new Map(known);
  const set = (fact) => facts.set('yy.language.level', fact);
  const tests = getFact(facts, 'profile.languages').value;
  if (!tests) return facts; // the person has not said, so the fact stays missing

  const result = tests.find(({ test }) => test === 'yy-test');
  if (!result) return set({ value: undefined, state: 'missing', reason: 'no_accepted_test' });
  const score = result.scores?.overall;
  if (score === undefined || score === null) return set({ value: undefined, state: 'missing', reason: 'score_not_stated' });

  const reached = shared['language-levels']['yy-test'].levels.filter(({ from }) => score >= from);
  return set({ value: Math.max(0, ...reached.map(({ level }) => level)), state: result.state ?? 'verified' });
}
```

A real one also needs the date the result stops counting. Canada's
[`language.mjs`](../../routes/ca/_shared/facts/language.mjs) shows how.

[`engine/entries.mjs`](../../engine/entries.mjs) has helpers for reading the entries of a profile, such as
"does any of these pass, or is it unknown?". Use them before writing your own.

Four rules for a resolver:

1. **No number in the code.** Read it from the `.yml` file, which names its source.
2. **Never turn "not said" into "no".** Leave the fact missing and give a `reason`. Each reason has a sentence in [`scripts/reasons.mjs`](../../scripts/reasons.mjs), and a test fails when one has none.
3. **Pass on the `state`.** A planned test gives a planned fact.
4. **Give each fact a plain name** under `fact_labels` in `country.yml`. A label covers everything below its path.

## Step 5: three invented people

Every pack needs at least three: one who clearly qualifies, one who does not, and one on an edge.
**Work the result out by hand from the official page first**, and write the working in the file. If
you copy what the tool prints, the test proves nothing.

**`routes/yy/skilled-worker/fixtures/eligible.yml`**

```yaml
# Age 29 = 30, master = 30, five years = 20, score 85 is level 3 = 20. Total 100.
name: Clearly eligible
as_of: 2027-01-15
profile:
  person: { date_of_birth: 1997-04-02 }
  education: [{ level: master, completed: 2019-06-30 }]
  experience: [{ start: 2020-03-01, end: 2025-02-28, hours_per_week: 40 }]
  languages: [{ test: yy-test, language: yy, date: 2026-09-01, scores: { overall: 85 } }]
expect:
  eligibility: met
  points: { points-test: 100 }
  requirements: { degree: met, language: met, pass-mark: met }
```

**`routes/yy/skilled-worker/fixtures/not-eligible.yml`**

```yaml
# One point short of level 2. Age 29 = 30, master = 30, two years = 10, level 1 = 0. Total 70.
# The points are enough, so only the language stops this person.
name: Not eligible, language too low
as_of: 2027-01-15
profile:
  person: { date_of_birth: 1997-04-02 }
  education: [{ level: master, completed: 2019-06-30 }]
  experience: [{ start: 2022-01-01, end: 2023-12-31, hours_per_week: 40 }]
  languages: [{ test: yy-test, language: yy, date: 2026-09-01, scores: { overall: 59 } }]
expect:
  eligibility: not_met
  points: { points-test: 70 }
  requirements: { degree: met, language: not_met, pass-mark: met }
```

**`routes/yy/skilled-worker/fixtures/edge.yml`**

```yaml
# On every edge at once. 35 today = 15, bachelor = 20, exactly three years = 20, a score of exactly
# 60 is level 2 = 10. Total 65, the pass mark.
name: Edge case, exactly on the pass mark
as_of: 2027-01-15
profile:
  person: { date_of_birth: 1992-01-15 }
  education: [{ level: bachelor, completed: 2014-06-30 }]
  experience: [{ start: 2022-01-01, end: 2024-12-31, hours_per_week: 40 }]
  languages: [{ test: yy-test, language: yy, date: 2026-09-01, scores: { overall: 60 } }]
expect:
  eligibility: met
  points: { points-test: 65 }
  requirements: { degree: met, language: met, pass-mark: met }
```

Never base a persona on a real person, including yourself.

## Step 6: check it

```bash
npm run validate
npm test
```

`validate` fails when a value has no source, a source marked official is on another domain, a fact
has no plain name, or a persona gets a different result from yours. When a persona differs, go back
to the official page before you change anything. The mistake can be in the rule or in your working.

Then read the report as a stranger would:

```bash
npm run report -- --route yy/skilled-worker --profile examples/amara/profile.yml
```

## Step 7: the README and the pull request

Write a short `README.md` in the route's folder: what the route is, who it suits, how it works, what
the tool does not check, and anything that catches people out.
[Express Entry's](../../routes/ca/express-entry-fsw/README.md) is a good model.

Title the pull request `data(yy/skilled-worker): add the skilled worker permit`. In the description,
quote the official text for the values that decide the result. If you want to look after the country
from now on, say so. [GOVERNANCE.md](../../GOVERNANCE.md) explains what that means.

## Every field in route.yml

The schema in [`engine/schema/route.schema.json`](../../engine/schema/route.schema.json) is the
final word.

| Field | Needed | What it is |
|---|---|---|
| `id` | yes | `<country>/<route>`, the same as the folder |
| `name` | yes | The official name in English |
| `country` | yes | Two capital letters |
| `authority` | yes | Who decides |
| `kind` | yes | `points-draw`, `points-threshold`, `employer-sponsored`, `job-seeker`, `vocational`, `nomination` or `lottery` |
| `leads_to` | yes | `status` you get, and `on_grant`: true when you get it with the decision, false when it comes later |
| `status` | yes | `active`, `pilot`, `paused` or `closed` |
| `verified`, `review_by` | yes | See [verifying a rule](verifying-a-rule.md) |
| `effective_from`, `effective_until` | no | For a route that starts or ends. Both days count |
| `sources` | yes | `id`, `url`, `kind` (`official` or `secondary`), `checked`, and a `title`. No value may rest on a secondary source. Leave `fingerprint` out: it is kept for a later version |
| `requirements` | yes | `id`, `label`, `rule`, `source`. A rule that starts or ends takes `effective_from` and `effective_until`. `amounts` shows sums the person needs, each with a `label`, a `fact` and its `currency` |
| `not_checked` | no | `id`, `label`, `source` |
| `points` | with grids | The names of the grids in `points.yml` |
| `competitiveness` | no | For routes with rounds: the `grid` to compare, the `draws` file in `_shared/`, and the `program` whose rounds count |
| `levers` | no | `id`, `label`, one of `set`, `raise_to` or `add`, and `when` to show it only to some people |
| `documents` | no | `id`, `label`, `issued_by`, `source`, and if the page says so `lead_time` and `valid_for` |
| `fees` | no | `id`, `label`, `amount`, `currency`, `per` (`applicant`, `partner`, `child`, `person` or `family`), `source`. `optional: true` keeps a fee that only some people pay out of the total |
| `timeline` | no | `id`, `label`, `duration`, `source` |
| `next` | no | What the status can turn into later: `id`, `label`, `source`, and `after` for the least time it takes |
| `unlocks` | no | Routes this one opens: `route`, `label`. Reports do not show it yet |

A duration has a `max`, a `unit` (`days`, `weeks` or `months`) and sometimes a `min`.
