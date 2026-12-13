import { resetLibrary, revisionOf } from '../project/cloud';
import { dropAllTraces } from '../project/traces';
import { blankProject } from '../project/examples';
import { uid } from '../project/ids';
import { accountExpiry, apiFetch, stopRecording } from '../telemetry';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useStore } from '../store';
import { listGames, loadGame, loadStartingGame, setOpenGameId, type GameInfo } from '../project/myGames';
import { isProject } from '../project/persistence';
import { openGame, saveNow, saveCurrentAsNew, hasUnsavedChanges, useSaveFailure } from '../games';
import { Modal } from './Dialogs';
import { Key } from './Keys';
import './account.css';

type Account = { name: string; expires?: number; backups: { id: string; title: string; savedAt: number }[] };
const useSession = create<{ account: Account | null }>(() => ({ account: null }));
const staticSite = typeof location !== 'undefined' && location.hostname === 'aboufama.github.io';
const local = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
let revision = 0;
const sessionChange = 'amble:account-changed';
useSession.subscribe(({ account }, before) => {
  if (before.account?.name !== account?.name) stopRecording();
  accountExpiry(account?.expires);
});
function notifyOtherTabs() {
  try { localStorage.setItem(sessionChange, crypto.randomUUID()); } catch { /* Storage is optional. */ }
}

async function request(action: string, body?: Blob | string, id?: string) {
  const url = new URL('/api/account', location.origin);
  url.searchParams.set('action', action);
  if (id) url.searchParams.set('id', id);
  const res = await apiFetch(url, {
    method: action === 'status' ? 'GET' : 'POST', cache: 'no-store',
    headers: { 'x-amble-account': '1', 'x-amble-owner': useSession.getState().account?.name ?? '' }, body,
  });
  if (!res.ok) {
    if (res.status === 401) { stopRecording(); useSession.setState({ account: null }); }
    const info = await res.json().catch(() => null);
    throw new Error(info?.error || "Couldn't reach your account. Try again.");
  }
  return res;
}

async function refresh() {
  const current = ++revision;
  const account = await (await request('status')).json();
  if (current === revision) useSession.setState({ account });
}

export function AccountButton({ home = false }: { home?: boolean }) {
  const account = useSession(s => s.account);
  const setDialog = useStore(s => s.setDialog);
  useEffect(() => {
    if (home || staticSite) return;
    const check = () => void refresh().catch(stopRecording);
    const changed = (event: StorageEvent) => {
      if (event.key !== sessionChange) return;
      stopRecording();
      if (!hasUnsavedChanges() && useStore.getState().compile.status !== 'running') { location.reload(); return; }
      check();
    };
    window.addEventListener('storage', changed);
    check();
    window.addEventListener('focus', check);
    return () => { window.removeEventListener('focus', check); window.removeEventListener('storage', changed); };
  }, [home]);
  if (staticSite) return null;
  return (
    <div className={home ? 'home-account' : 'editor-account'}>
      {home && !account && <span>Save your projects across devices</span>}
      <Key small onClick={() => setDialog('account')}>
        {account ? (home ? 'Saved projects' : 'Save to account') : (home ? 'Log in' : 'Log in to save')}
      </Key>
    </div>
  );
}

