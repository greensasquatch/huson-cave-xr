# Little Huson Caves – Atluck Creek (WebXR)

A stylized VR scene inspired by Little Huson Caves Regional Park on north Vancouver Island.
It is made to run in the Meta Quest browser (Quest 3 / 3S) and also works in a desktop browser.

You start on a huge mossy boulder just inside the cave mouth, under a wide, low, overhanging arch, with
jade-green Atluck Creek rushing past on both sides and out into the rainforest. Other viewpoints: the pool
below the cave, and a lookout on the canyon rim. Around you are boulders you can stand on, firs and cedars,
moss hanging from the overhang, a daisy meadow, a trail, a log jam and the sound of the water.
The layout is based on descriptions and a couple of photos of the park, not a survey, so treat it as an
impression of the place.

**Live:** https://greensasquatch.github.io/huson-cave-xr/

![Looking out from the boulder in the cave mouth](preview.png)

## Controls

| Where   | Action                                                                     |
| ------- | -------------------------------------------------------------------------- |
| Quest   | **Enter VR** button on the page                                            |
| Quest   | Right stick forward (or hold either trigger / pinch) to aim, release to teleport |
| Quest   | Right stick left/right: snap turn 30°                                      |
| Quest   | Left stick: walk                                                           |
| Quest   | A or X: jump to the next viewpoint                                         |
| Desktop | Click to look with the mouse, WASD to walk, Shift to hurry, Q/E to turn    |
| Desktop | Viewpoint buttons in the panel                                             |

A blue arc and ring mean you can land there; red means too steep, too deep, or inside the rock.

## Running locally

WebXR needs HTTPS (or `localhost`). For a desktop preview:

```bash
python3 -m http.server 8000
```

then open http://localhost:8000. To try it on the headset, use the GitHub Pages link above.

Handy for screenshots: `?view=x,z,lookX,lookZ,pitch` starts at a given spot, `?spot=0|1|2` starts at a viewpoint, `?nosound` keeps it quiet.

## How it is built

- No build step: plain ES modules and an import map. three.js r187 is vendored in `vendor/three` (MIT licence included).
- `src/world.js`: the creek, canyon, cliff, cave, outcrop and trail, all as maths functions, so the meshes, plant placement and movement agree on where the ground is.
- `src/terrain.js`: terrain mesh with painted vertex colours, plus a small shader tweak for limestone bands.
- `src/cave.js`: the cliff with its wide arched mouth, the overhang and hanging moss, the standable boulders, and the rim outcrop.
- `src/water.js`: the creek shader (depth colour, flow streaks, foam, dark inside the cave).
- `src/vegetation.js`: firs, snags, grass, leafy plants, daisies, boulders and logs, all instanced and swaying in the wind.
- `src/sky.js`: gradient sky and the hazy blue mountains.
- `src/audio.js`: synthesised creek, wind and birdsong (no audio files).
- `src/controls.js`: teleport arc, snap turn, stick walking and the desktop controls.

The scene is about 340k triangles in about 25 draw calls, with no real-time shadows or post-processing, to keep the frame rate up on Quest.
