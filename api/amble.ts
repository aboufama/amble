/**
 * Amble's server side: `/api/config` (what this server offers) and `/api/openai/*`, a proxy to
 * OpenAI that adds the server's OPENAI_API_KEY, so the key never reaches the browser and visitors
 * can build blocks written in words with no account.
 *
 * On Vercel this file is the function behind both paths (see vercel.json: they are rewritten to
 * /api/amble). The dev and preview servers (vite.config.ts) call the same handler.
 *
 * A hosted proxy spends the owner's money for anyone who opens the site, so in hosted mode it only
 * answers Amble's own page (same origin), only for Amble's three endpoints, only with the models
 * Amble uses and the providers it asks for, with the cap on output tokens each kind of request has in
 * Amble, a per-visitor rate limit and one for the whole site. None of that stops someone determined
 * to spoof a browser: also set a monthly budget on the key's OpenAI project.
 *
 * Self-contained on purpose (no local imports), so Vercel can bundle it as it is.
 */

export interface AmbleApiOptions {
  /** OPENAI_API_KEY. Empty: the proxy answers 401 and /api/config says there's no key. */
  key: string;
  /** OpenAI or any OpenAI-compatible endpoint. */
  baseUrl: string;
  /** Hosted (public) mode: the guards below apply. Off for the dev server on your computer. */
  hosted: boolean;
  /** Models the proxy accepts (hosted mode). Dated snapshots of these are accepted too. */
  allowedModels: string[];
  /** Image models the proxy accepts (hosted mode). */
  allowedImageModels: string[];
  /** Cap on generated tokens (reasoning included) per request, hosted mode. */
  maxOutputTokens: number;
  /** Largest request body, in bytes. */
  maxBodyBytes: number;
  /**
   * Hosted mode, straight to OpenAI: the requests that write code (the game, its fixes, quick
   * changes, the questions: their reply schemas are named amble_*) get OpenAI's priority processing,
   * faster and dearer (AMBLE_PRIORITY=1). The page can't ask for it itself, so a visitor can't raise the bill.
   */
  priority: boolean;
  /** Requests per visitor (by IP) per window, hosted mode; 0 turns it off. Per server instance. */
  rateLimit: number;
  rateWindowMs: number;
  /** Requests per hour over all visitors, hosted mode (AMBLE_SITE_LIMIT); 0 turns it off. Per server instance. */
  siteLimit: number;
  /** The "Sign in with ChatGPT" bridge is there (dev server only). */
  codex: boolean;
  /** How often a waiting compile sends a heartbeat (ms). */
  heartbeatMs?: number;
  /**
   * Told about every request to the model once it ends, and every one turned away (hosted mode writes
   * them to the server's log as one JSON line each): what a class session looked like, afterwards.
   */
  log?: (entry: ProxyLog) => void;
  /** For tests. */
  fetch?: typeof fetch;
  now?: () => number;
}

/** One request through the proxy, as the log has it. Never the words of the request or the reply. */
export interface ProxyLog {
  amble: 'proxy';
  session?: string;
  build?: string;
  path: string;
  /** The reply schema's name ("amble_pieces", "svg_art"…), "plain" for a page or its edits, "image". */
  kind: string;
  /** What the model's service answered (200, 429…), 0 when the connection to it failed, or this server's own refusal. */
  status: number;
  /** Refused here, before the model was asked: "rate_limit" (this address) or "site_limit" (everyone). */
  refused?: 'rate_limit' | 'site_limit';
  /** Milliseconds: until the model's service answered, and until the reply was all sent. */
  firstMs?: number;
  ms: number;
  /** Requests to the model running on this server instance when this one started (itself included). */
  inFlight: number;
  /** The visitor stopped it (closed the tab, pressed Stop). */
  aborted?: boolean;
}

const MODELS = ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'];
const IMAGE_MODELS = ['gpt-image-2.5-flare'];

const list = (v: string | undefined, fallback: string[]) => {
  const items = (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return items.length ? items : fallback;
};
const int = (v: string | undefined, fallback: number) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : fallback);

