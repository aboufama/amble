/**
 * A plain Three.js build of a model recipe, for checking recipes by eye (dev/model-test.html and
 * bench/probe-model.mjs). This is not the game engine (src/engine3d is); it follows the same
 * contract (design/3d-spec.md), as read by src/model3d/parse.ts's expandModel.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { expandModel, parseModel, sketchSvg, tubeSamples, type SolidPart } from '../src/model3d';
import type { ModelRecipe, Vec3 } from '../src/model3d/types';

/** How fast each clip beats (Hz): its motions are sines at this beat times their `x` factor. */
export const BEATS: Record<string, number> = { idle: 0.7, walk: 2, run: 3, jump: 1.2, attack: 1.6, hurt: 2.5, flap: 3 };

function material(hex: string, finish: string): THREE.Material {
  const color = new THREE.Color(hex);
  if (finish === 'glow') return new THREE.MeshBasicMaterial({ color });
  if (finish === 'shiny') return new THREE.MeshPhongMaterial({ color, shininess: 90, specular: 0x555555, side: THREE.DoubleSide });
  return new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
}

function geometries(part: SolidPart): Array<{ geo: THREE.BufferGeometry; absolute?: boolean }> {
  const [w, h, d] = part.size ?? [0.1, 0.1, 0.1];
  switch (part.shape) {
    case 'ball':
      return [{ geo: new THREE.SphereGeometry(0.5, 28, 18).scale(w, h, d) }];
    case 'box': {
      const r = (part.round ?? 0) * Math.min(w, h, d);
      return [{ geo: r > 0 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d) }];
    }
    case 'cyl':
      return [{ geo: new THREE.CylinderGeometry(0.5, 0.5, 1, 28).scale(w, h, d) }];
    case 'cone':
      return [{ geo: new THREE.ConeGeometry(0.5, 1, 28).scale(w, h, d) }];
    case 'cap': {
      const dome = new THREE.SphereGeometry(0.5, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(w, 2 * h, d).translate(0, -h / 2, 0);
      const base = new THREE.CircleGeometry(0.5, 28).rotateX(Math.PI / 2).scale(w, 1, d).translate(0, -h / 2, 0);
      return [{ geo: dome }, { geo: base }];
    }
    case 'lathe': {
      const prof = (part.profile ?? []).map(([r, y]) => new THREE.Vector2(r, y));
      if (prof[0].x > 0) prof.unshift(new THREE.Vector2(0, prof[0].y));
      if (prof[prof.length - 1].x > 0) prof.push(new THREE.Vector2(0, prof[prof.length - 1].y));
      return [{ geo: new THREE.LatheGeometry(prof, 28) }];
    }
    case 'tube': {
      const samples = tubeSamples({ ...part, at: [0, 0, 0] as Vec3 });
      const curve = new THREE.CatmullRomCurve3(samples.map((s) => new THREE.Vector3(...s.p)));
      const segs = Math.max(8, samples.length * 2);
      const geo = new THREE.TubeGeometry(curve, segs, 1, 12, false);
      const pos = geo.attributes.position;
      const radius = (u: number) => {
        const [a, b] = part.radius ?? [0.05, 0.05];
        return a + (b - a) * u;
      };
      for (let i = 0; i <= segs; i++) {
        const c = curve.getPointAt(i / segs);
        for (let j = 0; j <= 12; j++) {
          const k = i * 13 + j;
          const v = new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)).sub(c).multiplyScalar(radius(i / segs)).add(c);
          pos.setXYZ(k, v.x, v.y, v.z);
        }
      }
      geo.computeVertexNormals();
      const ends = [samples[0], samples[samples.length - 1]].map((s) => new THREE.SphereGeometry(s.r, 14, 10).translate(...s.p));
      return [{ geo, absolute: true }, ...ends.map((geo) => ({ geo, absolute: true }))];
    }
    case 'fin': {
      const shape = new THREE.Shape((part.outline ?? []).map(([u, v]) => new THREE.Vector2(u, v)));
      const t = part.thick ?? 0.05;
      const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelThickness: t * 0.25, bevelSize: Math.min(0.02, t * 0.3), bevelSegments: 2 });
      return [{ geo: geo.translate(0, 0, -t / 2) }];
    }
  }
}

export interface BuiltModel {
  root: THREE.Group;
  /** Poses the model `t` seconds into `clip` (the rest pose for none). */
  pose(clip: string | null, t: number): void;
  /** Its bounding box at rest. */
  box: THREE.Box3;
}

