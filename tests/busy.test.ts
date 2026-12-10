import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiError, chatJson, isBusy, isDropped, onBusy, outputCap, type Transport } from '../src/compiler/openai';

const t: Transport = { baseUrl: 'https://openrouter.ai/api/v1', headers: { Authorization: 'Bearer sk-or-test' }, via: 'browser' };
const sse = (content: string) =>
  [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}`, `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}`, 'data: [DONE]'].join('\n\n') + '\n\n';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('many games at once', () => {
  it('tells busy from broken', () => {
    expect(isBusy(new AiError('Rate limit exceeded', 429))).toBe(true);
    expect(isBusy(new AiError('Lots of builds from here in the last few minutes.', 429, 'amble_rate_limit'))).toBe(true);
    expect(isBusy(new AiError('This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle, or add credits.', 402))).toBe(true);
    expect(isBusy(new AiError('Provider overloaded', 503))).toBe(true);
    // Out of money or a bad key isn't busy: waiting won't help.
    expect(isBusy(new AiError('You exceeded your current quota', 429))).toBe(false);
    expect(isBusy(new AiError('Insufficient credits', 402))).toBe(false);
    expect(isBusy(new AiError('Bad key', 401))).toBe(false);
    expect(isBusy(new Error('x'))).toBe(false);
  });

  it('asks for replies only as long as each kind needs (more room for more thinking)', () => {
    expect(outputCap({ schemaName: 'svg_art', reasoningEffort: 'low' })).toBe(8_000);
    expect(outputCap({ schemaName: 'amble_pieces', reasoningEffort: 'low' })).toBe(24_000);
    expect(outputCap({ schemaName: 'amble_pieces', reasoningEffort: 'high' })).toBe(64_000);
    expect(outputCap({ schemaName: 'amble_ask', reasoningEffort: 'low' })).toBe(1_000);
    expect(outputCap({ schemaName: 'something_new', reasoningEffort: 'low' })).toBeUndefined();
  });

  it('waits its turn when turned away as busy, says so, and goes on', async () => {
    vi.useFakeTimers();
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        calls++;
        if (calls === 1) return new Response(JSON.stringify({ error: { code: 402, message: 'This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle, or add credits.' } }), { status: 402 });
        return new Response(sse('{"svg":"<svg/>"}'), { status: 200 });
      }),
    );
    const told: boolean[] = [];
    const stop = onBusy((b) => told.push(b));
    const done = chatJson<{ svg: string }>(t, { model: 'openai/gpt-6.2-sol', system: 's', user: 'u', schema: { type: 'object' }, schemaName: 'svg_art', reasoningEffort: 'low', kind: 'art' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await done).toEqual({ svg: '<svg/>' });
    stop();
    expect(calls).toBe(2);
    expect(told).toEqual([true, false]);
    expect(bodies[0].max_completion_tokens).toBe(8_000);
  });

  it('sends a request again at once when its connection dropped', async () => {
    vi.useFakeTimers();
    expect(isDropped(new TypeError('Failed to fetch'))).toBe(true);
    expect(isDropped(new AiError('Proxy error: terminated', 502))).toBe(true);
    expect(isDropped(new AiError('Bad request', 400))).toBe(false);
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls++;
        if (calls === 1) throw new TypeError('network error');
        return new Response(sse('{"svg":"<svg/>"}'), { status: 200 });
      }),
    );
    const done = chatJson<{ svg: string }>(t, { model: 'openai/gpt-6.2-sol', system: 's', user: 'u', schema: { type: 'object' }, schemaName: 'svg_art', reasoningEffort: 'low', kind: 'art' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await done).toEqual({ svg: '<svg/>' });
    expect(calls).toBe(2);
  });

  it('says plainly when it never got a turn', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 429, message: 'Rate limit exceeded' } }), { status: 429 })));
    const done = chatJson(t, { model: 'openai/gpt-6.2-sol', system: 's', user: 'u', schema: { type: 'object' }, schemaName: 'amble_pieces', reasoningEffort: 'low' }).catch((e: AiError) => e);
    await vi.advanceTimersByTimeAsync(200_000);
    const err = (await done) as AiError;
    expect(err.code).toBe('amble_busy');
    expect(err.message).toMatch(/So many people are making games right now/);
  });
});

describe('a request that is slow to start', () => {
  it('puts a provider that was just slow at the end of the order, for a minute', async () => {
    const { byHealth, forgetSlowProviders } = await import('../src/compiler/openai');
    forgetSlowProviders();
    const order = ['amazon-bedrock', 'azure', 'openai'];
    expect(byHealth(order)).toEqual(order);
  });

  it('is stopped when its first word takes too long, and answered by the next provider', async () => {
    const { chatText, byHealth, forgetSlowProviders } = await import('../src/compiler/openai');
    forgetSlowProviders();
    const orders: string[][] = [];
    const stream = (text: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const realFetch = globalThis.fetch;
    const g = globalThis as { __ambleHarness?: Record<string, unknown> };
    const before = g.__ambleHarness;
    g.__ambleHarness = { ...(before ?? {}), slowStart: 0.05 };
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { provider: { order: string[] } };
      orders.push(body.provider.order);
      // The first provider never says a word: the request hangs until it is stopped.
      if (orders.length === 1) return new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
      return Promise.resolve(stream('hello'));
    }) as typeof fetch;
    try {
      const text = await chatText({ baseUrl: '/api/openai', headers: {}, via: 'server', router: 'openrouter' }, { model: 'openai/gpt-6.2-sol', system: 's', user: 'u', name: 'amble_page', reasoningEffort: 'low' });
      expect(text).toBe('hello');
      expect(orders.length).toBe(2);
      expect(orders[1][0]).toBe(orders[0][1]);
      expect([...orders[1]].sort()).toEqual([...orders[0]].sort());
      // The next request doesn't find out again: the slow provider is last for a minute.
      expect(byHealth(orders[0])).toEqual(orders[1]);
      expect(byHealth(orders[0], Date.now() + 61_000)).toEqual(orders[0]);
    } finally {
      forgetSlowProviders();
      globalThis.fetch = realFetch;
      g.__ambleHarness = before;
    }
  });
});
