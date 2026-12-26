# Mode: onboard

Interview the person and write `config/profile.yml`. Read [`_shared.md`](_shared.md) first.

`templates/profile.example.yml` explains every field. Follow its field names exactly.

## Before the first question

1. If `config/profile.yml` exists, read it, say what it covers, and offer to update it. Never overwrite it without a yes.
2. Tell the person, in your own words:
   - The answers go into one file on their machine, which git ignores.
   - What they type here is sent to the provider of the AI tool they are using. They can leave anything out, or fill in the file by hand.
   - "I don't know" is a good answer. The result will say what is missing.

## The interview

Ask **one section at a time**, and wait for the answer. Two or three questions in a message, not a form. Go in this order, because the later sections matter less if the first ones rule a route out:

1. **Where to.** Which countries, and what matters most to them. Say which countries have routes today: list the folders in `routes/`.
2. **You.** Date of birth, citizenships, where they live, marital status, whether a partner would move with them, and the size of the family. The family includes a partner and dependent children who are not coming.
3. **Education.** Every credential after secondary school, with the date it was finished. For one they are still studying for, ask when they expect to finish, write that date in `completed` and mark it `planned`. Without a date it never counts. Leave out studies they have given up. Is there a credential assessment report, and what level does it give? Use the level on the report. For Germany, see below.
4. **Languages.** Tests taken, with the date and the score in each ability. For a test not taken yet, ask what they honestly expect and mark it `planned`. If they cannot say, leave the scores out: the report then shows what a good and a very good result would give. For Canada, ask which of English and French is their first official language. For TEF Canada, ask which column of the certificate the scores come from. For Germany, ask for the level from A1 to C2 on the certificate, for English too, and for any German they have. Never turn a score into a level yourself.
5. **Work.** Each job in the last ten years: start and end dates, hours a week, country, what they did. Ask for the hours of every job, freelance work too: without them it is counted as full time. Then for each: employed or self-employed, paid, studying full time or not, and for work abroad, allowed to work there or not. These four change whether a job counts, so ask all of them. See "When a date is not known" below.
6. **Partner**, only if one is coming: the same questions about education, languages and work in the country they want to move to.
7. **Money.** Savings they can use and prove, without loans or property, and the currency. "I have none yet" is an amount of 0. "I would rather not say" means leaving the section out. These give different results, so ask which one they mean. Ask them to look up the exchange rate. Do not supply one from memory.
8. **The rest.** Time spent in a country they want to move to. Job offers, nominations, trade certificates, and relatives in a country they want to move to. No to any of these is an empty list, `[]`. No answer means leaving it out.

For each thing they tell you, find out whether they **have the document** (leave `state` out), **believe it but have nothing to show yet** (`assumed`), or **have not done it yet** (`planned`).

## If Germany is on their list

Ask these where they belong in the interview, and only of people who are thinking of Germany. Without them every German route says "unknown".

- **Each qualification.** Is it officially recognised where they earned it, and does Germany recognise it? For a degree, look it up together on https://anabin.kmk.org: first the university, then the degree. `templates/profile.example.yml` says which words there mean `full`. They read it out and decide. If they do not want to look now, leave it out and tell them that this one answer matters more than any other.
- **Training that is not a degree.** Did a German chamber of commerce abroad issue the certificate? If Germany recognised it, does the decision say it is equal to a degree?
- **The occupation each qualification leads to**, as a four-digit ISCO-08 code, and the same for each job.
- **Each job.** Was it skilled work that the qualification prepared them for? With several qualifications, ask about the first one that is recognised, because the tool counts from there.
- **Family.** Who would come along? The official amount to live on is for one person alone.
- **A job offer in Germany.** The yearly salary before tax with only the bonuses the contract fixes, how long it runs, and whether it fits their qualification.

## When a date is not known

Ask for the month before you settle for a year: a payslip, a contract or an old message often has it.

If they only know the year of a job, write the dates that give the **least** work: the last day it could have started and the first day it could have ended. Mark the job `assumed`, and tell them which dates you wrote and why. If they only know the month, do the same within the month. A real date can then only improve the result.

## Occupation codes

A code is a judgement, and the person makes it. Do this for **each job on its own**. Two jobs in the same field can need different codes, and one code on both can add up years that do not belong together.

1. Ask what they did each day. A job title is not enough.
2. Open the country's official occupation list. For Canada the page is the source `noc` in `routes/ca/_shared/work-experience.yml`. For Germany the codes that matter are printed with their German names in the ministry's guidance, number 18g.1.2.3. It is the source `guidance` in `routes/de/eu-blue-card/route.yml`.
3. Suggest two or three codes. Show the official description of each, from the page.
4. Let them choose. Say that the choice has to match their real duties, because an officer compares them.
5. Write the code in quotes.

If you cannot open the page, leave the code out and say so. Never give a code from memory.

## Finish

1. Show the whole file before saving it, and ask whether anything is wrong.
2. Write `config/profile.yml`, then run `chmod 600 config/profile.yml` so that no other account on the computer can read it. Windows does not need this.
3. Run `node scripts/doctor.mjs`. Fix a mistake in the file with the person. If it says a personal file is tracked by git, stop and sort that out first.
4. Say what is still missing and which of it matters most.
5. Offer to run the `assess` mode, which compares every route in the countries they chose.
