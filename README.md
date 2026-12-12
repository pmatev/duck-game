# Duck Game

A small sandbox game for children, played as a rubber duck exploring a family house through its water: the bath, sinks, pipes and the garden pond. It runs in the browser with [three.js](https://threejs.org/).

![The duck in the bath](docs/screenshots/bathroom.png)

## Play it locally

```sh
npm install
npm run dev
```

Open the URL Vite prints. Use the arrow keys or WASD to paddle and Space (or a tap) to squeak. Add `?view=poses` to the URL to see the duck's model sheet, which should match `art/renders/duck_pose_sheet.png`.

`npm run build` type-checks the code and writes a static site to `dist/`, ready for any static host.

## Layout

| Path | What it holds |
| --- | --- |
| `src/style.ts` | The art style: palette, cel shader for rounded objects, flat shader for floors and walls, the sun |
| `src/duck.ts` | Loads the duck model and poses it with the same keys as the Blender rig |
| `src/bathroom.ts` | The bathroom, rebuilt from `art/scenes/duck_flat.py` |
| `src/main.ts` | Scene setup and the floating, paddling and squeaking controls |
| `public/models/duck.glb` | The game-ready duck, exported from Blender |
| `art/scenes/` | Blender Python scripts: style, metaball rig, model sheet, bathroom render, game export |
| `art/renders/` | Reference renders and `.blend` files (stored with Git LFS) |
| `scripts/screenshot.mjs` | Takes a headless screenshot of the game |

## Art pipeline

The art is made in Blender, driven entirely by Python scripts. Blender runs as a Python module, so no GUI is needed:

```sh
python3.11 -m venv blender-env
./blender-env/bin/pip install bpy==5.0.1
npm run export:duck        # rebuilds public/models/duck.glb from the metaball rig
```

`art/scenes/export_duck.py` turns the metaball duck into one mesh, adds a skeleton on the rig's pivots (body, tail, wings, neck, beak halves, eyes) and weights the skin from the metaball field, so the soft joins bend the way the metaballs melt together. The game swaps in its cel shader by material name (`duck`, `beak`, `eye`).

Clone with [Git LFS](https://git-lfs.com/) installed to get the `.blend` files and reference renders.

## Screenshots

`npm run shot -- "view=poses" poses.png` saves a screenshot using headless Chromium. It needs Playwright (`npm i -g playwright && npx playwright install chromium`).
