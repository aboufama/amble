/** The 3D player with a hand-built farm (open /dev/engine3d-test.html in `npm run dev`; e2e/engine3d.spec.ts drives it). */
import { PlayerHost } from '../src/player/host';
import { farmPackage, galleryPackage, recipeGallery } from './engine3d-package';

const log = document.getElementById('log')!;
const write = (s: string) => {
  log.textContent += s + '\n';
};
const w = window as unknown as Record<string, unknown>;
const events: unknown[] = [];
w.__events = events;
const host = new PlayerHost(document.getElementById('stage')!, {
  onState: (s) => {
    write('state: ' + s);
    events.push({ state: s });
  },
  onLoaded: () => {
    write('loaded');
    events.push({ loaded: true });
  },
  onError: (e) => {
    write('ERROR ' + JSON.stringify(e));
    events.push({ error: e });
  },
  onLog: (l, m) => {
    write(`[${l}] ${m}`);
    events.push({ log: m, level: l });
  },
});
w.__host = host;
w.__farm = farmPackage;
w.__recipes = recipeGallery;
w.__pkgs = { farm: farmPackage(), stress: farmPackage({ stress: true }), broken: farmPackage({ broken: true }), gallery: galleryPackage(20), side: galleryPackage(90), back: galleryPackage(160), walk: galleryPackage(60, undefined, 'walk') };
document.getElementById('load')!.onclick = () => host.load(farmPackage(), false);
document.getElementById('stress')!.onclick = () => host.load(farmPackage({ stress: true }), false);
document.getElementById('go')!.onclick = () => host.greenFlag();
document.getElementById('stop')!.onclick = () => host.stop();
