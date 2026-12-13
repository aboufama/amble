/** A stable import path is part of the saved game format. Incompatible changes
 * need a new major version. Old projects have no imports and load no modules. */
export const runtimeFiles = {
  'amble/1/core': 'core',
  'amble/1/look': 'look',
  'amble/1/motion': 'motion',
  'amble/1/rig': 'rig',
  'amble/1/particles': 'particles',
  'amble/1/rigid': 'rigid',
} as const;

export const runtimeRoot = 'lib/amble/1/';
export function runtimeImports(base: string) {
  return Object.fromEntries(Object.entries(runtimeFiles).map(([name, file]) => [name, base + runtimeRoot + file + '.js']));
}

/** Embed just the modules referenced by literal imports. Keep the bytes outside
 * the editable page and its history. Three.js uses the existing export map. */
export async function exportRuntime(page: string, base: string) {
  const imports: Record<string, string> = {};
  const names = new Set([...page.matchAll(/['"](amble\/1\/[a-z]+)['"]/g)].map(m => m[1]));
  const files = Object.entries(runtimeImports(base)).filter(([name]) => names.has(name));
  await Promise.all(files.map(async ([name, url]) => {
    const response = await fetch(url);
    if (!response.ok || !/javascript/.test(response.headers.get('Content-Type') ?? '')) throw new Error('Could not export ' + name);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    imports[name] = 'data:text/javascript;base64,' + btoa(binary);
  }));
  return imports;
}
