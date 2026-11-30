/**
 * Models: meshes built from a model recipe (src/model3d/types.ts, design/3d-spec.md).
 *
 * A recipe becomes a template once (geometry per part, joints as a hierarchy of Object3Ds with their
 * mirror copies, the parts that move together merged per material), and every sprite that wears it
 * gets an instance: a clone of the hierarchy sharing the template's geometry and materials, with
 * its own clip player (sine motions on the joints). Props flatten a template to one geometry per
 * material and draw it instanced. A recipe that fails or is empty becomes a friendly tinted capsule
 * with eyes.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Channel, Finish, ModelRecipe, Vec3 } from '../model3d/types';
import { expandModel, parseModel, type SolidMotion, type SolidPart } from '../model3d/parse';
import { tubeSamples } from '../model3d/sketch';

const DEG = Math.PI / 180;
export const ROOT = '';

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

/**
 * The materials of every model of a game: one per finish (matte, shiny, glow), shared by all of them.
 * Colours live in the geometry (vertex colours), so a model draws in one call per moving part.
 */
export class Materials {
  private readonly cache = new Map<Finish, THREE.Material>();
  /** A soft rim light on lit materials (so silhouettes read against the ground). */
  rim = 0.28;

  get(finish: Finish = 'matte'): THREE.Material {
    let m = this.cache.get(finish);
    if (m) return m;
    if (finish === 'shiny') m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: new THREE.Color(0x4a4a4a) });
    else if (finish === 'glow') m = new THREE.MeshBasicMaterial({ vertexColors: true });
    else m = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (this.rim > 0 && finish !== 'glow') addRim(m, this.rim);
    m.name = finish;
    this.cache.set(finish, m);
    return m;
  }

  get size(): number {
    return this.cache.size;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
  }
}

/** A fresnel rim of sky light on lit materials: cheap, no post effects, and it lifts dark sides. */
export function addRim(m: THREE.Material, amount: number): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.rimAmount = { value: amount };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float rimAmount;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 rimN = normalize( normal );
          float rimF = pow( 1.0 - saturate( dot( rimN, normalize( vViewPosition ) ) ), 3.0 );
          outgoingLight += diffuseColor.rgb * rimF * rimAmount * ( 0.6 + 0.4 * saturate( rimN.y + 0.5 ) );
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `rim${amount}`;
}

// ---------------------------------------------------------------------------
// Geometry per part
// ---------------------------------------------------------------------------

/** Colours a part (its colour goes in the geometry, so parts of every colour merge into one mesh). */
export function paint(g: THREE.BufferGeometry, hex: string): void {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(data, 3));
}

/** Every merged geometry has the same attributes (position, normal; a colour once painted) and an index. */
function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g.index ? g : mergeVertices(g);
}

/** A tube through model-space samples (a smooth curve), its radius tapering along it, with round ends. */
function taperedTube(samples: Array<{ p: Vec3; r: number }>, radial = 10): THREE.BufferGeometry | null {
  const points = samples.map((s) => new THREE.Vector3(...s.p));
  if (points.length < 2 || points[0].distanceTo(points[points.length - 1]) < 1e-4) return null;
  const curve: THREE.Curve<THREE.Vector3> = points.length > 2 ? new THREE.CatmullRomCurve3(points) : new THREE.LineCurve3(points[0], points[1]);
  const r0 = Math.max(0.003, samples[0].r);
  const r1 = Math.max(0.003, samples[samples.length - 1].r);
  const steps = Math.min(48, Math.max(8, points.length * 2));
  const frames = curve.computeFrenetFrames(steps, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPointAt(t, p);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).normalize();
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      nor.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const tube = new THREE.BufferGeometry();
  tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tube.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  tube.setIndex(idx);
  // Round ends, like a limb.
  const end = (at: THREE.Vector3, r: number) => tidy(new THREE.SphereGeometry(r, radial, Math.max(4, Math.round(radial * 0.7))).translate(at.x, at.y, at.z));
  return mergeGeometries([tube, end(points[0], r0), end(points[points.length - 1], r1)]);
}

