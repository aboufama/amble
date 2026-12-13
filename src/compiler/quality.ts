/** The words for a capability cost context too. Show only the interfaces
 * already in use, or relevant to the requested change. */
const api = {
  look: "amble/1/look: import {mouseLook}. Once during setup create const look=mouseLook(renderer.domElement,camera). Click canvas to capture, Escape releases. With a menu call look.enable(false), then look.enable(true) and look.lock() inside Play's click. No automatic capture. The module owns camera rotation (yaw/pitch in radians) and consumes the capture click. Move relative to look.yaw. Aim along camera.getWorldDirection(dir) from the center reticle. Use look.take() for a press or look.down for hold. Keep one camera, no competing lookAt, mouse handlers or frame scaling. If look.fallback, allow drag to look and a keyboard action. Restore orientation via look.aim(yaw,pitch), dispose once on teardown.",
  core: "amble/1/core: fixed(step,draw,hz=60,maxSteps=8) returns {frame,reset()}. Pass .frame directly to renderer.setAnimationLoop. step(dtSeconds) owns input, simulation and effects. draw(alpha0to1) interpolates previous/current poses and renders once. controls({left:['KeyA','ArrowLeft'],...}) returns {down(action),take(action),axis(negative,positive),clear(),dispose()}. take consumes one press. Clear on replay. random(seed) returns a seeded RNG function. Use separate streams for levels and effects.",
  motion: "amble/1/motion: spring(initial,rate=12) returns {step(target,dt),snap(value)} returning scalar position. One per axis. damp(value,target,rate,dt) returns a number. sweep(from,to,center,half) uses {x,y,z}, returns null or first {t,nx,ny,nz} along a segment vs axis-aligned box. Expand half extents by mover size.",
  particles: "amble/1/particles: particles(scene,{colors:[hex,...],capacity:256,life:.6,size:.12,speed:2,gravity:-6,spin:4,geometry?,material?,random?}) creates one instanced batch. Use your art's geometry and palette. Call pool.burst(position,count,optionalVelocity), pool.step(dt) each simulation tick, pool.draw() once before render, pool.clear() on replay. Optional const wake=pool.trail(particlesPerSecond); wake.step(position,dt); wake.reset(). Positions and velocities are {x,y,z}.",
  rig: "amble/1/rig: twoBone(hip,knee,ankle) for consecutive unscaled THREE.Group joints with nonzero bone lengths. Create once per limb. After posing, .solve(worldTarget,worldBendHint,weight=1) aims tip at target with no stretching. Both points are THREE.Vector3. footPlant(maxDrift=.55) per foot: .sample(worldAnkleGoal,inStance,weight=1) returns a reusable position held at contact. .reset() on teleport. Sample floor underfoot, drive phase by distance, release in air, rotate ankle separately. Use same solver for hands.",
  rigid: "amble/1/rigid: only for actual rigid bodies, joints or stacks. const {R,world,step,dispose}=await physics({x:0,y:-9.81,z:0}); R is Rapier 3D, world is R.World. Create bodies and colliders once. step(dt) every fixed tick. Read transforms for rendering. Use CCD selectively. Dispose on teardown.",
};

type Tool = keyof typeof api;
const capabilities: [Tool, RegExp][] = [
  ['look', /\b(?:first[ -]?person|(?:an?|make|build|create) fps|fps (?:game|shooter|controls?)|(?:lock|capture) (?:the |my )?(?:mouse|cursor|pointer)|pointer[ -]?lock|mouse[ -]?(?:look|aim|lock)|(?:look|aim)(?: around)? (?:using|with) (?:the |my )?mouse|mouse to (?:look|aim))\b/i],
  ['rig', /\b(?:ik|inverse kinematics|skeletal animation|foot[ -]?(?:plant\w*|lock\w*|slid\w*)|feet (?:slide|sliding|slip|skate|plant\w*)|plant(?:ed|ing)? (?:the |its |their )?feet|rigging|rigged)\b/i],
  ['rigid', /\b(?:rigid[ -]?bod\w*|rapier|ragdoll|(?:physics |hinge )joints?|tumbling (?:boxes|crates|blocks)|stack(?:ing)? (?:boxes|crates|blocks)|chain reaction)\b/i],
  ['particles', /\b(?:particle\w*|confetti|embers?|sparks?|fireworks?|dust trails?|exhaust plume|water splashes)\b/i],
  ['motion', /\b(?:spring camera|camera (?:follow|smoothing|lag|shake)|smooth (?:the )?camera|swept collisions?|tunneling|damping|grounding)\b/i],
  ['core', /\b(?:frame ?rate|fixed[ -]step|input lag|dropped frames|stutter\w*|deterministic|open[ -]world)\b/i],
];

