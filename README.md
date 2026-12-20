# Mahindra Showroom: an after-dark concept

An unofficial, scroll-driven showroom for seven Mahindra SUVs: BE 6, XEV 9e, XUV700, Scorpio-N,
Thar ROXX, XUV 3XO and Thar. It follows the structure and feel of
[bayline-showcase](https://github.com/alagappan567/bayline-showcase), rebuilt around Mahindra and
photoreal pictures.

**Every picture on the site was generated with Kling AI**: the 21 car photographs (three-quarter, side and
top view of each car), 8 stunt shots and 7 film stills. Two films ("Cold start" and "Redline") are 5-second Kling
videos made from their stills; "Redline" also plays behind "Book a drive", moving with the scroll. They look close to the real cars but are not
exact and are not official photographs.

## Run it

```bash
npm install
npm run dev
```

```bash
npm run build && npm run preview
```

## What is on the page

| Section | What happens |
| --- | --- |
| Preloader | The roof mark draws itself, the name fills with real loading progress, then the mark flies into the header. |
| Showroom | A glowing steel gable hall in the rain, on a wet reflective forecourt. Open the doors (or scroll) and the name blades turn in a wave and fold aside. Walk past seven bays: louvred light walls open in the car's paint colour, a card rolls the power figure, a dial tracks where you are. Drag to look round. |
| Walk around it | A photo studio per car: three-quarter, side, top and other side, drag to turn, wheel to zoom, five paints, three light-wall modes, full spec. |
| Now see them move | The seven side photos cross a white page at different speeds. |
| 0 to 100 | All seven race from above: five red lamps, a live clock, coloured trails, a time pin at 100 km/h, a results board. The road turns upright on phones. |
| Wind tunnel | Smoke lines bent by each car's real roof line (traced from the photo), a light front that sweeps nose to tail, a pressure view, and a smoke plume from your cursor. |
| Sideways | Eight stunt photos hanging over a winding road. Throw them and their tails swing out, smoke and tyre marks follow, the room takes the colour of the middle photo. Click to open one full screen. |
| Films | A rev counter of seven film stills. Scroll swings a sprung needle from idle to the red line; the live wedge gets rain, light streaks, mist or dust. |
| All seven | The cars parked from above while the clock runs from afternoon to night; the headlights come on one by one and light each name on the tarmac. |
| Book a drive | Pick a car, paint, name and day; get a pass with a stamp and a tear-off stub, and save it as a PNG. Nothing is sent or stored. |
| The end | MAHINDRA in eight heavy letters. Drive a car into them (arrow keys, WASD or the touch buttons) and knock them down; tyre marks stay on the floor. |

A paint picked anywhere follows the car into every other section. The pictures are repainted in the
browser using a paint mask made for each photo, so the light and reflections in the photograph stay.

Sound is off until you turn it on in the header; every sound is synthesised with Web Audio.
Reduced motion is respected.

## How it is built

- Vite, plain JavaScript modules, three.js, GSAP with ScrollTrigger, Lenis and cannon-es.
- One fixed WebGL canvas draws every 3D section into its own box on the page (`src/gl/stage.js`).
- `src/gl/sprite.js` stands the car photos up in 3D and repaints them in a shader (also used for the
  2D canvases).
- `src/data/cars.js` holds the names, figures and paints; `src/data/assets.json` holds the picture sizes,
  base brightness and the roof line of each side view.

## The showroom film

The opening hall is played as a film, not drawn live: scrolling moves through a walk-through
that was rendered once from the 3D hall in `src/sections/showroom.js`. That keeps the heaviest
scene off the visitor's graphics card, so the page opens fast and scrolls smoothly. Scrolling is
free; when you stop between two cars it settles on the next one in the direction you were going.

After changing the hall, render the films again (needs Playwright and ffmpeg):

```bash
npm run dev
npm run film
```

This writes `public/video/showroom_wide.mp4` (1600 x 900) and `showroom_portrait.mp4`
(720 x 1280, for phones held upright), with a first-frame picture for each.

## Adding a real 3D car

Each car is a Kling photo until it has a 3D model. Once `public/models/cars.json` lists a car,
"Walk around it" shows it in 3D: drag to turn it, scroll to zoom, six views including Front and
Rear, a floor reflection, and paint and headlights that follow the panel. The car rolls in on
its own wheels. Cars without a model keep their photos.

Use only models whose licence allows use on a website (royalty-free or standard, not
"editorial use only"). The model licence covers the 3D file, not Mahindra's designs or badges.

1. Convert the bought file with Blender's Python. It sets the size, turns the nose to the front,
   finds and rigs the four wheels, names the paint, glass and lights, and simplifies it:

   ```bash
   pip install bpy   # or use Blender itself: blender -b -P tools/models/convert_car.py -- …
   python tools/models/convert_car.py path/to/model.fbx build/be6.glb --id be6
   ```

   Read `build/be6.report.json`. If the nose ended up at the back, run it again with
   `--front` (`+x`, `-x`, `+y` or `-y`). If a wheel was not found, rename the wheel parts in
   Blender (for example `wheel_fl`) or pass `--keep-wheels`.

2. Compress it and register it:

   ```bash
   npm run model:pack -- build/be6.glb --id be6
   ```

   Add `--credit "Model by …, CC BY 4.0"` for models that need a credit.
   Draco-compressed GLB files must be decoded first:
   `npm run model:pack -- in.glb --decode decoded.glb`.

## Disclaimer

A design study. It is not made by or for Mahindra & Mahindra, and the names belong to their owners.
Figures are published claims or road tests, rounded.