/** How finely curved parts are cut: characters are seen up close, props are many and small. */
export interface Detail {
  around: number;
  rings: number;
}
export const CHARACTER_DETAIL: Detail = { around: 20, rings: 14 };
export const PROP_DETAIL: Detail = { around: 11, rings: 7 };

/**
 * One part's geometry in model space (its rotation and place baked in), or null for a degenerate
 * one. Shapes turn about their centre, a lathe about its base, a tube about its start, a fin about
 * its origin (the three.js XYZ order), as design/3d-spec.md and dev/model-view.ts have it.
 */
export function partGeometry(p: SolidPart, detail: Detail = CHARACTER_DETAIL): THREE.BufferGeometry | null {
  const [w, h, d] = (p.size ?? [0.2, 0.2, 0.2]).map((n) => Math.max(0.005, Math.abs(n)));
  // Small parts (eyes, nostrils) need fewer cuts.
  const small = Math.max(w, h, d) < 0.12 ? 0.6 : 1;
  const around = Math.max(6, Math.round(detail.around * small));
  const rings = Math.max(4, Math.round(detail.rings * small));
  let g: THREE.BufferGeometry;
  switch (p.shape) {
    case 'ball':
      g = new THREE.SphereGeometry(0.5, around, rings).scale(w, h, d);
      break;
    case 'box': {
      const m = Math.min(w, h, d);
      // A box is a box (round=.2 to .5 softens it); a hair of bevel only catches the light on its edges.
      const r = Math.min(m * 0.499, (p.round ?? 0.05) * m);
      g = r > 0.002 ? new RoundedBoxGeometry(w, h, d, detail.rings > 10 ? 3 : 2, r) : new THREE.BoxGeometry(w, h, d);
      break;
    }
    case 'cyl':
      g = new THREE.CylinderGeometry(0.5, 0.5, 1, around).scale(w, h, d);
      break;
    case 'cone':
      g = new THREE.ConeGeometry(0.5, 1, around).scale(w, h, d);
      break;
    case 'cap': {
      // A dome, flat side down, centred in its w×h×d box.
      const dome = new THREE.SphereGeometry(0.5, around, Math.max(4, Math.round(rings * 0.6)), 0, Math.PI * 2, 0, Math.PI / 2).scale(w, 2 * h, d).translate(0, -h / 2, 0);
      const base = new THREE.CircleGeometry(0.5, around).rotateX(Math.PI / 2).scale(w, 1, d).translate(0, -h / 2, 0);
      g = mergeGeometries([tidy(dome), tidy(base)]);
      break;
    }
    case 'lathe': {
      const prof = (p.profile ?? []).map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
      if (prof.length < 2) return null;
      // Closed at both ends, so it is a solid and not a sleeve.
      if (prof[0].x > 0.001) prof.unshift(new THREE.Vector2(0, prof[0].y));
      if (prof[prof.length - 1].x > 0.001) prof.push(new THREE.Vector2(0, prof[prof.length - 1].y));
      g = new THREE.LatheGeometry(prof, around);
      break;
    }
    case 'tube': {
      // Already in model space (its start, steps and rotation applied), as the sketch draws it.
      const tube = taperedTube(tubeSamples(p), Math.max(6, Math.round(around * 0.6)));
      return tube ? tidy(tube) : null;
    }
    case 'fin': {
      const outline = p.outline ?? [];
      if (outline.length < 3) return null;
      const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(u, v)));
      const thick = Math.max(0.004, p.thick ?? 0.05);
      g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.25, bevelSize: Math.min(0.02, thick * 0.3), bevelSegments: 2, curveSegments: 4 });
      g.translate(0, 0, -thick / 2);
      break;
    }
    default:
      return null;
  }
  if (p.rot && p.rot.some(Boolean)) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.rot[0] * DEG, p.rot[1] * DEG, p.rot[2] * DEG, 'XYZ')));
  g.translate(p.at[0], p.at[1], p.at[2]);
  return tidy(g);
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