export function buildModel(recipe: ModelRecipe): BuiltModel {
  const solid = expandModel(recipe);
  const root = new THREE.Group();
  const mats = new Map(recipe.colors.map((c) => [c.id, material(c.hex, c.finish)]));
  const nodes = new Map<string, { obj: THREE.Group; rest: THREE.Vector3; at: Vec3 }>();
  const atOf = new Map(solid.joints.map((j) => [j.name, j.at]));
  const pending = [...solid.joints];
  // Parents first (a parent the parser kept always exists, and chains don't loop).
  while (pending.length) {
    const i = pending.findIndex((j) => !j.parent || nodes.has(j.parent));
    const j = pending.splice(i < 0 ? 0 : i, 1)[0];
    const parentAt = (j.parent && atOf.get(j.parent)) || ([0, 0, 0] as Vec3);
    const obj = new THREE.Group();
    obj.name = j.name;
    const rest = new THREE.Vector3(j.at[0] - parentAt[0], j.at[1] - parentAt[1], j.at[2] - parentAt[2]);
    obj.position.copy(rest);
    (j.parent && nodes.get(j.parent)?.obj ? nodes.get(j.parent)!.obj : root).add(obj);
    nodes.set(j.name, { obj, rest, at: j.at });
  }
  for (const part of solid.parts) {
    const node = part.joint ? nodes.get(part.joint) : undefined;
    const jointAt = node?.at ?? ([0, 0, 0] as Vec3);
    const holder = new THREE.Group();
    const mat = mats.get(part.color) ?? material('#b8b4c8', 'matte');
    for (const { geo, absolute } of geometries(part)) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (absolute) {
        mesh.position.set(part.at[0] - jointAt[0], part.at[1] - jointAt[1], part.at[2] - jointAt[2]);
        (node?.obj ?? root).add(mesh);
      } else holder.add(mesh);
    }
    if (holder.children.length) {
      holder.position.set(part.at[0] - jointAt[0], part.at[1] - jointAt[1], part.at[2] - jointAt[2]);
      if (part.rot) holder.rotation.set(...(part.rot.map((a) => (a * Math.PI) / 180) as Vec3), 'XYZ');
      (node?.obj ?? root).add(holder);
    }
  }
  const box = new THREE.Box3().setFromObject(root);
  return {
    root,
    box,
    pose(clip, t) {
      for (const n of nodes.values()) {
        n.obj.position.copy(n.rest);
        n.obj.rotation.set(0, 0, 0);
        n.obj.scale.set(1, 1, 1);
      }
      const c = clip ? solid.clips.find((x) => x.name === clip) : undefined;
      if (!c) return;
      const beat = BEATS[c.name] ?? 1;
      for (const m of c.motions) {
        const n = nodes.get(m.joint);
        if (!n) continue;
        const v = m.amp * Math.sin(2 * Math.PI * beat * m.freq * t);
        if (m.channel === 's') n.obj.scale.setScalar(1 + v);
        else if (m.channel[0] === 'r') n.obj.rotation[m.channel[1] as 'x' | 'y' | 'z'] += (v * Math.PI) / 180;
        else n.obj.position[m.channel as 'x' | 'y' | 'z'] += v;
      }
    },
  };
}

/** A small studio to photograph models in: one renderer, a ground, soft light. */
export function studio(size = 320) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe9f3');
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f99, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0015;
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#c9d8b6' }));
  ground.receiveShadow = true;
  scene.add(ground);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
  let current: BuiltModel | null = null;
  return {
    renderer,
    canvas: renderer.domElement,
    show(recipe: ModelRecipe) {
      if (current) scene.remove(current.root);
      current = buildModel(recipe);
      scene.add(current.root);
      return current;
    },
    /** Renders the model from `yaw`/`pitch` degrees (0 = from the front), `t` seconds into `clip`. */
    shot(yaw: number, pitch: number, clip: string | null = null, t = 0): string {
      if (!current) return '';
      current.pose(clip, t);
      const b = current.box;
      const centre = b.getCenter(new THREE.Vector3());
      const span = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z, 0.3);
      const dist = (span * 0.8) / Math.tan((28 * Math.PI) / 360);
      const [y, p] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
      camera.position.set(centre.x + dist * Math.sin(y) * Math.cos(p), centre.y + dist * Math.sin(p), centre.z + dist * Math.cos(y) * Math.cos(p));
      camera.lookAt(centre);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    },
  };
}

/** Everything a page needs to look at a recipe text: its parse, its 3D shots and its sketch. */
export function look(text: string, size = 320) {
  const recipe = parseModel(text);
  const s = studio(size);
  s.show(recipe);
  const walkPeak = 1 / (4 * BEATS.walk);
  return {
    recipe,
    front: s.shot(30, 18),
    side: s.shot(90, 8, 'walk', walkPeak),
    back: s.shot(200, 22),
    sketch: sketchSvg(recipe, { width: size, height: size }),
  };
}

(globalThis as unknown as { amble3d: unknown }).amble3d = { look, studio, buildModel, parseModel, sketchSvg, BEATS };
