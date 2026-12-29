# The level kit: plan (agreed with Peter, 26 December 2026)

Goal: a new level starts from shared parts instead of a copy of the last level. The nightly maintainability check ([maintainability.md](maintainability.md)) works through the steps below, up to three a night, until every level uses the kit.

**Building a level now?** Use the parts marked done. Don't wait for the others: build the level the quickest way, and the nightly run moves it onto the kit later.

## What the levels repeat today

| Part | Where the copies are |
| --- | --- |
| The to-do note, the count at the top, the hint strip, keeping the two apart on a phone | `kitchenView.ts`, `gardenHud.ts`, `slideHud.ts`, `poolHud.ts`, `pipesHud.ts` |
| The big cheer word | `shout.ts`, and again in `poolHud.ts` |
| Keys, touch, gamepad, mouse, letting go when the window loses focus, R to restart | the bath, in `main.ts` |
| Fading in from the last level and out to the next, and coming back with the browser's Back button | the bath, in `main.ts`, and `pipesView.ts`, which differ (see step 5) |
| Ducklings: following in a line, and being drawn | `garden.ts`, `slideDucklings.ts`, `poolDucklings.ts` and the three views |
| Starting a level, and its test hooks | one branch and one block per level in `main.ts` |

## Steps

Each is one PR or more, within the size limits, and leaves every level working. Do them in this order unless open work is in the way. Re-read the code before each one: levels change quickly, so correct this page when it's out of date.

1. [x] **Small sums.** `src/sums.ts`: `angleTo` turns by the shortest way round, and `sceneRandom` gives the same random numbers every run, for scenery, splashes and drops. (`seededRandom` is the same with slightly different rounding, for the rules that already use it.)
2. [ ] **Notes.** One module for the paper look, the to-do note, the count, the hint strip and keeping them apart. Move one or two levels a PR. Small differences in place, size and style may be matched (see "Notes and menus"). Done: the note that asks for a goal, `GoalNote` in `src/goalNote.ts`. Started: `showHint` in `src/notes.ts` is the hint strip, ready to use; the kitchen, garden, slide and pool are on it. The pipes' strip has no paper behind it, unlike the others: moving it onto `showHint` is a change to match, so give it a PR of its own (`--notes`). The bath's strip is plain too, and is in `main.ts`.
3. [ ] **Cheers.** The pool uses `Shout` like the slide and garden.
4. [ ] **Controls.** `addControls` in `src/controls.ts` wires up keys, touch, gamepad, mouse and focus for a level. Each level passes what its button does and how it restarts, so its own rules stay (the slide restarts from its card, the garden doesn't restart while leaving). Every level but the bath is on it. Left: the bath, whose own copy is in `main.ts`.
5. [x] **Coming and going.** `Passage` in `src/passage.ts` does the fade in, the fade out, the next address and the Back button. The kitchen, garden, slide and pool are on it. The bath and the pipes stay as they are: the duck comes into both by falling or bobbing up, not out of the light, and the pipes start the ride again on Back without loading the page again.
6. [ ] **Ducklings.** One module to draw a duckling, and one for following in a line if the three levels' rules turn out to be alike. Where they really differ, leave them apart.
7. [ ] **Starting a level.** Each level brings its own setup and test hooks in one shape, and `main.ts` looks it up from the list in `levels.ts` instead of naming every level. `window.__game` keeps its names and what they do. (The inspection views stay in `main.ts`: Peter turned down moving them.)
8. [ ] **A page for starting a level.** `docs/new-level.md`: the smallest level that runs, made only of kit parts, and what to add (list entry, picture, tests, a `same-behaviour` session).

Not in the kit: each level's own rules, map, scenery, camera and water. Cameras and water look alike in code, but how they feel and look is Peter's call.

When all the steps are ticked, this page becomes the list of the kit's parts.

## For Peter to decide

Differences between levels that the nightly run noticed but may not change by itself. One line each: what differs, where, and what it would suggest.

- Nothing yet.
