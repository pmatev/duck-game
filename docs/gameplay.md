# Gameplay

What the game does today, as built on `main`. The nightly docs sync keeps this page current (see [docs-sync.md](docs-sync.md)). The tuning tables at the bottom are generated from the code by `node scripts/docs-sync.mjs`. Don't edit them by hand.

![The duck in the bath](screenshots/bathroom.png)

## The game so far

You're a rubber duck floating in a bathtub. There is no failure and no timer yet. You paddle, squeak, make and surf big waves, run the tap and pull the plug, which takes you down into the pipes (level 2). The bathroom is laid out at real-world sizes (a 1.7 m x 0.75 m bath, 2.4 m ceiling), and the duck is a little under 15 cm long.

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
- **Tub sides.** The duck keeps about half a body length from the sides, so its beak and tail never poke into the rim. The water thickens close to a side, so the duck slows before it touches. A real hit bounces it off softly, squashes it and dips it into the water; drifting into a side is no bump.
- **Floating.** The duck bobs on the water. It pitches nose-down when it speeds up and rocks back when it slows. Squeaks and bumps push it down and it springs back up. Every ripple lifts and tilts it too: it noses up onto its own bow wave, rocks forward when its wake catches up after stopping, and bobs on squeak rings (exaggerated so the millimetre-sized ripples show).
- **Run-up and big waves.** Paddle flat out in a fairly straight line and a bow wave heaps up at the beak, growing for up to 2.5 s. Stop, turn hard or hit a side and it rolls on ahead as a big cartoon wave, bounces off the far side and comes back. A short dash fizzles. Big waves lift the duck, tip it along their slope and carry it, and the soap foam rides them too. A duck that isn't paddling still counts as frozen while the water carries it.
- **Surfing.** Paddle on a big wave's front face, facing roughly the way it rolls (within 45 degrees), and the duck catches it with a happy squeak. The wave carries it at its own speed, faster than the duck can paddle, and steering across the face turns at half the usual rate. Letting go keeps you riding. The ride ends when the wave fades, when you turn away from it, when you slip off the back or when you hit a side. Surfing doesn't count as frozen.
- **The tap.** A firm bump on the tap end near the red (hot) or blue (cold) handle turns the tap on or off. Its stream runs a current down the tub that carries the duck, the foam and a stream of bubbles; a drifting duck still counts as frozen, and paddling upstream is slow going.
- **The plug.** A firm bump on the far end by the plug chain pulls the plug for 20 s. The water swirls anticlockwise round the plug hole: a frozen duck circles, is drawn in and turned round, and paddling straight out slingshots it away faster than it can paddle. Sitting in the swirl's calm eye for 2 s takes the duck down the plughole into level 2.
- **Soap foam.** Cloud puffs mixed with clusters of soap bubbles drift on a slow current, clump together, merge into bigger puffs and slowly fizz apart again. The duck shoves foam out of its way, a hard bump breaks a big puff in two, and bubbles pop when the duck touches them and froth back up later.
- **Water.** The bath water is a live ripple simulation. Paddling forwards heaps water at the beak and dips it behind the tail, and because waves travel a little slower than the duck at full speed (about 15 cm/s against 20 cm/s), a V-shaped wake opens behind it. Foam peels off both flanks into a trail that spreads and fades. Bumps, squeaks and bobbing send out rings that bounce off the tub sides, tall crests turn white, and foam hugs the duck and the sides. The water settles once the duck stops. It runs at the same speed at any frame rate, and on GPUs that can't run the simulation it stays flat, with its foam.
- **Camera.** One fixed three-quarter angle that the player never rotates. It ignores tiny nudges, looks a little ahead of the duck while it moves, and glides to a stop.

## Level 2: the pipes

Pull the bath plug and sit in the whirlpool's calm eye for 2 s: the duck is squashed and gulped down the plughole, and the pipes level loads (`?level=pipes` goes straight there). Pipes are storybook-sized, about 35 cm across. Water only flows one way, so the fun is riding it and finding tricks to go up. Nothing watches the duck down here.