/** OpenCode's API: OpenAI's models under their own names, on the same Chat Completions API as OpenAI's. */
export const OPENCODE_BASE_URL = 'https://opencode.ai/inference/openai/v1';

/**
 * Hosted options from the environment (Vercel → Project → Settings → Environment Variables).
 * The key is OPENAI_API_KEY, or else OPENCODE_API_KEY (an OpenCode key, which then talks to
 * OpenCode unless OPENAI_BASE_URL says otherwise).
 */
export function hostedOptions(env: Record<string, string | undefined>): AmbleApiOptions {
  const openai = (env.OPENAI_API_KEY ?? '').trim();
  const opencode = (env.OPENCODE_API_KEY ?? '').trim();
  return {
    key: openai || opencode,
    baseUrl: (env.OPENAI_BASE_URL || (!openai && opencode ? OPENCODE_BASE_URL : 'https://api.openai.com/v1')).replace(/\/+$/, ''),
    hosted: true,
    allowedModels: list(env.AMBLE_MODELS, MODELS),
    allowedImageModels: list(env.AMBLE_IMAGE_MODELS, IMAGE_MODELS),
    maxOutputTokens: int(env.AMBLE_MAX_OUTPUT_TOKENS, 64_000),
    // Room for a game's whole code and the words about it, not for megabytes of someone's own prompt.
    maxBodyBytes: 600_000,
    priority: env.AMBLE_PRIORITY === '1',
    // A classroom shares one address, and a class of 40 pressing "Make my game" together sends about
    // 800 requests in its first minute (a 2D game is ~20: its code, and a drawing or a sheet per
    // character), then about 3 for each change. 4,000 per 10 minutes is that class making two games
    // each and changing them all the while, with room to spare; a bigger room sets AMBLE_RATE_LIMIT.
    rateLimit: int(env.AMBLE_RATE_LIMIT, 4000),
    rateWindowMs: 10 * 60_000,
    // Everyone together: 20,000 requests an hour is over a thousand new games. Past that, something is draining the key.
    siteLimit: int(env.AMBLE_SITE_LIMIT, 20_000),
    codex: false,
    // One line per request in the host's log (AMBLE_LOG=0 turns it off).
    ...(env.AMBLE_LOG === '0' ? {} : { log: (entry: ProxyLog) => console.log(JSON.stringify(entry)) }),
  };
}

/** Options for the dev/preview server on your computer: your own key, any model, no limits. */
export function devOptions(env: Record<string, string | undefined>): AmbleApiOptions {
  return { ...hostedOptions(env), hosted: false, maxBodyBytes: 20_000_000, priority: false, rateLimit: 0, siteLimit: 0, codex: true };
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
}

const fail = (status: number, message: string, code?: string) => json(status, { error: { message, ...(code ? { code } : {}) } });

/** The request came from Amble's own page (not another site, and in hosted mode, from a browser). */
export function isOwnPage(request: Request): boolean {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  // Browsers send Sec-Fetch-Site on every request, and Origin on every POST.
  return Boolean(site || origin);
}

const hits = new Map<string, number[]>();
/** When each request of the last hour was let through, whoever sent it. */
let siteHits: number[] = [];
const SITE_WINDOW_MS = 60 * 60_000;

function rateLimited(request: Request, opts: AmbleApiOptions): false | 'rate_limit' | 'site_limit' {
  if (!opts.hosted) return false;
  const now = (opts.now ?? Date.now)();
  // The whole site first: a crowd of addresses can't spend more than this between them.
  if (opts.siteLimit > 0) {
    if (siteHits.length && now - siteHits[0] >= SITE_WINDOW_MS) siteHits = siteHits.filter((t) => now - t < SITE_WINDOW_MS);
    if (siteHits.length >= opts.siteLimit) return 'site_limit';
  }
  if (opts.rateLimit > 0) {
    const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < opts.rateWindowMs);
    // Too many addresses to remember: forget the ones with nothing recent (the others keep their counts).
    if (hits.size > 5000) {
      for (const [key, times] of hits) if (!times.length || now - times[times.length - 1] >= opts.rateWindowMs) hits.delete(key);
    }
    if (recent.length >= opts.rateLimit) {
      hits.set(ip, recent);
      return 'rate_limit';
    }
    recent.push(now);
    hits.set(ip, recent);
  }
  if (opts.siteLimit > 0) siteHits.push(now);
  return false;
}

