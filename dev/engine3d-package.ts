/**
 * A 3D game package built by hand, in the format builds produce (design/3d-spec.md): a hen who walks
 * with the arrows and jumps on boxes, a chick and a pig who wander, a fox who chases her, golden eggs
 * to collect (they break into pieces), and a farm of instanced props. `stress` adds characters and
 * props for the frame-time budget.
 */
import { instrumentTargetCode } from '../src/compiler/transform';
import { MODEL_EXAMPLE } from '../src/model3d/prompt';
import type { RunCostume, RunPackage, RunTarget } from '../src/player/protocol';

export const RECIPES = {
  Hen: `c body #fbf4e6 matte
c comb #e5383b matte
c beak #f4a259 matte
c eye #222222 shiny
c wing #eadcc4 matte
c tail #d9c6a5 matte
j body 0 0.34 0
j head 0 0.66 0.16 @body
j leg 0.12 0.3 0 mirror
j wing 0.27 0.54 0 @body mirror
torso ball 0 0.5 -0.02 0.62 0.54 0.72 body @body
chest ball 0 0.47 0.16 0.5 0.46 0.42 body @body
head ball 0 0.82 0.2 0.32 0.32 0.32 body @head
comb ball 0 1 0.2 0.07 0.14 0.18 comb @head
comb2 ball 0 0.96 0.09 0.06 0.1 0.11 comb @head
beak cone 0 0.8 0.4 0.1 0.13 0.09 beak @head rx=90
wattle ball 0 0.71 0.33 0.06 0.1 0.05 comb @head
eye ball 0.12 0.86 0.31 0.06 0.07 0.04 eye @head mirror
wing ball 0.29 0.5 -0.03 0.11 0.3 0.46 wing @wing mirror rz=-8
tail ball 0 0.66 -0.3 0.26 0.34 0.16 tail @body rx=-32
leg cyl 0.12 0.15 0.02 0.05 0.3 0.05 beak @leg mirror
foot box 0.12 0.02 0.08 0.14 0.04 0.2 beak @leg mirror round=0.4
a idle head rx 5 x0.5
a idle body y 0.01
a walk leg rx 38 alt
a walk body rz 5
a walk head z 0.03 x2
a walk body y 0.03 x2
a walk wing rz 14
a flap wing rz 55 x2
a jump wing rz 60
`,
  Chick: `c fluff #ffd23f matte
c beak #f79d3c matte
c eye #222222 shiny
c cheek #ffb3a7 matte
j body 0 0.1 0
j foot 0.1 0.12 0 mirror
j wing 0.3 0.45 0 @body mirror
body ball 0 0.44 0 0.72 0.7 0.68 fluff @body
tuft cone 0.02 0.84 0 0.1 0.18 0.1 fluff @body rz=14
beak cone 0 0.46 0.37 0.12 0.14 0.1 beak @body rx=90
eye ball 0.14 0.57 0.3 0.08 0.1 0.05 eye @body mirror
cheek ball 0.22 0.45 0.27 0.09 0.05 0.04 cheek @body mirror
wing ball 0.34 0.4 0 0.1 0.26 0.3 fluff @wing mirror rz=-20
foot box 0.1 0.03 0.08 0.14 0.05 0.18 beak @foot mirror round=0.4
a idle body s 0.03
a walk foot rx 32 alt
a walk body rz 8
a walk body y 0.04 x2
a walk wing rz 25 x2
`,
  Fox: `c fur #e8742a matte
c cream #fff1dc matte
c dark #3b2b25 matte
c eye #1a1a1a shiny
j body 0 0.45 0
j head 0 0.62 0.3 @body
j leg 0.12 0.34 0.2 mirror
j hind 0.12 0.34 -0.2 mirror
j tail 0 0.52 -0.3 @body
torso ball 0 0.5 -0.02 0.38 0.36 0.78 fur @body
belly ball 0 0.43 0.03 0.28 0.2 0.5 cream @body
head ball 0 0.68 0.42 0.32 0.3 0.3 fur @head
snout cone 0 0.63 0.61 0.15 0.22 0.13 cream @head rx=90
nose ball 0 0.64 0.72 0.06 0.05 0.05 dark @head
ear cone 0.09 0.88 0.4 0.12 0.18 0.06 fur @head mirror rz=-14
earin cone 0.09 0.87 0.42 0.06 0.11 0.02 dark @head mirror rz=-14
eye ball 0.08 0.72 0.55 0.05 0.06 0.03 eye @head mirror
cheek ball 0.1 0.61 0.5 0.13 0.11 0.13 cream @head mirror
leg cyl 0.12 0.17 0.2 0.08 0.34 0.08 dark @leg mirror
hind cyl 0.12 0.17 -0.2 0.08 0.34 0.08 dark @hind mirror
tail ball 0 0.56 -0.5 0.22 0.22 0.46 fur @tail rx=-24
tailtip ball 0 0.64 -0.7 0.15 0.15 0.18 cream @tail
a idle tail ry 14
a idle head rx 3 x0.5
a walk leg rx 32 alt
a walk hind rx -32 alt
a walk tail ry 20
a walk body y 0.025 x2
a attack head rx -25
`,
  Pig: `c pink #f6a9b9 matte
c pink2 #ee8aa3 matte
c eye #222222 shiny
j body 0 0.3 0
j leg 0.16 0.22 0.18 mirror
j hind 0.16 0.22 -0.18 mirror
j head 0 0.5 0.3 @body
torso ball 0 0.45 0 0.64 0.54 0.82 pink @body
head ball 0 0.56 0.38 0.44 0.4 0.36 pink @head
snout cyl 0 0.52 0.58 0.2 0.1 0.16 pink2 @head rx=90
nostril ball 0.04 0.52 0.63 0.03 0.04 0.02 eye @head mirror
eye ball 0.11 0.64 0.52 0.05 0.06 0.03 eye @head mirror
ear cone 0.15 0.76 0.34 0.13 0.15 0.06 pink2 @head mirror rz=-35 rx=20
leg cyl 0.16 0.11 0.18 0.11 0.22 0.11 pink @leg mirror
hind cyl 0.16 0.11 -0.18 0.11 0.22 0.11 pink @hind mirror
tail tube 0 0.52 -0.4 0,0.06,-0.06 0.05,0.06,0 r=0.03>0.02 pink2 @body
a idle head rx 4 x0.5
a walk leg rx 28 alt
a walk hind rx -28 alt
a walk body y 0.02 x2
`,
  Egg: `c gold #ffc23c shiny
c shine #fff6c4 glow
egg lathe 0 0.02 0 0,0 0.22,0.06 0.3,0.25 0.28,0.5 0.18,0.72 0,0.82 gold
spark ball 0.12 0.6 0.18 0.06 0.12 0.04 shine
`,
};

