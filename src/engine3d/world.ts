/**
 * The 3D world around the game: a sky dome (a gradient with a soft sun glow, stars at night), a
 * hemisphere light and a sun with one shadow map that follows the player, fog matched to the
 * horizon, and a softly tinted ground with gentle hills out on the horizon (play happens on the flat
 * middle). Plus the scenery: props (instanced) and solid level geometry (boxes, ramps, walls).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ModelLibrary, ModelTemplate } from './models';
import { addRim } from './models';
import type { Collider, Physics } from './physics';

const DEG = Math.PI / 180;

export interface Preset {
  skyTop: string;
  /** The horizon: the fog has this colour too, so the ground melts into the sky. */
  skyBottom: string;
  ground: string;
  /** Colour for boxes, ramps and walls given none. */
  level: string;
  sun: string;
  sunIntensity: number;
  /** Where the sun is: degrees around (0 = behind the camera's default side, +z) and up. */
  sunAround: number;
  sunUp: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogNear: number;
  fogFar: number;
  stars?: boolean;
  /** How tall the hills on the horizon are (meters). */
  hills: number;
}

export const PRESETS: Record<string, Preset> = {
  'sunny day': { skyTop: '#4f9be8', skyBottom: '#d7ecfb', ground: '#91c46f', level: '#e9d3a6', sun: '#fff3dc', sunIntensity: 2.6, sunAround: 35, sunUp: 52, hemiSky: '#d6ebff', hemiGround: '#6f8f52', hemiIntensity: 1.35, fogNear: 40, fogFar: 150, hills: 9 },
  sunset: { skyTop: '#41509a', skyBottom: '#ffbe8f', ground: '#86b36a', level: '#e8c3a0', sun: '#ffb47a', sunIntensity: 2.4, sunAround: -60, sunUp: 18, hemiSky: '#ffd2b4', hemiGround: '#5a5a6e', hemiIntensity: 1.25, fogNear: 35, fogFar: 140, hills: 8 },
  night: { skyTop: '#0a0f2e', skyBottom: '#2c3b6e', ground: '#3f6457', level: '#c4bcae', sun: '#b4c3ff', sunIntensity: 1.5, sunAround: 40, sunUp: 48, hemiSky: '#6b7fc8', hemiGround: '#243044', hemiIntensity: 1.35, fogNear: 30, fogFar: 120, stars: true, hills: 8 },
  underwater: { skyTop: '#0b4c7c', skyBottom: '#2a9db3', ground: '#d8c995', level: '#e8a87c', sun: '#c8fbff', sunIntensity: 1.8, sunAround: 20, sunUp: 70, hemiSky: '#7fdbe8', hemiGround: '#1e4d63', hemiIntensity: 1.4, fogNear: 10, fogFar: 60, hills: 6 },
  space: { skyTop: '#04030d', skyBottom: '#231a4d', ground: '#8e86a6', level: '#b7a6d9', sun: '#ffffff', sunIntensity: 2.8, sunAround: 60, sunUp: 35, hemiSky: '#6b5fd0', hemiGround: '#1d1b2b', hemiIntensity: 0.8, fogNear: 45, fogFar: 170, stars: true, hills: 12 },
  snow: { skyTop: '#8fbde6', skyBottom: '#eef5fb', ground: '#f3f6fa', level: '#a8c8e8', sun: '#fff6ea', sunIntensity: 2.0, sunAround: 30, sunUp: 40, hemiSky: '#e0ecff', hemiGround: '#9fb3c8', hemiIntensity: 1.5, fogNear: 30, fogFar: 120, hills: 10 },
  desert: { skyTop: '#4e9fe0', skyBottom: '#f7dfb6', ground: '#e8c58b', level: '#cf8f5a', sun: '#fff1d6', sunIntensity: 2.9, sunAround: 45, sunUp: 58, hemiSky: '#ffe9c7', hemiGround: '#a4804e', hemiIntensity: 1.3, fogNear: 45, fogFar: 170, hills: 11 },
  candy: { skyTop: '#ff9fd6', skyBottom: '#ffe6f3', ground: '#aeeccd', level: '#ffd36e', sun: '#fff8f0', sunIntensity: 2.3, sunAround: 30, sunUp: 50, hemiSky: '#ffd9ee', hemiGround: '#b79ae0', hemiIntensity: 1.5, fogNear: 35, fogFar: 140, hills: 9 },
  jungle: { skyTop: '#5fb38c', skyBottom: '#d6efc4', ground: '#5e8f47', level: '#b08d62', sun: '#fff1bd', sunIntensity: 2.0, sunAround: 25, sunUp: 60, hemiSky: '#cdf2bf', hemiGround: '#2f4f22', hemiIntensity: 1.35, fogNear: 22, fogFar: 95, hills: 12 },
  cave: { skyTop: '#16111c', skyBottom: '#3d3140', ground: '#7a6862', level: '#a08c80', sun: '#ffd4a0', sunIntensity: 1.9, sunAround: -30, sunUp: 55, hemiSky: '#8e7ea4', hemiGround: '#2e2424', hemiIntensity: 1.3, fogNear: 12, fogFar: 55, hills: 14 },
};

