# Amble 3D: the contract

> **Since 2026-11-30, a new 3D game is a page.** The model writes the whole game as one self-contained
> HTML document with Three.js (`src/compiler/page.ts`, built by `src/compiler/pageBuild.ts`), and the
> player runs that page in its locked frame (`src/player/pageFrame.ts`): a test showed this looks and
> plays far better than games written against the engine below, for less. A change is a few edits to
> the page. The page starts with what the editor shows of it: its `<title>`, a JSON manifest
> (`#amble-game`: how to play, the world, each character) and a portrait per character
> (`#amble-icons`). Three.js is served to pages from `/lib/three@<version>/`. What follows describes the
> engine and model recipes that 3D games made before then still run on (`compiled.code` without
> `compiled.page`); the next build of such a game makes it a page.

The model, the engine, and the editor all follow this document. Types are in `src/model3d/types.ts`.

## The choice
- A game is 2D or 3D from the start. This is `Project.mode` (`'2d' | '3d'`), and it is saved.
- Home's idea box and the change bar (when nothing has been made yet) offer a "2D | 3D" choice. Until the author touches it, the choice follows `guessMode(words)`.
- Projects from the old Babylon era (`mode === '3d'` without `engine3d: 1`) still open as 2D. New 3D projects carry `engine3d: 1`.

## Models: the recipe format
- The artist request (`schemaName: 'model3d'`) returns `{ "model": "<lines>" }`: one line each, at most 48 lines.
- Coordinates are in model space: feet at y = 0, facing +z, about 1 unit tall. Every number is within ±4. Angles are in degrees.

```
c <id> #rrggbb [matte|shiny|glow]                         a colour (at most 8)
j <joint> x y z [@parent] [mirror]                        a pivot (mirror: also one at -x, named <joint>~)
<name> ball|box|cyl|cone|cap x y z w h d <c> [@joint] [mirror] [rx=.. ry=.. rz=..] [round=..]
<name> lathe x y z r,y r,y ... <c> [@joint] [mirror]      a profile (≤ 12 points, bottom up) turned about y
<name> tube x y z dx,dy,dz ... r=a>b <c> [@joint] [mirror]  a tapered path (≤ 8 steps)
<name> fin x y z thick u,v u,v ... <c> [@joint] [mirror] [rx=..]  a flat outline (≤ 12 points) in x/y, extruded along z
a <clip> <joint> rx|ry|rz|x|y|z|s <amp> [alt] [x<freq>]   a sine motion in a clip (alt: the mirror moves opposite)
```

**Parsing rules:**
- Bad lines are skipped.
- Numbers are clamped.
- Unknown colours fall back to the first colour.
- A part on an unknown joint attaches to the root.
- A mirrored part on a mirrored joint attaches to the joint's mirror.
- A recipe cut off mid-line keeps its finished lines; streaming uses this.

**Clips:** `idle` and `walk` should exist; `run`, `jump`, `attack`, `hurt` and `flap` are optional. A sine motion runs at the clip's beat (walk about 2 Hz) times its `freq`.

## Assets
A model is stored like a costume:
- an `ImageAsset` whose `dataUrl` is a **flat SVG sketch** of the model;
- plus `model: string`, the recipe text.

Everything in the editor that shows pictures (the map, the sheet, the engine machine, versions) keeps working through the sketch. The player gets `RunCostume { kind: 'model', model: string, name, width, height }` for 3D games.

A 3D game also has **props**: scenery models (trees, rocks, houses) placed by the world code.

## The player
- `RunPackage.mode === '3d'` loads `amble-player-3d.js`. This is a second bundle: Three.js plus `src/engine3d`.
- 2D is untouched.
- The sandbox, the protocol, `ui.ts`, `audio.ts`, `coroutines.ts`, `input.ts` and the snapshot all work as in 2D.

## The 3D game API (what game code calls)
Units are meters, y is up, and play happens on the x/z ground plane. The names match 2D wherever the meaning carries over.

**Sprite** (`class Hero extends Sprite { start() {...} update() {...} onSpawn() {...} }`). A character's model and its size come from its cast entry (`height` in meters).

| Area | API |
|---|---|
| Position | `x`, `y`, `z`; `heading` (degrees, 0 = +z); `setPosition(x, z, y?)` |
| Movement | `moveForward(d)`; `turn(deg)`; `pointTowards(target)`; `velocity { x, y, z }`; `glideTo(target, seconds)` |
| Controls | `walkWith(controls, speed, opts)`: arrows/WASD move relative to the camera, the model turns smoothly toward where it walks, and it plays `walk` while moving and `idle` when still. `jumpWith(key, power)`. `beSolid()` (others can't pass through it). `gravity` is on by default for characters. |
| Looks | `play(clip)`; `size` (percent); `show()`, `hide()`, `visible`; `flash(color?)`; `squash()`; `spin()`; `palette` (its model's colours, "#rrggbb"); `shatter()` (breaks it into pieces of its own colours) |
| Sensing | `touching(target)` (bounding boxes of the meshes); `distanceTo(target)`; `isOnGround()` |
| Lifecycle | `clone(opts)`, `destroy()`, `every(seconds, fn)`, `after(seconds, fn)`, `say(text, seconds?)` |
| Shooting | `shoot(name, { speed, at, hits, onHit })` flies along the ground plane |
| Raw | `this.object` (the Three.js Object3D) |

**Game** (`this.game`):

| Area | API |
|---|---|
| Time and data | `time`, `dt`, `vars` |
| Randomness | `random`, `pick`, `chance`, `shuffle`, `noise`, `seed` |
| Messages | `broadcast`, `on` |
| Sprites | `sprite(name)`, `sprites(name)` |
| UI | `ui` (score, hearts, text, buttons, as in 2D), `win()`, `gameOver()` |
| Camera | `camera.follow(sprite)` is the default for the player: three-quarter view, about 40° down, about 8× the player's height away, not turning with its heading. Also `camera.behind/top/side/firstPerson/orbit`, `camera.shake()`. |
| World | `world.preset(name)` sets the sky, sun, fog, ground and horizon: "sunny day", "sunset", "night", "underwater", "space", "snow", "desert", "candy", "jungle", "cave". `world.ground(color)`, `world.sky(top, bottom)`, `world.fog(near, far)`. |
| Scenery | `world.place(propName, x, z, { y, size, heading })`; `world.scatter(propName, count, { area, avoid })` (instanced); `world.box(x, z, w, d, h, color)` / `world.ramp(...)` / `world.wall(...)` (solid level geometry) |
| Effects | `effects.burst({ x, y, z, color, count })` |
| Raw | `THREE` for anything more |

**Defaults are built in:** the camera, the lighting (hemisphere plus sun with one shadow map following the player), fog matched to the horizon, a ground, and a blob shadow under each sprite. Things that go away as they touch something shatter by default.

**Budget:** the pixel ratio is at most 1 and drops automatically when frames run slow. Materials are Lambert/Toon with no post effects. Each model's static parts are merged per material; clones and scenery are instanced. Target about 60 fps on a weak Chromebook.
