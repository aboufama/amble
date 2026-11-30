import { describe, expect, it } from 'vitest';
import { partsOf, poseSvg, poseUser, POSE_SYSTEM } from '../src/compiler/rig2d';
import { svgPrompt } from '../src/compiler/prompt';
import { sanitizeSvg } from '../src/project/images';
import { artBrief } from '../src/project/styles';

const FOX = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
<g id="body" data-pivot="48 60">
  <g id="leg-back" data-pivot="42 66"><path d="M40 62 L44 62 L44 86 L40 86 Z" fill="#c9661f"/></g>
  <path d="M30 40 Q48 30 66 40 L62 70 L34 70 Z" fill="#f58a2e"/>
  <g id="head" data-pivot="60 40"><circle cx="66" cy="32" r="12" fill="#f58a2e"/>
    <g id="jaw" data-pivot="70 38" transform="translate(0 1)"><path d="M66 38 L78 38 L72 42 Z" fill="#fff1d6"/></g>
  </g>
  <g id='leg-front' data-pivot='54,66'><path d="M52 62 L56 62 L56 86 L52 86 Z" fill="#f58a2e"/></g>
</g>
<g id="shadow"><ellipse cx="48" cy="90" rx="20" ry="3" fill="#2d2a3e"/></g>
</svg>`;

describe('a 2D character drawn so it can move', () => {
  it('finds the parts that can be turned: groups with an id and a pivot', () => {
    expect(partsOf(FOX)).toEqual([
      { id: 'body', pivot: [48, 60] },
      { id: 'leg-back', pivot: [42, 66] },
      { id: 'head', pivot: [60, 40] },
      { id: 'jaw', pivot: [70, 38] },
      { id: 'leg-front', pivot: [54, 66] },
    ]);
    // (A group without a pivot is not a part.)
    expect(partsOf(FOX).some((p) => p.id === 'shadow')).toBe(false);
    expect(partsOf('<svg><g id="a" data-pivot="x y"><path d="M0 0"/></g></svg>')).toEqual([]);
  });

  it('poses it by turning parts about their pivots, and leaves the rest exactly as drawn', () => {
    const posed = poseSvg(FOX, [
      { part: 'leg-front', degrees: -25 },
      { part: 'leg-back', degrees: 25.04 },
      { part: 'jaw', degrees: 12 },
      { part: 'wing', degrees: 40 },
    ]);
    expect(posed).toContain(`<g id='leg-front' data-pivot='54,66' transform="rotate(-25 54 66)">`);
    expect(posed).toContain('<g id="leg-back" data-pivot="42 66" transform="rotate(25 42 66)">');
    // A part that had a transform keeps it, inside the turn.
    expect(posed).toContain('<g id="jaw" data-pivot="70 38" transform="rotate(12 70 38) translate(0 1)">');
    // Nothing else changed: taking the turns away gives the drawing back.
    expect(posed.replace(/ transform="rotate\([^"]*?\)( translate\(0 1\))?"/g, (_, kept) => (kept ? ' transform="translate(0 1)"' : ''))).toBe(FOX);
    expect(poseSvg(FOX, [])).toBe(FOX);
    expect(poseSvg(FOX, [{ part: 'head', degrees: 0 }])).toBe(FOX);
    // What comes out is still a clean picture, with its parts intact (it can be posed again).
    const clean = sanitizeSvg(posed, 96, 96);
    expect(partsOf(clean).map((p) => p.id)).toEqual(['body', 'leg-back', 'head', 'jaw', 'leg-front']);
    expect(clean).toContain('rotate(-25 54 66)');
  });

  it('asks for a pose with the drawing and its parts, and the artist is told to draw parts', () => {
    const user = poseUser({ spriteName: 'Fox', from: { name: 'stand', description: 'a fox standing', svg: FOX }, name: 'walk1', description: 'the same fox, front leg forward' });
    expect(user).toContain('Its parts: body (pivot 48 60), leg-back (pivot 42 66), head (pivot 60 40), jaw (pivot 70 38), leg-front (pivot 54 66).');
    expect(user).toContain('The new costume, "walk1": the same fox, front leg forward');
    expect(POSE_SYSTEM).toContain('"redraw": true');
    const costume = svgPrompt({ kind: 'costume', mode: '2d', width: 96, height: 96, description: 'a fox', spriteName: 'Fox', gameTitle: 'T' }).system;
    expect(costume).toContain('data-pivot="x y"');
    expect(costume).toContain('Light comes from the top left');
    // A backdrop has no parts, and neither has pixel art.
    expect(svgPrompt({ kind: 'backdrop', mode: '2d', width: 480, height: 360, description: 'a field', spriteName: 'Stage', gameTitle: 'T' }).system).not.toContain('data-pivot');
    expect(svgPrompt({ kind: 'costume', mode: '2d', width: 96, height: 96, description: 'a fox', spriteName: 'Fox', gameTitle: 'T', style: artBrief('pixel art') }).system).not.toContain('data-pivot');
  });
});
