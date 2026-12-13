import type { Mesh, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

/** Serialized into player and standalone HTML. Fit the moving hero's meshes to
 * one side of the title, including rotated limbs. Only the projection for this
 * draw changes. The gameplay camera and its view offset must survive untouched. */
export function renderTitle(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, hero: Object3D, side = 'right') {
  if (!camera.isPerspectiveCamera || !hero?.isObject3D) return renderer.render(scene, camera);
  camera.updateWorldMatrix(true, false);
  hero.updateWorldMatrix(true, true);
  const projection = camera.projectionMatrix;
  const original = projection.clone();
  const view = original.clone().multiply(camera.matrixWorldInverse);
  const m = view.clone();
  const p = hero.position.clone();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  hero.traverseVisible(part => {
    const mesh = part as Mesh;
    if (!mesh.isMesh || 'isInstancedMesh' in mesh) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box || box.isEmpty()) return;
    m.multiplyMatrices(view, part.matrixWorld);
    for (let i = 0; i < 8; i++) {
      p.set((i & 1 ? box.min : box.max).x, (i & 2 ? box.min : box.max).y, (i & 4 ? box.min : box.max).z).applyMatrix4(m);
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      top = Math.max(top, p.y);
      bottom = Math.min(bottom, p.y);
    }
  });
  if (!(right > left && top > bottom)) return renderer.render(scene, camera);
  // NDC covers [-1, 1]. Leave 5% to the edge, and the other half for type.
  const fit = Math.min(.82 / (right - left), 1.36 / (top - bottom), 1.55);
  if (!Number.isFinite(fit) || fit <= 0) return renderer.render(scene, camera);
  const a = projection.elements;
  a[0] *= fit;
  a[5] *= fit;
  a[8] = (a[8] + (left + right) / 2) * fit - (side === 'left' ? -.49 : .49);
  a[9] = (a[9] + (top + bottom) / 2) * fit + .09;
  camera.projectionMatrixInverse.copy(projection).invert();
  try { renderer.render(scene, camera); }
  finally {
    projection.copy(original);
    camera.projectionMatrixInverse.copy(original).invert();
  }
}
