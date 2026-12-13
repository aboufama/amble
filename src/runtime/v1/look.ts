import { Euler, type Camera } from 'three';

export interface LookOptions {
  /** Radians per physical mouse delta. Independent of render time. */
  sensitivity?: number;
  enabled?: boolean;
  invertY?: boolean;
}

/** A single orientation for the camera and the center ray. Install once.
 * Captures only on a canvas gesture, never on load or during an automated trial. */
export function mouseLook(canvas: HTMLCanvasElement, camera: Camera, options: LookOptions = {}) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const initial = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  const limit = Math.PI / 2 - 0.005;
  const gain = Math.max(0.0001, Math.min(0.05, options.sensitivity || 0.0022));
  let yaw = initial.y, pitch = initial.x;
  let enabled = options.enabled ?? true, held = false, pressed = false;
  let pending = false, capturePress = false, dragging = false;
  let fallback = typeof canvas.requestPointerLock !== 'function';
  const locked = () => doc.pointerLockElement === canvas;
  const clear = () => { held = pressed = dragging = false; };
  const release = () => {
    clear();
    pending = false;
    if (locked()) doc.exitPointerLock();
  };
  function aim(horizontal: number, vertical: number) {
    if (!Number.isFinite(horizontal + vertical)) return;
    yaw = horizontal;
    pitch = Math.max(-limit, Math.min(limit, vertical));
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  const denied = () => {
    if (!pending || locked()) return;
    pending = false;
    fallback = true;
    clear();
  };
  function lock() {
    if (!enabled || locked() || pending || signal.aborted) return;
    canvas.focus({ preventScroll: true });
    if (!canvas.requestPointerLock) return;
    pending = true;
    try {
      // Some browsers return void and signal success or denial via events.
      const result = canvas.requestPointerLock();
      result?.then(() => {
        if ((!enabled || signal.aborted) && locked()) release();
      }, denied);
    } catch { denied(); }
  }
  doc.addEventListener('pointerlockchange', () => {
    clear();
    if (locked() && (!enabled || !pending)) { release(); return; }
    if (locked()) fallback = false;
    pending = false;
  }, { signal });
  doc.addEventListener('pointerlockerror', denied, { signal });
  canvas.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0 || e.pointerType === 'touch') return;
    capturePress = !locked();
    if (capturePress) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (fallback) {
        dragging = true;
        canvas.setPointerCapture?.(e.pointerId);
      } else lock();
    } else {
      held = pressed = true;
    }
  }, { capture: true, signal });
  canvas.addEventListener('click', e => {
    if (capturePress) { e.preventDefault(); e.stopImmediatePropagation(); capturePress = false; }
  }, { capture: true, signal });
  const up = () => { held = dragging = false; };
  win.addEventListener('pointerup', up, { signal });
  win.addEventListener('pointercancel', clear, { signal });
  doc.addEventListener('mousemove', e => {
    if (!enabled || (!locked() && !dragging)) return;
    aim(yaw - e.movementX * gain, pitch - e.movementY * gain * (options.invertY ? -1 : 1));
  }, { signal });
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (locked() || dragging || pending)) release();
  };
  win.addEventListener('keydown', escape, { signal });
  win.addEventListener('blur', release, { signal });
  win.addEventListener('pagehide', release, { signal });
  win.addEventListener('amble-stop', release, { signal });
  return {
    get locked() { return locked(); },
    get dragging() { return dragging; },
    get fallback() { return fallback; },
    get down() { return held; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    take() { const tap = pressed; pressed = false; return tap; },
    enable(on: boolean) { enabled = on; if (!on) release(); },
    lock, release, aim,
    dispose() { release(); controller.abort(); },
  };
}
