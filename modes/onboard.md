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
3. **Education.** Every credential after secondary school, with the date it was finished. Is there a credential assessment report, and what level does it give? Use the level on the report.
4. **Languages.** Tests taken, with the date and the score in each ability. For a test not taken yet, ask what they honestly expect and mark it `planned`. For Canada, ask which of English and French is their first official language. For TEF Canada, ask which column of the certificate the scores come from.
5. **Work.** Each job in the last ten years: dates, hours a week, country, what they did. Then for each: employed or self-employed, paid, studying full time or not, and for work abroad, allowed to work there or not. These four change whether a job counts, so ask all of them.
6. **Partner**, only if one is coming: the same questions about education, languages and work in the country they want to move to.
7. **Money.** Savings they can use and prove, without loans or property, and the currency. Ask them to look up the exchange rate. Do not supply one from memory.
8. **The rest.** Job offers, nominations, trade certificates, and relatives in a country they want to move to. No to any of these is an empty list, `[]`. No answer means leaving it out.

For each thing they tell you, find out whether they **have the document** (leave `state` out), **believe it but have nothing to show yet** (`assumed`), or **have not done it yet** (`planned`).

## Occupation codes

A code is a judgement, and the person makes it.

1. Ask what they did each day. A job title is not enough.
2. Open the country's official occupation list. For Canada the page is the source `noc` in `routes/ca/_shared/work-experience.yml`.
3. Suggest two or three codes. Show the official description of each, from the page.
4. Let them choose. Say that the choice has to match their real duties, because an officer compares them.
5. Write the code in quotes.

If you cannot open the page, leave the code out and say so. Never give a code from memory.

## Finish

1. Show the whole file before saving it, and ask whether anything is wrong.
2. Write `config/profile.yml`.
3. Run `node scripts/doctor.mjs`. Fix a mistake in the file with the person. If it says a personal file is tracked by git, stop and sort that out first.
4. Say what is still missing and which of it matters most.
5. Offer to run the `route` mode.
