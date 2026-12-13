import { parse } from 'acorn';
import { simple } from 'acorn-walk';
import { isPolish, polishFocus } from './quality';

const simulation = /\b(?:physics|physically (?:accurate|realistic)|rigid[ -]?bod(?:y|ies)|momentum|inertia|suspension|traction|friction|restitution|realistic gravity)\b/i;
const surfaces = /\b(?:platform(?:er|ing|s)?|terrain|slopes?|ground(?:ed|ing)?|landings?|side[ -]?scroll(?:ing|er)|jumps?|ramp[s]?|hills?|bounc\w*|wheels?|hovering|floating|sink(?:s|ing)?|skid\w*)\b/i;
const dynamics = /\b(?:suspension|wheels?|springs?|tires?|traction|torque|chassis|slopes?|hills?|terrain)\b/i;
const skip = /\b(?:no|without|disable|remove|skip|avoid|turn off|don't (?:want|use|add)) (?:the |any |realistic |accurate |complex |real )*(?:physics|gravity|momentum|friction|suspension|inertia)\b/gi;

export function wantsPhysics(words: readonly (string | undefined)[]) {
  return words.some(w => w && simulation.test(w.replace(skip, '')));
}

/** Keep ordinary first games on the original prompt. Add only the relevant
 * contact tools, including during edits and the corrective pass. */
export function motionGuide(words: readonly (string | undefined)[], prior: readonly string[] = []) {
  const ask = words.filter((w): w is string => !!w);
  const polish = prior.length && ask.length && ask.every(isPolish) ? polishFocus([...prior]).instruction : '';
  const context = [...prior, ...ask];
  const text = context.join(' ');
  const physical = wantsPhysics(context);
  if (!physical && !surfaces.test(text)) return polish;
  let guide = '\n2D motion. Use one world-space shape or height function for the visible surface, collision and contact effects. Keep pose scale and support points consistent across frames. Draw ground and shadows separately from actors. Sprite.bounds() returns visible {left,right,top,bottom} in stage pixels after size, pivot and rotation. For spawn or scripted support use sprite.placeOn(surfaceY,slope=0) at its x (slope = rise/run). Release on takeoff. Dynamic actors land through collisions. sprite.groundNormal() returns the support unit normal or null. Use fixedRotation for upright bodies and align:"bottom" to anchor a smaller hitbox. Velocity already advances position every tick. Give each axis one owner. Test approach, contact, leaving the edge and landing again.';
  if (physical) guide += ' Implement the requested physics in actual motion. Use dynamic addPhysics, mass, forces per tick and impulses on impact, or integrate an explicit physical state in seconds. Preserve momentum on release, resolve along contact normals, and let grip depend on support. Pitch, animation and feedback follow the solved motion. Check that changing a physical parameter changes play.';
  if (dynamics.test(text)) guide += ' For multiple support points, this.game.physics.cast(from,to,ignoreSprite) gives the first solid {point,normal,distance,owner} or null. Sample each support independently. sprite.applyForce(fx,fy,worldPoint) produces torque on a free body. For suspension use compression and relative speed, limit travel and apply no pull across a gap.';
  if (/\b(?:jump|platform|ledge)/i.test(text)) guide += ' For responsive jumps, sprite.jumpWith("space",600) on a dynamic actor buffers early presses and allows a short ledge grace. Use one jump handler.';
  return guide + polish;
}

/** Narrow negative check. A physical request answered only by constant steps
 * or key-to-position assignments cannot respond to momentum at all. An
 * unfamiliar solver, custom integration or engine body is left to play tests. */
export function missingDynamics(classes: readonly { source: string }[]): string | undefined {
  let direct = false, state = false;
  for (const { source } of classes) {
    try {
      simple(parse(source, { ecmaVersion: 'latest' }), {
        MemberExpression(node) {
          if (node.property.type === 'Identifier' &&
              /^(?:addPhysics|applyForce|applyImpulse|gravity|fallWithGravity|jumpWith|matter|arcade|velocity|setVelocity|setAcceleration|setGravity|integrate|simulate)$/.test(node.property.name)) state = true;
        },
        AssignmentExpression(node) {
          const lhs = node.left;
          if (lhs.type !== 'MemberExpression' || lhs.property.type !== 'Identifier') return;
          const name = lhs.property.name;
          if (name === 'x' || name === 'y') direct = true;
          else if (node.operator !== '=' || node.right.type === 'BinaryExpression') state = true;
        },
        CallExpression(node) {
          const expr = node.callee;
          if (expr.type === 'MemberExpression' && expr.property.type === 'Identifier' &&
              /^(?:setPosition|moveForward|moveSideways|moveTowards|walkWith|goTo)$/.test(expr.property.name)) direct = true;
        },
        BinaryExpression(node) {
          // e.g. a local scalar integrator, a custom spring or analytic motion
          if (node.operator === '*' && (node.left.type !== 'Literal' || node.right.type !== 'Literal')) state = true;
        },
      });
    } catch { return; } // Syntax checks own invalid programs.
    if (state) return;
  }
  if (direct) return 'Physics was requested but movement only changes positions. Implement evolving velocity, forces and contacts in the actual play loop. Preserve the controls and art.';
}