/** Requests to the model running right now on this server instance. */
let inFlight = 0;

/** For tests: forget the rate limit's history. */
export function resetRateLimit(): void {
  hits.clear();
  siteHits = [];
  inFlight = 0;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/** Is the upstream OpenRouter? (Then models are named "openai/gpt-6.2-sol", and requests can say which providers serve them.) */
export function isOpenRouter(baseUrl: string): boolean {
  return /(^|\.)openrouter\.ai$/.test(hostOf(baseUrl));
}

/** Which API the proxy talks to. */
export function upstreamOf(baseUrl: string): 'openrouter' | 'opencode' | 'openai' {
  if (isOpenRouter(baseUrl)) return 'openrouter';
  return /(^|\.)opencode\.ai$/.test(hostOf(baseUrl)) ? 'opencode' : 'openai';
}

function modelAllowed(model: unknown, allowed: string[], router = false): boolean {
  if (typeof model !== 'string') return false;
  // Through OpenRouter, OpenAI's models carry their maker's name: "openai/gpt-6.2-sol" is gpt-6.2-sol.
  const name = router && model.startsWith('openai/') ? model.slice('openai/'.length) : model;
  return allowed.some((m) => name === m || (name.startsWith(`${m}-`) && /^\d{4}-\d{2}-\d{2}$/.test(name.slice(m.length + 1))));
}

/**
 * The providers Amble asks OpenRouter for (src/compiler/harness.ts: providerOrder, plainProvider). They
 * serve the site's models at the same price; a dearer endpoint of the same model isn't one of them.
 */
const PROVIDERS = ['azure', 'openai', 'amazon-bedrock'];

/** OpenRouter's routing, as Amble sends it (src/compiler/openai.ts), and nothing else. */
function routing(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const r = body.reasoning as { effort?: unknown } | undefined;
  if (r && typeof r === 'object' && ['minimal', 'low', 'medium', 'high'].includes(String(r.effort))) out.reasoning = { effort: r.effort };
  const p = body.provider as Record<string, unknown> | undefined;
  if (p && typeof p === 'object') {
    // (A list with none of Amble's providers in it is left out: OpenRouter then routes as it does by default.)
    const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && PROVIDERS.includes(x)).slice(0, 8) : []);
    const provider: Record<string, unknown> = {};
    if (typeof p.require_parameters === 'boolean') provider.require_parameters = p.require_parameters;
    if (typeof p.allow_fallbacks === 'boolean') provider.allow_fallbacks = p.allow_fallbacks;
    if (p.sort === 'throughput' || p.sort === 'latency') provider.sort = p.sort;
    if (names(p.only).length) provider.only = names(p.only);
    if (names(p.order).length) provider.order = names(p.order);
    out.provider = provider;
  }
  return out;
}

/**
 * The longest reply each kind of request may write, by its reply schema's name: what the page asks
 * for at most (src/compiler/openai.ts OUTPUT_CAPS: three times its usual limit when the model reasons
 * harder than "low", up to 64,000), so a script can't ask for more than Amble would.
 */
const USUAL_OUTPUT: Record<string, number> = {
  amble_pieces: 24_000,
  amble_cast: 16_000,
  amble_code: 16_000,
  amble_design: 8_000,
  amble_outline: 8_000,
  amble_ask: 1_000,
  svg_art: 8_000,
  svg_sheet: 12_000,
  sound_recipe: 3_000,
};
/** A reply with no schema to hold it: a whole 3D game page, edits to one, a game written as text (the app asks for up to this with reasoning above "low", which counts toward it). */
const PLAIN_OUTPUT = 64_000;
/** A schema this table doesn't know. */
const OTHER_OUTPUT = 16_000;

