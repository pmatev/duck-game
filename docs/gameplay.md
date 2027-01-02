# Gameplay

What the game does today, as built on `main`. The nightly docs sync keeps this page current (see [docs-sync.md](docs-sync.md)). The tuning tables at the bottom are generated from the code by `node scripts/docs-sync.mjs`. Don't edit them by hand.

![The duck in the bath](screenshots/bathroom.png)

## The game so far

You're a rubber duck floating in a bathtub. There is no failure and no timer yet. You paddle, squeak, make and surf big waves, run the tap and pull the plug, which takes you down into the pipes (level 2). The pipe ride ends in the kitchen (level 3, a rough version so far), where you flood the room and surf out of the dog flap into the garden (level 4, also a rough version), where a stream carries you down to a pond. A big wave takes you from there to a water slide in the park (level 5, rough too), and a whirlpool at the bottom of that takes you to the swimming pool (level 6, rough too). The bathroom is laid out at real-world sizes (a 1.7 m x 0.75 m bath, 2.4 m ceiling), and the duck is a little under 15 cm long.

## Controls

| Input | Paddle | Squeak |
| --- | --- | --- |
| Keyboard | Arrow keys or WASD | Space |
| Mouse | | Click |
| Touch | Put a finger down anywhere and drag. A thumbstick appears under the finger, and a longer drag pushes harder | Quick tap, with the same finger or a second one while paddling |
| Gamepad | Left stick (a gentle tilt is slow) or d-pad | A |

The level menu opens with the Levels button in the top right corner, M, Esc or Start on a gamepad. Pick a level with a click or tap, the arrows and Enter, its number, or the d-pad and A. In the swimming pool it has a second page with the level's goals (G, or LB and RB on a gamepad). The browser remembers which goals are done, and how long each level has been played; nothing is sent anywhere.

The round button under Levels turns the sound off and on, and the browser remembers which.

Squeaking is also a hop in the kitchen (once out of the sink), the garden, the water slide and the swimming pool. R starts any level but the bath again.

Directions are screen directions: up paddles away from the camera, whatever way the duck is facing. Held keys are released when the window loses focus, so the duck never paddles on by itself.

## The level menu

Every level can be chosen at any time, from any other; nothing has to be unlocked. The menu shows a picture card for each level. The game stands still while it is open, and "Keep playing" (or the same key again) goes back to where you were. A chosen level always starts from its beginning, including the one you're in. The list of levels is in `src/levels.ts`, and `node scripts/level-pictures.mjs` retakes the pictures.

## The hand that shows how to play

On a phone or tablet a white hand shows the controls without words: it drags to and fro inside the thumbstick's ring, and once the player has steered for half a second it taps instead. It keeps out of the way while a finger is down, and shows for 6.5 s at a time with 8 s between. When the player has done both, the hand and the words at the bottom go until the next level. With a keyboard or a gamepad only the words show, and they stay. The timings are in `src/fingerHint.ts`.

## The goal note

Every level but the bath shows one goal at a time in the corner: a picture of it happening, with a few words for whoever can read. A goal that's done is ticked for about 3 s, then the note moves on to the next. Any goal counts whenever it's done. Goals that can't be done from where the duck is (the last log is behind it, a ring was missed) aren't asked for. Pressing the note asks for another goal; in the swimming pool it opens the Goals page. The pictures are in `public/goals/`, taken by `node scripts/goal-pictures.mjs`.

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
- **Sound.** The squeak, splashes, bumps, bubbles, glugs, burps and little tunes for things collected and goals done are made in code (`src/sound.ts`), so there are no sound files. Running water is always underneath, louder and brighter the faster it runs (`src/heard.ts`). There is no music. Browsers keep a page silent until the first tap or key press, and the game goes quiet while the level menu is open or the page is hidden.
- **Camera.** One fixed three-quarter angle that the player never rotates. It ignores tiny nudges, looks a little ahead of the duck while it moves, and glides to a stop.

## Level 2: the pipes

Pull the bath plug and sit in the whirlpool's calm eye for 2 s: the duck is squashed and gulped down the plughole, and the pipes load. The ride (`?level=pipes`) runs from the plughole to the kitchen sink. Pipes are storybook-sized, about 35 cm across. The water does the work, and the fun is riding it. Nothing watches the duck down here.

