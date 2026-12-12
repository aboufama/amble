// Only launched by stress.mjs. No external URLs, real accounts, provider keys or Blob store.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { handleAmbleApi, hostedOptions } from '../api/amble';
import { handleAccount } from '../api/account';
import { collect } from '../api/events';
import { handleHubApi, hubOptions, memoryStore } from '../api/hub';
import { observe } from '../server/observability';

const store = memoryStore();
const hub = { ...hubOptions({}, true), store };
const account = { store, local: true, secret: 'ephemeral local stress test fixture' };
const stats = { indexReads: 0, blobReads: 0, writes: 0, calls: 0, peakModelCalls: 0, active: 0,
  completed: 0, peakRequests: 0, logged: 0, logBytes: 0, modelLogs: 0, batches: 0, events: 0, sessions: new Set<string>() };
let busy = 0;
const histogram = monitorEventLoopDelay({ resolution: 10 });
histogram.enable();
const logs = (line: string) => {
  const record = JSON.parse(line);
  stats.logged++;
  stats.logBytes += Buffer.byteLength(line);
  if (record.amble === 'events') {
    stats.batches++;
    stats.events += record.events.length;
    stats.sessions.add(record.session);
  }
  if (record.amble === 'proxy') stats.modelLogs++;
};
const proxy = { ...hostedOptions({ OPENAI_API_KEY: 'local-fixture', OPENAI_BASE_URL: 'https://provider.invalid' }),
  log: (o: object) => logs(JSON.stringify(o)), fetch: async (_: unknown, init?: RequestInit) => {
    stats.calls++;
    stats.peakModelCalls = Math.max(stats.peakModelCalls, ++busy);
    try {
      await wait(Number(process.argv[2]), undefined, { signal: init?.signal ?? undefined });
      return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
    } finally { busy--; }
  },
};
const index = 'hub/index.json';
const fixture = gzipSync(JSON.stringify({ format: 'amble', version: 1, title: 'Test', mode: '2d', stage: {}, sprites: [] }));
const projects = Array.from({ length: 300 }, (_, i) => ({ id: 'game' + String(i).padStart(4, '0'), title: 'Example ' + i,
  createdAt: 1, updatedAt: 1, hidden: false, reports: [], author: 'Sample', keyHash: 'x'.repeat(64) }));
for (const { id } of projects) {
  store.files.set('hub/projects/' + id + '.amble.gz', fixture);
  store.files.set('hub/thumbs/' + id + '.jpg', new Uint8Array(12_000));
}
await store.write(index, Buffer.from(JSON.stringify({ projects })), 'application/json');
const read = store.read.bind(store), write = store.write.bind(store);
store.read = async name => {
  if (name === index) stats.indexReads++; else stats.blobReads++;
  await wait(8);
  return read(name);
};
store.write = async (...args) => { stats.writes++; await wait(12); return write(...args); };

const server = createServer(async (req, res) => {
  stats.peakRequests = Math.max(stats.peakRequests, ++stats.active);
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abort.abort(); });
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request('http://' + req.headers.host + req.url, {
      method: req.method, headers: req.headers as Record<string, string>, signal: abort.signal,
      ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
    });
    const path = new URL(request.url).pathname;
    const response = path === '/api/events' ? await observe(request, 'events', 'batch', id => collect(request, logs, id), logs)
      : path === '/api/account' ? await observe(request, 'account', 'status', () => handleAccount(request, account), logs)
      : path.startsWith('/api/hub') ? await observe(request, 'hub', 'gallery', () => handleHubApi(request, hub), logs)
      : await observe(request, 'model', path === '/api/config' ? 'config' : 'chat/completions',
        id => handleAmbleApi(request, { ...proxy, requestId: id }), logs);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) for await (const chunk of response.body) if (!res.write(chunk)) await once(res, 'drain', { signal: abort.signal });
    res.end();
    stats.completed++;
  } catch {
    res.destroy();
  } finally { stats.active--; }
});
server.listen(0, '127.0.0.1', 4096, () => {
  const addr = server.address();
  if (addr && typeof addr === 'object') process.send?.({ port: addr.port });
});
process.once('message', () => {
  const data = JSON.parse(Buffer.from(store.files.get(index)!).toString());
  process.send?.({ ...stats, sessions: stats.sessions.size, likes: data.likes?.game0000 ?? 0,
    rssMiB: Math.round(process.resourceUsage().maxRSS / 1024), loopP99Ms: Math.round(histogram.percentile(99) / 1e6) });
  server.close();
});
