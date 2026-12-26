# Germany: Opportunity Card (Chancenkarte)

**What it is.** A residence permit for up to a year, to look for skilled work in Germany or for a way to have a qualification recognised. You do not need a job offer.

**Who it suits.** People with a degree, or training of at least two years, who can pay for the time it takes to find work.

Checked against the official pages on 2026-12-26. This is information, not legal or immigration advice.

## How it works

There are two ways to get it.

1. **As a skilled worker (Fachkraft).** Germany recognises your qualification in full. You need no points and no language certificate.
2. **With points.** You need **all** of these: a qualification that is officially recognised where you earned it, German at A1 or English at B2, and at least 6 points.

Both ways need enough money to live on.

The card lets you work up to 20 hours a week on average, and try out jobs for up to two weeks each. **It does not allow self-employed work.** It can be extended once, by up to two years, if you find skilled work and no other permit fits. It does not lead to permanent residence by itself: the next step is a work permit, such as the EU Blue Card.

## Read this before trusting a score

- **Look your degree up first.** [anabin](https://anabin.kmk.org/) lists universities and degrees. *Entspricht* or *gleichwertig*, from a university marked H+, counts as full recognition, and then you need no points. *Bedingt vergleichbar* does not. It still shows that the degree is recognised where you earned it, which the way with points asks for.
- **"Not older than 35" ends the day before your 35th birthday.** The law can be read as including the whole year. The ministry tells the authorities to read it this way, and the same for 40. The day you apply counts.
- **Freelance work is an open point.** Neither the law nor the guidance mentions it. The tool counts it and marks it as assumed. The guidance asks for references from employers, so ask what proof is accepted for clients.
- **Work has to fit the qualification.** The qualification must have prepared you for the job, and the job must come after it. Unskilled work in the same field does not count.
- **English needs a certificate**, even if English is an official language where you live. The level counts, not a test score. An IELTS score alone is not turned into a level here.
- **Meeting every condition gives no right to the card.** The law says it *may* be issued.

## What the tool does not check

- Whether a partner who applies with you qualifies. That could add a point, so it is shown as open.
- The money a family needs. The official monthly amount is for one person.
- Certificates from a German chamber of commerce abroad.
- Everything listed under "The tool cannot check these" in your report.

**The monthly amount changes every year.** The one for 2026 is in the tool. Until the one for 2027 is, the money is shown as unknown from 1 January 2027.

## How the numbers were checked

- The conditions and points come from the German text of the Residence Act, sections 20a and 20b and the annex. Where the law is unclear, the ministry's guidance to the authorities decides. It describes the rules as of 1 June 2024.
- Each test persona in [`fixtures/`](fixtures) was worked out by hand first. The working is in the file.
- An independent review of the German routes comes before v0.2.0. It has not happened yet.

## Sources

Every value in [`route.yml`](route.yml), [`points.yml`](points.yml) and [`../_shared/`](../_shared) names its official source and the date it was checked. Start with [section 20a](https://www.gesetze-im-internet.de/aufenthg_2004/__20a.html), or the [Federal Employment Agency's page in English](https://www.arbeitsagentur.de/vor-ort/zav/working-and-living-in-germany/iss-en/issue-02-2026/opportunity-card). That page says "age under 35" where the law says "not older than 35", which is the same thing in the ministry's reading.
