# Maintainability check (agreed with Peter, December 2026; new goal 26 December)

A scheduled Claude run works on the game's code every night. Its main goal is that **new levels get quicker to build**: it moves what the levels repeat into a shared kit, listed in [level-kit.md](level-kit.md). (The plan that built the kit is finished; its steps are in that page's history.) Refactors that change nothing a player could notice merge without Peter, and so does matching the levels' on-screen notes and menus to each other (see "Notes and menus").

Scope: production code (`src/`, `art/` scripts, `scripts/`). Test-suite speed belongs to the CI speed check (`docs/ci-speed.md`); don't change tests here except to follow code that moved (renamed imports, a unit test for logic you pulled out).

## Each run

1. Start from the latest `main`. If a PR of this loop's own is still open, finish that one first.
2. List the open PRs and the files they touch (`gh api repos/pmatev/duck-game/pulls?state=open`, then `.../pulls/N/files`), and keep off their files (see "Open work").
3. Read [level-kit.md](level-kit.md) and check it against the code. A level added since is part of the plan too. Take the first step that isn't done and isn't blocked by open work, and do as much of it as fits one PR.
4. Prove it (below), tick or update the plan in the same PR, open the PR, and turn on squash auto-merge straight away if the rules allow it. Watch it until it merges.
5. Start again from step 1 for the next one. Stop after **three merged PRs** in a night, or when nothing is free to do, or at 04:00 UTC (the docs sync starts at 04:17). One PR at a time: the next starts from a `main` that has the last one.
6. If every step of the plan is done or blocked, do at most **one** other refactor that night, the one with the best payoff now:
   - Code that a feature thread is clearly about to extend, where a small reshaping makes that feature simpler.
   - A new level that doesn't use the kit yet, or new duplication between levels.
   - Game logic tangled with rendering or the DOM: move it into a plain module with unit tests, like `src/sim.ts`.
   - Dead code, loose types, unclear names that have caused a mistake.
7. **Not** worth a PR: splitting a file only because it's long, style-only churn, renaming for taste, tidying code that is about to be replaced or removed (check the open threads and plans first), abstractions for features nobody has planned, and speed-ups without a measured problem.
8. Nothing worth doing: change nothing, open no PR, send no message.

## Size limits

- One kind of change per PR (for example "split camera setup out of main.ts", not that plus a rename elsewhere).
- At most about **300 changed lines** of production code and **6 files**, not counting moved-but-unchanged lines and new unit tests. A bigger refactor gets split into steps that each leave `main` working.

## Open work

Peter's features come first. A PR is **active** if in the last 48 hours it had a commit, a comment or review from a person, or a message in its project thread. When you can't tell, treat it as active.

- **Active:** never edit a file it touches. Do another step, and come back once it has merged.
- **Idle for 48 hours or more:** you may edit its files, and then its branch is yours to put right:
  1. Before merging yours, try the two together (`git merge` in a scratch worktree). If the clash isn't mechanical, or needs a guess at what the feature should do, treat the PR as active.
  2. Once yours is merged, merge `main` into its branch, fix the clash, run `npm run check` and the play tests of the levels it touches, and push. A normal merge commit only: never rebase, force-push, or change what the feature does.
  3. Look at the branch again just before pushing. If someone has pushed since, start over from theirs.
  4. Tell its project thread in one line what moved, if you can message it.

## "No functionality changed": the proof every Lane A refactor needs

All of these, stated in the PR description:

1. **Same behaviour:** `node scripts/same-behaviour.mjs origin/main` prints `SAME`. It builds `main` and the branch, plays the same scripted sessions on both (in the bath: laps, bumps, corners, a seeded random wander, the tap and the plug, phone and ultrawide windows, a resize; the pipe ride from the plughole to the spiral; the kitchen sink and the flooded counter; the garden's stream and pond; the slide; the pool; the level menu; every level's notes on a phone; the pose sheet) on the fixed 60 Hz timestep, and compares the game state through every session, the on-screen notes, where and how those notes are drawn, and the picture at every checkpoint, pixel for pixel. Paste its last line into the PR.
2. **Same approved pictures:** nothing under `tests/play/__screenshots__` changes.
3. **Same tuning:** no gameplay or look value changes (speeds, drag, turn rates, bob, ripples, camera distances and lag, colours, sizes, timings, touch and gamepad thresholds). Moving a value to another file is fine; changing it is not.
4. **Same tests, still passing:** no test is removed, skipped or loosened (tolerances, timeouts, retries). Tests may follow code that moved, and new unit tests are welcome. `npm run check` and `npm run test:play` pass locally, and the required `checks` and `play` jobs are green.
5. **Reviewed:** run the code-review skill on the diff and fix what it finds before opening the PR.

If `same-behaviour` reports a difference, the change is not a pure refactor. Either find and undo the change in behaviour, or drop the PR. Don't update the sessions in the script to make it pass. Adding new sessions (for new features) is fine, in a PR of its own.

## Notes and menus: the one thing it may change

Peter agreed (26 December 2026) that small differences between the levels' **on-screen notes and menus** may be matched up and merged without asking: the place, size and style of to-do notes, counts, scores, hints, buttons and cards. Nothing else: not their words, what a button does, colours in the world, scenery, effects, cameras, movement or sound.

- Match to what most levels do already. Don't invent a new look.
- The proof is `node scripts/same-behaviour.mjs origin/main --notes`, which must print `SAME except the notes`. It still checks the game state, the notes' words and every picture of the game itself, and it saves the whole page before and after in `playtest-output/same-behaviour/`. Points 2, 4 and 5 above still hold, and point 3 for everything but the notes' own style.
- Look at every saved pair: nothing overlaps, is cut off or is harder to read. The script shows each level's opening notes, the slide's end card and the level menu on a phone-sized window too. For a note or card it never reaches, take those pictures yourself.
- Keep it in a PR of its own, apart from refactors that change nothing, so it's easy to undo.
- Show Peter in the morning message, before and after side by side.
- A difference that looks deliberate, or isn't small (a note that moves to another side of the screen and covers something, a card laid out anew), goes under "For Peter to decide" in [level-kit.md](level-kit.md) instead.

## Ask Peter first (Lane B, decision card with a recommendation)

- Anything a player could notice beyond "Notes and menus": movement feel, camera, art, shaders, sound, controls. Even "obviously better" ones. When two levels differ in one of these, give the kit a setting so each stays as it is, and add a line under "For Peter to decide" in [level-kit.md](level-kit.md) if it's worth matching.
- Architectural shifts beyond the steps in [level-kit.md](level-kit.md): a new library or dependency, a new folder structure, changing how the game loop, scenes or asset loading are organised, or replacing a module's approach (for example a physics library, an ECS).
- Removing a feature, a debug view or a test hook (`window.__game`, `?test`, `?view=`).
- Any refactor that needs `same-behaviour` to report a difference (beyond the notes, with `--notes`), or a test to change meaning.
- Anything that costs money.

## Reporting

One message to Peter per night with merged work, however many PRs: a line each on what got simpler with its link, how many steps of the kit plan are left, and the before and after pictures of any notes that changed. Mention new lines under "For Peter to decide" in one sentence. No message on quiet nights.
