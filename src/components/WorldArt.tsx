import { useEffect, useRef, useState } from 'react';
import type { BufferGeometry } from 'three';

/**
 * 2D or 3D, as plainly as a picture can say it (LookQuestion.tsx): the same little scene twice, a
 * round creature, a block and a star.
 *  - 2D is a flat drawing, seen from the side.
 *  - 3D is really 3D: the scene built and lit in Three.js, the camera moving slowly round it, so the
 *    depth is seen and not just drawn. Three.js is fetched only when this is shown; until it has
 *    arrived, and wherever there is no WebGL, a drawing of the same scene with depth stands in.
 * Nothing in either is a particular game.
 */
export function WorldArt({ mode }: { mode: '2d' | '3d' }) {
  return mode === '2d' ? <Flat /> : <Deep />;
}

function Flat() {
  return (
    <svg className="world-art" viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="96" height="72" fill="#cfe9ff" />
      <rect y="54" width="96" height="18" fill="#6cc070" />
      <rect y="54" width="96" height="4" fill="#8fd98a" />
      {/* A block, a creature on the ground beside it, and a star above: every shape flat, facing us. */}
      <rect x="56" y="34" width="22" height="20" fill="#f2a94e" />
      <circle cx="34" cy="42" r="12" fill="#ff7a59" />
      <circle cx="30" cy="40" r="2.6" fill="#fff" />
      <circle cx="38" cy="40" r="2.6" fill="#fff" />
      <circle cx="30.6" cy="40.4" r="1.2" fill="#2a2140" />
      <circle cx="38.6" cy="40.4" r="1.2" fill="#2a2140" />
      <path d="M30 46q4 3 8 0" fill="none" stroke="#2a2140" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M67 10l2.6 6.2 6.7.5-5.1 4.4 1.6 6.5-5.8-3.5-5.8 3.5 1.6-6.5-5.1-4.4 6.7-.5z" fill="#ffd24a" />
      <circle cx="16" cy="14" r="6" fill="#fff" opacity="0.9" />
      <circle cx="23" cy="15" r="4.5" fill="#fff" opacity="0.9" />
    </svg>
  );
}