function outputLimit(body: Record<string, unknown>, opts: AmbleApiOptions): number {
  const name = (body.response_format as { json_schema?: { name?: unknown } } | null | undefined)?.json_schema?.name;
  const most = typeof name !== 'string' ? PLAIN_OUTPUT : Object.hasOwn(USUAL_OUTPUT, name) ? Math.min(64_000, USUAL_OUTPUT[name] * 3) : OTHER_OUTPUT;
  return Math.min(most, opts.maxOutputTokens);
}

const CHAT_KEYS = ['model', 'messages', 'response_format', 'stream', 'stream_options', 'reasoning_effort', 'max_completion_tokens'];
const IMAGE_KEYS = ['model', 'prompt', 'size', 'quality', 'output_format', 'background', 'response_format'];
const IMAGE_SIZES = ['1024x1024', '1536x1024', '1024x1536'];

function pick(body: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
}

/**
 * Hosted mode: keeps only what Amble sends, and checks it. Returns the body to send upstream,
 * or a Response explaining why not.
 */
function guardBody(path: string, body: Record<string, unknown>, opts: AmbleApiOptions): Record<string, unknown> | Response {
  if (path === 'chat/completions') {
    const router = isOpenRouter(opts.baseUrl);
    if (!modelAllowed(body.model, opts.allowedModels, router)) {
      return fail(403, `This site builds with ${opts.allowedModels.join(' or ')}. To use ${String(body.model)}, add your own OpenAI API key in Settings.`, 'amble_model_not_allowed');
    }
    const out = { ...pick(body, CHAT_KEYS), ...(router ? routing(body) : {}) };
    const schema = (body.response_format as { json_schema?: { name?: unknown } } | undefined)?.json_schema?.name;
    if (opts.priority && !router && typeof schema === 'string' && schema.startsWith('amble_')) out.service_tier = 'priority';
    const asked = Number(out.max_completion_tokens);
    const most = outputLimit(body, opts);
    out.max_completion_tokens = Number.isFinite(asked) && asked > 0 ? Math.min(asked, most) : most;
    return out;
  }
  if (path === 'images/generations') {
    if (!modelAllowed(body.model, opts.allowedImageModels)) {
      return fail(403, `This site draws with ${opts.allowedImageModels.join(' or ')}. To use ${String(body.model)}, add your own OpenAI API key in Settings.`, 'amble_model_not_allowed');
    }
    const out = pick(body, IMAGE_KEYS);
    out.n = 1;
    if (!IMAGE_SIZES.includes(String(out.size))) out.size = '1024x1024';
    if (out.quality !== undefined && !['low', 'medium', 'auto'].includes(String(out.quality))) out.quality = 'medium';
    return out;
  }
  return body;
}

const ENDPOINTS: Record<string, 'GET' | 'POST'> = { 'chat/completions': 'POST', 'images/generations': 'POST', models: 'GET' };