export const PROPS = {
  Tree: `c trunk #8d5a3b matte
c leaves #5aa84a matte
c leaves2 #78c35c matte
trunk cyl 0 0.25 0 0.14 0.5 0.14 trunk
crown ball 0 0.66 0 0.62 0.54 0.62 leaves
crown2 ball 0.14 0.84 0.08 0.42 0.38 0.42 leaves2
crown3 ball -0.16 0.76 -0.1 0.4 0.36 0.4 leaves
`,
  Pine: `c trunk #7a4b2f matte
c pine #2f7d55 matte
c pine2 #3f9a66 matte
trunk cyl 0 0.1 0 0.1 0.2 0.1 trunk
c1 cone 0 0.36 0 0.62 0.42 0.62 pine
c2 cone 0 0.6 0 0.48 0.38 0.48 pine2
c3 cone 0 0.84 0 0.32 0.32 0.32 pine
`,
  Rock: `c rock #a3a8ad matte
c rock2 #bfc4c8 matte
r1 ball 0 0.3 0 1 0.6 0.82 rock
r2 ball 0.32 0.22 0.22 0.56 0.44 0.5 rock2
r3 ball -0.3 0.16 0.18 0.4 0.3 0.36 rock
`,
  Flower: `c stem #4f9d3a matte
c petal #ff7aa2 matte
c mid #ffd54f matte
stem cyl 0 0.3 0 0.05 0.6 0.05 stem
petals ball 0 0.62 0 0.42 0.1 0.42 petal
mid ball 0 0.66 0 0.16 0.09 0.16 mid
leaf ball 0.09 0.25 0 0.18 0.04 0.08 stem rz=30
`,
  Bush: `c bush #4f9a40 matte
c bush2 #66b450 matte
b1 ball 0 0.35 0 0.8 0.66 0.74 bush
b2 ball 0.34 0.28 0.1 0.54 0.5 0.52 bush2
b3 ball -0.32 0.26 -0.06 0.5 0.46 0.5 bush2
b4 ball 0.04 0.56 0.06 0.44 0.4 0.42 bush2
`,
  Mushroom: `c stem #f4ead2 matte
c red #e5383b matte
c dot #ffffff matte
stem cyl 0 0.22 0 0.24 0.44 0.24 stem
cap lathe 0 0.38 0 0.44,0 0.42,0.12 0.32,0.26 0.12,0.34 0,0.36 red
dot ball 0.22 0.6 0.14 0.1 0.05 0.1 dot mirror
dot2 ball 0 0.73 0.02 0.12 0.04 0.12 dot
dot3 ball 0.05 0.6 -0.26 0.1 0.05 0.1 dot
`,
  Fence: `c wood #c8925a matte
post box 0 0.4 0 0.12 0.8 0.12 wood round=0.3 mirror
post2 box 0.9 0.4 0 0.12 0.8 0.12 wood round=0.3 mirror
rail box 0 0.55 0 1.9 0.1 0.06 wood round=0.3
rail2 box 0 0.3 0 1.9 0.1 0.06 wood round=0.3
`,
};

