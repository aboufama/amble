import { parse } from 'acorn';

/** A named, synchronous test of a game's own rules. It executes in the same
 * opaque frame as the game, never in the editor or through eval. Preserve its
 * source during polish so changing the test cannot hide a regression. */
export function gameCheck(page: string): string | undefined {
  if (!page.includes('ambleCheck')) return;
  for (const [, attrs, js] of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/application\/json|importmap|\bsrc\s*=/i.test(attrs) || !js.includes('ambleCheck')) continue;
    try {
      const ast = parse(js, { ecmaVersion: 'latest', sourceType: /module/i.test(attrs) ? 'module' : 'script' });
      for (const statement of ast.body) {
        if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'AssignmentExpression') continue;
        const left = statement.expression.left;
        if (left.type === 'MemberExpression' && left.object.type === 'Identifier' && left.object.name === 'window' &&
            left.property.type === 'Identifier' && left.property.name === 'ambleCheck') return js.slice(statement.start, statement.end);
      }
    } catch { /* checkPage handles syntax errors */ }
  }
}

/** Kept self-contained for injection into the hidden frame only. */
export function runGameCheck() {
  try {
    const check = (window as Window & { ambleCheck?: () => unknown }).ambleCheck;
    if (typeof check !== 'function') throw new Error('The check is missing.');
    const result = check();
    if (result !== true) throw new Error(typeof result === 'string' ? result : 'Return true on success, or a short failure description.');
  } catch (err) {
    console.error('Game rule failed. Fix the game, preserve the check. ' + String(err).slice(0, 340));
  }
}