async function proxy(request: Request, path: string, opts: AmbleApiOptions): Promise<Response> {
  const method = ENDPOINTS[path];
  if (opts.hosted && !method) return fail(404, `Unknown endpoint: ${path}`);
  if (opts.hosted && request.method !== method) return fail(405, `Use ${method} for ${path}.`);
  if (!opts.key) return fail(401, 'There is no API key on the server: set OPENAI_API_KEY (or OPENCODE_API_KEY).');
  if (opts.hosted && !isOwnPage(request)) return fail(403, 'Not allowed.');
  if (request.method === 'POST' && !(request.headers.get('content-type') ?? '').includes('application/json')) return fail(415, 'Send JSON.');

  let body: string | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    body = await request.text();
    if (body.length > opts.maxBodyBytes) return fail(413, 'The request is too big.');
    if (opts.hosted) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        return fail(400, 'Send JSON.');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(400, 'Send a JSON object.');
      const guarded = guardBody(path, parsed as Record<string, unknown>, opts);
      if (guarded instanceof Response) return guarded;
      body = JSON.stringify(guarded);
    }
  }

  // Counted here, after the checks: only a request that would reach the model uses up the limit. (Junk
  // sent in a loop from one desk would otherwise spend the whole classroom's allowance, at no cost to the sender.)
  const session = request.headers.get('x-amble-session') ?? '';
  const build = request.headers.get('x-amble-build') ?? '';
  const correlation = {
    ...(/^[a-f0-9]{16}$/.test(session) ? { session } : {}),
    ...(/^t[a-z0-9]{10,16}$/.test(build) ? { build } : {}),
  };
  const refused = rateLimited(request, opts);
  if (refused) {
    opts.log?.({ amble: 'proxy', ...correlation, path, kind: 'refused', status: 429, refused, ms: 0, inFlight });
    return fail(429, 'Lots of builds from here in the last few minutes. Wait a little, then try again.', 'amble_rate_limit');
  }

  const send = (signal = request.signal) =>
    (opts.fetch ?? fetch)(`${opts.baseUrl}/${path}`, {
      method: request.method,
      headers: { 'content-type': request.headers.get('content-type') ?? 'application/json', authorization: `Bearer ${opts.key}` },
      body,
      signal,
    });

  // Compiles and images: answer at once and keep the line warm while the model thinks (see keepWarm).
  if (request.method === 'POST' && (path === 'chat/completions' || path === 'images/generations')) {
    let stream = false;
    let kind = path === 'images/generations' ? 'image' : 'plain';
    try {
      const sent = JSON.parse(body ?? '{}') as { stream?: unknown; response_format?: { json_schema?: { name?: unknown } } | null };
      stream = sent.stream === true;
      const name = sent.response_format?.json_schema?.name;
      if (typeof name === 'string' && /^[\w.-]{1,40}$/.test(name)) kind = name;
    } catch {
      /* not JSON: the upstream says so */
    }
    const task = request.headers.get('x-amble-task') ?? '';
    if (/^(amble_page|amble_page_edit|amble_ask|amble_pieces|svg_art|amble_art)$/.test(task)) kind = task;
    return keepWarm(send, stream, request.signal, opts.heartbeatMs ?? 5000, opts.log ? { log: entry => opts.log!({ ...entry, ...correlation }), path, kind, now: opts.now ?? Date.now } : undefined);
  }

  let upstream: Response;
  try {
    upstream = await send();
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return fail(502, `Proxy error: ${(err as Error).message}`);
  }

  // The hosted model list shows only the models this site builds with.
  if (opts.hosted && path === 'models' && upstream.ok) {
    const data = (await upstream.json()) as { data?: Array<{ id: string }> };
    const allowed = [...opts.allowedModels, ...opts.allowedImageModels];
    return json(200, { object: 'list', data: (data.data ?? []).filter((m) => modelAllowed(m.id, allowed)) });
  }

  const headers = new Headers();
  upstream.headers.forEach((value, name) => {
    // fetch already decoded the body; cookies and OpenAI's org details stay upstream.
    if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie', 'openai-organization', 'openai-project'].includes(name)) headers.set(name, value);
  });
  headers.set('cache-control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers });
}

/**
 * GPT-6 sends nothing while it reasons, and a big compile can reason for minutes, but a hosting
 * gateway gives up on a function that hasn't started its response within about 30 seconds (Vercel
 * answers 502). So the reply starts right away (200) and carries a heartbeat until OpenAI answers:
 * an SSE comment line for streams (readers skip lines that aren't `data:`), a space for JSON (which
 * JSON.parse skips). The status is settled by then, so an error from OpenAI comes in the body, as
 * `{ error: { message, code, status } }`, a `data:` event for streams.
 */
