// Imported only by games which need a full solver. The compatible build embeds
// WASM so the sandbox needs no additional network permissions.
import RAPIER from '@dimforge/rapier3d-compat';
let ready: Promise<void> | undefined;
export async function physics(gravity = { x: 0, y: -9.81, z: 0 }) {
  await (ready ??= RAPIER.init());
  const world = new RAPIER.World(gravity);
  return {
    R: RAPIER, world,
    step(dt: number) { world.timestep = dt; world.step(); },
    dispose() { world.free(); },
  };
}
