# The level kit: plan (agreed with Peter, 26 December 2026)

Goal: a new level starts from shared parts instead of a copy of the last level. The nightly maintainability check ([maintainability.md](maintainability.md)) works through the steps below, up to three a night, until every level uses the kit.

**Building a level now?** Start from the example in [new-level.md](new-level.md) and use the parts marked done. Don't wait for the others: build the level the quickest way, and the nightly run moves it onto the kit later.

## What the levels repeat today

| Part | Where the copies are |
| --- | --- |
| Fading in from the last level and out to the next, and coming back with the browser's Back button | the bath, in `main.ts`, and `pipesView.ts`, which differ (see step 5) |
| Ducklings: following in a line, and being drawn | `garden.ts`, `slideDucklings.ts`, `poolDucklings.ts` and the three views |

## Steps

Each is one PR or more, within the size limits, and leaves every level working. Do them in this order unless open work is in the way. Re-read the code before each one: levels change quickly, so correct this page when it's out of date.

1. [x] **Small sums.** `src/sums.ts`: `angleTo` turns by the shortest way round, and `sceneRandom` gives the same random numbers every run, for scenery, splashes and drops. (`seededRandom` is the same with slightly different rounding, for the rules that already use it.)
2. [x] **Notes.** The note that asks for a goal is `GoalNote` in `src/goalNote.ts`. The rest is in `src/notes.ts`: `showHint` says how to play in the strip at the bottom (every level is on it), and `Count` counts at the top, keeping itself clear of the goal note and the Levels button (the pipes, garden and pool are on it). The slide's points sit on the right under the sound button, so it uses only the `pill` they're drawn on.
3. [x] **Cheers.** `Shout` in `src/shout.ts` pops up a big word. The garden, slide, pool and the bath's homecoming use it. It shrinks a word that is too wide for the window.
4. [x] **Controls.** `addControls` in `src/controls.ts` wires up keys, touch, gamepad, mouse and focus for a level. Each level passes what its button does and how it restarts, so its own rules stay (the slide restarts from its card, the garden doesn't restart while leaving). Every level is on it; the bath has nothing to restart, so it leaves that out.
5. [x] **Coming and going.** `Passage` in `src/passage.ts` does the fade in, the fade out, the next address and the Back button. The kitchen, garden, slide and pool are on it. The bath and the pipes stay as they are: the duck comes into both by falling or bobbing up, not out of the light, and the pipes start the ride again on Back without loading the page again.
6. [ ] **Ducklings.** The three levels' rules for following in a line really differ, so they stay apart: the garden's swim in two files at a distance measured through the air, the pool's ease along behind one another on the flat, and the slide's do what the duck did at the same spot of the slide. Each level also poses them for its own moments. What they share is `tinted` (a duck of another colour), which sits in `gardenView.ts`. Left: give it a module of its own with the duckling's colour, once open work is off `slideView.ts`.
7. [ ] **Starting a level.** `startLevel` in `src/startLevel.ts` sets a level up by its id: a new level adds one line there (its setup, what it sounds like, whether it looks after its camera's field of view), and `main.ts` names none of them for that. The bath is still set up in `main.ts`. What its tests and pictures can do to it in test mode (`window.__game.pipes` and so on) is a block per level in `src/levelTests.ts`. Left, once open work is off `levels.ts`: the note at the top of it says "a setup branch in main.ts", which is now the line in `startLevel.ts`. `window.__game` keeps its names and what they do. (The inspection views stay in `main.ts`: Peter turned down moving them.)
8. [x] **A page for starting a level.** [new-level.md](new-level.md): the smallest level that runs, made only of kit parts, and what to add (list entry, picture, tests, a `same-behaviour` session). Keep its code working when a part it uses changes.

Not in the kit: each level's own rules, map, scenery, camera and water. Cameras and water look alike in code, but how they feel and look is Peter's call.

When all the steps are ticked, this page becomes the list of the kit's parts.

## For Peter to decide

Differences between levels that the nightly run noticed but may not change by itself. One line each: what differs, where, and what it would suggest.

- Nothing yet.
