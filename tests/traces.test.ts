import { describe, expect, it } from 'vitest';
import { beginTrace, currentTraceId, endTrace, loadTrace, traceEvent, tracePlay, traceReply, traceRequest } from '../src/project/traces';

const info = { gameId: 'g1', title: 'Egg Dash', words: ['a hen collects eggs'], mode: '3d', settings: { model: 'openai/gpt-6.2-sol' }, harness: {}, options: {} };
const request = (schema: string, system: string, user: string) => ({ kind: 'code', schema, model: 'openai/gpt-6.2-sol', effort: 'low', format: 'json_schema', system, user });

describe('build traces', () => {
  it('keeps every request of a build in full, its events, and how it ended', async () => {
    expect(traceRequest(request('outside', 's', 'u'))).toBeNull();
    const id = beginTrace(info);
    expect(currentTraceId()).toBe(id);
    traceEvent('answers', 'a red hen');
    const art = 'You draw characters as SVG. '.repeat(200);
    const a = traceRequest(request('svg_art', art, 'Draw: Hen'));
    const b = traceRequest(request('svg_art', art, 'Draw: Fox'));
    traceReply(a, { ms: 1200, input: 900, output: 400, usd: 0.002 }, '{"svg":"<svg/>"}');
    traceReply(b, { ms: 30, error: 'Too many requests (429)' }, '');
    endTrace('done');
    expect(currentTraceId()).toBeNull();
    const trace = (await loadTrace(id))!;
    expect(trace).toMatchObject({ gameId: 'g1', status: 'done', words: ['a hen collects eggs'] });
    expect(trace.requests.map((r) => [r.n, r.schema, r.user])).toEqual([
      [1, 'svg_art', 'Draw: Hen'],
      [2, 'svg_art', 'Draw: Fox'],
    ]);
    expect(trace.requests[0]).toMatchObject({ system: art, reply: '{"svg":"<svg/>"}', usd: 0.002 });
    expect(trace.requests[1].error).toContain('429');
    expect(trace.events.map((e) => e.what)).toEqual(['answers', 'done']);
  });

  it('links play failures to the restored game version without polluting other builds', async () => {
    const old = beginTrace(info);
    endTrace('done');
    const latest = beginTrace(info);
    endTrace('done');
    await tracePlay('g1', 'error', 'old build', old);
    await tracePlay('g1', 'error', 'no trace', null);
    await tracePlay('other', 'error', 'wrong game', old);
    expect((await loadTrace(old))?.play).toMatchObject([{ what: 'error', detail: 'old build' }]);
    expect((await loadTrace(latest))?.play).toEqual([]);
  });

  it('keeps a reply that ends after its build did', async () => {
    const id = beginTrace(info);
    const late = traceRequest(request('svg_art', 'sys', 'Draw: Egg'));
    endTrace('error', 'The build stopped');
    traceReply(late, { ms: 5000 }, '{"svg":"<svg id=egg/>"}');
    const trace = (await loadTrace(id))!;
    expect(trace).toMatchObject({ status: 'error', error: 'The build stopped' });
    expect(trace.requests[0].reply).toBe('{"svg":"<svg id=egg/>"}');
  });
});
