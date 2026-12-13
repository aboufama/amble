import { library } from '../server/library.js';
import { observe, accountAction, boundedText, boundedBytes } from '../server/observability.js';
import { WindowLimit } from '../server/windowLimit.js';
/** Passkeys and private backups use their own namespace. The gallery never lists them.
 * Even on a public Blob store, only authenticated ciphertext leaves this handler. */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { hubOptions, StaleError, type HubStore } from './hub.js';

export interface AccountOptions {
  store: HubStore | null;
  secret: string;
  local?: boolean;
}

type Backup = { id: string; title: string; savedAt: number };
type Account = {
  name: string;
  publicKey: string;
  counter: number;
  sessions: { token: string; expires: number }[];
  used: { challenge: string; expires: number }[];
  backups: Backup[];
};
type Ticket = { challenge: string; expires: number; register: boolean; name: string };
type Session = { owner: string; token: string; expires: number };

const random = () => randomBytes(24).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('base64url');
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const ttl = 7 * 86400;
const type = 'application/octet-stream';
const attempts = new WindowLimit(600_000);
function limited(req: Request) {
  const ip = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'local';
  return attempts.exceeded(ip, 90, Date.now());
}

export async function handleAccount(req: Request, opts: AccountOptions): Promise<Response> {
  const url = new URL(req.url);
  const { store, secret } = opts;
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  const fail = (status: number, error: string) => reply({ error }, status);
  if (!store || secret.length < 24) return fail(503, 'Accounts are unavailable here.');
  const action = url.searchParams.get('action') || 'status';
  const status = action === 'status';
  const origin = url.origin;
  if ((!opts.local && url.protocol !== 'https:') || req.method !== (status ? 'GET' : 'POST') ||
      (!status && req.headers.get('origin') !== origin) || req.headers.get('x-amble-account') !== '1' ||
      !['same-origin', null].includes(req.headers.get('sec-fetch-site'))) return fail(403, 'Open Amble to continue.');
  if (!status && action !== 'library' && limited(req)) return fail(429, 'Please wait a few minutes before trying again.');
  const prefix = opts.local ? 'amble-' : '__Host-amble-';
  if (status && !req.headers.get('cookie')?.includes(prefix + 'session=')) return reply(null);
  const cookie = (name: string, data: string, age: number) => {
    headers.set('set-cookie', prefix + name + '=' + data + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age + (opts.local ? '' : '; Secure'));
  };
  // Bind ciphertext to the deploying origin and the exact record, including the owner.
  const key = Buffer.from(hkdfSync('sha256', secret, origin, 'amble/account/v1', 32));
  const seal = (scope: string, body: Uint8Array) => {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.from(scope));
    return Buffer.concat([nonce, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
  };
  const unseal = (scope: string, body: Uint8Array) => {
    const cipher = createDecipheriv('aes-256-gcm', key, body.subarray(0, 12));
    cipher.setAAD(Buffer.from(scope));
    cipher.setAuthTag(body.subarray(-16));
    return Buffer.concat([cipher.update(body.subarray(12, -16)), cipher.final()]);
  };
  function readCookie<T extends { expires: number }>(name: string): T | null {
    const start = prefix + name + '=';
    const value = req.headers.get('cookie')?.split(/;\s*/).find(s => s.startsWith(start))?.slice(start.length);
    if (!value) return null;
    try {
      const data = JSON.parse(unseal(name, Buffer.from(value, 'base64url')).toString()) as T;
      return data.expires > Date.now() ? data : null;
    } catch { return null; }
  }
  try {
    const rpID = url.hostname;
    if (action === 'register' || action === 'login') {
      const register = action === 'register';
      const name = 'Amble ' + randomBytes(4).toString('hex').toUpperCase();
      const options = register
        ? await generateRegistrationOptions({ rpID, rpName: 'Amble', userName: name, authenticatorSelection: { residentKey: 'required', userVerification: 'required' } })
        : await generateAuthenticationOptions({ rpID, userVerification: 'required' });
      const ticket: Ticket = { challenge: options.challenge, register, name, expires: Date.now() + 180_000 };
      cookie('challenge', seal('challenge', json(ticket)).toString('base64url'), 180);
      return reply(options);
    }
    const auth = action === 'verify';
    const session = readCookie<Session>('session');
    if (action === 'library' && !session) {
      let guest = readCookie<{ id: string; expires: number }>('guest');
      if (!guest) {
        if (url.searchParams.get('op') !== 'list' || req.headers.has('x-amble-library')) return fail(401, 'Allow cookies or sign back in to save.');
        if (limited(req)) return fail(429, 'Please wait before starting another session.');
        const age = 365 * 86400;
        guest = { id: random(), expires: Date.now() + age * 1000 };
        cookie('guest', seal('guest', json(guest)).toString('base64url'), age);
      }
      return await library(req, store, 'guests/v1/' + guest.id + '/', headers, seal, unseal);
    }
    const ticket = readCookie<Ticket>('challenge');
    if (auth && !ticket) return fail(401, 'That login expired. Please try again.');
    if (!auth && !session) return status ? reply(null) : fail(401, 'Please log in again.');
    let response: AuthenticationResponseJSON | RegistrationResponseJSON | undefined;
    if (auth) {
      const raw = await boundedText(req, 64000);
      if (raw === null) return fail(413, 'Passkey response too large.');
      response = JSON.parse(raw);
      if (!response?.id || typeof response.id !== 'string') return fail(400, 'Invalid passkey.');
    }
    const owner = response ? hash(origin + '/' + response.id) : session!.owner;
    const dir = 'accounts/v1/' + owner + '/';
    const path = dir + 'account';
    const file = await store.read(path);
    let account: Account | null = file ? JSON.parse(unseal(path, file.body).toString()) : null;
    const save = (data: Account) => store.write(path, seal(path, json(data)), type, file?.etag ?? 'new');
    const current = (data: Account, expires = session?.expires) => reply({ name: data.name, backups: data.backups, expires });
    const now = Date.now();
    if (response && ticket) {
      const expected = { expectedChallenge: ticket.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true };
      if (ticket.register) {
        if (account) return fail(409, 'Passkey already registered. Log in instead.');
        const result = await verifyRegistrationResponse({ ...expected, response: response as RegistrationResponseJSON }).catch(() => null);
        if (!result?.verified || result.registrationInfo.credential.id !== response.id) return fail(401, 'Passkey registration failed.');
        const { publicKey, counter } = result.registrationInfo.credential;
        account = { name: ticket.name, publicKey: Buffer.from(publicKey).toString('base64url'), counter, backups: [], sessions: [], used: [] };
      } else {
        if (!account || account.used.some(x => x.challenge === ticket.challenge)) return fail(401, 'Please try logging in again.');
        const result = await verifyAuthenticationResponse({
          ...expected, response: response as AuthenticationResponseJSON,
          credential: { id: response.id, publicKey: new Uint8Array(Buffer.from(account.publicKey, 'base64url')), counter: account.counter },
        }).catch(() => null);
        if (!result?.verified) return fail(401, 'Passkey verification failed.');
        account.counter = result.authenticationInfo.newCounter;
      }
      // Consume the challenge together with the session write. Conditional writes prevent concurrent reuse.
      account.used = account.used.filter(x => x.expires > now);
      account.used.push({ challenge: ticket.challenge, expires: ticket.expires });
      const token = random();
      const expires = now + ttl * 1000;
      account.sessions = account.sessions.filter(x => x.expires > now).slice(-7);
      account.sessions.push({ token: hash(token), expires });
      await save(account);
      cookie('session', seal('session', json({ owner, token, expires })).toString('base64url'), ttl);
      return current(account, expires);
    }
    if (!session || !account || !account.sessions.some(x => x.token === hash(session.token) && x.expires > now)) {
      return status ? reply(null) : fail(401, 'Please log in again.');
    }
    if (status) return current(account);
    if (action === 'library') return await library(req, store, dir + 'library/', headers, seal, unseal);
    if (action === 'save' && req.headers.get('x-amble-owner') !== account.name) {
      return fail(409, 'Your account changed in another tab. Reopen Saved projects before saving.');
    }
    if (action === 'logout') {
      account.sessions = account.sessions.filter(x => x.token !== hash(session.token));
      await save(account);
      cookie('session', '', 0);
      return reply(null);
    }
    if (action === 'save') {
      if (account.backups.length >= 25) return fail(409, 'Your account has 25 saves. Delete a saved copy to make space.');
      const bytes = await boundedBytes(req, 4_000_000);
      if (!bytes) return fail(413, 'Game too large for a backup.');
      let game;
      try { game = JSON.parse(gunzipSync(bytes, { maxOutputLength: 60_000_000 }).toString()); }
      catch { return fail(400, 'Invalid game file.'); }
      if (game?.format !== 'amble' || typeof game.title !== 'string' || !game.stage || !Array.isArray(game.sprites)) return fail(400, 'Invalid project.');
      const id = random();
      const target = dir + id;
      await store.write(target, seal(target, bytes), type, 'new');
      account.backups.unshift({ id, title: game.title.slice(0, 60) || 'Untitled game', savedAt: now });
      try { await save(account); }
      catch (err) {
        if (err instanceof StaleError) await store.remove([target]);
        throw err;
      }
      return current(account);
    }
    const item = account.backups.find(x => x.id === url.searchParams.get('id'));
    if (!item) return fail(404, 'This saved copy is unavailable.');
    const target = dir + item.id;
    if (action === 'open') {
      const data = await store.read(target);
      if (!data) return fail(404, 'This saved copy is unavailable.');
      headers.set('content-type', 'application/gzip');
      return new Response(unseal(target, data.body), { headers });
    }
    if (action === 'delete') {
      account.backups = account.backups.filter(x => x.id !== item.id);
      await save(account);
      await store.remove([target]);
      return current(account);
    }
    return fail(400, 'Unknown account action.');
  } catch (err) {
    if (err instanceof StaleError) return fail(409, 'Your account changed in another tab. Reopen it and try again.');
    return fail(503, 'Could not reach your account. Try again shortly.');
  }
}

const options = hubOptions(process.env, true);
export default {
  fetch(req: Request) {
    return observe(req, 'account', accountAction(req), () =>
      handleAccount(req, { store: options.store, secret: process.env.AMBLE_ACCOUNT_SECRET || '' }));
  },
};
