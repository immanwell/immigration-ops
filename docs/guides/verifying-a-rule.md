# Verifying a rule

Rules change. This guide is for checking a pack against its official pages, whether you are fixing
one number or going through a whole file because its review date has passed.

It needs no code. It needs patience and the official page open in front of you.

## Find what to check

```bash
npm run validate
```

A warning such as `ca/_shared/draws.yml: was due for review by 2027-01-25` names a file whose review
date has passed. Reports made with it say so too.

If you came because one number looks wrong, search for it in `routes/<country>/`. The `source` next
to it leads to the entry under `sources` at the top of the file, and that has the link. In
`points.yml` the source is listed in the `route.yml` beside it.

## Compare

1. **Open every link under `sources` yourself, in a browser.** Not a search result, a cached copy or an AI model's summary.
2. **Compare every value that names that source**, not only the one you came for. Pages often change in several places at once.
3. **Read the text around the tables too.** Exceptions, dates and definitions live there.
4. **Copy the exact sentence or table row** for each value that changed. The pull request needs it.

| What you find | What to do |
|---|---|
| Nothing changed | Update the dates, see below. That is a useful pull request |
| A value changed | Change it, then the personas, then the dates |
| A change is announced for a later day | See "Rules with a start date" |
| The page moved | Update the `url`. Make sure it is the same page and not only a similar one |
| The page is gone, or you cannot open it | Do not touch the dates. Open an issue and say what you tried |
| The page is unclear, or two official pages disagree | Do not pick one. Open an issue and quote both |

## The dates

| Date | Where | Change it when |
|---|---|---|
| `checked` | Each source | You opened that page and compared every value that names it |
| `verified` | The top of the file | You did that for **every** source in the file |
| `review_by` | The top of the file | You changed `verified` |

If you checked one source out of six, update its `checked` and leave the other two dates alone.

For `review_by`, three months after `verified` is usual, and one month for lists that grow, such as
rounds of invitations. Choose an earlier day when a change has been announced.

## Rules with a start date

A requirement takes `effective_from` and `effective_until`, and both days count. Keep the old rule
until its last day and add the new one beside it with its own `id`:

```yaml
- id: language
  label: Language level 2 or higher
  rule: { fact: yy.language.level, op: gte, value: 2 }
  effective_until: 2027-06-30
  source: eligibility
- id: language-from-july-2027
  label: Language level 3 or higher
  rule: { fact: yy.language.level, op: gte, value: 3 }
  effective_from: 2027-07-01
  source: eligibility
```

A report then shows the day under "What time will do", when the change makes a difference to that
person.

Points grids, fees and shared files have no start dates. Set `review_by` to the day the change
starts, and open an issue so that it is not forgotten. Do not enter the new value early.

## Rounds of invitations

A new round goes at the top of the country's draws file, with its `number`, `date`, `category`,
`cutoff` and `source`. For a category that is not in the file, add it under `categories` with who it
is `open_to` and its `condition`.

## The personas

Run `npm run validate`. When a persona no longer matches, work its result out again **by hand** from
the official page, and update the working at the top of the file. Do not paste in the number the
validator prints. If your number and the validator's differ, one of the two is wrong, and finding
out which is the point.

If you changed a value and no persona moved, no persona covers it. Add one, or say in the pull
request why it is not worth one.

## The pull request

Title it `data(<country>/<route>): <what changed>`, for example
`data(ca/express-entry-fsw): update the proof of funds table`. This becomes a line in the changelog,
which is how people learn that a number moved.

Fill in the template:

- the official link
- the date you checked it
- the quoted text for each value that changed
- which personas moved, or why none did

One rule change in one pull request is easier to review than ten.

Quote only what is needed to show the value. Never include details of your own case.