- **The ride.** The duck drops down the plughole's shaft, still spinning, into the waste pipe. It waits at the U-bend until the bath's next glug sweeps it through, then rides the big drop (a spiral flume) and flies out of its spout into a brick chamber. In pipes, up paddles on and left/right climb the walls. Bends throw the duck up their outside wall, and steering against a bend cancels the throw. The camera follows loosely behind in pipes, and looks down from the bath's angle over the chamber.
- **Surges.** Glugs and bursts from upstairs come down the pipes as surges. Paddle on a surge's front to catch it and ride at its speed.
- **Socks.** Bump a sock out of a side pipe and the water behind it bursts into the chamber as a wave to surf. Surf a wave into another sock and the two meet head-on: the stacked peak throws the duck up onto the high ledge.
- **Rising water.** Push the loose sock into the outfall and it plugs it. The chamber fills, lifting the duck to the washing machine pipe high on the north wall. The plug gives way after 40 s, or when you ram it.
- **Washing machine.** Reaching the machine makes it empty, and it also runs on its own every 45 s: three surges down its pipe, each rolling out into the chamber as a wave.
- **Kitchen pipe.** Behind the kitchen sock. An air vent burps every 3.5 s, and a duck sitting over it is bounced up to peek out of the kitchen sink.
- **Gutter pipe.** Behind the gutter sock, under the high ledge: a snug downpipe that climbs gently to a drain grate in the garden. Its trickle is slow enough to paddle up. At the top the duck pokes its head through the grate for 3 s and looks out over the rainy lawn to the stream, then a rain shower comes down the gutter and sweeps it back down, surfing, into the chamber.
- **Echo squeak.** Squeak in the chamber, and the mouths of pipes leading somewhere you haven't been yet glow.
<<<<<<< HEAD
- **Lost things and the to-do note.** Dad's razor cap (U-bend), a teaspoon (high on the big drop's wall), Grandma's hair clip (under the kitchen sink) and Pip's marble (the high ledge). A note in the corner ticks the level's goals. R restarts from the plughole any time.
- **The garden stream (the finale).** Riding out of the outfall shoots the duck over the bank into the sunny garden stream. It floats gently downstream (left/right steer across) as the camera lifts away, and the to-do list comes up with "Ride again" (click it, press Enter, or the pad's squeak button), which goes back to the plughole keeping the ticks.
=======
- **Lighting.** The pipes are lit by glowing water: soft aqua light from the water on the walls, dusk-blue air and fog, and glowing specks over the water. The bathroom's light falls down the plughole shaft, and daylight grows down the outfall. Socks glow a little so they are easy to spot.
- **Lost things and the to-do note.** Dad's razor cap (U-bend), a teaspoon (high on the big drop's wall), Grandma's hair clip (under the kitchen sink) and Pip's marble (the high ledge). A note in the corner ticks the level's goals. Riding out of the outfall to daylight starts the ride again from the plughole, and R restarts it any time.
>>>>>>> claude/project-thread-tk7z8k

## Views and test mode

| URL | What it shows |
| --- | --- |
| `/` | The bathroom, playable |
| `?view=poses` | The duck's model sheet, for comparing with `art/renders/duck_pose_sheet.png` |
| `?zoom=3` | The camera pulled back three times as far, to see the whole room |
| `?water=flat` | Flat water without the ripple simulation, for slow GPUs and long play tests |
| `?level=pipes` | Level 2, the pipes (grey-box) |
| `?foam=` | The soap foam's look: `mix` (default), `suds`, `puffs`, `bubbles`, `balls` (the old white balls) or `none` |
| `?cast` | The family (Dad, Pip, Grandma, Biscuit and Duchess) round the bath. They watch the duck and look up with a start when it squeaks. `?cast&zoom=3` shows them all |
| `?view=cast` | The NPC line-up beside the duck, smallest to tallest. Add `&clip=walk` or `&clip=notice` to play a clip, or `&focus=<name>&solo` to inspect one character. Drag to turn, scroll to zoom |
| `?view=walks` | Dad, Pip, Grandma and Biscuit walking round circles at their walk cycles' own speed, so sliding feet show up |
| `?view=faces&who=<name>` | One character twice: modelled face on the left, drawn face on the right. `?face=modelled` uses modelled faces everywhere |
| `&anim=twos` | Holds each NPC drawing for two frames (12 a second), like stop-motion |
| `?fps` | A frame timer in the corner |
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
| `cushion` | 0.4 |
| `cushionDrag` | 6 |
| `bounce` | 0.25 |
| `runUpSpeed` | 0.75 |
| `runUpTurn` | 60 |
| `runUpTime` | 2.5 |
| `runUpMin` | 0.15 |
| `runUpGrace` | 0.2 |
| `runUpHit` | 0.25 |
| `surfCatch` | 0.12 |
| `surfAngle` | 45 |
| `surfSpeedMin` | 0 |
| `surfSpeed` | 3 |
| `surfSeat` | 0.25 |
| `surfHold` | 4 |
| `surfDrop` | 0.06 |
| `surfTurn` | 0.5 |
| `surfGrace` | 0.2 |
| `surfFlow` | 0.1 |
| `coastDrag` | 0.6 |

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
| `bumpKick` | 1.6 |
| `squeakKick` | 0.35 |
| `maxWaveTilt` | 18 |
| `swellFreq` | 12 |
| `swellDamping` | 0.8 |
| `swellTiltFollow` | 0.15 |
| `rippleLift` | 4 |
| `rippleTilt` | 1.5 |
| `rippleFollow` | 0.08 |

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
| `runUpBow` | 0.2 |
| `runUpFoam` | 0.35 |
| `tapPush` | 0.5 |
| `tapFoam` | 0.3 |
| `foamCrest` | 0.55 |
| `swellFoam` | 0.3 |
| `swellBands` | 0.35 |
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