const level = (stress: boolean, preset = 'sunny day', view = '') => `class Farm extends Stage {
  start() {
    const w = this.game.world;
    w.preset(${JSON.stringify(preset)});
    ${view ? `this.game.camera.${view}(this.game.sprite('Hen'));` : ''}
    w.box(4, -3, 2, 2, 0.8);
    w.box(6.6, -3, 2, 2, 1.6);
    w.box(6.6, -6, 2.4, 2.4, 2.4, '#e3c08f');
    w.ramp(-5, -1.5, 2.2, 4, 1.4);
    w.box(-5, -4.6, 3, 2.2, 1.4);
    w.wall(-10, 6, -4, 6, 0.6, '#c8925a', 0.25);
    w.place('Mushroom', 2.5, 2.4, { size: 70 });
    w.place('Mushroom', 3.3, 2.0, { size: 45 });
    w.place('Fence', -7, 6.6, { size: 60 });
    ${stress
      ? `w.scatter('Tree', 70, { area: 30, avoid: 6 });
    w.scatter('Pine', 50, { area: 34, avoid: 8 });
    w.scatter('Rock', 40, { area: 26, avoid: 4 });
    w.scatter('Flower', 100, { area: 18, avoid: 2 });
    w.scatter('Bush', 40, { area: 24, avoid: 4 });`
      : `w.scatter('Tree', 22, { area: 30, avoid: 9 });
    w.scatter('Pine', 18, { area: 34, avoid: 12 });
    w.scatter('Rock', 10, { area: 26, avoid: 6 });
    w.scatter('Flower', 50, { area: 16, avoid: 2.5 });
    w.scatter('Bush', 14, { area: 22, avoid: 5 });`}
    this.game.vars.eggs = 0;
    this.game.vars.bumps = 0;
    this.game.ui.value('Eggs', () => this.game.vars.eggs);
    this.every(1, () => {
      if (this.game.count('Egg') < 7) this.game.spawn('Egg', { x: this.random(-8, 8) + Math.random(), z: this.random(-8, 6) + Math.random() });
    });
  }
}`;