/** Two short references at most. Existing dependencies remain available
 * even when an unrelated change has no need for their API descriptions. */
export function runtimeGuide(ask: string, page = '') {
  const known = new Set([...page.matchAll(/['"]amble\/1\/([a-z]+)['"]/g)].map(m => m[1]));
  const requested = capabilities.filter(([, pattern]) => pattern.test(ask)).map(([name]) => name);
  const used = (Object.keys(api) as Tool[]).filter(name => known.has(name));
  const show = [...new Set([...requested, ...used])].slice(0, 2);
  if (!show.length) return '';
  return '\nOptional ES modules. Use only if helpful. Keep working imports and existing systems.\n' +
    show.map(key => api[key]).join('\n');
}

// Only an open-ended refinement is constrained. Explicit creative requests
// like "make it better by adding a track editor" must retain author control.
export function isPolish(ask: string) {
  return /^(?:please )?(?:(?:make|polish|improve|refine|tighten|upgrade|enhance|perfect|smooth|push)(?: (?:it|this|the|my|our|that|whole|game|overall|even|more|much|way|really|a|lot|feel|look|and|play|better|good|great|awesome|amazing|fun|professional|polished|quality|again|further|up|please|now|smoother|satisfying|best|possible|indie|experience|gameplay))*|keep (?:going|improving|pushing)(?: it)?)$/i.test(ask.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' '));
}

const lenses = [
  ['input response, stopping and recovery', 'input keydown velocity update ride jump friction recovery'],
  ['fair contacts, readable anticipation and difficulty', 'collision contact overlap hit safe obstacle damage'],
  ['framing, contrast and motion readability', 'camera follow position render visibility light'],
  ['restraint and timing in existing sound and visual feedback', 'audio effect sound burst impact cooldown'],
  ['pacing, mastery, reward and replay', 'score reward progress level finish replay reset'],
] as const;

export function polishFocus(previous: string[]) {
  const [focus, query] = lenses[previous.filter(isPolish).length % lenses.length];
  return {
    query,
    instruction: '\nRefinement only. Inspect ' + focus + ' first. Identify a real weakness in the current play loop. Fix the most important one in place, including the related feedback and tuning. If that area already works, choose a stronger improvement elsewhere. Remove distraction where useful. Preserve mastery, story and all earned outcomes. Preserve every engine import and use it. No new mechanics, systems, controls, panels, currencies, counters or decorative effects. Do not restyle the game. Aim for a clearer difference between a beginner action and a skillful one. Keep earned feedback visible long enough to read. Never inflate scores or make mastery automatic. Never increase density as a proxy for quality. Keep unrelated systems and the author’s style intact.',
  };
}

/** A conservative check independent of taste. Avoid counting tag names inside
 * scripts and preserve explicitly requested UI changes outside polish mode. */
export function polishRegression(before: string, after: string): string | undefined {
  // A polish request is never authorization to replace a shared engine
  // capability with generated per-game implementations (or add a heavy one).
  const dependencies = (s: string) => [...new Set(s.match(/amble\/1\/[a-z]+/g))].sort().join(',');
  if (dependencies(before) !== dependencies(after)) return 'Keep the existing engine imports. Refine how they are used instead of adding or rewriting systems.';
  const count = (s: string) => {
    const markup = s.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    return [
      (markup.match(/<(?:button|select|input|textarea|a|details)\b/gi) ?? []).length,
      (markup.match(/<(?:div|span|p|section|article|aside|nav|dialog|output|meter|progress|header|footer|h[1-6])\b/gi) ?? []).length,
      (markup.match(/<canvas\b/gi) ?? []).length,
      new Set(s.match(/\b(?:Key[A-Z]|Arrow(?:Up|Down|Left|Right)|Space|Enter|Digit\d)\b/g)).size,
    ];
  };
  const prior = count(before), next = count(after);
  const index = next.findIndex((n, i) => n > prior[i]);
  if (index >= 0) return 'Polish added ' + ['controls', 'interface elements', 'canvases', 'keyboard bindings'][index] + '. Improve the existing game in place.';
}