export function AccountDialog() {
  const account = useSession(s => s.account);
  const home = useStore(s => s.home);
  const current = useStore(s => s.project);
  const [games, setGames] = useState<GameInfo[]>([]);
  const [bring, setBring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState('');
  const close = () => useStore.getState().setDialog(null);
  useEffect(() => {
    if (account) void saveNow().then(listGames).then(setGames).catch(() => setError("Couldn’t read your online projects."));
  }, [account]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNote('');
    setDeleting('');
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Please try again.'); }
    finally { setBusy(false); }
  };
  const update = async (action: string, body?: Blob | string, id?: string, registering = false) => {
    const identityChange = action === 'logout' || action === 'verify';
    const reconnect = useSaveFailure.getState().kind === 'session' && action === 'verify';
    if (identityChange) {
      if (useStore.getState().compile.status === 'running') throw new Error('Wait for the build to finish first.');
      if (!reconnect && !(await saveNow())) throw new Error('Retry the online save before changing accounts.');
      stopRecording();
    }
    const data = await (await request(action, body, id)).json();
    if (identityChange) notifyOtherTabs();
    revision++;
    useSession.setState({ account: data });
    if (identityChange && !reconnect) {
      const state = useStore.getState();
      const carry = action === 'verify' && (registering || bring) && !state.home && revisionOf(state.project.id);
      resetLibrary();
      dropAllTraces();
      setGames([]);
      const project = carry ? { ...state.project, id: uid('p') } : (await loadStartingGame()) ?? blankProject();
      state.setProject(project);
      setOpenGameId(project.id);
      if (carry) {
        // A new private id keeps the guest version and all share credentials separate.
        await saveCurrentAsNew();
      }
      window.dispatchEvent(new Event('amble-library-change'));
    } else if (reconnect && !(await saveNow())) throw new Error('Sign back in to the original account to resume saving.');
  };
  const login = (register: boolean) => run(async () => {
    if (!window.PublicKeyCredential || !window.isSecureContext) throw new Error('Use a browser that supports passkeys on the live Amble site.');
    const optionsJSON = await (await request(register ? 'register' : 'login')).json();
    let credential;
    try {
      credential = register ? await startRegistration({ optionsJSON }) : await startAuthentication({ optionsJSON });
    } catch {
      throw new Error('Passkey sign-in was cancelled or unavailable. You can keep working as a guest.');
    }
    await update('verify', JSON.stringify(credential), undefined, register);
  });
  const save = (id: string) => run(async () => {
    const game = id === current.id ? current : await loadGame(id);
    if (!game) throw new Error("Couldn't open that project.");
    const file = await new Response(new Blob([JSON.stringify(game)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    if (file.size > 4_000_000) throw new Error('This game is too large for a backup.');
    await update('save', file);
    setNote('Saved a private copy of ' + game.title + '.');
  });
  const open = (id: string) => run(async () => {
    const res = await request('open', undefined, id);
    const game = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).json();
    if (!isProject(game)) throw new Error("Couldn't open this saved project.");
    const opened = await openGame(game, { keep: true });
    if (opened.id === current.id) throw new Error('Save your current changes before opening a copy.');
    close();
  });
  const choices = home ? games : [{ id: current.id, title: current.title }];
  return (
    <Modal title={account ? 'Saved projects' : 'Log in to save your projects'} className="account-dialog" onClose={() => { if (!busy) close(); }}>
      {local && <p className="account-notice">Local preview only. Account saves reset when the server restarts.</p>}
      {error && <p role="alert" className="share-error">{error}</p>}
      {note && <p role="status">{note}</p>}
      {account ? (
        <>
          <div className="account-row">
            <strong>{account.name}</strong>
            <Key small disabled={busy} onClick={() => void run(async () => { await update('logout'); close(); })}>Log out</Key>
          </div>
          <p>Your projects save automatically to your account. Save a copy to keep a separate backup.</p>
          <div className="account-list">
            {choices.map(g => (
              <div key={g.id} className="account-row">
                <span>{g.title || 'Untitled game'}</span>
                <Key small kind="accent" disabled={busy} onClick={() => void save(g.id)}>Save a copy</Key>
              </div>
            ))}
          </div>
          <h3>In your account</h3>
          <p>Opening a backup creates a separate project.</p>
          <div className="account-list">
            {!account.backups.length && <p>No cloud saves yet.</p>}
            {account.backups.map(b => (
              <div key={b.id} className="account-row">
                <span>{b.title}<small>{new Date(b.savedAt).toLocaleString()}</small></span>
                {deleting === b.id ? (
                  <>
                    <Key small disabled={busy} onClick={() => setDeleting('')}>Cancel</Key>
                    <Key small disabled={busy} onClick={() => void run(() => update('delete', undefined, b.id))}>Delete save</Key>
                  </>
                ) : (
                  <>
                    <Key small disabled={busy} onClick={() => void open(b.id)}>Open copy</Key>
                    <Key small disabled={busy} onClick={() => setDeleting(b.id)}>Delete</Key>
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>Use a passkey to save private copies and open them on devices where you have that passkey. Keep it safe. You’ll need it to log in again.</p>
          <div className="account-row">
            <Key kind="accent" disabled={busy} onClick={() => void login(false)}>Log in with a passkey</Key>
            <Key disabled={busy} onClick={() => void login(true)}>Create account</Key>
          </div>
          <p>Guest projects save online. Clearing cookies loses guest access.</p>
          {!home && <>
            <p>Creating an account copies your current saved game into it.</p>
            <label><input type="checkbox" checked={bring} onChange={event => setBring(event.target.checked)} /> Also copy this game when signing in to an existing account</label>
          </>}
          <Key small disabled={busy} onClick={close}>Continue as guest</Key>
        </>
      )}
    </Modal>
  );
}