const hen = `class Hen extends Sprite {
  start() {
    this.walkWith('arrows and WASD', 4.5);
    this.jumpWith('space', 8.5);
    this.say('Cluck!', 2);
  }
  update() {
    const egg = this.touching('Egg');
    if (egg) {
      egg.destroy();
      this.game.vars.eggs++;
      this.squash(0.18);
    }
    window.__hen = { x: this.x, y: this.y, z: this.z, onGround: this.isOnGround(), heading: this.heading, eggs: this.game.vars.eggs, bumps: this.game.vars.bumps };
  }
}`;

const fox = `class Fox extends Sprite {
  start() { this.speed = 2.3; this.tired = false; }
  update(dt) {
    const hen = this.game.sprite('Hen');
    if (!hen || this.tired) return;
    if (this.distanceTo(hen) > 0.8) {
      this.pointTowards(hen);
      this.moveForward(this.speed * dt);
    }
    if (this.touching(hen)) {
      this.tired = true;
      this.play('attack');
      hen.flash('#ff6b6b');
      hen.squash(0.35);
      this.game.camera.shake(0.15, 0.25);
      this.game.vars.bumps++;
      this.say('Gotcha!', 1);
      this.after(2, () => { this.tired = false; });
    }
  }
}`;

const wanderer = (name: string, speed: number) => `class ${name} extends Sprite {
  start() {
    this.goal = { x: this.x, z: this.z };
    this.every(2.2, () => { this.goal = { x: this.x + this.random(-3, 3) + Math.random(), z: this.z + this.random(-3, 3) + Math.random() }; });
  }
  update(dt) {
    const d = Math.hypot(this.goal.x - this.x, this.goal.z - this.z);
    if (d > 0.3) { this.pointTowards(this.goal); this.moveForward(${speed} * dt); }
  }
}`;

const egg = `class Egg extends Sprite {
  start() { this.gravity = false; this.y = 0.35; }
  onSpawn() { this.gravity = false; this.y = 0.35; }
  update(dt) {
    this.turn(110 * dt);
    this.y = 0.35 + Math.sin(this.game.time * 3 + this.id) * 0.1;
  }
}`;

function compiled(source: string, kind: 'sprite' | 'stage'): { className: string | null; code: string } {
  const r = instrumentTargetCode(source, kind);
  if (r.errors.length) throw new Error(r.errors.join('\n'));
  return { className: r.className, code: r.runSource };
}

const model = (name: string, text: string, height: number): RunCostume => ({ kind: 'model', name, model: text, width: height, height });

const target = (t: Partial<RunTarget> & { name: string; kind: RunTarget['kind'] }): RunTarget => ({
  className: null, code: null, costumes: [], sounds: [], costumeNumber: 1, x: 0, y: 0, z: 0, size: 100,
  direction: 0, visible: true, rotationStyle: 'all around', layerOrder: 1, ...t,
});

const recipeOf = (name: string) => (name === 'Example' ? MODEL_EXAMPLE : (RECIPES[name as keyof typeof RECIPES] ?? ''));

const sprite = (name: string, source: string, x: number, z: number, height: number, extra: Partial<RunTarget> = {}): RunTarget =>
  target({ name, kind: 'sprite', ...compiled(source, 'sprite'), costumes: [model(name.toLowerCase(), recipeOf(name), height)], x, z, height, ...extra });

