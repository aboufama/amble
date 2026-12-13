import type * as Three from 'three';

export const SURFACE_CONFLICT = 'Overlapping opaque faces compete for the same depth as the camera moves.';

/**
 * A thin slab sometimes shares the exact top plane of its base and pillars.
 * Depth ties change with the camera, even with a very short near/far range.
 * Omit the two buried triangles at draw time. Keep the original meshes for
 * raycasts, collisions, shadows and any other use of a shared geometry.
 *
 * Serialized into the game's own module realm by pageFrame. No host imports.
 */
export function installBoxSurfaces(T: typeof Three, diagnostic = '') {
  type Box = Three.Mesh<Three.BoxGeometry, Three.MeshStandardMaterial>;
  const stacks = new WeakMap<Three.Object3D, Map<Box, Box>>();
  const inspected = new WeakSet<Three.Scene>();
  const installed = new WeakSet<Three.WebGLRenderer>();
  const beforeTop = { start: 0, count: 12, materialIndex: 0 };
  const afterTop = { start: 18, count: 18, materialIndex: 0 };

  /* +Y is group 2 in the pinned Three build. Check the corners and winding
     as a page can also edit positions or indices before the first upload. */
  function stockTop(g: Three.BoxGeometry) {
    const p = g.attributes.position as Three.BufferAttribute;
    if (g.index?.count !== 36 || g.index.version || p?.count !== 24 || p.version !== 0) return false;
    const i = g.index.array;
    if (i[12] !== 8 || i[13] !== 10 || i[14] !== 9 || i[15] !== 10 || i[16] !== 11 || i[17] !== 9) return false;
    const x = Math.fround(g.parameters.width / 2), y = Math.fround(g.parameters.height / 2), z = Math.fround(g.parameters.depth / 2);
    for (let j = 8; j < 12; j++) {
      if (p.getX(j) !== (j & 1 ? x : -x) || p.getY(j) !== y || p.getZ(j) !== (j & 2 ? z : -z)) return false;
    }
    return true;
  }

  function solid(box: Box) {
    const g = box.geometry, m = box.material, q = box.quaternion;
    return box.constructor === T.Mesh && g?.constructor === T.BoxGeometry &&
      box.visible && box.matrixAutoUpdate && box.matrixWorldAutoUpdate &&
      !q.x && !q.y && !q.z && box.scale.x > 0 && box.scale.y > 0 && box.scale.z > 0 &&
      stockTop(g) && !g.morphAttributes.position &&
      g.drawRange.start === 0 && g.drawRange.count >= 36 &&
      (m?.type === 'MeshStandardMaterial' || m?.type === 'MeshBasicMaterial' ||
        m?.type === 'MeshLambertMaterial' || m?.type === 'MeshPhongMaterial') &&
      m.visible && !m.transparent && m.opacity === 1 && !m.alphaTest && !m.alphaHash &&
      !m.wireframe && !m.displacementMap && !m.clippingPlanes && !m.stencilWrite &&
      m.side === T.FrontSide && m.colorWrite && m.depthWrite && m.depthTest &&
      m.depthFunc === T.LessEqualDepth && !m.polygonOffset && m.onBeforeCompile === T.Material.prototype.onBeforeCompile;
  }

  function covers(base: Box, lid: Box) {
    if (base.position.x !== lid.position.x || base.position.z !== lid.position.z ||
        !solid(base) || !solid(lid)) return false;
    const a = base.geometry.parameters, b = lid.geometry.parameters;
    const h = a.height * base.scale.y, t = b.height * lid.scale.y;
    return h > t && t > 0 && a.width > 0 && a.depth > 0 &&
      b.width * lid.scale.x > a.width * base.scale.x && b.depth * lid.scale.z > a.depth * base.scale.z &&
      Math.abs((base.position.y - lid.position.y) + (h - t) / 2) <= 1e-10 * h;
  }

  /* Index siblings once. Even a tower of thousands of blocks takes two linear
     passes. Recheck each candidate at draw time in case a lid moved or faded. */
  function index(parent: Three.Object3D) {
    const lids = new Map<Box, Box>();
    const widest = new Map<string, Box>();
    const boxes = new Map<Box, string>();
    for (const child of parent.children) {
      const box = child as Box;
      if (box.constructor !== T.Mesh || box.geometry?.constructor !== T.BoxGeometry) continue;
      const top = box.position.y + box.geometry.parameters.height * box.scale.y / 2;
      const key = box.position.x + ',' + box.position.z + ',' + Math.round(top * 1e6);
      boxes.set(box, key);
      const other = widest.get(key);
      if (!other || box.geometry.parameters.width * box.scale.x > other.geometry.parameters.width * other.scale.x) widest.set(key, box);
    }
    for (const [box, key] of boxes) {
      const lid = widest.get(key)!;
      if (box === lid) continue;
      lids.set(box, lid);
      if (diagnostic && box.material !== lid.material && box.layers.test(lid.layers) && covers(box, lid)) {
        const position = box.position.toArray().map(n => +n.toFixed(3)).join(', ');
        console.warn(diagnostic + ' Inspect the BoxGeometry builder near local position (' + position +
          '). Fix the shared construction rule while preserving the visible design and contact height. Check every use.');
        diagnostic = '';
      }
    }
    stacks.set(parent, lids);
    parent.addEventListener('childadded', invalidate);
    parent.addEventListener('childremoved', invalidate);
    return lids;
  }

  function invalidate(this: Three.Object3D, event: { child: Three.Object3D }) {
    if ((event.child as Three.Mesh).geometry?.type === 'BoxGeometry') stacks.delete(this);
  }

  const before = T.Scene.prototype.onBeforeRender;
  T.Scene.prototype.onBeforeRender = function (renderer, ...args) {
    before.call(this, renderer, ...args);
    if (!(renderer instanceof T.WebGLRenderer)) return;
    /* Older saves request the soft shadow mode removed in Three r187. */
    if (renderer.shadowMap.type === T.PCFSoftShadowMap) renderer.shadowMap.type = T.PCFShadowMap;
    /* Trials may never reach later levels. Inspect already constructed
       siblings once, including those under hidden parents. No gameplay scan. */
    if (diagnostic && !inspected.has(this) && !this.overrideMaterial && !renderer.clippingPlanes.length) {
      inspected.add(this);
      this.traverse(parent => {
        if (diagnostic && parent.children.length > 1 && parent.children.some(o => (o as Box).geometry?.type === 'BoxGeometry')) index(parent);
      });
    }
    if (installed.has(renderer)) return;
    installed.add(renderer);
    const draw = renderer.renderBufferDirect;
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      const box = object as Box, parent = object.parent;
      if (!group && parent && parent.children.length > 1 && geometry.type === 'BoxGeometry' && material === box.material &&
          !scene?.overrideMaterial && !renderer.clippingPlanes.length) {
        const lid = (stacks.get(parent) ?? index(parent)).get(box);
        if (lid && lid.parent === parent && lid.layers.test(camera.layers) && covers(box, lid)) {
          draw.call(this, camera, scene, geometry, material, object, beforeTop);
          draw.call(this, camera, scene, geometry, material, object, afterTop);
          return;
        }
      }
      draw.call(this, camera, scene, geometry, material, object, group);
    };
  };
}
