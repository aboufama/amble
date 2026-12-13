# Amble page runtime

New 3D games are HTML pages. The editor supplies Three.js and the native ES modules a page imports. An existing game that imports none of these modules stays on its own loop. No dependency is fetched on the strength of a prompt alone. The 2D engines keep their existing clocks.

Use literal imports. The module name and major version are part of a saved game. For an incompatible change, keep the old module available and register a new version. The dev server and production build compile the same files. The sandbox permits scripts from the Amble origin. Vercel and the preview server allow the opaque frame to import those files. HTML exports embed the referenced modules and keep the existing versioned Three.js CDN map.

| Need | Import | Lifetime |
| --- | --- | --- |
| Timing, action input and seeded variation | `amble/1/core` | Create one clock and input map per game. Keep random streams for play and decoration separate. |
| First-person mouse look | `amble/1/look` | Call `mouseLook(canvas, camera)` once. A click captures the pointer. Escape releases. Disable for menus. Read the center ray from the same camera. |
| Camera and contact | `amble/1/motion` | Damp or spring one scalar at a time. Snap on cuts. Sweep a segment against an expanded axis-aligned box for fast movers. |
| Material-specific effects | `amble/1/particles` | One bounded instanced batch per material. Step each emitting trail, step the pool, then draw once per visible frame. Reset trails and clear the pool on replay. The caller owns custom geometry and materials. |
| Foot contact and reaching | `amble/1/rig` | Build one two-bone solver per limb. Reuse a foot lock through each stance. Release it for jumps and reset it on respawn. |
| Dynamic bodies, stacks and joints | `amble/1/rigid` | Initialize Rapier once, create bodies **and colliders**, step with the simulation, free the world on teardown. Use selectively. |

```js
import { fixed, controls } from 'amble/1/core';
const input = controls({ left: ['KeyA','ArrowLeft'], right: ['KeyD','ArrowRight'], jump: ['Space'] });
const loop = fixed(dt => {
  player.move(input.axis('left','right'), dt);
  if (input.take('jump')) player.jump();
}, alpha => drawInterpolatedScene(alpha));
renderer.setAnimationLoop(loop.frame);
```

The host owns animation scheduling and sandbox isolation. The clock consumes milliseconds and calls the simulation with seconds. It caps catch-up work after a stall. A quick press remains available until consumed or cleared. Dispose input listeners on teardown.

## Preserve mastery

A game can define a top-level `window.ambleCheck = () => { ... }` in its own module. The hidden trial calls it synchronously on load. It must return true or a short failure string. Exercise the same movement, score or collision functions used in play. Cover a near miss as well as success. Use isolated state and restore anything changed in a finally block. Keep it small. A normal run never calls this hook. Checks live in the game and are useful regression tests, not a trust boundary.

Polish preserves existing checks and the selected module set. The compiler checks for extra markup and key names, then runs the sandbox. A failed edit is retried from unchanged input or refused. Explicit feature requests can change the rules. Existing projects do not acquire outcome tests automatically.

## Validate changes

Run `npm test -- --maxWorkers=2`, `npm run build` and `npm run test:ui`. The sandbox test checks actual requests for a small game, a standalone export and a rigid-body game. No model requests are needed. Keep paid creative experiments separate.

For long edits, the compiler indexes actual JS declarations and gives the model a numbered view of relevant code. Only visible lines may be replaced. A wider view can be requested once. Local changes, interface checks and game-specific tests have different responsibilities. A successful build cannot measure whether a game is fun.

## Contact animation

Use `amble/1/rig` when a character needs planted feet or a reaching hand. Create three nested, unscaled joints. Put the mesh under each joint, with an independent foot or hand under the last one. The solver uses the offsets at construction as bone lengths.

```js
import { twoBone, footPlant } from 'amble/1/rig';
const leg = twoBone(hip, knee, ankle);
const plant = footPlant(.6);
// Each frame after the gait pose, using THREE.Vector3 positions in world space
leg.solve(plant.sample(ankleGoal, inStance), kneeHint, contactWeight);
```

Pass a knee hint away from the hip-to-foot line. The helper clamps unreachable targets without scaling the bones. Author the stride, swing height and body weight separately. Sample terrain under the intended ankle and lift the target by the sole height. Restore a base pose before a partial solve, release the contact in air, orient the shoe after solving, and call `plant.reset()` after teleports. Copy the vector returned by `sample` if retaining it. These are analytic constraints, with no learned motion data or physics dependencies.

## First games and later edits

An ordinary first write keeps the demo system prompt. Speculative writing uses the same capability selection as a normal build. Only creator instructions select capabilities. Size labels, generated title instructions and style boilerplate must never select them. An effect alone cannot opt a creator into changed UI. The compiler names at most two optional APIs per call, prioritizing the new request over modules already present. This is a limit on descriptions, not on the dependencies a saved game may use.

A large edit may request a single expansion by replying with `@@ MORE 18-35 72-98` for specific ranges or `@@ MORE` for the wider view. A targeted read retains the original excerpt and uses up to six ranges and 64,000 extra characters. The editor checks visible lines against the original source and rejects overlapping, invalid or incomplete edits. The previous game stays playable after a failed batch. See `tests/gameUI.test.ts`, `tests/pageBuild.test.ts` and `tests/pageGrowth.test.ts`.
