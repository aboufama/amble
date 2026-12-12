import type { ArtStyle } from '../project/styles';

// In stage pixels and seconds. These are defaults only, so a game can still choreograph a burst.
export function burstDefaults(style: ArtStyle) {
  switch (style) {
    case 'pixel': return { count: 12, size: 5, speed: 145, life: 0.36, gravity: 340 };
    case 'comic':
    case 'cartoon': return { count: 8, size: 16, speed: 160, life: 0.35, gravity: 80 };
    case 'chalk':
    case 'realistic': return { count: 18, size: 8, speed: 80, life: 0.58, gravity: 50 };
    case 'neon': return { count: 12, size: 17, speed: 195, life: 0.42, gravity: 0 };
    case 'watercolor':
    case 'storybook': return { count: 8, size: 19, speed: 72, life: 0.75, gravity: 20 };
    case 'paper':
    case 'origami': return { count: 9, size: 12, speed: 110, life: 0.68, gravity: 180 };
    case 'minimal': return { count: 6, size: 7, speed: 115, life: 0.32, gravity: 0 };
    default: return { count: 10, size: 12, speed: 145, life: 0.46, gravity: 270 };
  }
}

// A single deterministic stamp per look. Draw white for WebGL tinting, or bake the ink on Canvas.
export function drawParticle(ctx: CanvasRenderingContext2D, style: ArtStyle, ink = '#fff'): void {
  ctx.save();
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = ink;
  ctx.strokeStyle = '#272534';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  const shape = (path: string, outline = false) => {
    const p = new Path2D(path);
    ctx.fill(p);
    if (outline) ctx.stroke(p);
  };
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  switch (style) {
    case 'pixel':
      ctx.fillRect(0, 0, 64, 64);
      break;
    case 'neon':
    case 'realistic': {
      const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      halo.addColorStop(0, ink);
      halo.addColorStop(1, 'transparent');
      ctx.fillStyle = halo;
      dot(32, 32, 32);
      if (style === 'neon') {
        ctx.fillStyle = ink;
        shape('M32 0 L38 26 L54 32 L38 38 L32 64 L26 38 L10 32 L26 26 Z');
      }
      break;
    }
    case 'watercolor':
    case 'storybook':
      ctx.globalAlpha = style === 'storybook' ? 0.48 : 0.26;
      dot(25, 30, 22);
      dot(38, 35, 23);
      dot(35, 23, 19);
      dot(28, 42, 17);
      break;
    case 'chalk':
      ctx.strokeStyle = ink;
      ctx.lineCap = 'round';
      ctx.lineWidth = 5;
      ctx.stroke(new Path2D('M9 30L23 11 M8 46L38 6 M17 49L43 14 M28 52L53 19 M41 50L55 31'));
      dot(49, 54, 3);
      dot(9, 15, 2);
      break;
    case 'doodle':
      ctx.lineCap = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = ink;
      ctx.stroke(new Path2D('M29 6Q37 24 31 58 M5 35Q34 25 59 31 M13 12L51 51 M51 10L15 54'));
      break;
    case 'clay':
      dot(32, 32, 29);
      ctx.fillStyle = '#0003';
      shape('M6 44Q44 59 60 25A29 29 0 0 1 6 44');
      ctx.fillStyle = '#ffffff99';
      dot(21, 18, 7);
      break;
    case 'paper':
      ctx.translate(2, 5);
      ctx.fillStyle = '#0005';
      shape('M8 9L56 3L47 51L14 55Z');
      ctx.translate(-2, -5);
      ctx.fillStyle = ink;
      shape('M8 9L56 3L47 51L14 55Z');
      break;
    case 'glass':
    case 'origami':
    case 'lowpoly':
      if (style === 'glass') ctx.globalAlpha = 0.83;
      shape('M5 13L58 5L39 59L7 36Z', style === 'glass');
      ctx.fillStyle = '#0005';
      shape(style === 'origami' ? 'M5 13L39 59L7 36Z' : 'M5 13L58 5L29 32Z M29 32L39 59L7 36Z');
      break;
    case 'comic':
      shape('M6 11L26 19L40 4L41 22L60 27L44 38L49 57L30 47L13 59L18 39L4 34L16 26Z', true);
      break;
    case 'cartoon':
    case 'silhouette':
      shape('M32 4Q37 27 60 32Q37 37 32 60Q27 37 4 32Q27 27 32 4Z', style === 'cartoon');
      break;
    case 'minimal':
      dot(32, 32, 30);
  }
  ctx.restore();
}