function keepWarm(
  send: (signal: AbortSignal) => Promise<Response>,
  stream: boolean,
  signal: AbortSignal,
  heartbeatMs: number,
  told?: { log: (entry: ProxyLog) => void; path: string; kind: string; now: () => number },
): Response {
  const encoder = new TextEncoder();
  const started = told?.now() ?? 0;
  const running = ++inFlight;
  let status = 0;
  let firstMs: number | undefined;
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  // A reader may cancel the response without aborting the original request (e.g. a stalled stream).
  // Stop the paid request in either case, even before the first upstream byte arrives.
  const provider = new AbortController();
  const stop = () => {
    provider.abort();
    clearInterval(timer);
    void writer.abort().catch(() => undefined);
  };
  const beat = encoder.encode(stream ? ': keep-alive\n\n' : ' ');
  const write = (chunk: Uint8Array) => writer.write(chunk).catch(() => undefined);
  void write(beat);
  const timer = setInterval(() => void write(beat), heartbeatMs);
  void writer.closed.catch(stop);
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  const error = (status: number, message: string, code?: string) => {
    const payload = JSON.stringify({ error: { message, status, ...(code ? { code } : {}) } });
    return encoder.encode(stream ? `data: ${payload}\n\n` : payload);
  };
  void (async () => {
    try {
      if (provider.signal.aborted) return;
      const upstream = await send(provider.signal);
      clearInterval(timer);
      status = upstream.status;
      if (told) firstMs = told.now() - started;
      if (!upstream.ok) {
        const text = await upstream.text();
        let message = `${upstream.status} ${upstream.statusText}`.trim();
        let code: string | undefined;
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
          message = parsed.error?.message || message;
          code = parsed.error?.code ?? undefined;
        } catch {
          if (text.trim()) message = text.trim().slice(0, 500);
        }
        await write(error(upstream.status, message, code));
      } else if (upstream.body) {
        const reader = upstream.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          await write(value);
        }
      }
    } catch (err) {
      if (!provider.signal.aborted) await write(error(502, `Proxy error: ${(err as Error).message}`));
    } finally {
      clearInterval(timer);
      signal.removeEventListener('abort', stop);
      inFlight--;
      told?.log({ amble: 'proxy', path: told.path, kind: told.kind, status, ...(firstMs !== undefined ? { firstMs } : {}), ms: told.now() - started, inFlight: running, ...(provider.signal.aborted ? { aborted: true } : {}) });
      await writer.close().catch(() => undefined);
    }
  })();
  return new Response(readable, {
    status: 200,
    headers: {
      'content-type': stream ? 'text/event-stream; charset=utf-8' : 'application/json',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
}

/** Which Amble endpoint a request is for: from the rewrite's query (Vercel) or from the path. */
export function routeOf(request: Request): { kind: 'config' } | { kind: 'openai'; path: string } | null {
  const url = new URL(request.url);
  const route = url.searchParams.get('route');
  if (route === 'config' || url.pathname === '/api/config') return { kind: 'config' };
  let path = url.searchParams.get('path');
  if (path === null && url.pathname.startsWith('/api/openai/')) path = url.pathname.slice('/api/openai/'.length);
  if (route !== 'openai' && path === null) return null;
  path = (path ?? '').replace(/^\/+|\/+$/g, '');
  if (!path || path.split('/').some((seg) => !/^[\w.-]+$/.test(seg) || seg === '..' || seg === '.')) return { kind: 'openai', path: '' };
  return { kind: 'openai', path };
}

export async function handleAmbleApi(request: Request, opts: AmbleApiOptions): Promise<Response> {
  const route = routeOf(request);
  if (!route) return fail(404, 'Not found.');
  if (route.kind === 'config') {
    return json(200, {
      serverKey: Boolean(opts.key),
      codex: opts.codex,
      hosted: opts.hosted,
      models: opts.hosted ? opts.allowedModels : null,
      // Which API the proxy talks to: through OpenRouter the page names OpenAI's models "openai/…".
      upstream: upstreamOf(opts.baseUrl),
    });
  }
  if (!route.path) return fail(404, 'Unknown endpoint.');
  return proxy(request, route.path, opts);
}

// The Vercel function (Web standard `fetch` export, Node.js runtime).
export default {
  fetch(request: Request): Promise<Response> {
    return handleAmbleApi(request, hostedOptions(process.env));
  },
};
