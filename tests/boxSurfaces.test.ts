import { beforeAll, describe, expect, it } from 'vitest';
import * as T from 'three';
import { installBoxSurfaces } from '../src/player/boxSurfaces';
import { pageDocument, PAGE_LINE_OFFSET, standalonePage } from '../src/player/pageFrame';

function fixture() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(), root = new T.Group();
  scene.add(root);
  const box = (w: number, h: number, d: number) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w,h,d), new T.MeshStandardMaterial());
    mesh.position.y = .18 - h / 2;
    root.add(mesh);
    return mesh;
  };
  const body = box(3,.32,2), lid = box(3.08,.086,2.08);
  const calls: Array<[number, number] | null> = [];
  const renderer: T.WebGLRenderer = Object.assign(Object.create(T.WebGLRenderer.prototype), {
    shadowMap: { type: T.PCFSoftShadowMap }, clippingPlanes: [],
    renderBufferDirect(...args: Parameters<T.WebGLRenderer['renderBufferDirect']>) {
      const group = args[5];
      calls.push(group ? [group.start,group.count] : null);
    },
  });
  const draw = (mesh = body, material = mesh.material) => {
    calls.length = 0;
    scene.onBeforeRender(renderer, scene, camera, mesh.geometry, material, root);
    renderer.renderBufferDirect(camera, scene, mesh.geometry, material, mesh, null!);
    return calls.slice();
  };
  return { root, body, lid, draw, renderer, box };
}

const sides = [[0,12],[18,18]];
describe('rendering stacked boxes', () => {
  beforeAll(() => {
    const original = T.Scene.prototype.onBeforeRender;
    installBoxSurfaces(T);
    return () => { T.Scene.prototype.onBeforeRender = original; };
  });

  it('omits just buried tops and leaves shared geometry, material and shadow draws intact', () => {
    const { root, body, lid, box, draw, renderer } = fixture();
    const post = box(.6,4,.7), floor = box(60,1,60);
    floor.position.y = -2;
    const other = body.clone();
    other.position.x = 5;
    root.add(other);
    const indices = Array.from(body.geometry.index!.array);
    expect(draw()).toEqual(sides);
    expect(draw(post)).toEqual(sides);
    expect(draw(lid)).toEqual([null]);
    expect(draw(other)).toEqual([null]);
    expect(draw(body, new T.MeshStandardMaterial())).toEqual([null]);
    expect(body.material).toBe(other.material);
    expect(body.geometry).toBe(other.geometry);
    expect(Array.from(body.geometry.index!.array)).toEqual(indices);
    expect(renderer.shadowMap.type).toBe(T.PCFShadowMap);
  });

  it('puts the top back when the covering mesh changes, moves or leaves', () => {
    const { draw, root, lid } = fixture();
    lid.visible = false;
    expect(draw()).toEqual([null]);
    lid.visible = true;
    expect(draw()).toEqual(sides);
    lid.position.x += .02;
    expect(draw()).toEqual([null]);
    lid.position.x = 0;
    lid.layers.set(1);
    expect(draw()).toEqual([null]);
    lid.layers.set(0);
    expect(draw()).toEqual(sides);
    root.remove(lid);
    expect(draw()).toEqual([null]);
    root.add(lid);
    expect(draw()).toEqual(sides);
  });

  it('keeps edited, rotated, partially covering and artist-controlled surfaces intact', () => {
    const changes: Array<(mesh: ReturnType<typeof fixture>['lid']) => void> = [
      m => { m.material.transparent = true; }, m => { m.material.polygonOffset = true; },
      m => { m.material.depthWrite = false; }, m => { m.material.alphaTest = .5; },
      m => { m.rotation.y = .01; }, m => { m.scale.z = .8; }, m => { m.position.y += .00001; },
      m => { m.geometry.attributes.position.setY(8, .1); }, m => { m.geometry.translate(0,.5,0); },
      m => { m.geometry.setDrawRange(0,12); }, m => { m.geometry.index!.setX(12, 0); },
    ];
    for (const change of changes) {
      const { draw, lid } = fixture();
      expect(draw()).toEqual(sides);
      change(lid);
      expect(draw()).toEqual([null]);
    }
  });
});

it('installs before the game in the player and exports, with no load or line drift for other pages', () => {
  const opts = { origin: 'https://amble.example', base: 'https://amble.example/', run: true };
  const page = `<body>\n<script type="module">import * as T from 'three'; new T.BoxGeometry();</script>`;
  for (const doc of [pageDocument(page, opts), standalonePage(page)]) {
    expect(doc.indexOf('renderBufferDirect')).toBeGreaterThan(doc.indexOf('type="importmap"'));
    expect(doc.indexOf('renderBufferDirect')).toBeLessThan(doc.indexOf('<body>'));
  }
  expect(pageDocument(page,opts).split('\n')[PAGE_LINE_OFFSET+1]).toBe(page.split('\n')[1]);
  expect(pageDocument('<canvas></canvas>',opts)).not.toContain('renderBufferDirect');
  expect(standalonePage('<canvas></canvas>')).not.toContain('type="module"');
});
