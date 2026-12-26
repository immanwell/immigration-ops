# Mode: assess

Compare every route in the countries the person chose. Read [`_shared.md`](_shared.md) first.

Use it as `assess`, or `assess --all` for every route there is.

## Steps

1. If `config/profile.yml` does not exist, offer the `onboard` mode and stop.
2. Run `node scripts/matrix.mjs`, with `--all` if they asked for it. It writes the table and every number, and prints the path of the file. If it stops with a message, the profile needs fixing: explain which field, and fix it with the person.
3. Read the file. If it lists routes that could not be worked out, say so first, with the reason.
4. If a German route has open questions about recognition, levels or occupations, the profile was probably written before Germany's questions existed. Offer to fill them in with `onboard`, the part "If Germany is on their list". Then run this mode again.
5. Replace the line under **In short** with your summary. Change nothing else in the file.
6. Give the person the same summary in the conversation, with the path of the file.
7. Offer the `route` mode for the one or two routes they want to know more about.

## The summary

**Two or three sentences first:** which routes are open to them now, which are one step away, and which are not realistic yet. Name what makes the difference.

Then up to four short points:

- **The question that settles most.** One answer often decides several routes, such as whether Germany recognises a degree. Put it first.
- **The change that helps on more than one route**, such as a language level.
- **What each route is for.** A permit to look for work, a permit for a job they already have, and permanent residence are different things. Say it when they stand next to each other.
- **The next date that matters** on any of the routes.

Use only numbers that are in the file. **Never compare points between routes**, and never add up fees across them.

If they told you what matters most to them, say how the routes differ on that. Leave the choice to them.

## Do not

- Rank the routes yourself, or call one the best. The order in the table is how close each is to a yes, and nothing more.
- Say a route is open when the table says "on assumptions" or "Unknown".
- Leave out a route because the answer is no. Say what stands in the way.
