import { Group, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { footPlant, twoBone } from '../src/runtime/v1/rig';

function limb(a = 1, b = 1) {
  const body = new Group(), hip = new Group(), knee = new Group(), ankle = new Group();
  body.add(hip);
  hip.add(knee);
  knee.add(ankle);
  hip.position.set(.25, 2, -.5);
  knee.position.y = -a;
  ankle.position.y = -b;
  const point = (x: number, y: number, z: number) => body.localToWorld(hip.position.clone().add(new Vector3(x,y,z)));
  return { body, hip, knee, ankle, point, ik: twoBone(hip, knee, ankle) };
}

it('hits a world target on a rotated and scaled character, bending towards the hint', () => {
  const { body, knee, ankle, point, ik } = limb();
  body.position.set(-9, 4, 6);
  body.scale.set(2, 1.5, .4);
  body.rotation.set(.5, -.6, .4);
  const target = point(0, -1.6, 0);
  for (const z of [1, -1]) {
    expect(ik.solve(target, point(0, 0, z))).toBe(true);
    expect(ankle.getWorldPosition(new Vector3()).distanceTo(target)).toBeLessThan(1e-6);
    expect(knee.getWorldPosition(new Vector3()).distanceTo(point(0, -.8, .6 * z))).toBeLessThan(1e-6);
  }
});

it('clamps outside reach without stretching or producing a non-finite joint', () => {
  const { hip, ankle, point, ik } = limb(2, 1);
  expect(ik.reach).toBe(3);
  for (const distance of [10, 0, .25, 2, 3]) {
    const target = point(0, -distance, 0);
    expect(ik.solve(target, target)).toBe(distance >= 1 && distance <= 3);
    expect(ankle.getWorldPosition(new Vector3()).distanceTo(hip.position)).toBeCloseTo(Math.min(3, Math.max(1, distance)), 5);
  }
});

it('respects a zero weight and catches invalid rigs before animation starts', () => {
  const { hip, knee, ankle, point, ik } = limb();
  ik.solve(point(1, 0, 1), point(0, 1, 0), 0);
  expect(hip.quaternion.w).toBe(1);
  expect(knee.quaternion.w).toBe(1);
  expect(() => twoBone(hip, ankle, knee)).toThrow(/consecutive/);
  ankle.position.setScalar(0);
  expect(() => twoBone(hip, knee, ankle)).toThrow(/length/);
});

it('locks one contact, releases on lift, and discards stale pins on warp and reset', () => {
  const plant = footPlant(.5), goal = new Vector3();
  plant.sample(goal, true);
  goal.x = .2;
  expect(plant.sample(goal, true).x).toBe(0);
  expect(plant.sample(goal, true, .5).x).toBeCloseTo(.1);
  expect(plant.sample(goal, false).x).toBe(.2);
  expect(plant.planted).toBe(false);
  expect(plant.sample(goal, true).x).toBe(.2);
  goal.x = 5;
  expect(plant.sample(goal, true).x).toBe(5);
  plant.reset();
  expect(plant.planted).toBe(false);
});
