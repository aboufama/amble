// Run with npm run stress -- 3000 256. The only target is an ephemeral loopback server.
import { build } from 'esbuild';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

const [users = 3000, sockets = 256, rampMs = 2000, modelMs = 100, steps = 1] = process.argv.slice(2).map(Number);
if (![users, sockets, rampMs, modelMs, steps].every(n => Number.isSafeInteger(n) && n > 0) || users > 20000 || sockets > 4096 || rampMs > 600000 || modelMs > 30000 || steps > 20)
  throw Error('Expected 1–20000 sessions, 1–4096 sockets, 1–600000ms ramp, 1–30000ms model and 1–20 calls per build');
const dir = mkdtempSync('bench/results-stress-');
const agent = new Agent({ keepAlive: true, maxSockets: sockets, maxFreeSockets: sockets });
const latencies = new Map(), status = {}, failures = [];
let child;
try {
  const outfile = dir + '/server.mjs';
  await build({ entryPoints: ['bench/stress-server.ts'], outfile, platform: 'node', bundle: true, packages: 'external', format: 'esm' });
  child = fork(outfile, [String(modelMs)], { env: { NODE_ENV: 'test' } });
  const [{ port }] = await once(child, 'message', { signal: AbortSignal.timeout(15000) });
  function hit(i, name, path, payload, heads = {}) {
    const start = performance.now();
    const session = i.toString(16).padStart(16, '0');
    const body = payload && JSON.stringify(payload);
    const headers = { origin: 'http://127.0.0.1:' + port, 'x-amble-session': session, 'x-amble-account': '1',
      'x-amble-hub': '1', 'x-amble-events': '1', 'x-real-ip': 'local-' + Math.floor(i / 40),
      ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...heads };
    return new Promise((resolve, reject) => {
      const r = request({ agent, port, path, hostname: '127.0.0.1', method: body ? 'POST' : 'GET',
        headers, signal: AbortSignal.timeout(45000) }, res => {
        const data = [];
        res.on('data', d => data.push(d)).on('error', reject).on('end', () => {
          status[res.statusCode] = (status[res.statusCode] ?? 0) + 1;
          const raw = Buffer.concat(data);
          const list = latencies.get(name) ?? [];
          list.push(performance.now() - start);
          latencies.set(name, list);
          if (!res.headers['x-amble-request'] || res.statusCode !== (name === 'events' ? 204 : 200) ||
            (name === 'build' && (!raw.includes('[DONE]') || raw.includes('"error"'))) ||
            (name === 'list' && !raw.includes('"game0299"')) || (name === 'thumb' && raw.length !== 12000) ||
            (name === 'open' && raw[0] !== 31)) reject(Error(name + ' status ' + res.statusCode));
          else resolve();
        });
      });
      r.on('error', reject); r.end(body);
    });
  }
  async function session(i) {
    const id = 'game' + String(i % 20).padStart(4, '0');
    // Stagger entry over the ramp, then overlap the ordinary home and editor requests.
    await wait(i * rampMs / users);
    await Promise.all([hit(i,'config','/api/config'), hit(i,'list','/api/hub'), hit(i,'account','/api/account')]);
    await Promise.all([hit(i,'thumb','/api/hub/'+id+'/thumb'),hit(i,'thumb','/api/hub/game0000/thumb'),hit(i,'open','/api/hub/'+id)]);
    if (i % 20 === 0) await hit(i,'like','/api/hub/like/game0000',{});
    if (i % 10 === 0) for (let step=1; step<=steps; step++) await hit(i,'build','/api/openai/chat/completions',
      { model:'gpt-6.2-sol', stream:true, messages:[{role:'user',content:'fixture'}] }, { 'x-amble-task':'amble_page', 'x-amble-call':String(step), 'x-amble-build':'t'+i.toString(16).padStart(12,'0') });
    await hit(i,'events','/api/events',{ session:i.toString(16).padStart(16,'0'),
      events:['open','home','open-game','load','running','input','pointer','stop'].map((action,seq)=>({action,seq:seq+1,ms:seq*110})) });
  }
  const start = performance.now();
  await Promise.all(Array.from({length:users},(_,i)=>session(i).catch(e=>failures.push(e.message))));
  const seconds = (performance.now()-start)/1000;
  const report = once(child,'message',{signal:AbortSignal.timeout(5000)});
  child.send('report');
  const [server] = await report;
  const timingsMs = {};
  for (const [route,list] of latencies) {
    list.sort((a,b)=>a-b);
    const percentile = n => Math.round(list[Math.ceil(list.length*n/100)-1]);
    timingsMs[route] = {count:list.length,p50:percentile(50),p95:percentile(95),p99:percentile(99)};
  }
  const expected = 7*users+steps*Math.ceil(users/10)+Math.ceil(users/20);
  const ok = !failures.length && server.completed===expected && server.sessions===users && server.events===users*8 &&
    server.likes===Math.ceil(users/20) && server.calls===steps*Math.ceil(users/10) && server.peakModelCalls<=64 &&
    server.modelLogs===server.calls && server.logged===expected+server.calls;
  console.log(JSON.stringify({ok,users,sockets,rampMs,modelMs,steps,seconds:+seconds.toFixed(2),rps:Math.round(server.completed/seconds),
    status,failedSessions:failures.length,examples:failures.slice(0,4),server,timingsMs},null,2));
  if (!ok) process.exitCode=1;
} finally {
  agent.destroy();
  child?.kill();
  rmSync(dir,{recursive:true,force:true});
}
