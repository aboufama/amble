import { expect, it } from 'vitest';
import { TrailPath } from '../src/engine/trail';
import { motionGuide } from '../src/compiler/motion2d';

it('samples by distance, reverses on turns and skips idle time, teleports and hidden actors', () => {
  function sample(steps: number[]) {
    const path = new TrailPath(0, 0, true, 5);
    const points: number[][] = [];
    const emit = (...point: number[]) => points.push(point);
    for (const x of steps) path.step(x, 0, true, emit);
    path.step(15, 0, true, emit);
    path.step(10, 0, true, emit);
    path.step(-160, 0, true, emit);
    path.step(-100, 0, false, emit);
    path.step(-20, 0, true, emit);
    path.step(-20, 5, true, emit);
    return points;
  }
  expect(sample([15])).toEqual(sample([1, 3, 4, 7, 9, 15]));
  expect(sample([15])).toEqual([[5,0,1,0], [10,0,1,0], [15,0,1,0], [10,0,-1,0], [-20,5,0,1]]);
  expect(motionGuide(['Give the ship a wake'])).toContain('effects.trail');
  expect(motionGuide(['Add a dust trail to a runner'])).toContain('effects.trail');
  expect(motionGuide(['A quiet word puzzle'])).toBe('');
});