/** The farm. `stress`: 10 characters and 300 props. `broken`: the pig's model is unreadable (the stand-in shows). */
export function farmPackage(opts: { stress?: boolean; broken?: boolean; preset?: string; view?: string } = {}): RunPackage {
  const stress = Boolean(opts.stress);
  const stage = target({
    name: 'Stage',
    kind: 'stage',
    ...compiled(level(stress, opts.preset, opts.view), 'stage'),
    costumes: [
      model('Tree', PROPS.Tree, 3.2),
      model('Pine', PROPS.Pine, 4),
      model('Rock', PROPS.Rock, 0.9),
      model('Flower', PROPS.Flower, 0.45),
      model('Bush', PROPS.Bush, 0.9),
      model('Mushroom', PROPS.Mushroom, 0.8),
      model('Fence', PROPS.Fence, 1.1),
    ],
  });
  const targets: RunTarget[] = [
    stage,
    sprite('Hen', hen, 0, 1.5, 0.9, { direction: 0 }),
    sprite('Chick', wanderer('Chick', 1.4), 1.6, 3.2, 0.45, { direction: 30 }),
    sprite('Pig', wanderer('Pig', 1.1), -2.6, 2.2, 0.85, { direction: -40, ...(opts.broken ? { costumes: [model('pig', 'nothing here', 0.85)] } : {}) }),
    sprite('Fox', fox, 5.5, 4.5, 1.0, { direction: -120 }),
    sprite('Egg', egg, -1.2, -1.2, 0.4),
  ];
  if (stress) {
    for (let i = 0; i < 6; i++) {
      const name = ['Chick', 'Pig', 'Chick', 'Pig', 'Chick', 'Pig'][i];
      targets.push({ ...sprite(name, wanderer(`${name}${i}`, 1.2), -6 + i * 2.4, -2 + (i % 2) * 3, name === 'Pig' ? 0.85 : 0.45), name: `${name} ${i + 1}` });
    }
  }
  return { mode: '3d', title: stress ? 'Farm (stress)' : 'Farm', targets };
}

/** Every model in a row, still, with a fixed camera (for looking at models). `turn`: their heading. */
export function galleryPackage(turn = 20, names: string[] = ['Example', ...Object.keys(RECIPES)], clip = ''): RunPackage {
  const still = `class Still extends Sprite { start() { this.heading = ${turn}; ${clip ? `this.play('${clip}', 1000);` : ''} } }`;
  const stage = target({
    name: 'Stage',
    kind: 'stage',
    ...compiled(`class Show extends Stage { start() { this.game.camera.place({ x: 0, y: 2.4, z: 6.4 }, { x: 0, y: 0.45, z: 0 }); } }`, 'stage'),
  });
  const targets = names.map((n, i) => {
    const t = sprite(n, still.replace('Still', `Still${i}`), (i - (names.length - 1) / 2) * 1.5, 0, n === 'Egg' ? 0.5 : 1, { direction: turn });
    return t;
  });
  return { mode: '3d', title: 'Gallery', targets: [stage, ...targets] };
}

/** Any recipes (name -> text) in a row, still, with a fixed camera: models from the artist, for looking at them in the engine. */
export function recipeGallery(recipes: Record<string, string>, turn = 25, clip = ''): RunPackage {
  const names = Object.keys(recipes);
  const stage = target({
    name: 'Stage',
    kind: 'stage',
    ...compiled(`class Show extends Stage { start() { this.game.camera.place({ x: 0, y: ${(1.6 + names.length * 0.35).toFixed(2)}, z: ${(3 + names.length * 0.9).toFixed(2)} }, { x: 0, y: 0.5, z: 0 }); } }`, 'stage'),
  });
  const targets = names.map((n, i) =>
    target({
      name: n,
      kind: 'sprite',
      ...compiled(`class Still${i} extends Sprite { start() { this.heading = ${turn}; ${clip ? `this.play('${clip}', 1000);` : ''} } }`, 'sprite'),
      costumes: [model(n, recipes[n], 1)],
      x: (i - (names.length - 1) / 2) * 1.4,
      z: 0,
      height: 1,
      direction: turn,
    }),
  );
  return { mode: '3d', title: 'Recipes', targets: [stage, ...targets] };
}
