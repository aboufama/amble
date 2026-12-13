import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { runtimeFiles, runtimeRoot } from '../src/runtime/modules.ts';

/** Native modules are fetched by the browser on import, never concatenated into
 * game source, requests, thumbnails, or the editor entry point. */
export function pageRuntime(root: string): Plugin {
  const entries = new Map(Object.values(runtimeFiles).map(name => [
    runtimeRoot + name + '.js', join(root, 'src/runtime/v1', name + '.ts'),
  ]));
  async function compile(entry: string) {
    const license = entry.endsWith('rigid.ts')
      ? readFileSync(join(root,'node_modules/@dimforge/rapier3d-compat/LICENSE'), 'utf8') : '';
    const result = await build({
      banner: license ? { js: '/* Rapier 3D (bundled with Amble)\n' + license + '\n*/' } : undefined,
      entryPoints: [entry], write: false, bundle: true, format: 'esm',
      platform: 'browser', target: 'es2022', minify: true, external: ['three'],
    });
    return result.outputFiles[0].contents;
  }
  return {
    name: 'amble-page-runtime',
    configureServer(server) {
      const cache = new Map<string, Promise<Uint8Array>>();
      server.watcher.on('change', file => cache.delete(file));
      server.middlewares.use(async (req, res, next) => {
        const file = entries.get((req.url ?? '').split('?')[0].slice(1));
        if (!file) return next();
        try {
          if (!cache.has(file)) cache.set(file, compile(file));
          const code = await cache.get(file);
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(code);
        } catch (err) { cache.delete(file); next(err); }
      });
    },
    configurePreviewServer(server) {
      // The built file goes through Vite's normal static middleware. Sandboxed
      // frame imports have opaque origins, including in local previews.
      server.middlewares.use((req, res, next) => {
        if (entries.has((req.url ?? '').split('?')[0].slice(1))) res.setHeader('Access-Control-Allow-Origin', '*');
        next();
      });
    },
    async generateBundle() {
      for (const [fileName, file] of entries) {
        this.emitFile({ type: 'asset', fileName, source: await compile(file) });
      }
    },
  };
}