- **Down the plughole.** The duck drops down the plughole's shaft, still spinning, into the waste pipe. It waits at the U-bend until the bath's next glug sweeps it through. In pipes, up paddles on and left/right climb the walls. Bends throw the duck up their outside wall, and steering against a bend cancels the throw. The camera follows loosely behind.
- **The long pipe.** After the U-bend the pipe turns into a long, winding pipe that is made up as the duck rides it: it keeps turning left and right and rolling gently up and down, and never runs into itself. It is different every ride. Lost sewing buttons lie along it; touching one with any part of the duck catches it. Every other one floats up the wall the water carries the duck away from, so it has to be steered for, and a counter at the top shows "Buttons n / 5". Once all 5 are caught ("All 5 buttons! Up to the kitchen") the water rushes and the pipe takes a short way home to the chute: from the last button to the end of the level is about 15 to 25 seconds.
- **The spiral up to the kitchen.** The chute dives under the bath's pipe, then the water rushes round and up an iron pipe that climbs one and a half turns and ends straight up under the kitchen sink. Warm light grows ahead, fills the screen at the plughole, and the kitchen loads with the duck bursting up into the sink. The chute and the spiral take about 10 s together.
- **Surges.** Glugs and bursts from upstairs come down the pipes as surges. Paddle on a surge's front to catch it and ride at its speed. A surge lifts the water as it passes, and its tail stays in a pipe while its front runs on into the next, so the water doesn't jump at joints. The duck sits a little down in the drawn water rather than on top of it.
- **Lost things and the goal note.** The note in the corner (see "The goal note") asks for these in turn: get past the U-bend, catch the lost buttons, ride the spiral up to the kitchen, and find the lost things: Dad's razor cap (at the U-bend), a teaspoon (high on the spiral's outside wall) and Grandma's hair clip (up its inside wall, near the top). R starts the ride again any time.
- **Water.** The pipes' water is glassy and flowing, and shallow, so the pipes feel roomy. Its edges curl up into the walls, so there is no gap under it, and from underneath it looks like deep water. Streaks ride it at its own speed, it banks up the outside of bends, and foam hugs the walls and caps every surge. Like the bath, it has live ripples (the duck's wake, squeak rings), soap foam and bubbles, carried downstream. The whole ride's water is one: pipes meet exactly in line, and the streaks, banking, froth, wake and foam all carry on through the joints.
- **Lighting.** The pipes are lit by glowing water: soft aqua light from the water on the walls, dusk-blue air and fog, and glowing specks over the water. The bathroom's light falls down the plughole shaft, and the kitchen's warm light grows down the top of the spiral.
- **Art.** The pipe joints, the caps at both ends and the lost things are modelled, from `public/models/pipes.glb`. The pipes themselves are simple shapes built in code.

## The kitchen (rough version)

`?level=kitchen` is level 3, where the pipe ride ends. It is a rough, plain-shapes version for now, and covers the sink, the counter, and the floor with its way out.

- **The burst.** Water shoots up through the plughole and throws the duck into a sink of floating washing-up.
- **Filling the sink.** Push the sponge over the plughole (the drain draws it in slowly by itself), then bump the back of the sink by the tap, or lean on it. The sink fills in about 10 s and spills over.
- **The counter river.** A big wave leads the flood along the counter, and another rolls down it every 9 s while the tap runs. The current carries the duck and everything floating round the kettle, toaster, scales, coffee machine and herb pot to the far edge, where it pulls harder.
- **Out of the water.** Past the sink, squeaking is also a hop, high enough to get onto the chopping board or Biscuit's bed. The duck takes its speed with it into a hop, can be steered in the air, and glides on a little when it lands. Hops are forgiving: one just after slipping off an edge still works, and one asked for just before landing happens on landing. The duck skids on wet surfaces and waddles more slowly on dry ones. It also glides further than in the bath when the player lets go in the water. Turn the tap off and the counter drains, stays wet for 15 s, then dries.
- **The scales.** Hop into the low pan and an orange wobbles off the shelf above into the other one, which flings the duck up. Sit still and it lands on the top shelf; point somewhere and it flies that way. The oranges float off, and there's always another.
- **Giant bubbles.** Bump or lean on the washing-up liquid bottle and it blows a bubble. Paddle into the bubble to ride it up: it climbs slowly, can be steered, and pops on a squeak or after 14 s.
- **The top shelf.** Over the counter, with the third magnet and the baking tray.
- **The baking tray.** Sit on it and it sledges off the shelf's end, over the counter's edge and down to the floor, where it skims on, steerable, glancing off whatever it hits. It can go straight out of the dog flap. When it slows, it tips the duck off and floats about.
- **The waterfall.** Past the counter's far edge the flood falls to the floor, and the duck goes with it. Whatever was floating comes down too. The camera swings round to look towards the back door. There is no way back up; R starts again any time.
- **The floor.** A dip by the back door fills with a wide, shallow lake that stays once it's there. While the falls run, a big wave rolls across it every 7 s, to the back door, past a bar stool, a pedal bin, a child's step stool (which can be hopped up) and a mop bucket. A washing machine, cooker and fridge line the back wall.
- **The washing machine.** Bump or lean on it and it shakes, then gushes three sets of waves. It can flood a dry floor by itself, so a duck that hopped down without the water isn't stranded.
- **The goal note.** It asks for the goals of the part you're in: the sink, the counter, the top shelf or the floor.
- **Biscuit's bed.** Hop on and it's springy: hops from it go much higher, enough to reach the second magnet.
- **The dog flap.** Paddle, hop, surf or sledge into it and it bangs open: the duck flies out into the light, and the garden loads. It only rattles if the duck just drifts against it.

