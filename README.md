# immigration-ops

**Find the migration route that fits your real profile, with every number sourced and dated.**

[![CI](https://github.com/immanwell/immigration-ops/actions/workflows/ci.yml/badge.svg)](https://github.com/immanwell/immigration-ops/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Status: early](https://img.shields.io/badge/status-early-orange.svg)](ROADMAP.md)

immigration-ops is an open-source, local-first tool that runs inside an AI coding CLI such as
Claude Code, or on its own from a terminal. You describe yourself once. It checks you against the
official rules of a migration route, shows whether you qualify, how you score, what the answer
rests on, and what would change it.

It does for moving country what [career-ops](https://github.com/santifer/career-ops) does for
job search. It informs and prepares. It never files anything, and it is not legal advice.

> **Status: early.** One route works from start to finish: Canada's Express Entry, Federal Skilled
> Worker Program. More of Canada and Germany come next. See [what works today](#what-works-today).

## Try it

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 20 or later.

```bash
git clone https://github.com/immanwell/immigration-ops.git
cd immigration-ops
npm ci
npm run doctor
```

**See a report first**, for an invented nurse called Amara:

```bash
npm run report -- --route ca/express-entry-fsw --profile examples/amara/profile.yml
```

It prints the path of the file it wrote. A [finished one](examples/amara/report-ca-express-entry-fsw.md)
is in the repository.

**Then your own, with Claude Code.** Start `claude` in this folder and type:

```
/immigration-ops onboard
/immigration-ops assess
/immigration-ops route ca/express-entry-fsw
```

The first interviews you and writes your profile. The second compares every route in the countries you
chose. The third writes a full report on one route and explains it. In another AI coding CLI, ask it
to follow `modes/onboard.md`, `modes/assess.md` and `modes/route.md`.

**Or without any AI.** Copy the template, change every value in it, and run the report:

```bash
mkdir -p config && cp templates/profile.example.yml config/profile.yml
chmod 600 config/profile.yml   # not needed on Windows
npm run matrix
npm run report -- --route ca/express-entry-fsw
```

Your profile and reports stay on your machine, and git ignores them. If you use an AI tool, what it
reads and what you type to it go to its provider.

To update, run `git pull && npm ci`. It never touches your files.

## Why I am building this

I am an infrastructure engineer in Kampala, Uganda, and I am planning a move to Germany or
Canada. I did the research by hand first, one route at a time, and it taught me three things.

1. **The route that looks easiest often is not.** One route I took for the easy option asked
   for more than a route I already qualified for. I only saw it once both were laid side by
   side against my own profile.
2. **Every blog post has a different number.** Thresholds, cut-offs and fees change several
   times a year. Most of what you find is undated, and some of it is selling something.
3. **Where you start from changes everything.** Which embassy handles you, how your degree is
   recognised, how you prove freelance work, how long a police certificate takes. Tools built
   for strong passports skip all of it.

So I am building the tool I wanted: one that treats the rules as data with sources, does the
arithmetic in tested code, and is honest about what it does not know.

## How it is different

| | |
|---|---|
| **Rules are data** | Thresholds, points grids, fees and document lists live in versioned files. Each one cites an official government source and the date it was last checked. |
| **Arithmetic is code** | Eligibility and points are computed by a deterministic, tested engine. The AI interviews you and explains the result. It never adds up points. |
| **Unknown is an answer** | A test you have not sat yet is shown as an assumption, with what happens without it. A missing fact is never a silent guess. |
| **Levers and clocks** | See what moves your result (a language level, a degree, a nomination) and what time does to it (a birthday, an expiring test, a rule's end date). |
| **Routes and origins** | Route packs describe the destination. Origin packs, planned for v0.3.0, describe your starting line: embassy, degree recognition, document legalisation, test centres. |
| **Changes are caught** | Every rule has a review date, and reports say when it has passed or when your copy is out of date. A number only ever changes through a reviewed pull request. Watching the official pages and announcements on a schedule is planned for v0.4.0. |
| **Private by design** | Everything runs on your machine. Your profile and documents are separated from the tool by a written data contract and ignored by git. |

## What a report looks like

From [Amara's report](examples/amara/report-ca-express-entry-fsw.md). She scores 427, counting a
French test she has planned and not taken yet:

| Date | Round | Condition | Lowest score invited | You are |
| --- | --- | --- | --- | --- |
| 2026-12-16 | French-language proficiency | NCLC 7 or higher in all four French abilities | 424 | 3 above |
| 2026-11-26 | STEM occupations | At least 12 months of full-time work in one listed STEM occupation in the past 3 years, in Canada or abroad | 547 | 120 below |
| 2026-09-04 * | Healthcare and social services occupations | At least 12 months of full-time work in one listed healthcare or social services occupation in the past 3 years, in Canada or abroad | 475 | 48 below |

\* The way scores are worked out changed after this round, so the comparison is rough.

| Change | Qualifying | Points |
| --- | --- | --- |
| A nomination from a province or territory | No change | Selection factors 0, Ranking score (CRS) +550 |
| One level higher in every English ability, your first official language | No change | Selection factors +1, Ranking score (CRS) +51 |
| A completed master's degree, assessed | No change | Selection factors +2, Ranking score (CRS) +27 |

The full report also has every point with its source, what happens if the French test does not work
out, the dates that matter in the next two years, documents, fees and the official pages.

## What works today

| Part | State |
|---|---|
| Engine: facts, rules, points, levers, clocks | Works |
| Canada, Express Entry (Federal Skilled Worker) | Works. The ranking score matched the code of the official calculator for more than 10,000 random profiles. |
| Germany, Opportunity Card and EU Blue Card | Work. An independent reviewer compared them with the law, and what they found is fixed. |
| `onboard`, `assess` and `route` modes | Work |
| More routes for Canada and Germany, and a side-by-side `compare` mode | v0.2.0 |
| Plan, documents and tracker modes, first origin pack | v0.3.0 |
| Source and announcement watch, sponsor and scam checks | v0.4.0 |
| career-ops bridge | v0.5.0 |

The full list, including the countries planned after Canada and Germany, is in
[ROADMAP.md](ROADMAP.md).

## Countries

| Stage | Countries |
|---|---|
| First, built by the maintainer | Canada, Germany |
| Next, open for co-maintainers | Australia, United Kingdom |
| Contributor packs | Poland, Norway, the Netherlands, Ireland, Portugal, Austria, Denmark, Sweden, Finland, New Zealand, the United States diversity lottery |
| Origin packs | Uganda first. Yours is welcome. |

Work and skilled routes come first. Study, family and investor routes come later, and the
pack format is designed not to block them.

## Works with career-ops

Many routes depend on a job offer, so job search and migration belong together.
immigration-ops is a separate project that follows career-ops conventions and will ship an
optional bridge: it can read your existing career-ops profile, and it can tell your job search
which salary thresholds, occupations and sponsor checks matter for the routes you are pursuing.

immigration-ops is an independent project. It is not affiliated with or endorsed by career-ops.

## Contributing

You do not need to write code to help.

- **Check a rule.** Open the official page, compare, and tell us or fix it. The guide is
  [verifying a rule](docs/guides/verifying-a-rule.md).
- **Add a route.** [Adding a route](docs/guides/adding-a-route.md) builds a small one step by step.
- **Ask for a route.** Open a [route request](https://github.com/immanwell/immigration-ops/issues/new/choose)
  with the official government links.
- **Describe your starting line.** If you have been through an application from your country, you
  know most of what an origin pack needs. The format comes in v0.3.0. Until then, use the
  [origin pack form](https://github.com/immanwell/immigration-ops/issues/new/choose).
- **Challenge the design.** The [design document](docs/design/2026-11-15-immigration-ops-design.md)
  is open for comment in [Discussions](https://github.com/immanwell/immigration-ops/discussions).

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It explains the one rule that matters most here:
no number enters this repository without an official source.

## Not legal advice

immigration-ops compiles general information from public official sources. It can be out of
date or wrong. It is not legal or immigration advice, and giving paid immigration advice is
regulated in several countries. Check the official source before you act, and use a licensed
adviser when you need one. See [LEGAL_DISCLAIMER.md](LEGAL_DISCLAIMER.md).

## License

[MIT](LICENSE). Built by [Em](https://em.is-a.dev) ([@immanwell](https://github.com/immanwell))
and contributors.
