# Maintainability check (agreed with Peter, December 2026)

A scheduled Claude run looks at the game's code every night and makes it easier to change: clearer names and structure, less duplication, simpler logic, pure logic pulled out of `main.ts` into testable modules. The goal is that new features land quickly and smoothly. Refactors that change nothing a player could notice merge without Peter.

Scope: production code (`src/`, `art/` scripts, `scripts/`). Test-suite speed belongs to the CI speed check (`docs/ci-speed.md`); don't change tests here except to follow code that moved (renamed imports, a unit test for logic you pulled out).

## Each run

1. Start from the latest `main`. List the open PRs and the files they touch (`gh api repos/pmatev/duck-game/pulls?state=open`, then `.../pulls/N/files`). **Don't edit any file an open PR touches**, so feature threads never have to resolve conflicts with a refactor. If an open PR of this loop's own is still unmerged, fix or finish that one instead of starting another.
2. Read the code and pick the **one** change with the best payoff now. Good candidates, roughly in order:
   - Code that a feature thread is clearly about to extend (look at open PRs, the threads' plans and `docs/`), where a small reshaping now makes that feature simpler.
   - Duplication: the same logic or constants in two places.
   - Long functions or files doing several jobs (`main.ts` especially): split them along clear seams.
   - Game logic tangled with rendering or the DOM: move it into a plain module with unit tests, like `src/sim.ts`.
   - Unclear names, dead code, stale comments, unused exports, loose types (`any`).
3. **Not** worth a PR: style-only churn, renaming for taste, abstractions for features nobody has planned, and speed-ups without a measured problem (no premature optimisation). A performance change needs a measured frame-time or load-time problem first.
4. Make the change, keeping it small (limits below). If it is in Lane A, open the PR and enable squash auto-merge straight away. Watch it until it merges.
5. Nothing worth doing: change nothing, open no PR, send no message.

## Size limits

- One kind of change per PR (for example "split camera setup out of main.ts", not that plus a rename elsewhere).
- At most about **300 changed lines** of production code and **6 files**, not counting moved-but-unchanged lines and new unit tests. A bigger refactor gets split into steps that each leave `main` working, one per night.

## "No functionality changed": the proof every Lane A refactor needs

All of these, stated in the PR description:

1. **Same behaviour:** `node scripts/same-behaviour.mjs origin/main` prints `SAME`. It builds `main` and the branch, plays the same scripted sessions on both (in the bath: laps, bumps, corners, a seeded random wander, the tap and the plug, phone and ultrawide windows, a resize; the pipe ride from the plughole to the spiral; the kitchen sink and the flooded counter; the garden's stream and pond; the pose sheet) on the fixed 60 Hz timestep, and compares the game state through every session, the on-screen notes, and the picture at every checkpoint, pixel for pixel. Paste its last line into the PR.
2. **Same approved pictures:** nothing under `tests/play/__screenshots__` changes.
3. **Same tuning:** no gameplay or look value changes (speeds, drag, turn rates, bob, ripples, camera distances and lag, colours, sizes, timings, touch and gamepad thresholds). Moving a value to another file is fine; changing it is not.
4. **Same tests, still passing:** no test is removed, skipped or loosened (tolerances, timeouts, retries). Tests may follow code that moved, and new unit tests are welcome. `npm run check` and `npm run test:play` pass locally, and the required `checks` and `play` jobs are green.
5. **Reviewed:** run the code-review skill on the diff and fix what it finds before opening the PR.

If `same-behaviour` reports a difference, the change is not a pure refactor. Either find and undo the change in behaviour, or drop the PR. Don't update the sessions in the script to make it pass. Adding new sessions (for new features) is fine, in a PR of its own.

## Ask Peter first (Lane B, decision card with a recommendation)

- Anything a player could notice: movement feel, camera, art, shaders, sound, UI, controls. Even "obviously better" ones.
- Architectural shifts: a new library or dependency, a new folder structure, changing how the game loop, scenes or asset loading are organised, or replacing a module's approach (for example a physics library, an ECS).
- Removing a feature, a debug view or a test hook (`window.__game`, `?test`, `?view=`).
- Any refactor that needs `same-behaviour` to report a difference, or a test to change meaning.
- Anything that costs money.

## Reporting

On a night with a merged refactor, one line to Peter: what got simpler, and the PR link. No message on quiet nights.
