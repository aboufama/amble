import { parse, type Node, type ObjectExpression } from 'acorn';

interface System {
  name: string;
  first: number;
  last: number;
  methods: string[];
}

/** Recover the boundaries of real JS declarations, including object systems
 * and classes. Never interpret a brace in a shader, string or comment as a
 * boundary. The original page remains the single source of truth. */
export function pageSystems(source: string): System[] {
  const out: System[] = [];
  let offset = 0, cursor = 0;
  for (const m of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/application\/json|importmap|\bsrc\s*=/i.test(m[1])) continue;
    const start = m.index! + 8 + m[1].length;
    offset += source.slice(cursor, start).split('\n').length - 1;
    cursor = start;
    const record = (node: Node, name: string, methods: string[]) => {
      if (!node.loc || node.loc.end.line === node.loc.start.line) return;
      out.push({ name, methods, first: offset + node.loc.start.line - 1, last: offset + node.loc.end.line - 1 });
    };
    const members = (obj: ObjectExpression) => obj.properties.flatMap(prop =>
      prop.type === 'Property' && prop.key.type === 'Identifier' &&
      (prop.method || prop.value.type === 'ArrowFunctionExpression' || prop.value.type === 'FunctionExpression') ? [prop.key.name] : []);
    try {
      const ast = parse(m[2], { ecmaVersion: 'latest', sourceType: /module/i.test(m[1]) ? 'module' : 'script', locations: true });
      for (const node of ast.body) {
        if (node.type === 'FunctionDeclaration' && node.id) record(node, node.id.name, []);
        if (node.type === 'ClassDeclaration' && node.id) record(node, node.id.name, node.body.body.flatMap(member =>
          member.type === 'MethodDefinition' && member.key.type === 'Identifier' ? [member.key.name] : []));
        if (node.type === 'VariableDeclaration') {
          for (const d of node.declarations) {
            if (d.id.type !== 'Identifier' || !d.init) continue;
            if (d.init.type === 'ObjectExpression') record(d, d.id.name, members(d.init));
            if (d.init.type === 'ArrowFunctionExpression' || d.init.type === 'FunctionExpression') record(d, d.id.name, []);
          }
        }
      }
    } catch { /* A page being repaired may be incomplete. Its lines are still usable. */ }
  }
  return out;
}
