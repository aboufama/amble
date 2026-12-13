import { pageRuntime } from './server/runtime.ts';
import { collect } from './api/events.ts';
/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import path from 'node:path';
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allowedHostsOf, codexBridge, isSameOrigin, type AllowedHosts } from './server/codexBridge.ts';
import { devOptions, handleAmbleApi, hostedOptions } from './api/amble.ts';
import { randomBytes } from 'node:crypto';
import { handleAccount } from './api/account.ts';
import { handleHubApi, hubOptions, memoryStore } from './api/hub.ts';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * The game players run inside a sandboxed iframe with an opaque origin. Each is bundled separately
 * into a classic script the iframe loads with a plain <script src> (no CORS needed):
 * `amble-player.js` (Phaser + the 2D engine) and `amble-player-3d.js` (Three.js + the 3D engine).
 */
function playerRuntime(): Plugin {
  const players = [
    { file: 'amble-canvas.js', entry: path.join(root, 'src/canvas/index.ts'), dirs: ['canvas', 'engine', 'compiler', 'project'] },
    { file: 'amble-player.js', entry: path.join(root, 'src/engine/index.ts'), dirs: ['engine'] },
    { file: 'amble-player-3d.js', entry: path.join(root, 'src/engine3d/index.ts'), dirs: ['engine', 'engine3d', 'model3d'] },
  ];
  const cached = new Map<string, Promise<string>>();

  const bundle = async (entry: string, minify: boolean): Promise<string> => {
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'es2020',
      minify,
      write: false,
      legalComments: 'none',
      define: { 'import.meta.url': '""' },
      logLevel: 'error',
    });
    return result.outputFiles[0].text;
  };

  return {
    name: 'amble-player-runtime',
    configureServer(server) {
      server.watcher.on('change', (file) => {
        for (const p of players) {
          if (file.endsWith('protocol.ts') || p.dirs.some((d) => file.includes(`${path.sep}src${path.sep}${d}${path.sep}`))) cached.delete(p.file);
        }
      });
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const player = players.find((p) => url === `/${p.file}`);
        if (player) {
          let js = cached.get(player.file);
          if (!js) cached.set(player.file, (js = bundle(player.entry, false)));
          js.then(
            (text) => {
              res.setHeader('content-type', 'text/javascript; charset=utf-8');
              res.setHeader('cache-control', 'no-cache');
              res.end(text);
            },
            (err: Error) => {
              cached.delete(player.file);
              res.statusCode = 500;
              res.end(`console.error(${JSON.stringify(String(err.message))})`);
            },
          );
          return;
        }
        next();
      });
    },
    async generateBundle() {
      for (const p of players) this.emitFile({ type: 'asset', fileName: p.file, source: await bundle(p.entry, true) });
    },
  };
}

/**
 * Three.js for page games (3D games are pages the model writes: src/compiler/page.ts). A page runs in
 * a sandboxed frame with an opaque origin and imports `three` as a module, so Amble serves its own
 * copy for any origin to read: the build files, and the add-ons a game may use. Its version is in
 * its address (THREE_PATH in src/player/pageFrame.ts says the same), so what is at an address never
 * changes and browsers may keep it for good (vercel.json).
 */
const THREE_VERSION = '0.187.0';
const THREE_LIB = `lib/three@${THREE_VERSION}`;
const THREE_ADDONS = ['postprocessing', 'shaders', 'objects', 'geometries', 'math', 'utils', 'effects', 'lines', 'environments', 'misc', 'modifiers', 'curves', 'helpers', 'lights', 'csm'];
const THREE_BUILD = ['three.module.js', 'three.core.js'];
function threeForPages(): Plugin {
  const from = path.join(root, 'node_modules/three');
  /** The file a /lib/three@version/ address names, if it is one a page may load. */
  const fileFor = (url: string): string | null => {
    if (!url.startsWith(`/${THREE_LIB}/`)) return null;
    const m = /^(build|examples\/jsm)\/([\w./-]+\.js)$/.exec(url.slice(THREE_LIB.length + 2));
    if (!m || m[2].includes('..')) return null;
    if (m[1] === 'build' ? !THREE_BUILD.includes(m[2]) : !THREE_ADDONS.includes(m[2].split('/')[0])) return null;
    const file = path.join(from, m[1], m[2]);
    return existsSync(file) && statSync(file).isFile() ? file : null;
  };
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const file = fileFor((req.url ?? '').split('?')[0]);
    if (!file) return next();
    res.setHeader('content-type', 'text/javascript; charset=utf-8');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('cache-control', 'public, max-age=3600');
    createReadStream(file).pipe(res);
  };
  let out = '';
  return {
    name: 'amble-three-for-pages',
    configResolved(config) {
      out = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    closeBundle() {
      // (Only for the site's own build: `out` is where it was written.)
      if (!out || !existsSync(out)) return;
      // The address promises this version for good: a newer Three.js needs a new address (here and in pageFrame.ts).
      const installed = (JSON.parse(readFileSync(path.join(from, 'package.json'), 'utf8')) as { version: string }).version;
      if (installed !== THREE_VERSION) throw new Error(`Three.js ${installed} is installed, but pages load it from /${THREE_LIB}/: change THREE_VERSION in vite.config.ts and src/player/pageFrame.ts (and the path in vercel.json).`);
      const to = path.join(out, THREE_LIB);
      mkdirSync(path.join(to, 'build'), { recursive: true });
      for (const f of THREE_BUILD) cpSync(path.join(from, 'build', f), path.join(to, 'build', f));
      for (const d of THREE_ADDONS) cpSync(path.join(from, 'examples/jsm', d), path.join(to, 'examples/jsm', d), { recursive: true });
    },
  };
}