## The garden (rough version)

`?level=garden` is level 4, out of the kitchen's dog flap. It is a rough, plain-shapes version. A stream carries the duck about 450 units down the garden to a pond, and ten lost ducklings are to be brought home to Mum duck on her nest.

- **Riding the stream.** The water does the carrying; steer to pick a line, and up on the stick always means downstream. A ride with no paddling at all still gets to the pond, and takes a bit over two minutes.
- **Hopping.** Squeaking is also a hop. It keeps the duck's speed, can be steered in the air, and is forgiving: it still works just after the water drops away or just before landing.
- **The stretches.** A flowerbed with a log and a plank ramp, a narrow rockery with three small waterfalls, a wide stretch with a spinning sprinkler that shoves the duck and a leaky hose whose jets throw it up, a vegetable patch where an island splits the stream (a ramp on the left, stones on the right) and apples bob about, then a fast chute with two logs and a big drop into the pond.
- **Ducklings.** Touch one and it falls in behind the duck, following its path and its hops. Some need a ramp or a jet to reach. Any missed on the stream wash down to the pond, so none is ever lost for good. A counter at the top shows "Ducklings n / 10".
- **The pond.** Lily pads are bouncy, and a run of bounces goes higher and higher. A bounce, or a good hop right beside it, reaches the duckling on the tree stump. Two ducklings are shy and swim away, but squeaking calls them over. The falls send a wave across the pond every 6 s, to surf.
- **The finale.** With ducklings in tow, swim up to the nest and they paddle over to Mum. R starts the garden again any time.
- **The wave to the slide.** With all ten home, Mum quacks and a big wave rolls across the pond. It picks up the duck and the ducklings, bursts through the fence and climbs to the top of the water slide in the park next door, while Mum flies ahead. Left and right slide the duck across the wave, and Space hops. At the top the picture fades to light and the slide (level 5) begins.

## The water slide (rough version)

`?level=slide` is level 5, where the garden's wave drops the duck in at the top. It is one long, fast ride down an open flume in a park, about a minute from top to bottom, ending in a paddling pool.

- **Riding.** The water does the carrying. Left and right steer up the walls, up and down paddle a little faster or slower, and bends throw the duck outwards. There is no losing: every jump lands.
- **Loops, jumps and the tunnel.** Three loops, three jumps through the air and a corkscrew tunnel.
- **Hops and flips.** Squeaking hops off the water, and squeaking again in the air turns a flip, or a barrel roll with left or right held.
- **The ducklings.** All ten slide down behind the duck in two files, hopping, flipping and skipping wherever it did. They splash into the pool after it and gather round it when it stops, and Mum paddles over in her rubber ring.
- **On the way.** Bubbles to pop (every tenth gives a burst of speed), six rubber rings to fly through, orange arrows that whoosh the duck along, beach balls to knock flying, and foam noodles to hop over (hitting one slows the duck).
- **The pool.** The duck skips over the water like a flat stone. Squeaking just before it touches down makes a better skip, so it goes further.
- **The card.** Points for the ride, and the best so far, kept in the browser, with a button to slide again. R starts again any time.
- **New slides.** The first slide is the same for everybody. Once it has been ridden, every visit is a new slide, put together from parts (bends, sweeps, hills, loops, jumps, tunnels, dips and the ball alley) by `src/slideMaker.ts`. It always has a loop and a jump, never runs through itself, and every ring on it can be caught. The card at the end offers a new slide (also Enter, or A on a gamepad), the same one again (also R) and the slide of the day, which is the same for everyone that day and remembers the day's best score. `?slide=4711` is one particular slide, `?slide=2026-12-30` a day's and `?slide=first` the first one.
- **Down the plughole.** Six seconds after the duck comes to rest (15 on a new slide) the paddling pool's plug glugs and pops out. Mum flies ahead, a whirlpool swirls the ducklings and then the duck down the plughole, and the picture fades to light. They come out of the yellow tube into the swimming pool (level 6).