/** The same scene with depth, drawn: what shows until the real one is ready (and where it can't be). */
function DeepDrawn() {
  return (
    <svg className="world-art" viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="world3d-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9fd0ff" />
          <stop offset="1" stopColor="#e6f4ff" />
        </linearGradient>
        <radialGradient id="world3d-ball" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffb39c" />
          <stop offset="0.55" stopColor="#ff7a59" />
          <stop offset="1" stopColor="#c94a34" />
        </radialGradient>
      </defs>
      <rect width="96" height="72" fill="url(#world3d-sky)" />
      <path d="M0 30H96V72H0Z" fill="#6cc070" />
      <g stroke="#57ab5e" strokeWidth="0.8" fill="none" opacity="0.9">
        <path d="M48 30 4 72M48 30 26 72M48 30 48 72M48 30 70 72M48 30 92 72M48 30-30 72M48 30 126 72" />
        <path d="M0 30H96M0 36H96M0 44H96M0 56H96" />
      </g>
      <path d="M72 14l1.5 3.6 3.9.3-3 2.6.9 3.8-3.3-2-3.3 2 .9-3.8-3-2.6 3.9-.3z" fill="#ffd24a" />
      <ellipse cx="70" cy="61" rx="15" ry="4" fill="#2a4d2e" opacity="0.28" />
      <path d="M58 38 72 32 86 38 72 44Z" fill="#ffc978" />
      <path d="M58 38 72 44V60L58 54Z" fill="#f2a94e" />
      <path d="M86 38 72 44V60L86 54Z" fill="#c9812f" />
      <ellipse cx="30" cy="62" rx="12" ry="3.4" fill="#2a4d2e" opacity="0.3" />
      <circle cx="30" cy="48" r="13" fill="url(#world3d-ball)" />
      <circle cx="26" cy="45" r="2.8" fill="#fff" />
      <circle cx="35" cy="45" r="2.8" fill="#fff" />
      <circle cx="26.8" cy="45.5" r="1.3" fill="#2a2140" />
      <circle cx="35.8" cy="45.5" r="1.3" fill="#2a2140" />
      <path d="M26 52q4.5 3 9 0" fill="none" stroke="#2a2140" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const still = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce');

/** The scene in real 3D: built, lit and shadowed, with the camera swinging slowly from side to side. */
function Deep() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let gone = false;
    let end = () => {};
    void import('three')
      .then((THREE) => {
        const el = canvas.current;
        if (gone || !el) return;
        const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#bfe1ff');
        scene.fog = new THREE.Fog('#bfe1ff', 18, 40);
        const camera = new THREE.PerspectiveCamera(36, 4 / 3, 0.1, 100);
        const made: Array<{ dispose(): void }> = [];
        const mesh = (geometry: BufferGeometry, color: string, more: Record<string, unknown> = {}) => {
          const material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, ...more });
          made.push(geometry, material);
          return new THREE.Mesh(geometry, material);
        };

        scene.add(new THREE.HemisphereLight('#ffffff', '#9fd69a', 2.1));
        const sun = new THREE.DirectionalLight('#fff3da', 1.7);
        sun.position.set(-5, 9, 6);
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
        sun.shadow.bias = -0.0008;
        sun.shadow.normalBias = 0.04;
        scene.add(sun);

        // The ground, with lines that run away to the horizon.
        const ground = mesh(new THREE.CircleGeometry(40, 48), '#6cc070', { roughness: 1 });
        ground.rotation.x = -Math.PI / 2;
        ground.receiveShadow = true;
        scene.add(ground);
        const grid = new THREE.GridHelper(60, 30, '#57ab5e', '#57ab5e');
        grid.position.y = 0.01;
        made.push(grid.geometry, grid.material as { dispose(): void });
        scene.add(grid);

        // The creature: a ball with eyes and a smile.
        const creature = new THREE.Group();
        const ball = mesh(new THREE.SphereGeometry(1.35, 40, 28), '#ff7a59', { roughness: 0.45 });
        ball.castShadow = true;
        creature.add(ball);
        for (const x of [-0.43, 0.43]) {
          const eye = mesh(new THREE.SphereGeometry(0.27, 20, 14), '#ffffff', { roughness: 0.3 });
          eye.position.set(x, 0.24, 1.17);
          const pupil = mesh(new THREE.SphereGeometry(0.13, 16, 12), '#2a2140', { roughness: 0.3 });
          pupil.position.set(x * 1.02, 0.25, 1.37);
          creature.add(eye, pupil);
        }
        const smile = mesh(new THREE.TorusGeometry(0.4, 0.05, 8, 20, Math.PI), '#2a2140');
        smile.rotation.z = Math.PI;
        smile.position.set(0, -0.26, 1.27);
        creature.add(smile);
        creature.position.set(-1.7, 1.35, 0.5);
        creature.rotation.y = 0.2;
        scene.add(creature);

        // The block.
        const block = mesh(new THREE.BoxGeometry(2.1, 2.1, 2.1), '#f2a94e');
        block.position.set(2.0, 1.05, -0.5);
        block.rotation.y = 0.55;
        block.castShadow = true;
        block.receiveShadow = true;
        scene.add(block);

        // The star: thick, standing in the air, turning.
        const outline = new THREE.Shape();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 0.34 : 0.8;
          const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
          if (i) outline.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          else outline.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        const star = mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.26, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }), '#ffd24a', { emissive: '#7a5a00', emissiveIntensity: 0.35, roughness: 0.4 });
        star.geometry.center();
        star.position.set(2.0, 3.75, -0.5);
        star.castShadow = true;
        scene.add(star);

        const fit = () => {
          const w = el.clientWidth || 240;
          const h = el.clientHeight || 180;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        fit();
        const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
        watch?.observe(el);

        const draw = (t: number) => {
          // The camera swings a little way round the scene and back: near things pass in front of far ones.
          const a = Math.sin(t * 0.55) * 0.5 + 0.2;
          camera.position.set(Math.sin(a) * 10.8, 3.9, Math.cos(a) * 10.8);
          camera.lookAt(0.2, 1.7, 0);
          // (The creature keeps its face to whoever is looking.)
          creature.rotation.y = Math.atan2(camera.position.x - creature.position.x, camera.position.z - creature.position.z) * 0.85;
          star.rotation.y = t * 0.9;
          creature.position.y = 1.35 + Math.abs(Math.sin(t * 2.2)) * 0.22;
          renderer.render(scene, camera);
        };
        let frame = 0;
        const loop = (now: number) => {
          frame = requestAnimationFrame(loop);
          if (!document.hidden) draw(now / 1000);
        };
        if (still()) draw(0.9);
        else frame = requestAnimationFrame(loop);
        setReady(true);
        end = () => {
          cancelAnimationFrame(frame);
          watch?.disconnect();
          for (const m of made) m.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
        };
      })
      .catch(() => {
        /* No WebGL here, or Three.js didn't arrive: the drawing stays. */
      });
    return () => {
      gone = true;
      end();
    };
  }, []);

  return (
    <span className="world-art world-deep" aria-hidden="true">
      {!ready && <DeepDrawn />}
      <canvas ref={canvas} style={ready ? undefined : { visibility: 'hidden' }} />
    </span>
  );
}
