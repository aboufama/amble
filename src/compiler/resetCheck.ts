import type { Node, Program } from 'acorn';
import { simple } from 'acorn-walk';

/** A startup trial won't normally reach a reward or a boss fight. Look for a
 * computed condition that went unused, then was re-evaluated just after its
 * inputs were cleared. Advisory only. Don't rewrite user code from a heuristic. */
export function resetWarning(tree: Program, source: string, lineOffset: number): string | undefined {
  const text = (node: Node) => source.slice(node.start, node.end);
  let warning: string | undefined;
  simple(tree, {
    BlockStatement(block) {
      for (const [i, stmt] of block.body.entries()) {
        if (warning || i + 2 >= block.body.length) return;
        if (stmt.type !== 'VariableDeclaration' || stmt.kind !== 'const') continue;
        const reset = block.body[i + 1], use = block.body[i + 2];
        if (reset.type !== 'IfStatement' || reset.alternate || reset.consequent.type !== 'BlockStatement') continue;
        const last = reset.consequent.body.at(-1);
        if (last?.type !== 'ExpressionStatement') continue;
        const cleared = new Set<string>();
        let expr = last.expression;
        while (expr.type === 'AssignmentExpression' && expr.operator === '=') {
          cleared.add(text(expr.left));
          expr = expr.right;
        }
        if (!cleared.size || expr.type !== 'Literal' || (expr.value !== 0 && expr.value !== false && expr.value !== null)) continue;
        for (const { id, init } of stmt.declarations) {
          if (id.type !== 'Identifier' || !init || !['BinaryExpression', 'LogicalExpression'].includes(init.type)) continue;
          const condition = text(init);
          if (!text(use).includes(condition)) continue;
          let read = false, repeated = false, used = false;
          simple(init, {
            Identifier(n) { if (cleared.has(n.name)) read = true; },
            MemberExpression(n) { if (cleared.has(text(n))) read = true; },
          });
          if (!read) continue;
          simple(use, {
            BinaryExpression(n) { if (text(n) === condition) repeated = true; },
            LogicalExpression(n) { if (text(n) === condition) repeated = true; },
          });
          simple(block, { Identifier(n) { if (n.name === id.name) used = true; } });
          if (repeated && !used) {
            const line = lineOffset + source.slice(0, use.start).split('\n').length;
            warning = '[line ' + line + '] Possible invalid condition after reset. ' + condition.slice(0, 120) +
              ' repeats after its inputs were cleared. Use the saved value ' + id.name + ' if the action depends on the original state.';
            return;
          }
        }
      }
    },
  });
  return warning;
}