interface JointInfo {
  name: string;
  at: THREE.Vector3;
  parent: string;
}

/** How fast each clip beats (Hz), as dev/model-view.ts has it; a motion's `x` factor multiplies it. */
export const CLIP_BEATS: Record<string, number> = { idle: 0.7, walk: 2, run: 3, jump: 1.2, attack: 1.6, hurt: 2.5, flap: 3 };
/** Clips that play once (one beat) and then go back to what the sprite was doing. */
export const ONE_SHOT = new Set(['attack', 'hurt', 'jump']);

/** A clip with its mirrors resolved (expandModel): every motion moves one joint. */
export interface Clip {
  name: string;
  motions: SolidMotion[];
}

/** A model built once, worn by any number of sprites (and props). */
export class ModelTemplate {
  /** Model space (feet at y = 0, facing +z, about 1 tall): joints, and meshes merged per material. */
  readonly root = new THREE.Group();
  readonly bbox = new THREE.Box3();
  readonly clips = new Map<string, Clip>();
  /** Its colours, "#rrggbb", most used first. */
  readonly palette: string[];
  readonly joints: JointInfo[] = [];
  /** True when the recipe failed or had nothing to build (the template is the stand-in capsule). */
  readonly fallback: boolean;
  /** Meshes (one draw call each) a sprite wearing it draws. */
  readonly drawCalls: number;
  private flatCache: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> | null = null;
  private readonly owned: THREE.BufferGeometry[] = [];

  constructor(
    recipe: ModelRecipe | null,
    private readonly materials: Materials,
    tintName = 'model',
    private readonly detail: Detail = CHARACTER_DETAIL,
  ) {
    let built = false;
    try {
      built = Boolean(recipe && recipe.parts.length && this.build(recipe));
    } catch {
      built = false;
    }
    this.fallback = !built;
    const r = built ? recipe! : standIn(tintName);
    if (!built) {
      this.root.clear();
      this.joints.length = 0;
      this.bbox.makeEmpty();
      this.build(r);
    }
    for (const c of expandModel(r).clips) if (!this.clips.has(c.name)) this.clips.set(c.name, c);
    this.palette = paletteOf(r);
    this.drawCalls = countMeshes(this.root);
  }

