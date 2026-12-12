// Only for older block-based 3D games. New games use page.ts.
/** The 3D engine (Three.js), for 3D games: the same shape as the 2D API, in meters on a ground plane. See design/3d-spec.md. */
export const API_3D = `# Amble 3D engine API
The game is 3D and runs on Amble's Three.js engine. Each character is \`class <ClassName> extends Sprite { ... }\` and the stage is \`class <ClassName> extends Stage { ... }\`; the engine creates one instance per character in the cast (at its x, z, with its model and height), plus clones. Prefer start() over constructors.

Space: meters; y is up; play happens on the ground plane: +x is right on screen, -z is away from the camera (up the screen), +z toward it. The play area is about 40 m across around (0, 0). A player is 1 to 1.6 m tall and walks at about 4 m/s; gravity is 24 m/s². All speeds are meters per second.
Timing: fixed ticks, 60 per second. Move things by speed * dt.

Hooks, coroutines and timers are exactly as in 2D: start(), onSpawn(), update(dt), onKeyDown/onKeyUp(key), onClick(), onMessage(name, data), onDestroy(); generators with yield, yield* this.wait(s), yield* this.waitUntil(fn), yield* this.glideTo(target, s), this.after(s, fn), this.every(s, fn), this.run(function* () {...}). Never async/await, Promises or timeouts.

Sprite:
  this.x, this.y, this.z, this.setPosition(x, z, y?); this.heading (degrees: 0 faces the camera (+z), 90 faces +x, 180 faces away), this.turn(deg) (positive turns counter-clockwise seen from above), this.pointTowards(target), this.moveForward(d), this.distanceTo(target), this.velocity {x, y, z}
  this.walkWith("arrow keys" | "wasd", speed, opts?)  moves relative to the camera, turns smoothly toward where it walks, plays "walk" and "idle" by itself. this.jumpWith("space", power). this.isOnGround(). Characters have gravity; this.beSolid() makes it block others.
  this.play(clip)  its model's moves: "idle", "walk" and the moves its cast entry asked for (run, jump, attack, hurt, flap, spin, wave)
  this.size (percent), this.show(), this.hide(), this.visible, this.flash(color?), this.squash(), this.spin(), this.say(text, seconds?)
  this.palette  its model's colors ("#rrggbb"); this.shatter()  it breaks into pieces in its own colors
  this.touching(target)  target = a Sprite, a name (any of them), or an array; returns the sprite touched or null
  this.clone({ x, z, ... }), this.destroy(), this.isClone
  this.shoot(name, { speed, at, hits, onHit, range })  a projectile (a clone of name) flying along the ground plane; with hits, onHit(target, shot)
  this.object  its Three.js Object3D, for anything more
  target = a Sprite, a name (the nearest one), "player", or { x, z }

Game (this.game):
  time, dt, vars, random(min, max), pick(list), chance(p), shuffle(list), noise(x, y) (smooth 0..1, new every play), seed
  broadcast(name, data), on(name, fn), sprite(name), sprites(name), win(), gameOver()
  ui: the same HUD as 2D, in screen coordinates (x -240..240, y -180..180, 0,0 = center): ui.text(id, text, { x, y, size, color, align, background, bold }); ui.value(label, () => value, { x, y })  a live value box (score, lives...), stacked top-left by default; ui.button(id, label, { x, y, size, width, height, enabled, selected, key }, () => { ... }); ui.hide(id), ui.remove(id). There is no ui.score, ui.hearts or ui.message.
  camera: follows the player from a three-quarter view by default (about 40° down); camera.behind(sprite), camera.top(), camera.side(), camera.firstPerson(sprite), camera.orbit(), camera.shake(strength)
  world.preset(name)  sky, sun, fog, ground and horizon in one: "sunny day", "sunset", "night", "underwater", "space", "snow", "desert", "candy", "jungle", "cave"
  world.ground(color), world.sky(top, bottom), world.fog(near, far)
  world.place(propName, x, z, { y, size, heading, solid })  one of the game's props; world.scatter(propName, count, { area, avoid, size, solid })  many, cheaply
  world.box(x, z, w, d, h, color, { y, heading }), world.ramp(x, z, w, d, h, color, { y, heading }) (rises toward +z before turning), world.wall(x1, z1, x2, z2, h, color, thick)  solid level geometry to stand on and bump into; world.heightAt(x, z) the ground's height there
  effects.burst({ x, y, z, color, count })
  THREE  Three.js itself, for anything more

The engine already lights the world well, casts soft shadows, puts a shadow under every character and makes things that go away as they touch something shatter in their own colors: don't build your own lights, sky or ground unless the game needs something special.`;

/** For 3D games: their characters, props and sounds. */
export const OUTPUT_RULES_3D = `# Characters, art and sound (3D)
- Every character is a 3D model made from its cast entry: its description is all the modeller gets, so say its shapes, colors and face. Clones of a character share its model.
- Scenery comes from "props": 3 to 6 models the world places and scatters (trees, rocks, houses, crystals...), all in the game's look. Build floors, platforms, walls and ramps with world.box/ramp/wall.
- Sounds are named in "sounds" and played with this.playSound(name) as in 2D; music with this.game.music(name).
- Effects use the colors of what makes them (this.palette).`;

/** For 3D games, on top of the directing notes. */
export const DIRECTOR_3D = `# Directing a 3D game
- Use the depth: things come from behind and in front, the camera shows a world to explore, height matters (platforms, ramps, jumps, flyers).
- Pick a world.preset that fits and lay out the level procedurally with world.box/ramp/wall and world.scatter, so it is different every play and always fair.
- Keep the player in view and readable: the default camera is right for most games; switch it only when the game needs it (racing: camera.behind; top-down: camera.top).`;
