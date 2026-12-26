# Architecture

A short map of how immigration-ops is put together. The reasoning behind each choice is in the
[design document](docs/design/2026-11-15-immigration-ops-design.md). The boundary between the
tool's files and your files is in [DATA_CONTRACT.md](DATA_CONTRACT.md).

This describes what is built. Planned parts are marked.

## Principles

- **Rules are data.** Versioned YAML with an official source and a verification date on every value.
- **Arithmetic is code.** A deterministic, tested engine computes eligibility and points.
- **Unknown is an answer.** Missing and assumed facts are shown, never guessed away.
- **Local-first.** No account, no server. Your files stay on your machine.
- **Human in the loop.** The tool prepares and tracks. You decide and submit.
- **AI-agnostic.** Workflows are Markdown files any coding CLI can run. The engine needs no AI.

## Component map

```
     routes/<country>/                              origins/<country>/
     country.yml  _shared/  <route>/                origin.yml          (planned)
                       \                              /
   config/profile.yml   \                            /
   (yours)       ───────► engine/ (deterministic) ◄──── as-of date
                           facts ► rules, points ► levers, clocks
                                  │
                                  ▼
                 scripts/assess.mjs (JSON)   scripts/report.mjs, matrix.mjs (Markdown)
                                  │
                                  ▼
                 modes/*.md (AI: interviews, explains, writes "In short")
                                  │
                                  ▼
          config/   reports/   data/ (planned)                      (yours)
```

| Part | Path | State |
|---|---|---|
| Path contract | `engine/paths.mjs` | Built |
| Profile to facts | `engine/facts.mjs`, `engine/profile.mjs`, `engine/entries.mjs` | Built |
| Rules and points | `engine/rules.mjs`, `engine/points.mjs` | Built |
| One route, one person, one date | `engine/evaluate.mjs` | Built |
| What changes the result | `engine/levers.mjs`, `engine/clocks.mjs` | Built |
| Pack loading and schemas | `engine/pack.mjs`, `engine/schema.mjs`, `engine/schema/` | Built |
| Canada's own facts | `routes/ca/_shared/` | Built |
| Germany's own facts | `routes/de/_shared/` | Built |
| Route packs | `routes/ca/express-entry-fsw/`, `routes/de/opportunity-card/`, `routes/de/eu-blue-card/` | Built, more in v0.2.0 |
| Commands | `scripts/`: `assess`, `report`, `matrix`, `validate`, `doctor` | Built |
| Modes | `modes/onboard.md`, `modes/assess.md`, `modes/route.md` | Built, more in v0.2.0 |
| Origin packs | `origins/` | Planned, v0.3.0 |

Only `engine/pack.mjs` and `engine/schema.mjs` read files. The rest of the engine takes data and
returns data, so it can run in a browser later.

## How uncertainty travels

Every fact has a state: `verified`, `assumed`, `planned` or `missing`. A rule on a missing fact is
unknown, never "no". A result that needed an assumed or planned fact says so. A number can also be
marked `at_least`, when part of it could not be counted: it can meet a minimum, and it can never
fail one. Facts carry a `reason`, and `scripts/reasons.mjs` turns each into a sentence.

## Data flow

```
onboard ──► config/profile.yml ──► assess (every route in one table) ──► reports/NNN-matrix-*.md
                                    │
                                    ├──► route (one route in depth) ──► reports/NNN-<route>-*.md
                                    └──► plan: documents and tracker         (planned, v0.3.0)
```

## Quality gates

- `npm test`: unit tests, next to the code they test.
- `npm run validate`: every pack passes its schema, cites an official source for
  every value, and matches its hand-worked test personas.
- CI runs both on every pull request, checks internal links, and checks the pull request title.
- Scheduled jobs (v0.4.0) watch official sources and announcement feeds, and open an issue
  when a page changes, a notice is published or a pack passes its review date.

## Where to start reading

- The reasoning: `docs/design/2026-11-15-immigration-ops-design.md`
- The boundary: `DATA_CONTRACT.md`
- Adding a route: `docs/guides/adding-a-route.md`
- The first build: `docs/plans/2026-11-15-v0.1.0-first-route.md`
- Rules for AI assistants working here: `AGENTS.md`