  /** Builds from the recipe with its mirrors resolved (src/model3d/parse.ts's expandModel), as the sketch and the probe read it. */
  private build(recipe: ModelRecipe): boolean {
    const solid = expandModel(recipe);
    const colors = new Map(recipe.colors.map((c) => [c.id, c]));
    const firstColor = recipe.colors[0] ?? { id: 'a', hex: '#b8b4c8', finish: 'matte' as Finish };
    const joints = new Map<string, JointInfo>([[ROOT, { name: ROOT, at: new THREE.Vector3(), parent: ROOT }]]);
    // Parents first; a parent that is missing (or makes a loop) is the root.
    const declared = new Map<string, (typeof solid.joints)[number]>();
    for (const j of solid.joints) if (j.name && !declared.has(j.name) && j.name !== ROOT) declared.set(j.name, j);
    const parentOf = (name: string): string => {
      const p = declared.get(name)?.parent;
      if (!p || !declared.has(p) || p === name) return ROOT;
      for (let q: string | undefined = p, n = 0; q && n <= declared.size; q = declared.get(q)?.parent, n++) if (q === name) return ROOT;
      return p;
    };
    const addJoint = (name: string): void => {
      if (joints.has(name)) return;
      const parent = parentOf(name);
      if (parent !== ROOT) addJoint(parent);
      joints.set(name, { name, at: new THREE.Vector3(...declared.get(name)!.at), parent });
    };
    for (const name of declared.keys()) addJoint(name);
    // Geometry per (joint, material), in model space for now.
    const groups = new Map<string, { joint: string; material: THREE.Material; geoms: THREE.BufferGeometry[] }>();
    const add = (joint: string, material: THREE.Material, g: THREE.BufferGeometry) => {
      const key = `${joint}|${material.name}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { joint, material, geoms: [] }));
      group.geoms.push(g);
      g.computeBoundingBox();
      this.bbox.union(g.boundingBox!);
    };
    let any = false;
    for (const p of solid.parts) {
      let g: THREE.BufferGeometry | null = null;
      try {
        g = partGeometry(p, this.detail);
      } catch {
        g = null;
      }
      if (!g || !g.attributes.position?.count) continue;
      any = true;
      const c = colors.get(p.color) ?? firstColor;
      const material = this.materials.get(c.finish);
      paint(g, c.hex);
      add(p.joint && joints.has(p.joint) ? p.joint : ROOT, material, g);
    }
    if (!any) return false;

    // The joints as a hierarchy (each placed relative to its parent), with their meshes.
    const objects = new Map<string, THREE.Object3D>([[ROOT, this.root]]);
    for (const j of joints.values()) {
      if (j.name === ROOT) continue;
      const o = new THREE.Object3D();
      o.name = j.name;
      const parent = joints.get(j.parent)!;
      o.position.copy(j.at).sub(parent.at);
      objects.get(j.parent)!.add(o);
      objects.set(j.name, o);
      this.joints.push(j);
    }
    for (const group of groups.values()) {
      const pivot = joints.get(group.joint)!.at;
      const merged = group.geoms.length === 1 ? group.geoms[0] : mergeGeometries(group.geoms);
      merged.translate(-pivot.x, -pivot.y, -pivot.z);
      merged.computeBoundingSphere();
      this.owned.push(merged);
      const mesh = new THREE.Mesh(merged, group.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      objects.get(group.joint)!.add(mesh);
    }
    if (this.bbox.isEmpty()) this.bbox.set(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 1, 0.3));
    return true;
  }

  /** Model-space height of what it draws. */
  get height(): number {
    return Math.max(0.01, this.bbox.max.y - this.bbox.min.y);
  }

  instantiate(): ModelInstance {
    return new ModelInstance(this);
  }

  /** The whole model as one geometry per material, at rest, in model space (for instanced props). */
  flat(): Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> {
    if (this.flatCache) return this.flatCache;
    this.root.updateMatrixWorld(true);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const list = byMaterial.get(mesh.material as THREE.Material) ?? [];
      list.push(g);
      byMaterial.set(mesh.material as THREE.Material, list);
    });
    this.flatCache = [...byMaterial].map(([material, geoms]) => {
      const geometry = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms);
      geometry.computeBoundingSphere();
      this.owned.push(geometry);
      return { geometry, material };
    });
    return this.flatCache;
  }

  dispose(): void {
    for (const g of this.owned) g.dispose();
    this.owned.length = 0;
  }
}

function countMeshes(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) n++;
  });
  return n;
}

/** Colours by how much of the model they cover (roughly: the volume of the parts' boxes). */
function paletteOf(r: ModelRecipe): string[] {
  const weight = new Map<string, number>();
  const colorHex = new Map(r.colors.map((c) => [c.id, c.hex]));
  for (const p of r.parts) {
    const hex = colorHex.get(p.color) ?? r.colors[0]?.hex;
    if (!hex) continue;
    let v = 0.001;
    if (p.size) v = p.size[0] * p.size[1] * p.size[2];
    else if (p.profile) v = Math.max(...p.profile.map(([x]) => x)) ** 2 * 3 * Math.abs(p.profile[p.profile.length - 1][1] - p.profile[0][1]);
    else if (p.path) v = ((p.radius?.[0] ?? 0.05) + (p.radius?.[1] ?? 0.05)) ** 2 * p.path.reduce((s, [x, y, z]) => s + Math.hypot(x, y, z), 0);
    else if (p.outline) v = (p.thick ?? 0.04) * 0.05;
    weight.set(hex, (weight.get(hex) ?? 0) + Math.max(0.0001, v) * (p.mirror ? 2 : 1));
  }
  const out = [...weight].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
  return out.length ? out : r.colors.map((c) => c.hex);
}

// ---------------------------------------------------------------------------
// Instances and clips
// ---------------------------------------------------------------------------

interface ClipState {
  clip: Clip;
  weight: number;
  phase: number;
}

/** One sprite's copy of a model: its own joints (sharing geometry and materials) and clip player. */
export class ModelInstance {
  readonly object: THREE.Object3D;
  readonly joints = new Map<string, THREE.Object3D>();
  readonly meshes: THREE.Mesh[] = [];
  private readonly rest = new Map<THREE.Object3D, THREE.Vector3>();
  private states: ClipState[] = [];
  /** The clip it is moving toward. */
  current: string | null = null;
  /** Beat multiplier (walking faster swings the legs faster). */
  tempo = 1;

  constructor(readonly template: ModelTemplate) {
    this.object = template.root.clone(true);
    this.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.meshes.push(o as THREE.Mesh);
      else if (o.name && o !== this.object) {
        this.joints.set(o.name, o);
        this.rest.set(o, o.position.clone());
      }
    });
    this.rest.set(this.object, this.object.position.clone());
  }

  has(clip: string): boolean {
    return this.template.clips.has(clip);
  }

  /** Blends to a clip (null: back to rest). Unknown clips are ignored (false). */
  play(name: string | null): boolean {
    if (name !== null && !this.template.clips.has(name)) return false;
    if (name === this.current) return true;
    this.current = name;
    if (name && !this.states.some((s) => s.clip.name === name)) this.states.push({ clip: this.template.clips.get(name)!, weight: 0, phase: 0 });
    return true;
  }

  /** Advances the clips and poses the joints. */
  update(dt: number): void {
    const blend = Math.min(1, dt / 0.18);
    for (const s of this.states) {
      const target = s.clip.name === this.current ? 1 : 0;
      s.weight += (target - s.weight) * blend;
      if (target === 1 && s.weight > 0.995) s.weight = 1;
      s.phase += dt * (CLIP_BEATS[s.clip.name] ?? 1.5) * (s.clip.name === 'walk' || s.clip.name === 'run' ? this.tempo : 1);
    }
    this.states = this.states.filter((s) => s.weight > 0.002 || s.clip.name === this.current);
    for (const [o, at] of this.rest) {
      o.position.copy(at);
      o.rotation.set(0, 0, 0);
      o.scale.set(1, 1, 1);
    }
    for (const s of this.states) {
      for (const m of s.clip.motions) {
        const value = m.amp * Math.sin(s.phase * Math.PI * 2 * (m.freq || 1)) * s.weight;
        const joint = this.joints.get(m.joint);
        if (joint) apply(joint, m.channel, value);
      }
    }
  }
}

function apply(o: THREE.Object3D, channel: Channel, value: number): void {
  switch (channel) {
    case 'rx':
      o.rotation.x += value * DEG;
      break;
    case 'ry':
      o.rotation.y += value * DEG;
      break;
    case 'rz':
      o.rotation.z += value * DEG;
      break;
    case 'x':
      o.position.x += value;
      break;
    case 'y':
      o.position.y += value;
      break;
    case 'z':
      o.position.z += value;
      break;
    case 's':
      o.scale.multiplyScalar(Math.max(0.05, 1 + value));
      break;
  }
}

// ---------------------------------------------------------------------------
// The stand-in, and the library of templates
// ---------------------------------------------------------------------------

const TINTS = ['#f4a259', '#69b578', '#f25c54', '#7d70ba', '#4ea8de', '#f7c548', '#e56b6f', '#43aa8b'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A friendly tinted capsule (a turned pill) with eyes and little feet: what a model that failed (or is empty) looks like. */
export function standIn(name: string): ModelRecipe {
  const tint = TINTS[hash(name) % TINTS.length];
  const c = new THREE.Color(tint);
  const belly = `#${c.clone().lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}`;
  const feet = `#${c.clone().multiplyScalar(0.72).getHexString()}`;
  return {
    colors: [
      { id: 'body', hex: tint, finish: 'matte' },
      { id: 'belly', hex: belly, finish: 'matte' },
      { id: 'eye', hex: '#ffffff', finish: 'shiny' },
      { id: 'pupil', hex: '#2b2d42', finish: 'shiny' },
      { id: 'feet', hex: feet, finish: 'matte' },
      { id: 'cheek', hex: '#ff8fa3', finish: 'matte' },
    ],
    joints: [
      { name: 'body', at: [0, 0.08, 0], mirror: false },
      { name: 'foot', at: [0.15, 0.1, 0], mirror: true },
    ],
    parts: [
      { name: 'body', shape: 'lathe', at: [0, 0.08, 0], profile: [[0, 0], [0.2, 0.02], [0.29, 0.1], [0.32, 0.28], [0.31, 0.52], [0.26, 0.7], [0.15, 0.8], [0, 0.83]], color: 'body', joint: 'body', mirror: false },
      { name: 'belly', shape: 'ball', at: [0, 0.4, 0.2], size: [0.4, 0.44, 0.22], color: 'belly', joint: 'body', mirror: false },
      { name: 'eye', shape: 'ball', at: [0.12, 0.64, 0.26], size: [0.15, 0.18, 0.1], color: 'eye', joint: 'body', mirror: true },
      { name: 'pupil', shape: 'ball', at: [0.12, 0.63, 0.3], size: [0.075, 0.095, 0.04], color: 'pupil', joint: 'body', mirror: true },
      { name: 'cheek', shape: 'ball', at: [0.2, 0.52, 0.22], size: [0.09, 0.05, 0.04], color: 'cheek', joint: 'body', mirror: true },
      { name: 'foot', shape: 'ball', at: [0.15, 0.06, 0.05], size: [0.2, 0.12, 0.28], color: 'feet', joint: 'foot', mirror: true },
    ],
    clips: [
      { name: 'idle', motions: [{ joint: 'body', channel: 's', amp: 0.025, alt: false, freq: 1 }] },
      {
        name: 'walk',
        motions: [
          { joint: 'foot', channel: 'rx', amp: 35, alt: true, freq: 1 },
          { joint: 'body', channel: 'rz', amp: 6, alt: false, freq: 1 },
          { joint: 'body', channel: 'y', amp: 0.03, alt: false, freq: 2 },
        ],
      },
    ],
  };
}

/** Reads a recipe (null when it can't be read at all). */
export function readRecipe(text: string | null | undefined): ModelRecipe | null {
  if (!text || !text.trim()) return null;
  try {
    return parseModel(text);
  } catch {
    return null;
  }
}

/** Every template of one game, by recipe text, so copies and props share their geometry. */
export class ModelLibrary {
  readonly materials = new Materials();
  private readonly templates = new Map<string, ModelTemplate>();

  get(text: string | null | undefined, name: string, kind: 'character' | 'prop' = 'character'): ModelTemplate {
    const key = `${kind}\n${name}\n${text ?? ''}`;
    let t = this.templates.get(key);
    if (!t) {
      t = new ModelTemplate(readRecipe(text), this.materials, name, kind === 'prop' ? PROP_DETAIL : CHARACTER_DETAIL);
      this.templates.set(key, t);
    }
    return t;
  }

  dispose(): void {
    for (const t of this.templates.values()) t.dispose();
    this.templates.clear();
    this.materials.dispose();
  }
}
