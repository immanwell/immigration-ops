---
name: immigration-ops
description: Work out which migration routes are open to someone, from official rules with sources. Use when the person asks about their chances of moving to another country, a visa or residence route, Express Entry or CRS points, or wants to set up or update their immigration profile.
---

# immigration-ops

Usage: `/immigration-ops <mode> [arguments]`

1. Read `modes/_shared.md`. Its rules apply to every mode.
2. Read `modes/_custom.md` if it exists.
3. Read `modes/<mode>.md` and follow it.

| Mode | File | Does |
|---|---|---|
| `onboard` | `modes/onboard.md` | Interviews the person and writes their profile |
| `assess` | `modes/assess.md` | Compares every route in the countries they chose |
| `route` | `modes/route.md` | Writes a full report on one route |

With no mode: if `config/profile.yml` does not exist, suggest `onboard`. Otherwise suggest
`assess`.

A mode that is not in the table does not exist yet. Say so, and point to `ROADMAP.md`.
