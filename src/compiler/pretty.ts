/**
 * Readable JavaScript for "Look inside": code written on one long line (as some shipped games were)
 * gets a line per statement and indented blocks. Strings, template literals and comments are left
 * as they are. Code that already has lines is returned unchanged.
 */
export function prettyJs(code: string, indent = '  '): string {
  const lines = code.split('\n');
  if (Math.max(0, ...lines.map((l) => l.length)) <= 160) return code;
  let out = '';
  let depth = 0;
  let parens = 0;
  let i = 0;
  const n = code.length;
  const newline = () => {
    out = out.replace(/[ \t]+$/, '');
    if (!out.endsWith('\n') && out.length) out += '\n';
    out += indent.repeat(Math.max(0, depth));
  };
  const nextWord = (from: number) => /^\s*([A-Za-z]+|[),;.\]])/.exec(code.slice(from, from + 12))?.[1] ?? '';
  while (i < n) {
    const ch = code[i];
    // Strings and template literals, whole.
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < n && code[j] !== ch) j += code[j] === '\\' ? 2 : 1;
      out += code.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // Comments, whole.
    if (ch === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      const j = end < 0 ? n : end;
      out += code.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const j = end < 0 ? n : end + 2;
      out += code.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if ((ch === ' ' || ch === '\t') && (out.endsWith('\n') || /\n[ \t]*$/.test(out))) {
      i++;
      continue;
    }
    if (ch === '(' || ch === '[') parens++;
    if (ch === ')' || ch === ']') parens = Math.max(0, parens - 1);
    if (ch === '{') {
      out += ch;
      depth++;
      // An empty block stays on one line.
      if (/^\s*\}/.test(code.slice(i + 1))) {
        const close = code.indexOf('}', i + 1);
        depth--;
        out += '}';
        i = close + 1;
        if (!/[),;.\]]/.test(nextWord(i)) && !['else', 'catch', 'finally', 'while'].includes(nextWord(i))) newline();
        continue;
      }
      newline();
      i++;
      continue;
    }
    if (ch === '}') {
      depth--;
      newline();
      out += ch;
      i++;
      const next = nextWord(i);
      if (next && (/^[),;.\]]$/.test(next) || ['else', 'catch', 'finally', 'while'].includes(next))) {
        if (/^[a-z]/.test(next)) out += ' ';
        continue;
      }
      newline();
      continue;
    }
    if (ch === ';' && parens === 0) {
      out += ch;
      i++;
      if (!/^\s*\}/.test(code.slice(i))) newline();
      continue;
    }
    out += ch;
    i++;
  }
  return out
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .filter((l, k, all) => l.trim() || (k > 0 && all[k - 1].trim()))
    .join('\n')
    .trim();
}
