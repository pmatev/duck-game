# The level kit (agreed with Peter, 26 December 2026)

A new level starts from shared parts instead of a copy of the last level. The plan to build the kit is finished: every part below is done and every level uses the ones it needs, except where this page says otherwise. The nightly maintainability check ([maintainability.md](maintainability.md)) keeps it that way: it moves new levels and new repeats onto the kit.

**Building a level now?** Start from the example in [new-level.md](new-level.md) and use the parts below. If one doesn't fit, build the level the quickest way, and the nightly run sorts it out later.

## The parts

| Part | Where | What it does |
| --- | --- | --- |
| Starting a level | `startLevel` in `src/startLevel.ts` | Sets a level up by its id. A new level adds one line: its setup, what it sounds like, whether it looks after its camera's field of view. |
| What tests can do to it | `src/levelTests.ts` | A block per level, for its tests and pictures in test mode (`window.__game.pipes` and so on). |
| Controls | `addControls` in `src/controls.ts` | Keys, touch, gamepad, mouse and focus. Each level passes what its button does and how it restarts. |
| Coming and going | `Passage` in `src/passage.ts` | The fade in from the last level, the fade out to the next, its address and the browser's Back button. |
| The goal note | `GoalNote` in `src/goalNote.ts` | Asks for one goal at a time. |
| How to play | `showHint` in `src/notes.ts` | The strip at the bottom. |
| Counts | `Count` in `src/notes.ts` | Counts at the top, keeping clear of the goal note and the Levels button. `pill` is the shape it's drawn on, for a count with a place of its own (the slide's points). |
| Cheers | `Shout` in `src/shout.ts` | Pops up a big word, and shrinks one that is too wide for the window. |
| Ducklings and hens | `duckling` and `tinted` in `src/tinted.ts` | The duck in another colour and size. |
| Splashes | `Drops` in `src/drops.ts` | White drops that fly up and fall. `burst` throws a ringful of them out of a spot. `Bits` under it draws pieces of any other shape, like the garden's foam. |
| Small sums | `src/sums.ts` | `angleTo` turns by the shortest way round. `sceneRandom` gives the same random numbers every run, for scenery, splashes and drops (`seededRandom` is the same with slightly different rounding, for the rules that already use it). |

## What stays apart, and why

- **Each level's own rules, map, scenery, camera and water.** Cameras and water look alike in code, but how they feel and look is Peter's call.
- **The bath** is set up in `main.ts`, and has nothing to restart.
- **The bath and the pipes don't use `Passage`.** The duck comes into both by falling or bobbing up, not out of the light, and the pipes start the ride again on Back without loading the page again.
- **How ducklings follow.** The garden's swim in two files at a distance measured through the air, the pool's ease along behind one another on the flat, and the slide's do what the duck did at the same spot of the slide. Each level also poses them for its own moments.
- **The inspection views** stay in `main.ts`: Peter turned down moving them.
- `window.__game` keeps its names and what they do.

## For Peter to decide

Differences between levels that the nightly run noticed but may not change by itself. One line each: what differs, where, and what it would suggest.

- Nothing yet.