## The swimming pool (rough version)

`?level=pool` is level 6, down the plughole at the end of the slide, and the last one: it leads back to the bath. It is a big pool with five plugs, each under a floating striped buoy. Bumping the buoy pulls the plug and starts a whirlpool with its own game. The giant one opens once the other four games are done. The ten ducklings plop out of the slide behind the duck and swim to the green plug.

- **Paddling.** The duck paddles more than twice as fast as in the bath. Squeaking is also a small hop. Going faster than it can paddle, it skims over the water, slowing gently, and bounces off the sides.
- **Red: feed the plughole.** For 45 s the whirlpool sucks in any toy shoved near it, with a glug for each. Then the plughole hiccups and burps them all back out, and a duck close by goes up with them. A duck that gets sucked down pops straight back out.
- **Yellow: slingshot skittles.** The whirlpool carries the duck round and winds it up, quicker when paddling with the spin. An arrow shows where it would fly, and turns green when it points at the ten floating bottles. Squeaking lets go. The aim is helped a little towards the bottles, and they stand up again after 5.5 s.
- **Green: duckling merry-go-round.** The whirlpool carries the ten ducklings round for up to 75 s, slowly drawing them in. Touching one adds it to a line behind the duck. One that reaches the hole goes down and is squirted back out for another go. Afterwards they paddle back to the plug.
- **Blue: down one, up another.** The whirlpool swallows the duck, and three fountains light up in turn. Squeaking picks the lit one (after 7 s it goes by itself). The diving board bounces the duck higher each time and ends in a dive. The baby pool is for paddling in until it hops back out. On the lilo a hen is asleep until the duck lands, and then the duck can steer it round the pool.
- **The giant plug.** Four chains hold it, and it bounces the duck off until they're gone. Feeding 3 toys in one go takes the red one off, knocking down 7 bottles in one go the yellow one, having 6 ducklings in line at the end the green one, and visiting all three places the blue one. The browser remembers which chains are off, so the four games can be won over several visits; R or pulling the giant plug puts them all back on. Then bumping it pulls it: everything afloat spins round the whole pool and down the hole, with the duck last of all (about 16 s). They come up through the bath's plughole, and the ten ducklings stay to bob round the bath for that visit.
- **Rubber rings.** Hop so the duck comes down in the middle of a floating ring and it wears it, until it hops again.
- **Twenty goals.** A small note in the corner shows one goal at a time, with a picture. Any of the twenty counts whenever it is done; the note is ticked and moves on to the next. G, a press on the note, or the Goals page of the level menu shows them all: pick one, or "No goal, just play" to have a clear screen. They run from easy (feed the red plughole 3 toys) to skilled (dive off the board into a rubber ring); the list is in `src/poolGoals.ts`, and each picture is taken by `node scripts/goal-pictures.mjs`.
- **Rubber ducks in the bath.** Every goal wins a small rubber duck of its own, which floats in a row along the far side of the bath. The easy goals' ducks are plain, the tricky ones' have something on, and the four hardest are bronze, silver and gold. They are toys: they go with the water, get nudged aside and drift back to their places. New ones drop in with a plop on the next visit to the bath (`src/bathDucks.ts`). `?ducks=all` shows all twenty, won or not.
- **Best scores.** Most toys fed and most bottles down in one go, and the quickest line of ten ducklings, kept in the browser. R starts again any time.

## Views and test mode

| URL | What it shows |
| --- | --- |
| `/` | The bathroom, playable |
| `?view=poses` | The duck's model sheet, for comparing with `art/renders/duck_pose_sheet.png` |
| `?zoom=3` | The camera pulled back three times as far, to see the whole room |
| `?water=flat` | Flat water without the ripple simulation, for slow GPUs and long play tests |
| `?level=pipes` | Level 2's ride: from the plughole through the long pipe and up the spiral to the kitchen |
| `?level=kitchen` | The kitchen's rough version: the sink, the counter and the floor |
| `?level=garden` | The garden's rough version: the stream and the pond |
| `?level=slide` | The water slide's rough version |
| `?level=pool` | The swimming pool's rough version |
| `&seed=N` | With `?level=pipes`: the long pipe's twists and turns (fixed in test mode, new each visit otherwise) |
| `&buttons=N` | With `?level=pipes`: how many lost buttons to catch before the pipe heads home (`0` goes straight home) |
| `?ducks=all` | The bath with all twenty rubber ducks, won or not |
| `?level=bath&from=pool` | The bath as you come back to it from the swimming pool: the duck and the ten ducklings pop out of the plughole |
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

**Water, wake and foam (`WATER`, src/ripples.ts)**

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
