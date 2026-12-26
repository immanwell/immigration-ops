# Germany: EU Blue Card (Blaue Karte EU)

**What it is.** A residence permit for skilled work in Germany, for people with a job offer that pays above a limit.

**Who it suits.** University graduates with a German job offer, and experienced IT workers, with or without a degree.

Checked against the official pages on 2026-12-26. This is information, not legal or immigration advice.

## How it works

You need a job offer in Germany for at least six months that fits your qualification. Then one of these four has to be true:

| You have | The offer | Salary limit |
|---|---|---|
| A recognised degree | in any occupation | standard |
| A recognised degree | in a listed shortage occupation, such as IT, engineering, medicine, nursing or teaching | lower |
| A recognised degree from the last three years | in any occupation | lower |
| Three years of IT work at the level of a degree in the last seven years, in place of a degree | in IT | lower |

The last row is also for people whose degree is not recognised, or does not fit the job.

The limits are a share of a yearly ceiling, so **they change every 1 January**. Your report shows the ones for its date. A card you already hold stays valid when they rise. The law looks at the salary when the card is issued, so an application from December can meet the January limit.

If you meet the conditions you have a right to the card. That is different from the Opportunity Card, where the authority decides.

The card lasts up to four years. Permanent residence is possible after 27 months of work with it, with German at A1, or after 21 months with German at B1. Pension contributions and some general conditions come on top. A husband or wife can join you without knowing German first.

## Read this before trusting a result

- **Look your degree up first.** [anabin](https://anabin.kmk.org/) lists universities and degrees. *Entspricht* or *gleichwertig*, from a university marked H+, is enough. So is a statement from the ZAB that says *entspricht* or *entspricht formal*. *Bedingt vergleichbar* is not.
- **The job does not have to be in your subject.** Outside regulated professions it fits when it usually needs a degree and uses at least part of what you learned.
- **Only the salary in the contract counts.** A holiday or Christmas bonus counts when the contract fixes the amount without conditions. Add it to the yearly salary in your profile. A bonus that depends on results does not count.
- **Part-time pay is not scaled up.** The amount you are really paid has to reach the limit.
- **For the recent degree, the date is the one on the certificate**, and the three years end on the day your application is complete. In the fast-track procedure it is the day the employer signs the agreement with the authority.
- **The Federal Employment Agency has to agree** at the lower salary, and at any salary when you rely on IT work. It must refuse a job through a temporary staffing agency. For IT work it also judges whether that work was at the level of a degree, so the tool marks those years as assumed.
- **Freelance IT work is an open point.** The law asks for work experience and does not mention self-employment. The tool counts it and marks it as assumed.

## What the tool does not check

- Whether a job really belongs to the occupation code you gave. The authority goes by the tasks in the contract.
- Everything listed under "The tool cannot check these" in your report.

## How the numbers were checked

- The conditions come from the German text of section 18g of the Residence Act. Where the law is unclear, the ministry's guidance to the authorities decides. It describes the rules as of 1 June 2024.
- The limits for 2026 match the ministry's official notice. Those for 2027 are worked out from the official ceiling and the share in the law. The ministry's notice for 2027 was not found on 2026-12-26.
- Each test persona in [`fixtures/`](fixtures) was worked out by hand first. The working is in the file.
- An independent reviewer compared this route with the law and the guidance on 2026-12-26, and found mistakes in how facts were combined. They are fixed, with a test for each. The fixes have not had a second review.

## Sources

Every value in [`route.yml`](route.yml) and [`../_shared/`](../_shared) names its official source and the date it was checked. Start with [section 18g](https://www.gesetze-im-internet.de/aufenthg_2004/__18g.html), or the [Federal Office for Migration's page in English](https://www.bamf.de/EN/Themen/MigrationAufenthalt/ZuwandererDrittstaaten/Migrathek/BlaueKarteEU/blauekarteeu-node.html).
