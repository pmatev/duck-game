# Duck Game

A small sandbox game for children, played as a rubber duck exploring a family house through its water: the bath, sinks, pipes and the garden pond. It runs in the browser with [three.js](https://threejs.org/).

![The duck in the bath](docs/screenshots/bathroom.png)

## Play it locally

```sh
npm install
npm run dev
```

Open the URL Vite prints. Use the arrow keys or WASD to paddle and Space (or a tap) to squeak. Touch and gamepads work too; see [docs/gameplay.md](docs/gameplay.md) for all the controls. Add `?view=poses` to the URL to see the duck's model sheet, which should match `art/renders/duck_pose_sheet.png`, or `?level=pipes` to jump straight to level 2, `?level=kitchen` for level 3, the kitchen, `?level=garden` for level 4, the garden, `?level=slide` for level 5, the water slide, and `?level=pool` for level 6, the swimming pool. The Levels button in the corner jumps between them too. All the views are listed in [docs/gameplay.md](docs/gameplay.md#views-and-test-mode).

`npm run build` type-checks the code and writes a static site to `dist/`, ready for any static host.

## Play tests

The game is play-tested in a headless browser with [Playwright](https://playwright.dev/). Each test presses real keys, then steps the game on a fixed 60 Hz clock (`?test` mode, `window.__game`), so results and videos are identical on every run, however slow the machine. Tests run on flat water (`?water=flat`) unless they look at the water, because the ripple simulation is slow in software WebGL.

```sh
npm run test:play   # all checks, about 2 minutes
npm run playtest    # the same, plus an MP4 of every test in playtest-output/videos/
```

Open `playtest-output/index.html` to watch the clips. The tests cover paddling in every direction, the tub sides and corners, stuck keys, long frame gaps, five minutes of random input, squeaks, touch, the water's wake and settling, big waves and surfing, the soap foam, the tap's current, the plug's whirlpool, the NPCs' clips and head turns, the pipes level (the long pipe and its buttons, the spiral up to the kitchen, the flowing water and its lighting), the kitchen (the burst into the sink, the flood and waterfall, hopping, the toys, the dog flap), the garden (the stream, the ducklings, Mum's wave), the water slide, the swimming pool's plugs and goals, the rubber ducks won for them, the sound and its button, the level menu, window sizes and six approved screenshots (`tests/play/__screenshots__/`).

GitHub Actions runs `npm run test:play` (no video) on every pull request and push to `main`. Recording videos is slow on GitHub's machines, so the showcase clips are recorded nightly on `main`, on demand from the Actions tab, and on any pull request labelled `videos`. The clips are attached to the run as the `playtest-videos` artifact.

## Layout

| Path | What it holds |
| --- | --- |
| `src/style.ts` | The art style: palette, cel shader for rounded objects, flat shader for floors and walls, the sun |
| `src/duck.ts` | Loads the duck model and poses it with the same keys as the Blender rig |
| `src/bathroom.ts` | The bathroom, rebuilt from `art/scenes/duck_flat.py` |
| `src/cast.ts` | Loads the sculpted NPC models and swaps in the cel shader. `?view=cast` shows the line-up; `?cast&zoom=4.5` puts the family in the bathroom |
| `src/faces.ts`, `src/look.ts` | The NPCs' drawn-on faces, and where their heads turn to watch something |
| `public/models/npcs/` | The NPC models, exported from `art/scenes/export_npcs.py` (`npm run export:npcs`) |
| `src/main.ts` | Scene setup and the floating, paddling and squeaking controls |
| `public/models/duck.glb` | The game-ready duck, exported from Blender |
| `art/scenes/` | Blender Python scripts: style, metaball rig, model sheet, bathroom render, game export |
| `art/renders/` | Reference renders and `.blend` files (stored with Git LFS) |
| `scripts/screenshot.mjs` | Takes a headless screenshot of the game |
| `src/levels.ts`, `src/levelMenu.ts` | The list of levels, and the menu that jumps between them |
| `public/levels/` | The menu's picture of each level, retaken by `node scripts/level-pictures.mjs` |
| `src/sim.ts` | The duck's floating and paddling, separate from rendering so tests can inspect it |
| `src/float.ts`, `src/camera.ts` | How the duck bobs and tips in the water, and the bath's follow camera |
| `src/input.ts` | Touch and gamepad controls, turned into one stick |
| `src/controls.ts`, `src/passage.ts`, `src/notes.ts`, `src/sums.ts` | Parts shared by the levels ([level kit](docs/level-kit.md)): wiring up the controls, coming in from one level and going on to the next, the strip that says how to play, and turning and fixed-seed random numbers |
| `src/save.ts`, `src/playClock.ts` | What the browser remembers between visits, and how long each level is played |
| `src/ripples.ts` | Live water ripples, shared by the bath, the pipes and the kitchen: the duck's pushes on the water, the simulation on the GPU, the ripples under its hull and their tuning |
| `src/water.ts` | The bath water as drawn: its cel colours, the duck's wake and foam |
| `src/waves.ts` | Big waves: a coarse shallow-water grid the duck and foam float and drift on |
| `src/foam.ts`, `src/foamView.ts` | The soap foam's drift, clumping and merging, and its looks (`?foam=`) |
| `src/tap.ts`, `src/tapView.ts` | The tap: bump a handle to run a current down the tub |
| `src/whirlpool.ts`, `src/whirlView.ts` | The plug: tug the chain for a whirlpool that can gulp the duck down to the pipes |
| `src/pipes.ts`, `src/pipesView.ts`, `src/pipesLight.ts` | Level 2, the pipes: its behaviour, its drawing and its baked glowing-water lighting |
| `src/pipesMap.ts` | The pipes level's map and tuning: the numbers that set how the pipes feel, and where the fixed pipes run |
| `src/pipesWind.ts` | The long winding pipe, made up as the duck rides it |
| `src/pipesRide.ts`, `src/pipesSoap.ts` | The whole pipe ride as one line, so the water carries on through every joint, and the soap foam that drifts along it |
| `src/kitchen.ts`, `src/kitchenFloor.ts` | The kitchen (rough version): rules for the sink, the flood, hopping and the floating things, and for the floor and the dog flap |
| `src/kitchenMap.ts`, `src/kitchenObstacles.ts` | The kitchen's map and tuning, and what gets in the way: posts, islands to hop up on and sides |
| `src/kitchenToys.ts`, `src/kitchenToysView.ts` | The kitchen's toys (top shelf, scales, bubbles, baking tray): their rules, and drawing them |
| `src/kitchenView.ts`, `src/kitchenFloorView.ts` | Drawing the kitchen, its floor and back door |
| `src/kitchenFurnitureView.ts` | Drawing the kitchen's appliances and furniture |
| `src/kitchenWater.ts`, `src/kitchenLake.ts`, `src/kitchenFalls.ts` | The kitchen's water: sink and counter, floor, and the waterfall between them |
| `src/garden.ts`, `src/gardenCourse.ts` | The garden (rough version): rules for the stream ride, the ducklings and the pond, and where everything lies |
| `src/gardenView.ts`, `src/gardenScene.ts`, `src/gardenWater.ts`, `src/gardenHud.ts` | Drawing the garden: ducks and camera, plants and things, water, and on-screen notes |
| `src/gardenWave.ts`, `src/gardenWaveView.ts` | The wave from the pond to the water slide: its rules, and drawing it, the fence it breaks and the slide next door |
| `src/pipesWater.ts` | The pipes' flowing water, as drawn |
| `src/pipesFlow.ts` | The pipes water's flow maths and tuning: how it runs, banks round bends, surges and foams |
| `src/pipesCamera.ts` | The pipe ride's camera: the drop down the plughole, then the chase behind the duck |
| `src/pipesHud.ts` | The pipe ride's on-screen notes: the goal and the long pipe's button count |
| `src/pipesButtons.ts` | The long pipe's lost buttons as drawn: their look, where each sits on the water and their slow wobble |
| `src/pipesArt.ts` | Loads the modelled pipes art |
| `src/slide.ts`, `src/slideCourse.ts` | The water slide (rough version): rules for the ride, and its course |
| `src/slideDucklings.ts` | The ducklings coming down the slide behind the duck |
| `src/slideWhirl.ts` | The whirlpool at the end of the slide that takes everyone down to the swimming pool |
| `src/shout.ts` | The big words that pop up ("QUACK!", "Loop the loop!") |
| `src/fingerHint.ts` | The hand that shows how to drag and tap, on phones and tablets |
| `src/goalNote.ts` | The note in the corner of every level but the bath: one goal at a time, as a picture |
| `src/heard.ts`, `src/sound.ts`, `src/soundButton.ts` | Sound: which sounds start and how loud the water is, making them, and the button that turns them off |
| `src/pool.ts` | The swimming pool (rough version): rules for the plugs, whirlpools, toys and bottles |
| `src/poolDucklings.ts`, `src/poolTrips.ts` | The pool's green plug (the ten ducklings) and blue plug (the three places it leads to) |
| `src/poolSave.ts` | Remembers which chains are off the pool's giant plug between visits |
| `src/poolFinale.ts` | The pool's finale: everything goes down the giant plughole |
| `src/goals.ts`, `src/poolGoals.ts` | Goals: which are done and which one is being gone for, and the pool's twenty |
| `public/goals/pool/` | A picture of each of the pool's goals, retaken by `node scripts/goal-pictures.mjs` |
| `src/bathDucks.ts`, `src/bathDucksView.ts` | The rubber ducks in the bath, one for each goal won: how they float, and drawing them |
| `src/homecoming.ts`, `src/homecomingView.ts` | Back in the bath from the pool (`?level=bath&from=pool`): the duck and ducklings pop out of the plughole |
| `src/poolView.ts`, `src/poolScene.ts`, `src/poolHud.ts` | Drawing the swimming pool: duck, toys and camera, the water and poolside, and on-screen notes |
| `src/slideView.ts`, `src/slideScene.ts`, `src/slideHud.ts` | Drawing the water slide: duck, camera and things to catch, the flume and park, and on-screen notes |
| `src/whiteout.ts` | The light that fills the screen between the pipe ride, the kitchen, the garden, the slide and the swimming pool |
| `src/floaters.ts` | What the tap and the whirlpool share: easing on and off, and floating bits |
| `public/models/pipes.glb` | The pipes level's modelled art, exported from `art/scenes/pipes_art.py` (`npm run export:pipes`) |
| `tests/play/` | Playwright play tests and the approved screenshots |
| `docs/` | How the game plays ([gameplay.md](docs/gameplay.md)), screenshots, and the rules for the scheduled runs |
| `scripts/docs-sync.mjs` | Regenerates the tuning tables, asset inventory and screenshots in `docs/` and `art/` |

## Art pipeline

The art is made in Blender, driven entirely by Python scripts. Blender runs as a Python module, so no GUI is needed:

```sh
python3.11 -m venv blender-env
./blender-env/bin/pip install bpy==5.0.1
npm run export:duck        # rebuilds public/models/duck.glb from the metaball rig
npm run export:pipes       # rebuilds public/models/pipes.glb (the pipes level's joints, caps and lost things)
```

`art/scenes/export_duck.py` turns the metaball duck into one mesh, adds a skeleton on the rig's pivots (body, tail, wings, neck, beak halves, eyes) and weights the skin from the metaball field, so the soft joins bend the way the metaballs melt together. The game swaps in its cel shader by material name (`duck`, `beak`, `eye`).

Clone with [Git LFS](https://git-lfs.com/) installed to get the `.blend` files and reference renders.

## Screenshots

`npm run shot -- "view=poses" poses.png` saves a screenshot using headless Chromium. It needs Playwright (`npm i -g playwright && npx playwright install chromium`).
