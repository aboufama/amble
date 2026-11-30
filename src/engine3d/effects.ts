/**
 * 3D juice: bursts of glowing sparks, things breaking into small pieces of their own colours, and
 * the soft blob shadow under every sprite. Each is one instanced mesh for the whole game, so a
 * hundred pieces cost one draw call.
 */
import * as THREE from 'three';

export interface BurstOptions {
  x?: number;
  y?: number;
  z?: number;
  /** "#rrggbb" or a colour name (default "#ffcc33"). */
  color?: string;
  count?: number;
  /** Meters per second (default 4). */
  speed?: number;
  /** Size of a spark in meters (default 0.12). */
  size?: number;
  /** Seconds (default 0.6). */
  lifetime?: number;
  /** Sparks fall (default false: they float out and fade). */
  gravity?: boolean;
}

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  angle: number;
  size: number;
  age: number;
  life: number;
  gravity: number;
  bounce: boolean;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** A pool of small instanced things that fly, spin, shrink and go. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: Array<Bit | null>;
  private next = 0;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly capacity: number) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.bits = new Array(capacity).fill(null);
    for (let i = 0; i < capacity; i++) this.mesh.setMatrixAt(i, ZERO);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }

  add(bit: Bit, color: THREE.Color): void {
    // The oldest goes when the pool is full.
    let i = this.bits.findIndex((b, k) => b === null && k < this.mesh.count);
    if (i < 0) {
      i = this.mesh.count < this.capacity ? this.mesh.count++ : this.next++ % this.capacity;
    }
    this.bits[i] = bit;
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  get live(): number {
    return this.bits.reduce((n, b) => n + (b ? 1 : 0), 0);
  }

  update(dt: number, groundAt: (x: number, z: number) => number): void {
    if (!this.mesh.count) return;
    let last = -1;
    for (let i = 0; i < this.mesh.count; i++) {
      const b = this.bits[i];
      if (!b) {
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      b.age += dt;
      if (b.age >= b.life) {
        this.bits[i] = null;
        this.mesh.setMatrixAt(i, ZERO);
        continue;
      }
      last = i;
      b.v.y -= b.gravity * dt;
      b.v.multiplyScalar(b.gravity ? 0.995 : 0.94);
      b.p.addScaledVector(b.v, dt);
      if (b.bounce) {
        const g = groundAt(b.p.x, b.p.z) + b.size * 0.4;
        if (b.p.y < g) {
          b.p.y = g;
          b.v.y = Math.abs(b.v.y) * 0.35;
          b.v.x *= 0.6;
          b.v.z *= 0.6;
          b.spin *= 0.6;
        }
      }
      b.angle += b.spin * dt;
      const t = b.age / b.life;
      const s = b.size * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      tmpQ.setFromAxisAngle(b.axis, b.angle);
      tmpS.set(s, s, s);
      tmpM.compose(b.p, tmpQ, tmpS);
      this.mesh.setMatrixAt(i, tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (last < 0) this.mesh.count = 0;
  }

  clear(): void {
    this.bits.fill(null);
    this.mesh.count = 0;
  }
}

/** A soft dark round texture (made in code, so it needs no canvas). */
function blobTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const a = Math.max(0, 1 - d);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 20;
      data[i + 3] = Math.round(255 * Math.pow(a, 1.6) * 0.5);
    }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** One instanced soft shadow per sprite, on whatever is under it. */
export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly free: number[] = [];
  private used = 0;
  private readonly texture = blobTexture();

  constructor(readonly capacity = 512) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  /** A slot for one sprite's shadow (or -1 when there are too many). */
  take(): number {
    const i = this.free.pop() ?? (this.used < this.capacity ? this.used++ : -1);
    if (i >= 0) this.mesh.count = Math.max(this.mesh.count, i + 1);
    return i;
  }

  release(i: number): void {
    if (i < 0) return;
    this.mesh.setMatrixAt(i, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.free.push(i);
  }

  /** Puts a shadow `width` across on the surface at `floorY` under a sprite `above` meters up. */
  set(i: number, x: number, floorY: number, z: number, width: number, above: number, visible: boolean): void {
    if (i < 0) return;
    if (!visible) this.mesh.setMatrixAt(i, ZERO);
    else {
      const s = width * Math.max(0.35, 1 - Math.max(0, above) * 0.18);
      tmpS.set(s, 1, s);
      tmpM.compose(new THREE.Vector3(x, floorY + 0.015, z), tmpQ.identity(), tmpS);
      this.mesh.setMatrixAt(i, tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
    this.mesh.dispose();
  }
}

export class Effects {
  readonly group = new THREE.Group();
  readonly blobs = new BlobShadows();
  private readonly sparks: Pool;
  private readonly pieces: Pool;
  private recent: Array<{ x: number; y: number; z: number; at: number }> = [];
  private time = 0;

  constructor(private readonly groundAt: (x: number, z: number) => number = () => 0) {
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.sparks = new Pool(new THREE.IcosahedronGeometry(0.5, 1), sparkMat, 600);
    const pieceMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.pieces = new Pool(new THREE.IcosahedronGeometry(0.5, 0), pieceMat, 800);
    this.pieces.mesh.castShadow = true;
    this.group.add(this.sparks.mesh, this.pieces.mesh, this.blobs.mesh);
  }

  /** A one-shot burst of sparks at (x, y, z). */
  burst(opts: BurstOptions = {}): void {
    const at = new THREE.Vector3(Number(opts.x) || 0, Number(opts.y) || 0, Number(opts.z) || 0);
    this.recent.push({ x: at.x, y: at.y, z: at.z, at: this.time });
    const count = Math.max(1, Math.min(200, Math.round(Number(opts.count ?? 18))));
    const speed = Number(opts.speed) > 0 ? Number(opts.speed) : 4;
    const size = Number(opts.size) > 0 ? Number(opts.size) : 0.12;
    const life = Number(opts.lifetime) > 0 ? Number(opts.lifetime) : 0.6;
    const base = colorOf(opts.color, '#ffcc33');
    const light = base.clone().lerp(new THREE.Color(1, 1, 1), 0.45);
    for (let i = 0; i < count; i++) {
      const dir = randomDir();
      this.sparks.add(
        { p: at.clone(), v: dir.multiplyScalar(speed * (0.45 + Math.random() * 0.55)), axis: randomDir(), spin: 0, angle: 0, size: size * (0.6 + Math.random() * 0.7), age: 0, life: life * (0.6 + Math.random() * 0.4), gravity: opts.gravity ? 9 : 0, bounce: false },
        i % 3 === 0 ? light : base,
      );
    }
  }

  /**
   * Breaks something `size` meters big at `at` into small pieces of its own colours, which fly out,
   * tumble, bounce once on the ground and shrink away. `push` adds its motion.
   */
  shatter(at: THREE.Vector3, size: number, palette: string[], push?: THREE.Vector3): void {
    const colors = (palette.length ? palette : ['#ffffff']).map((c) => colorOf(c, '#ffffff'));
    const s = Math.max(0.25, size);
    const n = Math.round(Math.min(30, 9 + s * 8));
    for (let i = 0; i < n; i++) {
      // Most pieces in the main colour, the rest in the others.
      const color = colors[i < n * 0.55 ? 0 : 1 + (i % Math.max(1, colors.length - 1))] ?? colors[0];
      const dir = randomDir();
      dir.y = Math.abs(dir.y) * 0.9 + 0.45;
      const p = at.clone().add(randomDir().multiplyScalar(s * 0.25));
      const v = dir.multiplyScalar((2.4 + Math.random() * 2.4) * Math.min(1.7, 0.7 + s * 0.5));
      if (push) v.addScaledVector(push, 0.4);
      this.pieces.add({ p, v, axis: randomDir(), spin: 6 + Math.random() * 10, angle: Math.random() * 6, size: s * (0.2 + Math.random() * 0.2), age: 0, life: 0.8 + Math.random() * 0.5, gravity: 15, bounce: true }, color);
    }
    // And a puff of sparks in its colours (never anything from outside it).
    for (const [i, c] of colors.slice(0, 3).entries()) {
      const count = Math.round(Math.min(14, 5 + s * 6) / (i + 1));
      const light = c.clone().lerp(new THREE.Color(1, 1, 1), 0.3);
      for (let k = 0; k < count; k++) {
        this.sparks.add({ p: at.clone(), v: randomDir().multiplyScalar((1.6 + Math.random() * 2.2) * Math.min(1.6, 0.7 + s * 0.5)), axis: randomDir(), spin: 0, angle: 0, size: Math.min(0.14, 0.05 + s * 0.06) * (0.6 + Math.random() * 0.6), age: 0, life: 0.35 + Math.random() * 0.2, gravity: 0, bounce: false }, k % 2 ? light : c);
      }
    }
  }

  /** @internal Did the game make a burst near here just now (so the default break doesn't double it)? */
  _burstNear(x: number, y: number, z: number, radius: number): boolean {
    this.recent = this.recent.filter((r) => this.time - r.at < 0.25);
    return this.recent.some((r) => Math.hypot(r.x - x, r.y - y, r.z - z) < radius);
  }

  /** @internal Pieces and sparks alive (for tests). */
  get live(): { sparks: number; pieces: number } {
    return { sparks: this.sparks.live, pieces: this.pieces.live };
  }

  /** @internal */
  _update(dt: number): void {
    this.time += dt;
    this.sparks.update(dt, this.groundAt);
    this.pieces.update(dt, this.groundAt);
  }

  dispose(): void {
    for (const pool of [this.sparks, this.pieces]) {
      pool.mesh.geometry.dispose();
      (pool.mesh.material as THREE.Material).dispose();
      pool.mesh.dispose();
    }
    this.blobs.dispose();
  }
}

function randomDir(): THREE.Vector3 {
  const u = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(1 - u * u);
  return new THREE.Vector3(r * Math.cos(a), u, r * Math.sin(a));
}

/** A colour from "#rrggbb", a CSS name, or a number. */
export function colorOf(color: unknown, fallback: string): THREE.Color {
  try {
    if (typeof color === 'number') return new THREE.Color(color);
    if (typeof color === 'string' && color.trim()) {
      const c = new THREE.Color();
      c.setStyle(color.trim(), THREE.SRGBColorSpace);
      return c;
    }
  } catch {
    /* fall through */
  }
  return new THREE.Color(fallback);
}
