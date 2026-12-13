# Nightly docs and art sync (agreed with Peter, December 2026)

A scheduled Claude run keeps `docs/` and `art/` describing what is on `main`. It runs every night at 04:17 UTC, after the daily code maintainability check (02:23 UTC) and the nightly video run (03:00 UTC).

## What it keeps current

| File | What | How |
| --- | --- | --- |
| `docs/gameplay.md` | Controls, mechanics, views, tuning | Prose by hand; the tuning tables are generated |
| `docs/screenshots/` | Game screenshots used by the README and docs | Generated, replaced only when more than 0.5% of pixels changed |
| `art/README.md` | Art style, asset inventory, where the game and the art differ | Prose by hand; the inventory is generated |
| `README.md` | Controls, layout table and play-test summary | By hand, only the parts that drifted |
| `docs/README.md` | Index of the docs | By hand |

`node scripts/docs-sync.mjs` rewrites the generated parts (blocks between `<!-- sync:NAME -->` markers, and the screenshots). `--check` changes nothing and exits 1 when something is out of date. It needs `npm ci`, `git lfs pull` and Playwright's Chromium.

## Each run

1. Find what changed on `main` since the last sync: `git log --since="2 days ago" main -- src art public tests index.html`, plus the last PR whose title starts with "Docs sync".
2. Run `node scripts/docs-sync.mjs`.
3. Read the merged changes and update the hand-written prose that they made wrong or left out: new controls, mechanics, views, art or assets, and any new drift between the game and the Blender art. Document only what is on `main`. Plans and design docs stay out of the repo (Peter's call, 13 December 2026).
4. If anything changed, open one PR titled "Docs sync: <what changed>" (Lane A), turn on squash auto-merge, and tell Peter in one line. If nothing changed, open no PR and send no message.

## Out of scope

- Game code, tests, CI and `package.json`. If the docs can't be made true without a code change, note it in the PR description and leave the code alone.
- The approved test screenshots (`tests/play/__screenshots__/`). Those belong to `views.spec.ts`.
- `docs/ci-speed.md`. The weekly CI speed check owns it.
- The Blender reference renders and `.blend` files in `art/renders/`. They set the art direction, so the sync never re-renders or replaces them. Drift goes under "Where the game and the art differ" in `art/README.md`.
- Code quality findings. The daily maintainability check owns those.

## Ask Peter first (Lane B)

- A screenshot change that looks like a bug rather than an intended change (missing duck, black frame, broken shading). Don't commit it. Show him the before and after.
- Anything that would describe a decision he hasn't made, or that rewrites the art direction notes rather than recording drift.
