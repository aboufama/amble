import { BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, Object3D, type BufferGeometry, type ColorRepresentation, type Material } from 'three';

type Point = { x: number; y: number; z: number };
interface Style {
  colors: ColorRepresentation[];
  geometry?: BufferGeometry;
  material?: Material;
  capacity?: number;
  life?: number;
  size?: number;
  speed?: number;
  gravity?: number;
  spin?: number;
  random?: () => number;
}

/** One instanced batch per visual material. The bounded dense pool keeps old
 * effects from accumulating and never creates a mesh or vector per emission.
 * Supply the game's own silhouette, palette and random stream. */
export function particles(scene: Object3D, style: Style) {
  const {
    colors, capacity = 256, size = .12, life = .6, speed = 2, gravity = -6, spin = 4,
    random = Math.random, geometry = new BoxGeometry(), material = new MeshBasicMaterial(),
  } = style;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 65536 || !colors?.length || !(life > 0)) {
    throw new RangeError('Use a particle capacity of 1–65536, a palette and positive lifetime');
  }
  const palette = colors.map(c => new Color(c));
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, palette[0]);
  mesh.instanceColor!.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const transform = new Object3D(), shade = new Color();
  const pool = Array.from({ length: capacity }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, ttl: 0, size: 0, color: new Color(), turn: 0,
  }));
  let count = 0, skipped = 0, disposed = false;
  function emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, tint?: ColorRepresentation) {
    const p = pool[count++];
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0;
    p.ttl = life * (.65 + .35 * random());
    p.size = size * (.65 + .7 * random());
    p.color.copy(palette[Math.floor(random() * palette.length)]);
    if (tint !== undefined) p.color.multiply(shade.set(tint));
    p.turn = (random() * 2 - 1) * spin;
  }
  function reserve(n: number) {
    if (!Number.isFinite(n) || disposed) return 0;
    const requested = Math.max(0, Math.floor(n));
    const amount = Math.min(requested, capacity - count);
    skipped += requested - amount;
    return amount;
  }
  function burst(at: Point, n: number, drift?: Point, tint?: ColorRepresentation) {
    const amount = reserve(n);
    for (let i = 0; i < amount; i++) {
      const a = random() * 2 * Math.PI, r = speed * Math.sqrt(random());
      emit(at.x, at.y, at.z, (drift?.x ?? 0) + Math.cos(a) * r,
        (drift?.y ?? 0) + speed * (.2 + random()), (drift?.z ?? 0) + Math.sin(a) * r, tint);
    }
  }
  /** Call once per simulation step. Trail state is local to each source.
   * Interpolate along the segment so fast movers don't leave gaps. */
  function trail(rate: number) {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Use a positive particle rate');
    let x = 0, y = 0, z = 0, carry = 0, started = false;
    return {
      reset() { started = false; carry = 0; },
      step(at: Point, dt: number, drift?: Point) {
        if (!started) { x = at.x; y = at.y; z = at.z; started = true; }
        const next = carry + rate * dt, due = Math.floor(next + 1e-9), amount = reserve(due);
        for (let i = 1; i <= amount; i++) {
          const f = (i - carry) / (rate * dt);
          emit(x + (at.x - x) * f, y + (at.y - y) * f, z + (at.z - z) * f,
            (drift?.x ?? 0) + speed * (random() - .5), (drift?.y ?? 0) + random() * speed, (drift?.z ?? 0) + speed * (random() - .5));
        }
        carry = Math.max(0, next - due);
        x = at.x; y = at.y; z = at.z;
      },
    };
  }
  function step(dt: number) {
    for (let i = 0; i < count;) {
      const p = pool[i];
      p.age += dt;
      if (p.age >= p.ttl) {
        pool[i] = pool[--count]; pool[count] = p;
        continue;
      }
      p.x += p.vx * dt;
      p.y += (p.vy + gravity * dt * .5) * dt;
      p.z += p.vz * dt;
      p.vy += gravity * dt;
      i++;
    }
  }
  function draw() {
    mesh.count = count;
    if (!count) return;
    for (let i = 0; i < count; i++) {
      const p = pool[i], angle = p.turn * p.age;
      transform.position.set(p.x, p.y, p.z);
      transform.rotation.set(angle, 0, angle * .65);
      transform.scale.setScalar(p.size * (1 - (p.age / p.ttl) ** 2));
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
      mesh.setColorAt(i, p.color);
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  }
  const clear = () => { mesh.count = count = skipped = 0; };
  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
    mesh.removeFromParent();
    mesh.dispose();
    if (!style.geometry) geometry.dispose();
    if (!style.material) material.dispose();
  }
  return { mesh, burst, trail, step, draw, clear, dispose, get count() { return count; }, get dropped() { return skipped; } };
}
