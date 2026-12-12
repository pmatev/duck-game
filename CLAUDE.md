# Duck game

- Three.js + TypeScript + Vite. `npm run build` type-checks and builds.
- Play tests: `npm run test:play` (fast, no video) or `npm run playtest` (records MP4s to `playtest-output/videos/`, gallery at `playtest-output/index.html`). Headless Chromium uses software WebGL, so it works in the cloud.
- After changing gameplay, art or scenes: run `npm run playtest` before opening a PR, add or update tests in `tests/play/` for the new behaviour, and attach the showcase clips (plus any relevant edge-case clips) to your reply to Peter so he can review them without opening GitHub.
- The game exposes `window.__game` in `?test` mode (fixed 60 Hz timestep: `step`, `state`, `teleport`). Keep gameplay logic in plain modules like `src/sim.ts` so tests can inspect it.
- If a visual change is intended, refresh the approved pictures with `npx playwright test views --update-snapshots` and mention it in the PR.
