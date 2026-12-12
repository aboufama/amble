import { expect, it } from 'vitest';
import { handleAccount } from '../api/account.ts';
import { memoryStore } from '../api/hub.ts';

const site = 'https://amble.example';
const opts = { store: memoryStore(), secret: 's'.repeat(32) };
const request = (action: string, headers: Record<string, string> = {}) => handleAccount(
  new Request(site + '/api/account?action=' + action, {
    method: action === 'status' ? 'GET' : 'POST',
    headers: { origin: site, 'x-amble-account': '1', ...headers },
  }), opts);

it('rejects cross-origin changes and unauthenticated project access', async () => {
  expect((await request('register', { origin: 'https://example.org' })).status).toBe(403);
  expect((await request('login', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  for (const action of ['save', 'open', 'delete', 'verify']) {
    expect((await request(action)).status).toBe(401);
  }
  const guest = await request('status', { cookie: '__Host-amble-session=broken' });
  expect(guest.headers.get('cache-control')).toContain('no-store');
  expect(await guest.json()).toBeNull();
});

it('a registration challenge cannot substitute for a login session', async () => {
  const response = await request('register');
  expect(response.status).toBe(200);
  const cookie = response.headers.get('set-cookie')!;
  for (const part of ['__Host-amble-challenge=', 'HttpOnly', 'SameSite=Strict', 'Secure', 'Max-Age=180']) expect(cookie).toContain(part);
  expect((await response.json()).rp.id).toBe('amble.example');
  const session = cookie.split(';')[0].replace('challenge=', 'session=');
  expect((await request('open', { cookie: session })).status).toBe(401);
});
