import type { AnyNode, Node, Program } from 'acorn';
import { ancestor } from 'acorn-walk';
import { isReference, patternNames } from './lint';

const functionScope = /^(?:Program|FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
const lexicalScope = /^(?:Program|BlockStatement|ForStatement|ForInStatement|ForOfStatement|SwitchStatement|StaticBlock)$/;

/** A patch can move a declaration into an if branch and leave a reference in
 * a rare reward path. Look only for names declared in this very module that
 * escaped their block. Unknown globals and additional scripts are left alone. */
export function escapedBinding(tree: Program, source: string, offset: number) {
  const bindings = new Map<string, Set<Node>>();
  const bind = (scope: Node, pattern: Node) => {
    const names = new Set<string>();
    patternNames(pattern, names);
    for (const name of names) {
      if (!bindings.has(name)) bindings.set(name, new Set());
      bindings.get(name)!.add(scope);
    }
  };
  function outer(path: AnyNode[], kind: RegExp) {
    for (let i = path.length - 2; i > 0; i--) if (kind.test(path[i].type)) return path[i];
    return path[0];
  }
  ancestor(tree, {
    ImportDeclaration(n) { for (const s of n.specifiers) bind(tree, s.local); },
    Function(n, _, path) {
      if (n.type !== 'ArrowFunctionExpression' && n.id) bind(n.type === 'FunctionDeclaration' ? outer(path, lexicalScope) : n, n.id);
      for (const p of n.params) bind(n, p);
    },
    VariableDeclaration(n, _, path) {
      const scope = outer(path, n.kind === 'var' ? functionScope : lexicalScope);
      for (const decl of n.declarations) bind(scope, decl.id);
    },
    ClassDeclaration(n, _, path) { if (n.id) bind(outer(path, lexicalScope), n.id); },
    ClassExpression(n) { if (n.id) bind(n, n.id); },
    CatchClause(n) { if (n.param) bind(n, n.param); },
  });
  let problem: string | undefined;
  ancestor(tree, {
    Identifier(n, _, path) {
      const scopes = bindings.get(n.name);
      if (problem || !scopes || scopes.has(tree) || path.some(p => scopes.has(p))) return;
      const parent = path.at(-2);
      if (!isReference(n, parent) || (parent?.type === 'UnaryExpression' && parent.operator === 'typeof')) return;
      if (n.name === 'arguments' || n.name in globalThis) return;
      const line = offset + source.slice(0, n.start).split('\n').length;
      problem = '[line ' + line + '] ' + n.name + ' is declared in another scope. Make its value available to every branch that uses it.';
    },
  });
  return problem;
}
