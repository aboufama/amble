export const COMMON_API = `# Amble engine API
The game is 2D and runs on Phaser 3 (3.90). Amble's API below covers most games; for anything more elaborate, use Phaser directly (see "Phaser" at the end).
Each sprite is \`class <ClassName> extends Sprite { ... }\`; the stage is \`class <ClassName> extends Stage { ... }\`. You never construct them: the engine creates one instance per sprite at its editor position/size/costume/visibility, plus any clones. Use the class names given in the project. Prefer start() over constructors (if you write a constructor it must be \`constructor(...a) { super(...a); ... }\`).

Space: the screen shows 480 x 360 pixels around the camera. Units are pixels; (0, 0) is the center of the starting view; +x right, +y up. Angles are degrees counter-clockwise (0 = facing right, 90 = up).
Timing: logic runs in fixed ticks, exactly 60 per second, identical on every computer. Move things by speed * dt.

Hooks (all optional):
  start()                 once when the game starts (original sprites and the stage; the stage's start() runs first)
  onSpawn()               in each clone/spawned copy right after it is created (clones don't run start())
  update(dt)              every tick, dt = 1/60 s. Never a generator. Also runs for hidden template sprites: use \`if (!this.isClone) return;\` when needed.
  onKeyDown(key), onKeyUp(key)   keys: "left", "right", "up", "down", "space", "enter", "shift", "a".."z", "0".."9"
  onClick()               this sprite was clicked/tapped (Stage: the background was clicked)
  onMessage(name, data)   any broadcast
  onCollide(other, info)  a physics contact began (both sides need addPhysics). other = a Sprite or "ground"; info = { normal, point, sensor }
  onDestroy()
  start, onSpawn, onKeyDown, onKeyUp, onClick, onMessage and onCollide may be generators (\`*start() {...}\`) to run as coroutines.

Coroutines (game clock): inside generators
  yield;                                  wait one tick
  yield* this.wait(seconds)
  yield* this.waitUntil(() => condition, timeoutSeconds?)     returns false on timeout
  yield* this.glideTo(target, seconds, ease?)                 ease: "linear" | "easeIn" | "easeOut" | "easeInOut" | "back" | "bounce" | "elastic"
  yield* this.tween(object, { prop: value, ... }, seconds, ease?)   e.g. yield* this.tween(this, { size: 150, opacity: 0 }, 0.4)
  yield* this.sayFor(text, seconds)
  yield* this.playSoundUntilDone(name)
  yield* this.broadcastAndWait(name, data?)
  const answer = yield* this.game.ask("What's your name?")
  this.run(function* () { ... })          start another coroutine (\`this\` is the sprite; stops when it's destroyed)
  this.after(seconds, fn), this.every(seconds, fn)   timers on the game clock; return { cancel() }
  Any loop that spans frames must \`yield\` each iteration. Never use async/await, Promises, setTimeout or setInterval.

Motion:
  this.x, this.y, this.setPosition(x, y); this.angle; this.rotationStyle = "all around" | "left-right" | "don't rotate"; this.flipX
  this.moveForward(d), this.moveSideways(d), this.turn(degrees), this.pointTowards(target), this.directionTo(target), this.distanceTo(target)
  this.moveTowards(target, step) -> true on arrival;  this.goTo(target)
  target = a Sprite, a sprite name (the nearest one), "mouse", "random", or { x, y }
  this.velocity  {x, y} in pixels/second. Works with or without physics (without physics the engine moves the sprite by velocity*dt each tick). Set parts (this.velocity.x = 200) or all (this.velocity = { x: 0, y: 300 }).
  this.touching("edge"), this.isOffStage(), this.keepOnStage(), this.bounceOffEdges() use the visible area.

Looks:
  this.costume = "name" (read: current costume name); this.costumes (names); this.nextCostume()
  this.animate(["walk1", "walk2"], fps = 8, loop = true) / this.animate() for all costumes; this.stopAnimation()
  this.visible, this.show(), this.hide(); this.size (percent, 100 = natural size); this.opacity (0..1); this.tint = "#ff8080" or null
  this.layer (higher draws in front), this.bringToFront(), this.sendToBack()
  this.say(text) (null/"" clears); yield* this.sayFor(text, seconds)
  this.image: the Phaser Image that draws the sprite (for Phaser effects, e.g. this.image.postFX.addGlow(0xffee88, 4))

Sensing:
  this.touching("SpriteName" | sprite | [list] | undefined) -> the touching Sprite or null. No physics needed; hidden sprites are ignored.
  this.touching("mouse") -> boolean
  this.game.input.isDown(key), .wasPressed(key) (went down this tick), .wasReleased(key), .axis("horizontal" | "vertical") -> -1..1 from arrow keys and WASD
  this.game.input.mouse -> { x, y, down, clicked (this tick), dx, dy, wheel }
  this.isOnGround() -> standing on something solid (needs physics)

Physics (Matter):
  this.addPhysics({ type: "dynamic" | "static" | "kinematic", shape: "box" | "circle" | "capsule", mass, friction, bounce, fixedRotation, gravity, sensor, damping, scale })
    dynamic: moved by physics. static: floors, walls, platforms. kinematic: moved by your code (set position or velocity), pushes dynamic bodies. sensor: detects overlaps only.
    Characters that must not tip over: fixedRotation: true. The collider matches the current costume and size (call addPhysics after setting size).
  this.velocity, this.applyImpulse(x, y), this.applyForce(x, y), this.removePhysics(), this.body (the Matter body)
  this.game.physics.gravity = { y: -1600 } (pixels/second², up is +; 1600 down by default); this.game.physics.raycast(from, to) -> the first sprite in the way or null
  Good numbers: walk 150-300 px/s, jump velocity 550-750, bullets 400-700 px/s.

Sprites and clones:
  this.clone(props?)  a copy of this sprite (copies position/look/fields, then runs its onSpawn). this.game.spawn("Name", { x, y, ... })  a new copy of any sprite (runs onSpawn). this.destroy()
  this.isClone, this.name, this.game.find("Name"), this.game.findAll("Name"), this.game.count("Name"), this.game.sprites
  Spawner pattern: the original is a hidden template: start() { this.hide(); this.every(1.5, () => this.clone({ x: this.random(-200, 200), visible: true })); } and clones act in onSpawn()/update().
  this.shoot("Name", { at, speed, hits, onHit, homing, range, lead, from }) -> the shot: a new copy of the sprite "Name" flies from this sprite toward \`at\` (a sprite, a sprite name (the nearest one showing), "mouse", { x, y } or a direction in degrees; this sprite's direction when left out) at \`speed\` px/s (default 500), facing where it flies, leading a moving target; \`homing\` (degrees per second) curves it after its target. With \`hits\` ("Slime" or a list) the first one it touches gets \`onHit(target, shot)\` and the shot is removed (return false to fly on). It is removed off screen or after \`range\` px. The "Name" sprite is a hidden template (\`start() { this.hide(); }\`) drawn pointing right.

Sound: this.playSound(name, { volume, pitch, loop }) -> { stop() }; yield* this.playSoundUntilDone(name); this.stopSounds(); this.game.music(name) loops music (null stops); this.game.stopAllSounds()

Ready-made behaviors (the exact blocks use these; you can too):
  this.walkWith(controls, speed)   the player steers this sprite from now on. controls: "arrow keys" | "left and right arrows" | "WASD" | "A and D" | "the mouse"; speed in steps (pixels) per second
  this.jumpWith(key, strength)     the key makes it jump when it stands on something (turns on gravity); strength in steps per second
  this.fallWithGravity(), this.beSolid()   gravity (the bottom of the screen is solid) / something others stand on

Variables: the author's variables "for all sprites" are this.game.vars["name"]; "for this sprite only" are this.vars["name"] (each copy has its own). this.game.lastAnswer is what the player typed at the last ask.

The game (this.game):
  vars: shared object for game-wide state (score, lives, level). Initialize it in the stage's start().
  time (seconds since start), dt, random(min, max) (integers if both are integers), pick(list), chance(p), shuffle(list), noise(x, y) (smooth 0..1: hills, caves, paths, patterns; new every play), seed, broadcast(name, data), on(name, fn)
  over(message?) / win(message?): show a banner and end the game (nothing after them runs). restart(), pause(), resume()
  ui.text(id, text, { x, y, size, color, align, background, bold })  on-screen text in screen coordinates (x -240..240, y -180..180, 0,0 = center). align is "center" by default (x is the middle of the text), or "left" / "right" (x is that edge). ui.hide(id), ui.remove(id)
  ui.value(label, () => value, { x, y })  a live value box (score, lives...), stacked top-left by default
  ui.button(id, label, { x, y, size, width, height, background, color, enabled, selected, key }, () => { ... })  a button the player clicks or taps; it lifts under the pointer and presses down. Call it again with the same id to update it (label, enabled, selected). enabled: false greys it out and ignores clicks (can't afford it yet); selected: true rings it (the tool or tower picked); key: a keyboard shortcut ("1", "q"...) shown in its corner. ui.remove(id) when it's gone.
  effects.burst({ x, y, color, count, speed, size, lifetime, gravity })  styled particle burst (defaults match the artwork and nearest sprite, override for deliberate effects)
  sprite.palette  the main colors of its drawing ("#rrggbb", most used first); sprite.shatter()  its picture breaks into pieces
  camera: follow(sprite, { smooth: 0.85, bounds: { minX, maxX, minY, maxY }, offsetX, offsetY }) for scrolling worlds; x, y, zoom (1 = normal); shake(strength in pixels (4 gentle, 12 strong), seconds); view() -> { left, right, top, bottom }; phaser (Phaser's camera: flash(ms, r, g, b), fade, postFX). The backdrop stays fixed behind everything.
  backdrop (get/set by name), nextBackdrop(), background = "#rrggbb" (color behind everything)
  The Stage class also has this.backdrop, this.backdrops, this.nextBackdrop().

# Phaser (for anything more elaborate)
this.game.scene is the Phaser.Scene the game runs in, and \`Phaser\` is a global. Use them freely for what the API above doesn't cover:
- Drawing: scene.add.graphics() (fillStyle, fillGradientStyle, fillRect, fillRoundedRect, fillCircle, lineStyle, strokePath...), scene.add.rectangle / ellipse / star / polygon, scene.add.text(x, y, text, style), scene.add.tileSprite (repeating backgrounds; scroll with tilePositionX), scene.add.image(x, y, sprite.image.texture.key) to reuse a costume.
- Particles: scene.add.particles(x, y, "amble-dot", { speed, lifespan, scale, alpha, tint, frequency, quantity, gravityY, follow: sprite.image... }) for rain, snow, sparkles, trails, fire, smoke. "amble-dot" uses the art style of this game. Tint from the object or scenery. Use normal blending except for light. To change an emitter later use only these: emitter.updateConfig({ ... }), setParticleSpeed(x, y), setParticleGravity(x, y), setFrequency(ms, quantity), setQuantity(n), explode(count, x, y), emitParticleAt(x, y, count), start(), stop(), setPosition(x, y), destroy().
- Effects (WebGL): sprite.image.postFX.addGlow(color, strength), addShadow(), addBloom(), addVignette(), addBlur(); camera.phaser.postFX.addVignette(...), addBloom(...), addColorMatrix().grayscale(); camera.phaser.flash(250), camera.phaser.fade(...).
- Tweens: scene.tweens.add({ targets, props or fields, duration (ms), ease: "Sine.easeInOut", yoyo, repeat: -1 }) for visual polish (pulsing, bobbing, color). Keep game logic and timing on Amble's clock (coroutines, this.after, this.every).
- Physics for your own shapes: scene.matter.add.rectangle(wx, wy, w, h, { isStatic: true }) for level geometry, slopes (scene.matter.add.fromVertices), constraints and chains (scene.matter.add.constraint, scene.matter.add.chain).
- Coordinates: Phaser objects use world pixels with y down and (0, 0) at the starting view's top left: worldX = x + 240, worldY = 180 - y for a stage point (x, y). Phaser rotation is in radians, clockwise.
- Depth: sprites draw at their layer (small numbers); setDepth(-10) puts your drawing behind the sprites (the backdrop is further back still) and setDepth(100) in front. setScrollFactor(0) pins something to the screen, setScrollFactor(0.3) makes a slow parallax layer.
- Speed: school laptops play this. Draw scenery once and then move it (a tileSprite's tilePosition, tweens, a few objects) instead of clearing and redrawing a Graphics every frame; use at most one camera post effect, and no blur; remove what leaves the screen.
- Everything you add is cleaned up when the game stops. No loading files or network: make art from shapes, graphics, particles and the costumes you have (or new assets).`;