/**
 * Optional server-side key: if OPENAI_API_KEY (or OPENCODE_API_KEY) is set, `/api/openai/*` is proxied upstream with
 * the key attached so it never reaches the browser. It's the same handler Vercel runs
 * (api/amble.ts), in its dev mode: your own key, any model. The same servers also host
 * `/api/codex/*`, the "Sign in with ChatGPT" bridge (server/codexBridge.ts).
 */
function openaiProxy(env: Record<string, string>): Plugin {
  const vars = { ...process.env, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v)) };
  // AMBLE_HOSTED=1 runs the server side exactly as Vercel does (its limits, no ChatGPT sign-in), to try a deployment locally.
  const hosted = vars.AMBLE_HOSTED === '1';
  const options = hosted ? hostedOptions(vars) : devOptions(vars);
  // The hub: Vercel Blob with BLOB_READ_WRITE_TOKEN, else the `.hub` folder here.
  const hub = hubOptions(vars, hosted, path.join(root, '.hub'));
  if (process.env.AMBLE_E2E === '1') hub.store = memoryStore();

  // Local passkeys exercise the real protocol without sending a test project to production.
  const accounts = { store: memoryStore(), secret: randomBytes(32).toString('base64url'), local: true };
  const handler = (allowed: AllowedHosts): Connect.NextHandleFunction => (req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    const events = url === '/api/events';
    const isAccount = url === '/api/account';
    const isHub = url === '/api/hub' || url.startsWith('/api/hub/');
    if (url !== '/api/config' && !url.startsWith('/api/openai/') && !isHub && !isAccount && !events) {
      next();
      return;
    }
    if (url !== '/api/config' && !isSameOrigin(req, allowed, { anyBody: (isHub && req.headers['x-amble-hub'] === '1') || (isAccount && req.headers['x-amble-account'] === '1') })) {
      res.statusCode = 403;
      res.end();
      return;
    }
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) {
          // (HTTP/2's pseudo-headers, ":method" and the like, aren't headers to pass on.)
          if (typeof value === 'string' && !name.startsWith(':') && !['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'content-length', 'expect'].includes(name)) headers.set(name, value);
        }
        const request = new Request(`http://${req.headers.host ?? (req.headers[':authority'] as string | undefined) ?? 'localhost'}${req.url}`, {
          method: req.method,
          headers,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          signal: controller.signal,
        });
        const response = events ? await collect(request, () => {}) : isAccount ? await handleAccount(request, accounts) : isHub ? await handleHubApi(request, hub) : await handleAmbleApi(request, options);
        res.statusCode = response.status;
        // Connection headers belong to HTTP/1.1: HTTP/2 refuses them.
        response.headers.forEach((value, name) => !['connection', 'keep-alive', 'transfer-encoding', 'upgrade'].includes(name) && res.setHeader(name, value));
        res.flushHeaders();
        if (response.body) for await (const chunk of response.body) res.write(chunk);
        res.end();
      } catch (err) {
        if (controller.signal.aborted) return;
        if (!res.headersSent) {
          res.statusCode = 502;
          res.setHeader('content-type', 'application/json');
        }
        res.end(JSON.stringify({ error: { message: `Proxy error: ${(err as Error).message}` } }));
      }
    })();
  };

  return {
    name: 'amble-openai-proxy',
    configureServer(server) {
      const allowed = allowedHostsOf(server.config.server);
      server.middlewares.use(handler(allowed));
      if (!hosted) server.middlewares.use(codexBridge(allowed));
    },
    configurePreviewServer(server) {
      const allowed = allowedHostsOf(server.config.preview);
      server.middlewares.use(handler(allowed));
      if (!hosted) server.middlewares.use(codexBridge(allowed));
    },
  };
}

/**
 * The headers the hosted site sends with its page (vercel.json), here too, so the tests run under them.
 * The policy: the stage's frame can't take itself to another site (a frame here holds Amble's own
 * documents and nothing else), and no other site can show Amble in a frame.
 */
const SITE_HEADERS = {
  'Content-Security-Policy': "frame-src 'self' blob: data:; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  return {
    // Relative asset paths, so the build works from any sub-path (e.g. GitHub Pages at /amble/).
    base: './',
    plugins: [react(), playerRuntime(), threeForPages(), pageRuntime(root), openaiProxy(env)],
    server: {
      // A dependency refresh during a test would navigate away from the game under test.
      ...(env.AMBLE_E2E === '1' ? { hmr: false as const } : {}),
      headers: SITE_HEADERS,
      // Benchmarks serve over HTTPS (so HTTP/2, like the hosted site, without browsers' six requests at a time
      // per site over HTTP/1.1): AMBLE_DEV_CERT and AMBLE_DEV_KEY name a certificate and its key.
      ...(env.AMBLE_DEV_CERT && env.AMBLE_DEV_KEY ? { https: { cert: readFileSync(env.AMBLE_DEV_CERT), key: readFileSync(env.AMBLE_DEV_KEY) } } : {}),
    },
    preview: { headers: SITE_HEADERS },
    build: {
      chunkSizeWarningLimit: 2500,
    },
    test: {
      include: ['tests/**/*.test.ts', 'server/**/*.test.ts'],
      environment: 'node',
    },
  };
});
