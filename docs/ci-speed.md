# CI speed check (agreed with Peter, December 2026)

A scheduled Claude run keeps the merge gate (`checks` + `play`) fast as the game grows. It looks for redundant or slow tests and wasted CI steps, and ships fixes as small PRs. Most of them merge without Peter.

The play tests run as 5 groups of spec files side by side (`play (1/5)` .. `play (5/5)`, balanced by file duration in `GROUPS` in `playwright.config.ts`; rebalance there when one shard gets much slower), and the required `play` job passes only when all of them pass. `ci-speed.mjs` times `play` from the first shard's start to the end of `play`, and also prints the median of the last 5 commits, since the window median lags when the test set grows fast.

Baseline when this started (`main`, 12 December 2026): gate median **2m 16s**. `checks` 12 s, `play` 2m 16s, of which the play tests themselves take 1m 43s (36 tests, 4 workers) and installing the browser takes 19 s.

Earlier change (21 December 2026, PR 51): the gate median had grown to 4m 32s with 146 play tests, so the play tests moved from 3 runners to 4. Measured on the PR: median **3m 35s** over 3 runs.

Latest change (28 December 2026): the pool, garden, slide and sound tests had all landed in the last group, and the gate had grown to 6m 03s (median of the last 5 commits) with 186 play tests. The files are spread evenly again, over 5 runners.

## Each run

1. `node scripts/ci-speed.mjs 7` for this week's gate times on `main`, and `node scripts/ci-speed.mjs 28` for the trend. Compare them with the baseline above.
2. Locally, run `npx playwright test --reporter=json > /tmp/play.json` and rank the tests by duration. Also look at the unit test times (`npx vitest run --reporter=verbose`).
3. Look for savings, cheapest first:
   - CI steps that do no work (for example a build the tests never use) or that could be cached.
   - Play tests that only check logic, which a unit test against `src/` could check in milliseconds.
   - Tests that assert the same behaviour as another test. Merge them, or keep the stronger one.
   - Slow setup inside tests: waiting on wall-clock time instead of `__game.step`, reloading the page when a `teleport` would do, or long simulated runs where a shorter one shows the same thing.
   - Parallelism: the number of workers, or sharding.
4. At most one PR per run, with one kind of change, so a regression is easy to trace.
5. Don't open a PR when nothing meets the bar below. Don't message Peter either.

## The bar for merging without Peter (Lane A)

A speed PR auto-merges only when the PR description shows all of these:

- **Faster:** the PR's gate time is at least 10% or 15 s quicker than the `main` median, whichever is smaller. Measure it on GitHub, not just locally. Give before and after medians, re-running the PR's checks if needed to get at least 3 runs.
- **Same behaviours guarded:** a table of every behaviour the changed or removed tests asserted, with the test that guards it after the change.
- **Break-it check:** for each removed or merged test, break the behaviour it guarded on purpose (on a scratch branch or locally, never pushed to `main`). Show that a remaining test fails, naming the test. A test whose behaviour can't be broken this way doesn't count as covered.
- **No weaker assertions:** tolerances, timeouts, `maxDiffPixelRatio` and retry counts are the same or stricter.
- Required checks are green, and the test count change is stated in the PR.

## Ask Peter first (Lane B, decision card with a recommendation)

- Dropping a test whose behaviour nothing else guards, even if it's slow.
- Any change to the approved screenshots (`tests/play/__screenshots__`, `views.spec.ts`) or to the showcase tests (they are Peter's review clips).
- Loosening a tolerance or timeout, adding retries, or skipping or quarantining a test.
- Changing game code in a way a player could notice.
- Anything that costs money, such as larger runners or paid services.
- The gate median goes over 4 minutes, and the run can't bring it back under with a Lane A change.
