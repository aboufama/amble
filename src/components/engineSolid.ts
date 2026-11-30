/**
 * The game engine as a solid, for a 3D game: the same machine as the flat one (a body, two meshed
 * gears, a hatch), cel-shaded: flat bands of light, an ink outline, nothing else. Three.js is loaded
 * only when this is (EngineAnimation imports it on demand). The clock is EngineAnimation's: `draw`
 * poses the machine for the shaft's angle, how far the body is pressed, and how far the hatch is open.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BIG, ENGINE_H, ENGINE_W, MESH, MODULE, SMALL, meshed } from './EngineAnimation';

export interface Solid {
  draw(angle: number, press: number, open: number): void;
  /** Where sprites leave, in the drawing's pixels. */
  mouth: { x: number; y: number };
  dispose(): void;
}

/** Drawing pixels per unit: the solid is the flat machine's size. */
const PX = 50;
const BODY = { w: 140 / PX, h: 88 / PX, d: 1.4, r: 16 / PX };
/** The feet lift the body this far off the ground. */
const FEET = 8 / PX;
/** The outline's weight (the flat machine's stroke). */
const LINE = 2.4 / PX;
const GEAR_DEEP = 0.09;

/**
 * A gear's outline (a tooth centred on angle 0). `grow` is the same outline a line's width further
 * out all round (its teeth wider by that much too), for its ink edge.
 */
function gearShape(r: number, n: number, grow = 0): THREE.Shape {
  const pitch = (Math.PI * 2) / n;
  const tip = (r + MODULE * 0.8) / PX + grow;
  const root = (r - MODULE) / PX + grow;
  // Half a tooth's width, as an angle, at its tip and at its root.
  const atTip = pitch * 0.13 + grow / tip;
  const atRoot = pitch * 0.27 + grow / root;
  const shape = new THREE.Shape();
  const at = (a: number, rr: number) => [Math.cos(a) * rr, Math.sin(a) * rr] as const;
  for (let i = 0; i < n; i++) {
    const a = i * pitch;
    const start = at(a - atRoot, root);
    if (i) shape.lineTo(...start);
    else shape.moveTo(...start);
    shape.lineTo(...at(a - atTip, tip));
    shape.absarc(0, 0, tip, a - atTip, a + atTip, false);
    shape.lineTo(...at(a + atRoot, root));
    shape.absarc(0, 0, root, a + atRoot, a + pitch - atRoot, false);
  }
  shape.closePath();
  return shape;
}

