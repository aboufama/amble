import { expect, it } from 'vitest';
import { collect } from '../api/events.ts';

const url = 'https://amble.example';
const session = '9988776655443322';
const send = async (data: object, origin = url) => {
  const logs: string[] = [];
  const res = await collect(new Request(url + '/api/events', {
    method: 'POST', headers: { origin, 'x-amble-events': '1' }, body: JSON.stringify({ session, ...data }),
  }), entry => logs.push(entry));
  return { status: res.status, logs };
};

it('keeps only known actions, generated IDs and measurements in ordinary logs', async () => {
  const event = { seq: 1, ms: 200, action: 'play', title: 'do not log', value: 'secret', build: 'not an id', prompt: 'secret' };
  const res = await send({ events: [event], text: 'private' });
  expect(res.status).toBe(204);
  expect(JSON.parse(res.logs[0])).toEqual({ amble: 'events', session, events: [{ seq: 1, ms: 200, action: 'play' }] });
  expect((await send({ events: [{ ...event, action: 'private' }] })).status).toBe(400);
  expect((await send({ events: [event] }, 'https://another.example')).status).toBe(403);
});

it('bounds, sequences and scrubs explicit recording chunks', async () => {
  const chunk = { record: true, kind: 'prompt', text: 'sk-12345678', item: 1, part: 0, total: 1 };
  const res = await send(chunk);
  expect(JSON.parse(res.logs[0]).text).toBe('[redacted]');
  expect((await send({ ...chunk, part: 1 })).status).toBe(400);
  expect((await send({ ...chunk, text: 'x'.repeat(70000) })).status).toBe(413);
});
