import { forwardConsole, onEditorMessage, post, reportError, resetReports } from '../engine/bridge';
import { beginStep, clearGameTimers, evaluateClass, sandboxGlobals } from '../engine/sandbox';
import { Input, keyFromEvent } from '../engine/input';
import { Ui, UI_CSS } from '../engine/ui';
import { soundSwitch } from '../player/sound';
import type { RunPackage } from '../player/protocol';
import { Clock } from './motion';
import { loadArt, Stage } from './world';

const style = document.createElement('style');
style.textContent = UI_CSS + 'body{margin:0;overflow:hidden}main{position:absolute;width:480px;height:360px;left:50%;top:50%;transform-origin:0 0}canvas{width:480px;height:360px;display:block;touch-action:none;outline:none}';
document.head.append(style);
const root = document.createElement('main');
const canvas = document.createElement('canvas');
canvas.tabIndex = 0;
root.append(canvas);
document.body.append(root);
const ctx = canvas.getContext('2d')!;
let game: Stage | undefined;
let input: Input | undefined;
let ui: Ui | undefined;
let current: RunPackage | undefined;
let audio: AudioContext | undefined;
let pending = 0, last = 0, frame = 0;
let running = false;
let clock = new Clock();
const sound = soundSwitch(true);

function resize() {
  const scale = Math.min(innerWidth / 480, innerHeight / 360);
  root.style.transform = 'scale(' + scale + ') translate(-50%, -50%)';
  const density = current?.artStyle === 'pixel' ? 1 : Math.max(1, Math.min(3, Math.ceil(devicePixelRatio * scale)));
  canvas.style.imageRendering = current?.artStyle === 'pixel' ? 'pixelated' : 'auto';
  if (canvas.width === 480 * density) return;
  canvas.width = 480 * density;
  canvas.height = 360 * density;
  ctx.setTransform(density, 0, 0, density, 0, 0);
  if (game && !running) game.render(ctx, 1);
}

function tone(hz: number, seconds = 0.12) {
  if (!running || !window.AudioContext) return;
  audio ??= new AudioContext();
  const osc = audio.createOscillator(), gain = audio.createGain();
  const now = audio.currentTime, end = now + Math.min(2, Math.max(0.03, seconds));
  osc.type = current?.artStyle === 'pixel' ? 'square' : 'sine';
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(audio.destination);
  osc.start(now);
  osc.stop(end);
}

function stop() {
  pending++;
  running = false;
  cancelAnimationFrame(frame);
  clearGameTimers();
  input?.releaseAll();
  void audio?.suspend().catch(() => {});
  post({ type: 'status', state: 'stopped' });
}
function draw(now: number) {
  if (!running || !game) return;
  try {
    beginStep();
    const alpha = clock.advance(last ? (now - last) / 1000 : 0, () => game!.tick());
    last = now;
    game.render(ctx, game.ended ? 1 : alpha);
    if (!game.ended) frame = requestAnimationFrame(draw);
  } catch (error) {
    reportError(error, { phase: 'run', target: 'Stage' });
    stop();
  }
}
function key(phase: 'down' | 'up', name: string) {
  if (phase === 'down' && name === 'enter' && game?.ended && current) void load(current, true);
  else if (phase === 'down') input?.keyDown(name);
  else input?.keyUp(name);
}
async function load(pkg: RunPackage, play: boolean) {
  current = pkg;
  if (running && !play) return;
  stop();
  const id = pending;
  resetReports();
  input?.dispose();
  ui?.dispose();
  game = undefined;
  last = 0;
  clock = new Clock();
  resize();
  try {
    const stage = pkg.targets.find(t => t.kind === 'stage');
    if (!stage?.code || !stage.className) throw new Error('Missing Canvas stage');
    const art = await loadArt(pkg);
    if (id !== pending) return;
    const style = pkg.artStyle ?? 'cartoon';
    ui = new Ui(root, style);
    input = new Input(canvas);
    beginStep();
    const Play = evaluateClass(stage.code, stage.className, 'Stage', { ...sandboxGlobals(), Stage }) as typeof Stage;
    game = new Play({ style, art, input, ui, tone });
    running = play;
    if (play) void audio?.resume().catch(() => {});
    game.start();
    game.render(ctx, 1);
    if (play) frame = requestAnimationFrame(draw);
    post({ type: 'status', state: play ? 'running' : 'idle' });
  } catch (error) {
    if (id !== pending) return;
    reportError(error, { phase: 'load', target: 'Stage' });
    stop();
  }
  post({ type: 'loaded' });
}

window.addEventListener('resize', resize);
window.addEventListener('keydown', e => {
  if (!e.repeat && e.key === 'Enter' && game?.ended) key('down', 'enter');
});
document.addEventListener('visibilitychange', () => { last = 0; input?.releaseAll(); });
for (const event of ['keydown', 'pointerdown']) window.addEventListener(event, () => {
  if (running && audio?.state === 'suspended') void audio.resume().catch(() => {});
});
const standalone = document.getElementById('amble-package');
if (standalone) void load(JSON.parse(standalone.textContent!), true);
else {
  forwardConsole();
  onEditorMessage(msg => {
    switch (msg.type) {
      case 'load': void load(msg.pkg, msg.start); break;
      case 'greenFlag': if (current) void load(current, true); break;
      case 'stop': stop(); break;
      case 'sound': sound(msg.on); break;
      case 'key': key(msg.phase, keyFromEvent(msg.key, msg.code)); break;
      case 'releaseKeys': input?.releaseAll(); break;
      case 'pointerUp': if (input) input.mouse.down = false; break;
      case 'snapshot': {
        const cover = document.createElement('canvas');
        cover.width = 480; cover.height = 360;
        cover.getContext('2d')!.drawImage(canvas, 0, 0, 480, 360);
        post({ type: 'snapshot', id: msg.id, dataUrl: cover.toDataURL('image/jpeg', 0.85) });
        break;
      }
    }
  });
  post({ type: 'hello' });
}