export function mountSolid(canvas: HTMLCanvasElement, colors: { body: string; ink: string }): Solid {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width, canvas.height, false);
  const scene = new THREE.Scene();

  // Three flat bands of light: that is all the shading there is.
  const bands = new THREE.DataTexture(new Uint8Array([112, 214, 255]), 3, 1, THREE.RedFormat);
  bands.minFilter = bands.magFilter = THREE.NearestFilter;
  bands.needsUpdate = true;
  const toon = (color: THREE.ColorRepresentation) => new THREE.MeshToonMaterial({ color, gradientMap: bands });
  const ink = new THREE.MeshBasicMaterial({ color: colors.ink, side: THREE.BackSide });
  const flatInk = new THREE.MeshBasicMaterial({ color: colors.ink });
  const made: Array<{ dispose(): void }> = [bands, ink, flatInk];
  const keep = <T extends { dispose(): void }>(x: T): T => (made.push(x), x);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, 2.7);
  sun.position.set(-2.2, 5.2, 2.6);
  scene.add(sun);

  /** A mesh with its ink outline: the same shape a line's width bigger, seen from inside. */
  const outlined = (shape: THREE.BufferGeometry, hull: THREE.BufferGeometry, material: THREE.Material) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(keep(shape), keep(material)), new THREE.Mesh(keep(hull), ink));
    return g;
  };

  // Everything stands on y = 0 and is pressed from there.
  const machine = new THREE.Group();
  scene.add(machine);
  const paper = new THREE.Color(colors.body);
  const tan = paper.clone().lerp(new THREE.Color(colors.ink), 0.16);

  const body = outlined(new RoundedBoxGeometry(BODY.w, BODY.h, BODY.d, 6, BODY.r), new RoundedBoxGeometry(BODY.w + LINE * 2, BODY.h + LINE * 2, BODY.d + LINE * 2, 6, BODY.r + LINE), toon(paper));
  body.position.y = FEET + BODY.h / 2;
  machine.add(body);
  const top = FEET + BODY.h;

  // Four short feet.
  for (const x of [-0.82, 0.82]) {
    for (const z of [-0.42, 0.42]) {
      const foot = outlined(new THREE.CylinderGeometry(0.2, 0.2, FEET + 0.1, 28), new THREE.CylinderGeometry(0.2 + LINE, 0.2 + LINE, FEET + 0.1 + LINE, 28), toon(tan));
      foot.position.set(x, (FEET + 0.1) / 2 - LINE / 2, z);
      machine.add(foot);
    }
  }

  // The chimney sprites leave by, to the right, and its lid, hinged at the back.
  const CHIMNEY = { x: 0.64, r: 0.28, h: 0.32 };
  const collar = outlined(new THREE.CylinderGeometry(CHIMNEY.r, CHIMNEY.r, CHIMNEY.h + 0.1, 40), new THREE.CylinderGeometry(CHIMNEY.r + LINE, CHIMNEY.r + LINE, CHIMNEY.h + 0.1, 40), toon(paper));
  collar.position.set(CHIMNEY.x, top + CHIMNEY.h / 2 - 0.05, 0);
  machine.add(collar);
  const hinge = new THREE.Group();
  hinge.position.set(CHIMNEY.x, top + CHIMNEY.h, -0.38);
  const lid = outlined(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 40), new THREE.CylinderGeometry(0.38 + LINE, 0.38 + LINE, 0.14 + LINE * 2, 40), toon(tan));
  lid.position.set(0, 0.07, 0.38);
  hinge.add(lid);
  machine.add(hinge);

  // The works, on the front: two gears, meshed (the flat machine's, in the same places), each on a dark pin.
  const amber = new THREE.Color('#eaa73a');
  const gear = (g: { r: number; n: number }, x: number, y: number) => {
    // Its ink edge is its own outline, a line's width bigger, lying flat on the body behind it.
    const group = new THREE.Group();
    const edge = new THREE.Mesh(keep(new THREE.ShapeGeometry(gearShape(g.r, g.n, LINE), 12)), flatInk);
    edge.position.z = 0.004;
    const wheel = new THREE.Mesh(keep(new THREE.ExtrudeGeometry(gearShape(g.r, g.n), { depth: GEAR_DEEP, bevelEnabled: false, curveSegments: 12 })), keep(toon(amber)));
    wheel.position.z = 0.008;
    group.add(edge, wheel);
    const pin = new THREE.Mesh(keep(new THREE.CylinderGeometry((g.r * 0.24) / PX, (g.r * 0.24) / PX, 0.03, 28)), keep(new THREE.MeshBasicMaterial({ color: colors.ink })));
    pin.rotation.x = Math.PI / 2;
    pin.position.z = GEAR_DEEP + 0.024;
    group.add(pin);
    group.position.set(x, y, BODY.d / 2);
    machine.add(group);
    return group;
  };
  const centre = BIG.r + SMALL.r;
  // (The flat drawing's places: x from its middle, y up from its base.)
  const big = gear(BIG, (86 - 100) / PX, (154 - 105) / PX);
  const small = gear(SMALL, (86 - 100 + centre * Math.cos(MESH)) / PX, (154 - 105 - centre * Math.sin(MESH)) / PX);

  // A flat shadow on the ground.
  const shade = new THREE.Mesh(keep(new THREE.CircleGeometry(1, 48)), keep(new THREE.MeshBasicMaterial({ color: colors.ink, transparent: true, opacity: 0.1 })));
  shade.rotation.x = -Math.PI / 2;
  shade.scale.set(1.9, 1.15, 1);
  shade.position.set(0.14, 0.002, 0.08);
  scene.add(shade);

  // Seen from the front, a little from the right and above; no perspective, like a drawing.
  const high = 4.1;
  const wide = (high * ENGINE_W) / ENGINE_H;
  const camera = new THREE.OrthographicCamera(-wide / 2, wide / 2, high / 2, -high / 2, 0.1, 50);
  const look = new THREE.Vector3(0.05, 1.12, 0);
  camera.position.copy(look).add(new THREE.Vector3(0.46, 0.4, 1).normalize().multiplyScalar(12));
  camera.lookAt(look);
  camera.updateMatrixWorld();

  const rim = new THREE.Vector3(CHIMNEY.x, top + CHIMNEY.h, 0).project(camera);
  const mouth = { x: ((rim.x + 1) / 2) * ENGINE_W, y: ((1 - rim.y) / 2) * ENGINE_H };

  return {
    mouth,
    draw(angle, press, open) {
      // (y runs up here, so the gears turn the other way round than in the flat drawing.)
      big.rotation.z = -angle;
      small.rotation.z = -meshed(angle);
      machine.scale.set(1 + 0.035 * press, 1 - 0.06 * press, 1 + 0.035 * press);
      hinge.rotation.x = -1.25 * open;
      renderer.render(scene, camera);
    },
    dispose() {
      for (const x of made) x.dispose();
      renderer.dispose();
    },
  };
}
