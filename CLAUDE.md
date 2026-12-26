# Duck game

- Three.js + TypeScript + Vite. `npm run build` type-checks and builds.
- Play tests: `npm run test:play` (fast, no video) or `npm run playtest` (records MP4s to `playtest-output/videos/`, gallery at `playtest-output/index.html`). Headless Chromium uses software WebGL, so it works in the cloud.
- After changing gameplay, art or scenes: run `npm run playtest` before opening a PR, add or update tests in `tests/play/` for the new behaviour, and attach the showcase clips (plus any relevant edge-case clips) to your reply to Peter so he can review them without opening GitHub.
- The game exposes `window.__game` in `?test` mode (fixed 60 Hz timestep: `step`, `state`, `teleport`). Keep gameplay logic in plain modules like `src/sim.ts` so tests can inspect it.
- If a visual change is intended, refresh the approved pictures with `npx playwright test views --update-snapshots` and mention it in the PR.

## Workflow (agreed with Peter)

Machines own correctness; Peter owns decisions, taste and art direction. Peter does not read diffs.

- **One thread, one goal, one small PR.** Split big features into steps that each leave `main` playable. Keep your PR up to date with `main` and fix your own failing checks without asking.
- **Before opening a PR:** run `npm run check` (type check + unit tests, under a minute) and `npm run test:play`, then review your own diff with the code-review skill and fix what it finds.
- **Tests:** put pure game logic in plain modules (like `src/sim.ts`) with unit tests in `tests/unit/`; cover behaviour you can see in the browser with play tests in `tests/play/`. A bug fix comes with a test that fails without it.
- **Required checks:** `checks` (type check + unit tests) and `play` (all play tests, no video). Videos never block: they run nightly, on demand, or when a PR has the `videos` label.
- **Two merge lanes.** Pick one and say which in the PR description; when unsure, use Lane B.
  - **Lane A, invisible** (refactors, fixes with a test, CI, tooling, performance): turn on auto-merge (squash) once the PR is open. It merges when checks are green. Tell Peter in one line.
  - **Lane B, Peter-facing** (anything seen, heard or felt: movement feel, camera, art, shaders, sound, UI, mechanics, NPCs, levels): send Peter a review packet and merge only after he says ship in the thread.
- **Review packet (Lane B):** one message with (1) a link to play the branch build (the `*.workers.dev` preview URL that Cloudflare posts as a comment on the PR), (2) one to three clips from `npm run playtest` attached, plus before/after screenshots for visual changes, (3) a short "decisions I made" list of the taste calls you took, with values, (4) a decision card for anything that is genuinely Peter's call, with a recommendation. Tweaks from Peter go on the same PR.
- **`main` is always deployable.** If `main` breaks, fixing it comes first.
- **Docs sync:** a nightly run keeps `docs/` and `art/` matching `main` (rules in `docs/docs-sync.md`). When you change controls, mechanics, tuning or art, you may update `docs/gameplay.md` or `art/README.md` in your PR. Otherwise the sync catches up overnight. Never hand-edit the `<!-- sync:... -->` blocks; run `node scripts/docs-sync.mjs`.
- **CI speed check:** a scheduled run keeps the gate fast. Its rules, including when a speed PR may drop or merge tests without Peter, are in `docs/ci-speed.md`. `node scripts/ci-speed.mjs` reports the gate times.
- **Level kit:** what levels share (notes, controls, fades, ducklings) is moving into shared modules, step by step. When you build a level, use the parts marked done in `docs/level-kit.md` instead of copying another level's code.
- **Maintainability check:** a nightly scheduled run builds the level kit with small refactors that merge without Peter when `node scripts/same-behaviour.mjs` shows nothing changed. It may also match the levels' on-screen notes and menus to each other (its one exception to Lane B). Its rules (scope, size limits, the proof, open work, when to ask Peter) are in `docs/maintainability.md`.
