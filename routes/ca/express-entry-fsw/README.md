# Canada: Express Entry, Federal Skilled Worker Program

**What it is.** A permanent residence route for skilled workers, open to people outside Canada. You do not need a job offer.

**Who it suits.** People with at least one year of skilled work, strong English or French, and a completed credential.

Checked against the official pages on 2026-12-25. This is information, not legal or immigration advice.

## How it works

1. **Qualify.** Meet the minimum requirements and score 67 or more out of 100 on the selection factors (`fsw-grid`).
2. **Enter the pool.** Your profile gets a ranking score, the CRS (`crs`), and stays in the pool for up to 12 months.
3. **Get invited.** Canada holds rounds and invites the highest scores among the people each round is for.
4. **Apply.** You have 60 days after an invitation.

Qualifying is not the same as being invited. Many people pass step 1 and never reach step 3.

## Read this before trusting a score

- **Most rounds are not for everyone.** The last general round was on 23 April 2024. Since then, someone without Canadian work or a provincial nomination has mostly needed a category, such as French or a listed STEM, trade, transport, education or healthcare occupation. Results show what each round required. A score above a cut-off means nothing if you were not in the group the round was for. A score equal to the cut-off is not a sure invitation either, because ties go to whoever submitted a profile first.
- **The ranking score changed on 3 November 2026.** A job offer in a high-wage occupation earns points again, and no longer needs a labour market assessment. Older guides and calculators may be wrong about this. Rounds before that date are marked, because nobody in them had points for a job offer or high-wage work.
- **Self-employed work is counted three ways.** The official page counts it for points on the selection grid. It does not say whether it counts for the minimum year. For the ranking score, work abroad has to be "with one or more employers", with no mention of self-employment. The tool counts it on the grid and leaves the other two open. Ask a licensed adviser if this is your case.
- **Your degree counts as the level on your assessment report**, not the name on the certificate.

## What the tool does not check

Every result lists these: living outside Quebec, admissibility (security, criminal and medical), whether you did the main duties of your occupation, whether you can legally access your money, and whether work in Canada was for a Canadian employer while you had temporary status. Remote work for an employer elsewhere is not Canadian experience.

Special rules for physicians and for university professors and lecturers are not covered.

## How the numbers were checked

- Both grids come from the official pages, and the ranking score was checked against the Ministerial Instructions.
- Each test persona in [`fixtures/`](fixtures) was worked out by hand first. The working is in the file.
- The ranking score was compared with the scoring code on IRCC's own calculator page, on 2026-12-25, for the seven personas and for more than 10,000 random profiles. There were no differences. That checks the arithmetic. It cannot check which facts count, or the selection grid, which has no official calculator.
- An independent reviewer checked both grids, the rounds, the occupation list and the code against the same pages.

## Sources

Every value in [`route.yml`](route.yml), [`points.yml`](points.yml) and [`../_shared/`](../_shared) names its official source and the date it was checked. Start with the [program page](https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/express-entry/who-can-apply/federal-skilled-workers.html).

To check someone who offers paid advice, use the [register of the College of Immigration and Citizenship Consultants](https://www.college-ic.ca/protecting-the-public/find-an-immigration-consultant).