const PRESET_ALIASES: Record<string, string> = {
  day: 'sunny day', sunny: 'sunny day', default: 'sunny day', meadow: 'sunny day', grass: 'sunny day',
  dusk: 'sunset', evening: 'sunset', dawn: 'sunset', moon: 'night', dark: 'night', sea: 'underwater', ocean: 'underwater',
  water: 'underwater', stars: 'space', winter: 'snow', ice: 'snow', sand: 'desert', beach: 'desert', sweets: 'candy',
  forest: 'jungle', woods: 'jungle', dungeon: 'cave', underground: 'cave',
};

export function presetNamed(name: string): Preset | null {
  const key = String(name ?? '').trim().toLowerCase();
  return PRESETS[key] ?? PRESETS[PRESET_ALIASES[key] ?? ''] ?? PRESETS[Object.keys(PRESETS).find((k) => key.includes(k)) ?? ''] ?? null;
}

/** Smooth value noise, 0..1 (the same hills every time for one seed). */
export function valueNoise(x: number, y: number, seed: number): number {
  const hash = (i: number, j: number) => {
    let h = (i * 374761393 + j * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash(fx, fy) + (hash(fx + 1, fy) - hash(fx, fy)) * sx;
  const b = hash(fx, fy + 1) + (hash(fx + 1, fy + 1) - hash(fx, fy + 1)) * sx;
  return a + (b - a) * sy;
}

/** The ground's height: flat within `flat` meters of the middle, rising into hills toward the horizon. */
export function hillHeight(x: number, z: number, hills: number, flat = 32, seed = 7): number {
  if (hills <= 0) return 0;
  const r = Math.hypot(x, z);
  if (r <= flat) return 0;
  const t = Math.min(1, (r - flat) / 45);
  const ramp = t * t * (3 - 2 * t);
  const n = valueNoise(x / 26, z / 26, seed) * 0.65 + valueNoise(x / 9, z / 9, seed + 1) * 0.35;
  return ramp * hills * (0.35 + n);
}

/** A seeded random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A soft tileable grain (0.88..1.06 grey), so the ground isn't flat paint up close. */
function grainTexture(): THREE.DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  const period = (x: number, y: number, cells: number, seed: number) => {
    // Value noise that wraps around every `cells` cells.
    const hash = (i: number, j: number) => {
      i = ((i % cells) + cells) % cells;
      j = ((j % cells) + cells) % cells;
      let h = (i * 374761393 + j * 668265263 + seed * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const tx = x - fx;
    const ty = y - fy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = hash(fx, fy) + (hash(fx + 1, fy) - hash(fx, fy)) * sx;
    const b = hash(fx, fy + 1) + (hash(fx + 1, fy + 1) - hash(fx, fy + 1)) * sx;
    return a + (b - a) * sy;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = period((x / n) * 6, (y / n) * 6, 6, 11) * 0.55 + period((x / n) * 16, (y / n) * 16, 16, 12) * 0.3 + period((x / n) * 40, (y / n) * 40, 40, 13) * 0.15;
      const g = Math.round(255 * (0.86 + v * 0.2));
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.min(255, g);
      data[i + 3] = 255;
    }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_Position = p.xyww;
}`;

const SKY_FRAGMENT = `
uniform vec3 top;
uniform vec3 bottom;
uniform vec3 sunColor;
uniform vec3 sunDir;
uniform float stars;
varying vec3 vDir;
float hash( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }
void main() {
  vec3 d = normalize( vDir );
  float h = max( d.y, 0.0 );
  vec3 col = mix( bottom, top, pow( h, 0.55 ) );
  float s = max( dot( d, normalize( sunDir ) ), 0.0 );
  col += sunColor * ( pow( s, 24.0 ) * 0.35 + pow( s, 4.0 ) * 0.08 ) * ( 1.0 - stars * 0.6 );
  if ( stars > 0.0 && h > 0.04 ) {
    vec3 cell = floor( d * 180.0 );
    float r = hash( cell );
    col += vec3( step( 0.9965, r ) * smoothstep( 0.04, 0.3, h ) * ( 0.5 + 0.5 * hash( cell + 3.0 ) ) );
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface PropBatch {
  template: ModelTemplate;
  /** Meters tall at size 100. */
  height: number;
  meshes: THREE.InstancedMesh[];
  count: number;
  capacity: number;
}

export interface PlaceOptions {
  y?: number;
  /** Percent of the prop's own size (default 100). */
  size?: number;
  heading?: number;
  /** Things bump into it (a tree trunk, a house): a box around its middle. Default false. */
  solid?: boolean;
}

export interface ScatterOptions {
  /** How far out from the middle (meters, default 26), or a rectangle { x, z, w, d }. */
  area?: number | { x?: number; z?: number; w?: number; d?: number; radius?: number };
  /** Keep clear: a radius around the middle, points { x, z, r }, sprites or their names. */
  avoid?: number | Array<{ x: number; z: number; r?: number } | string | { x: number; z: number }>;
  /** Percent of the prop's size (default 100), varied a little per copy. */
  size?: number;
  solid?: boolean;
}

/** Something World needs from the game: props by name, sprites to keep clear of, randomness. */
export interface WorldHost {
  prop(name: string): { template: ModelTemplate; height: number } | null;
  /** Where the sprites are (to keep scattered things off them). */
  spots(names?: string[]): Array<{ x: number; z: number; r: number }>;
  seed: number;
  warn(message: string): void;
}

export class World {
  readonly scene: THREE.Scene;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly skyMesh: THREE.Mesh;
  readonly groundMesh: THREE.Mesh;
  /** The preset in use. */
  current: Preset = PRESETS['sunny day'];
  private readonly skyUniforms: Record<string, THREE.IUniform>;
  private readonly batches = new Map<string, PropBatch>();
  private readonly levelMaterials = new Map<string, THREE.Material>();
  private readonly level = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly random: () => number;
  /** Shadow map size, meters across (the sun's shadow camera). */
  readonly shadowSpan = 26;

  constructor(
    scene: THREE.Scene,
    private readonly physics: Physics,
    private readonly host: WorldHost,
    private readonly library: ModelLibrary,
  ) {
    this.scene = scene;
    this.random = rng(host.seed ^ 0x9e3779b9);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const cam = this.sun.shadow.camera;
    cam.left = -this.shadowSpan / 2;
    cam.right = this.shadowSpan / 2;
    cam.top = this.shadowSpan / 2;
    cam.bottom = -this.shadowSpan / 2;
    cam.near = 1;
    cam.far = 120;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.sun.shadow.intensity = 0.72;
    scene.add(this.sun, this.sun.target);

    this.skyUniforms = {
      top: { value: new THREE.Color() },
      bottom: { value: new THREE.Color() },
      sunColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      stars: { value: 0 },
    };
    const skyGeo = new THREE.SphereGeometry(500, 32, 16);
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false });
    this.owned.push(skyGeo, skyMat);
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.renderOrder = -1;
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);
    scene.fog = new THREE.Fog(0xffffff, 40, 150);

    this.groundMesh = this.makeGround();
    scene.add(this.groundMesh);
    scene.add(this.level);
    this.preset('sunny day');
  }

  // ---------------------------------------------------------------------------
  // Looks
  // ---------------------------------------------------------------------------

  /** Sets the sky, sun, fog, ground and horizon at once: "sunny day", "sunset", "night", "underwater", "space", "snow", "desert", "candy", "jungle", "cave". */
  preset(name: string): void {
    const p = presetNamed(name);
    if (!p) {
      this.host.warn(`world.preset("${name}"): there is no preset with that name. Presets: ${Object.keys(PRESETS).join(', ')}`);
      return;
    }
    const hillsChanged = p.hills !== this.current.hills;
    this.current = p;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.sun.color.set(p.sun);
    this.sun.intensity = p.sunIntensity;
    this.skyUniforms.stars.value = p.stars ? 1 : 0;
    this.skyUniforms.sunColor.value.set(p.sun);
    this.skyUniforms.sunDir.value.copy(this.sunDirection());
    this.physics.groundAt = (x, z) => hillHeight(x, z, this.current.hills);
    if (hillsChanged) this.shapeGround();
    this.setSky(p.skyTop, p.skyBottom);
    this.fog(p.fogNear, p.fogFar);
    this.paintGround(p.ground);
  }

  /** The sun's cast shadows on or off (every sprite keeps its soft blob shadow either way). */
  shadows(on: boolean): void {
    this.sun.castShadow = Boolean(on);
  }

  /** The way toward the sun (unit vector). */
  sunDirection(): THREE.Vector3 {
    const p = this.current;
    const up = p.sunUp * DEG;
    const around = p.sunAround * DEG;
    return new THREE.Vector3(Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)).normalize();
  }

  /** The ground's colour (softly varied across it). */
  ground(color: string): void {
    this.paintGround(color);
  }

  /** The sky: its top colour and the horizon's (the fog takes the horizon's). */
  sky(top: string, bottom?: string): void {
    this.setSky(top, bottom ?? top);
  }

  private setSky(top: string, bottom: string): void {
    this.skyUniforms.top.value.set(top);
    this.skyUniforms.bottom.value.set(bottom);
    (this.scene.fog as THREE.Fog).color.set(bottom);
    this.scene.background = new THREE.Color(bottom);
  }

  /** Fog from `near` to `far` meters (in the horizon's colour). `fog(false)` turns it off. */
  fog(near: number | false, far?: number): void {
    const fog = this.scene.fog as THREE.Fog;
    if (near === false) {
      fog.near = 1e5;
      fog.far = 1e5 + 1;
      return;
    }
    fog.near = Math.max(0, Number(near) || 0);
    fog.far = Math.max(fog.near + 1, Number(far) || fog.near + 100);
  }

  private makeGround(): THREE.Mesh {
    const size = 420;
    const g = new THREE.PlaneGeometry(size, size, 96, 96);
    g.rotateX(-Math.PI / 2);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    // A fine soft grain, tiled every few meters, over the large soft patches of the vertex colours.
    const grain = grainTexture();
    grain.repeat.set(size / 7, size / 7);
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: grain });
    this.owned.push(g, m, grain);
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.name = 'ground';
    return mesh;
  }

  private shapeGround(): void {
    const pos = this.groundMesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, hillHeight(pos.getX(i), pos.getZ(i), this.current.hills));
    pos.needsUpdate = true;
    this.groundMesh.geometry.computeVertexNormals();
    this.groundMesh.geometry.computeBoundingSphere();
  }

  private paintGround(color: string): void {
    const geo = this.groundMesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const base = new THREE.Color(color);
    const hsl = { h: 0, s: 0, l: 0 };
    base.getHSL(hsl);
    const c = new THREE.Color();
    const hills = Math.max(1, this.current.hills);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      // Large soft patches (a touch warmer and lighter in places), lighter on the hilltops.
      const n = valueNoise(x / 13, z / 13, 3) - 0.5;
      const n2 = valueNoise(x / 5, z / 5, 5) - 0.5;
      const lift = Math.min(1, y / hills) * 0.06;
      c.setHSL(hsl.h - n * 0.05, Math.min(1, hsl.s * (1 + n * 0.18)), Math.max(0, Math.min(1, hsl.l * (1 + n * 0.16 + n2 * 0.07) + lift)));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  /** @internal Keeps the sun's shadow on the player (moving in whole shadow-map texels, so it doesn't shimmer). */
  _follow(focus: THREE.Vector3): void {
    const texel = this.shadowSpan / this.sun.shadow.mapSize.x;
    const dir = this.sunDirection();
    // Snap in the light's own frame.
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const local = focus.clone().applyQuaternion(q.clone().invert());
    local.x = Math.round(local.x / texel) * texel;
    local.y = Math.round(local.y / texel) * texel;
    const snapped = local.applyQuaternion(q);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(dir, 50);
    this.sun.target.updateMatrixWorld();
    this.skyUniforms.sunDir.value.copy(dir);
  }

  // ---------------------------------------------------------------------------
  // Props
  // ---------------------------------------------------------------------------

  /** The ground's height at (x, z) (hills out on the horizon), not counting boxes. */
  groundHeight(x: number, z: number): number {
    return this.physics.groundAt(Number(x) || 0, Number(z) || 0);
  }

  /** The top of whatever is under (x, z): the ground, a box or a ramp. */
  heightAt(x: number, z: number): number {
    return this.physics.surfaceBelow(Number(x) || 0, Number(z) || 0, 1e6);
  }

  /** Puts a prop (a model on the stage, by name) at (x, z). Returns where it went, or null. */
  place(name: string, x: number, z: number, opts: PlaceOptions = {}): { x: number; y: number; z: number; size: number; heading: number } | null {
    const prop = this.host.prop(String(name));
    if (!prop) return null;
    const px = Number(x) || 0;
    const pz = Number(z) || 0;
    const size = Math.max(1, Number(opts.size ?? 100) || 100);
    const heading = Number(opts.heading) || 0;
    const y = opts.y !== undefined ? Number(opts.y) || 0 : this.heightAt(px, pz);
    const scale = (prop.height / prop.template.height) * (size / 100);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(px, y - prop.template.bbox.min.y * scale, pz),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading * DEG),
      new THREE.Vector3(scale, scale, scale),
    );
    this.addInstance(String(name), prop.template, prop.height, m);
    if (opts.solid) {
      const b = prop.template.bbox;
      const w = Math.max(0.2, (b.max.x - b.min.x) * scale * 0.45);
      const d = Math.max(0.2, (b.max.z - b.min.z) * scale * 0.45);
      this.physics.add({ x: px, z: pz, y, w, d, h: prop.height * (size / 100), heading, owner: null });
    }
    return { x: px, y, z: pz, size, heading };
  }

  /** Scatters `count` copies of a prop about the world (instanced: hundreds cost little). Returns how many it placed. */
  scatter(name: string, count: number, opts: ScatterOptions = {}): number {
    const prop = this.host.prop(String(name));
    if (!prop) return 0;
    const n = Math.max(0, Math.min(2000, Math.round(Number(count) || 0)));
    const area = opts.area ?? 26;
    const rect = typeof area === 'object' && area !== null && (area.w !== undefined || area.d !== undefined) ? { x: area.x ?? 0, z: area.z ?? 0, w: area.w ?? 40, d: area.d ?? area.w ?? 40 } : null;
    const radius = typeof area === 'number' ? area : typeof area === 'object' && area?.radius !== undefined ? area.radius : 26;
    const center = typeof area === 'object' && area !== null ? { x: area.x ?? 0, z: area.z ?? 0 } : { x: 0, z: 0 };
    const keep: Array<{ x: number; z: number; r: number }> = [];
    const avoid = opts.avoid;
    if (typeof avoid === 'number') keep.push({ x: 0, z: 0, r: avoid });
    else if (Array.isArray(avoid)) {
      const names = avoid.filter((a): a is string => typeof a === 'string');
      for (const a of avoid) if (a && typeof a === 'object') keep.push({ x: Number(a.x) || 0, z: Number(a.z) || 0, r: Number((a as { r?: number }).r) || 2 });
      keep.push(...this.host.spots(names));
    }
    // Never on a sprite's start, nor inside a box.
    if (!Array.isArray(avoid)) keep.push(...this.host.spots());
    const b = prop.template.bbox;
    const footprint = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * (prop.height / prop.template.height) * ((opts.size ?? 100) / 100);
    const spacing = Math.max(0.4, footprint * 0.8);
    const placed: Array<{ x: number; z: number }> = [];
    let made = 0;
    for (let tries = 0; made < n && tries < n * 30; tries++) {
      let x: number;
      let z: number;
      if (rect) {
        x = rect.x + (this.random() - 0.5) * rect.w;
        z = rect.z + (this.random() - 0.5) * rect.d;
      } else {
        const a = this.random() * Math.PI * 2;
        const r = Math.sqrt(this.random()) * radius;
        x = center.x + Math.cos(a) * r;
        z = center.z + Math.sin(a) * r;
      }
      if (keep.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + footprint * 0.4)) continue;
      if (placed.length < 600 && placed.some((p) => Math.hypot(p.x - x, p.z - z) < spacing)) continue;
      if ([...this.physics.colliders].some((c) => Math.abs(c.x - x) < c.w / 2 + 0.5 && Math.abs(c.z - z) < c.d / 2 + 0.5 && c.heading === 0)) continue;
      const size = (opts.size ?? 100) * (0.82 + this.random() * 0.36);
      this.place(name, x, z, { size, heading: this.random() * 360, solid: opts.solid });
      placed.push({ x, z });
      made++;
    }
    return made;
  }

  private addInstance(name: string, template: ModelTemplate, height: number, matrix: THREE.Matrix4): void {
    let batch = this.batches.get(name);
    if (!batch) {
      batch = { template, height, meshes: [], count: 0, capacity: 0 };
      this.batches.set(name, batch);
    }
    if (batch.count >= batch.capacity) this.grow(batch, Math.max(16, batch.capacity * 2));
    for (const mesh of batch.meshes) {
      mesh.setMatrixAt(batch.count, matrix);
      mesh.count = batch.count + 1;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    batch.count++;
  }

  private grow(batch: PropBatch, capacity: number): void {
    const flat = batch.template.flat();
    const next = flat.map(({ geometry, material }, i) => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      // Little things (flowers, pebbles) have the blob of the ground's light instead of a cast shadow.
      mesh.castShadow = batch.height >= 0.7;
      mesh.receiveShadow = true;
      mesh.count = batch.count;
      const old = batch.meshes[i];
      if (old) {
        (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
        this.scene.remove(old);
        old.dispose();
      }
      this.scene.add(mesh);
      return mesh;
    });
    batch.meshes = next;
    batch.capacity = capacity;
  }

  /** How many props of each kind are placed (for tests and the frame-time budget). */
  propCounts(): Record<string, number> {
    return Object.fromEntries([...this.batches].map(([k, b]) => [k, b.count]));
  }

  // ---------------------------------------------------------------------------
  // Level geometry
  // ---------------------------------------------------------------------------

  private levelMaterial(color: string | undefined): THREE.Material {
    const hex = `#${new THREE.Color(color || this.current.level).getHexString()}`;
    let m = this.levelMaterials.get(hex);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: hex, vertexColors: true });
      addRim(m, 0.12);
      this.levelMaterials.set(hex, m);
    }
    return m;
  }

  private addLevel(geo: THREE.BufferGeometry, color: string | undefined, x: number, y: number, z: number, heading: number): THREE.Mesh {
    // Tops a little lighter, sides darkening a little toward the ground: they read as solid blocks.
    geo.computeBoundingBox();
    const bottom = geo.boundingBox!.min.y;
    const span = Math.max(0.01, geo.boundingBox!.max.y - bottom);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const shade = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const up = nor.getY(i);
      const k = up > 0.6 ? 1.1 : 0.84 + 0.14 * ((pos.getY(i) - bottom) / span);
      shade[i * 3] = shade[i * 3 + 1] = shade[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    const mesh = new THREE.Mesh(geo, this.levelMaterial(color));
    mesh.position.set(x, y, z);
    mesh.rotation.y = heading * DEG;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.owned.push(geo);
    this.level.add(mesh);
    return mesh;
  }

  /** A solid block to stand on or walk around: its footprint at (x, z), w across (x) by d deep (z), h tall. */
  box(x: number, z: number, w = 2, d = 2, h = 1, color?: string, opts: { y?: number; heading?: number } = {}): { mesh: THREE.Mesh; collider: Collider } {
    const W = Math.max(0.05, Number(w) || 2);
    const D = Math.max(0.05, Number(d) || 2);
    const H = Math.max(0.05, Number(h) || 1);
    const X = Number(x) || 0;
    const Z = Number(z) || 0;
    const heading = Number(opts.heading) || 0;
    const y = opts.y !== undefined ? Number(opts.y) || 0 : this.groundHeight(X, Z);
    const r = Math.min(0.12, Math.min(W, H, D) * 0.18);
    const geo = new RoundedBoxGeometry(W, H, D, 2, r).translate(0, H / 2, 0);
    const mesh = this.addLevel(geo, color, X, y, Z, heading);
    const collider = this.physics.add({ x: X, z: Z, y, w: W, d: D, h: H, heading, owner: null });
    return { mesh, collider };
  }

  /** A ramp: footprint at (x, z), w across by d deep, rising to h toward +z (turned by `heading`). */
  ramp(x: number, z: number, w = 2, d = 4, h = 1, color?: string, opts: { y?: number; heading?: number } = {}): { mesh: THREE.Mesh; collider: Collider } {
    const W = Math.max(0.05, Number(w) || 2);
    const D = Math.max(0.05, Number(d) || 4);
    const H = Math.max(0.05, Number(h) || 1);
    const X = Number(x) || 0;
    const Z = Number(z) || 0;
    const heading = Number(opts.heading) || 0;
    const y = opts.y !== undefined ? Number(opts.y) || 0 : this.groundHeight(X, Z);
    const shape = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(D / 2, H)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false });
    // The wedge's profile is in x/y: turn it so it runs along z, centred across x.
    geo.translate(0, 0, -W / 2).rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    const mesh = this.addLevel(geo, color, X, y, Z, heading);
    const collider = this.physics.add({ x: X, z: Z, y, w: W, d: D, h: H, heading, ramp: true, owner: null });
    return { mesh, collider };
  }

  /** A wall from (x1, z1) to (x2, z2), h tall. */
  wall(x1: number, z1: number, x2: number, z2: number, h = 2, color?: string, thick = 0.35): { mesh: THREE.Mesh; collider: Collider } {
    const ax = Number(x1) || 0;
    const az = Number(z1) || 0;
    const bx = Number(x2) || 0;
    const bz = Number(z2) || 0;
    const len = Math.max(0.1, Math.hypot(bx - ax, bz - az));
    const heading = Math.atan2(bx - ax, bz - az) / DEG;
    return this.box((ax + bx) / 2, (az + bz) / 2, Math.max(0.05, Number(thick) || 0.35), len + (Number(thick) || 0.35), h, color, { heading });
  }

  dispose(): void {
    for (const b of this.batches.values()) for (const m of b.meshes) m.dispose();
    this.batches.clear();
    for (const m of this.levelMaterials.values()) m.dispose();
    for (const o of this.owned) o.dispose();
    void this.library;
  }
}
