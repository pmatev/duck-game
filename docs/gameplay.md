# Gameplay

What the game does today, as built on `main`. The nightly docs sync keeps this page current (see [docs-sync.md](docs-sync.md)). The tuning tables at the bottom are generated from the code by `node scripts/docs-sync.mjs`. Don't edit them by hand.

![The duck in the bath](screenshots/bathroom.png)

## The game so far

You're a rubber duck floating in a bathtub. There is no failure and no timer yet. You paddle, squeak and bump the sides. The bathroom is laid out at real-world sizes (a 1.7 m x 0.75 m bath, 2.4 m ceiling), and the duck is a little under 15 cm long.

## Controls

| Input | Paddle | Squeak |
| --- | --- | --- |
| Keyboard | Arrow keys or WASD | Space |
| Mouse | | Click |
| Touch | Put a finger down anywhere and drag. A thumbstick appears under the finger, and a longer drag pushes harder | Quick tap, with the same finger or a second one while paddling |
| Gamepad | Left stick (a gentle tilt is slow) or d-pad | A |

Directions are screen directions: up paddles away from the camera, whatever way the duck is facing. Held keys are released when the window loses focus, so the duck never paddles on by itself.

## Mechanics

- **Paddling.** The duck turns toward the direction you press and paddles the way its beak points, in strokes that surge a little each kick. It turns quickly on the spot and in wider arcs at speed. A keel stops it sliding sideways.
- **Stopping dead and freezing.** Let go and the duck settles almost at once. Once it has been still for a moment it counts as *frozen*, going stiff like a toy. Later, NPCs will check this to decide whether they've noticed you.
- **Tub sides.** The duck keeps about half a body length from the sides, so its beak and tail never poke into the rim. Hitting a side bounces it off softly, squashes it, and dips it into the water.
- **Floating.** The duck bobs on the water. It pitches nose-down when it speeds up and rocks back when it slows. Squeaks and bumps push it down and it springs back up.
- **Water.** The bath water is a live ripple simulation. Paddling forwards heaps water at the beak and dips it behind the tail, and because waves travel a little slower than the duck at full speed (about 15 cm/s against 20 cm/s), a V-shaped wake opens behind it. Foam peels off both flanks into a trail that spreads and fades. Bumps, squeaks and bobbing send out rings that bounce off the tub sides, tall crests turn white, and foam hugs the duck and the sides. The water settles once the duck stops. It runs at the same speed at any frame rate, and on GPUs that can't run the simulation it stays flat, with its foam.
- **Camera.** One fixed three-quarter angle that the player never rotates. It ignores tiny nudges, looks a little ahead of the duck while it moves, and glides to a stop.

## Views and test mode

| URL | What it shows |
| --- | --- |
| `/` | The bathroom, playable |
| `?view=poses` | The duck's model sheet, for comparing with `art/renders/duck_pose_sheet.png` |
| `?zoom=3` | The camera pulled back three times as far, to see the whole room |
| `?water=flat` | Flat water without the ripple simulation, for slow GPUs and long play tests |
| `?test` | Time only moves when a play test calls `window.__game.step()` (fixed 60 Hz) |

![The duck's model sheet](screenshots/pose-sheet.png)

## Tuning

Distances are in game units (1 unit = 10 cm), times in seconds, and turns in degrees per second.

<!-- sync:tuning -->
**Paddling (`TUNING`, src/sim.ts)**

| Name | Value |
| --- | --- |
| `topSpeed` | 2 |
| `accel` | 4.8 |
| `turnStill` | 540 |
| `turnFast` | 220 |
| `strokesPerSecond` | 3 |
| `strokeSurge` | 0.35 |
| `keel` | 6 |
| `settle` | 10 |
| `stillAfter` | 0.25 |

**Paddling limits (src/sim.ts)**

| Name | Value |
| --- | --- |
| `MAX_DT` | 0.05 |
| `STICK_DEAD_ZONE` | 0.15 |
| `STOP_SPEED` | 0.03 |
| `EDGE_PAD` | 0.75 |

**Bob and pitch (`FLOAT`, src/float.ts)**

| Name | Value |
| --- | --- |
| `bobHeight` | 0.02 |
| `bobSpeed` | 2.1 |
| `pitchFreq` | 7 |
| `pitchDamping` | 0.35 |
| `heaveFreq` | 9 |
| `heaveDamping` | 0.3 |
| `pitchPerAccel` | 2.2 |
| `maxPitch` | 10 |
| `bumpKick` | 0.9 |
| `squeakKick` | 0.35 |

**Water, wake and foam (`WATER`, src/water.ts)**

| Name | Value |
| --- | --- |
| `resX` | 448 |
| `resY` | 176 |
| `stepsPerSecond` | 60 |
| `maxStepsPerFrame` | 4 |
| `damping` | 0.99 |
| `heightScale` | 0.06 |
| `bowPush` | 0.15 |
| `sternPull` | 0.15 |
| `bobPush` | 0.8 |
| `bumpPush` | 6 |
| `squeakPush` | 3 |
| `foamCrest` | 0.55 |
| `trailFoam` | 0.22 |
| `trailKeep` | 0.992 |
| `trailSpread` | 0.25 |

**Follow camera (`FOLLOW`, src/camera.ts)**

| Name | Value |
| --- | --- |
| `deadZone` | 0.35 |
| `leadTime` | 0.45 |
| `maxLead` | 0.8 |
| `leadEase` | 0.6 |
| `followEase` | 0.35 |
| `CAMERA_DISTANCE` | 1 |

**Touch (`TOUCH`, src/input.ts)**

| Name | Value |
| --- | --- |
| `radius` | 60 |
| `tapMove` | 12 |
| `tapMs` | 300 |

**Scale (src/bathroom.ts, 1 unit = 1/M metres)**

| Name | Value |
| --- | --- |
| `M` | 10 |
| `length` | 17 |
| `width` | 7.5 |
| `radius` | 1.2 |
| `rim` | 0.6 |
| `bevel` | 0.12 |
| `base` | 1 |
| `top` | 5.5 |
| `water` | 5.2 |
<!-- /sync:tuning -->
