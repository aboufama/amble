import { isRecording, session, setRecording } from '../telemetry';
import { confirmUser } from '../prompt';
import { Visibility, useVisibility } from './Visibility';
import { AccountButton } from './Account';
import { hasBuild } from '../project/world';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useStore } from '../store';
import { downloadProject } from '../project/persistence';
import { exportGameHtml } from '../project/exportHtml';
import { hasGameLine, buildNow, compile, flushBlocks, pickSavedProject, signInWithChatGpt } from '../actions';
import { copyGame, downloadBuildHistory, openGame } from '../games';
import { DEV_TOOLS } from './ProblemsDialog';
import { SpendMeter } from './ModeSwitch';
import { useServerConfig } from './useServerConfig';
import { Icon, Key } from './Keys';

/**
 * The map view's top bar: back to My games, the game's name, Share, and ⋯ More for everything else
 * (settings, copies, files, building again). Inside a game (its blocks) the full menu bar is there.
 */
export function TopBar() {
  const id = useStore(s => s.project.id);
  const hasIdea = useStore(s => hasGameLine(s.project));
  const state = useVisibility(id);
  const title = useStore((s) => s.project.title);
  const update = useStore((s) => s.update);
  const setDialog = useStore((s) => s.setDialog);
  const notify = useStore((s) => s.notify);
  const codex = useStore((s) => s.codex);
  const signedIn = useStore((s) => s.settings.useChatGpt && s.codex?.auth === 'chatgpt');
  const compiling = useStore((s) => s.compile.status === 'running');
  // Nothing to share before a game is made.
  const built = useStore((s) => hasBuild(s.project));
  const restore = useStore((s) => s.restore);
  const setRestore = useStore((s) => s.setRestore);
  const server = useServerConfig();
  // Settings (keys, models) is for someone running their own copy: never on the hosted site.
  const showSettings = DEV_TOOLS || (server !== null && !server.serverKey && !server.hosted);
  const [recording, showRecording] = useState(isRecording);
  useEffect(() => {
    const sync = () => showRecording(isRecording());
    window.addEventListener('amble-recording', sync);
    return () => window.removeEventListener('amble-recording', sync);
  }, []);
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      moreRef.current?.querySelector<HTMLButtonElement>('.more-key')?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    // The first item has the focus, for the keyboard.
    moreRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const act = (fn: () => void | Promise<void>) => async () => {
    setOpen(false);
    // (The focus goes back to the key that opened the menu, not nowhere.)
    moreRef.current?.querySelector<HTMLButtonElement>('.more-key')?.focus();
    try {
      await fn();
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  /** Up and down move through the menu. */
  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(moreRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <header className="topbar">
      <Key small className="topbar-back" aria-label="Back to your projects" onClick={() => useStore.getState().openHome(true)}>
        <Icon name="back" size={18} />
        <span className="topbar-label">Your projects</span>
      </Key>
      <label className="topbar-title">
        <input ref={titleRef} value={title} size={Math.max(8, Math.min(28, title.length + 1))} onChange={(e) => update((p) => void (p.title = e.target.value))} aria-label="Project title" placeholder="Untitled game" maxLength={60} />
        <span className="topbar-pencil" aria-hidden="true">
          <Icon name="pencil" size={16} />
        </span>
      </label>
      <span className="topbar-space" />
      <SpendMeter />
      {recording && <Key small onClick={() => setRecording(false)}>Stop recording</Key>}
      {(hasIdea || built) && <Visibility id={id} title={title} built={built} onShare={() => setDialog('share')} />}
      <AccountButton />
      <Key small className="topbar-share" disabled={!built || state === 'Publishing' || state === 'Public when ready'} onClick={() => setDialog('share')}>
        <Icon name="share" size={18} />
        <span className="topbar-label">Share</span>
      </Key>
      <div className="more" ref={moreRef}>
        <Key small icon className="more-key" aria-label="More" aria-haspopup="menu" aria-expanded={open} title="More" onClick={() => setOpen((o) => !o)}>
          <Icon name="more" size={18} />
        </Key>
        {open && (
          <div className="more-menu" role="menu" aria-label="More" onKeyDown={arrows}>
            {codex?.installed &&
              (signedIn ? (
                <button role="menuitem" onClick={act(() => setDialog('settings'))}>
                  <span className="account-dot" aria-hidden="true" /> Signed in
                </button>
              ) : (
                <button role="menuitem" onClick={act(() => (codex.login.pending ? setDialog('settings') : void signInWithChatGpt()))}>
                  {codex.login.pending ? 'Signing in…' : 'Sign in'}
                </button>
              ))}
            {showSettings && (
              <button role="menuitem" onClick={act(() => setDialog('settings'))}>
                Settings
              </button>
            )}
            <button
              role="menuitem"
              onClick={act(async () => {
                await copyGame(useStore.getState().project.id, true);
                notify('This is your copy. The first one is in Your projects.', 'info');
              })}
            >
              Make a copy
            </button>
            <button
              role="menuitem"
              onClick={act(async () => {
                const project = await pickSavedProject();
                if (project) await openGame(project, { keep: true });
              })}
            >
              Load from your computer
            </button>
            <button
              role="menuitem"
              onClick={act(() => {
                flushBlocks();
                downloadProject(useStore.getState().project);
              })}
            >
              Save to your computer
            </button>
            <button role="menuitem" onClick={act(async () => void (await exportGameHtml(await buildNow())))}>
              Export playable web page
            </button>
            {/* A developer's tool (every build in full, for finding out what went wrong): on the dev server, or with ?dev. */}
            {location.hostname !== 'aboufama.github.io' && (
              <button role="menuitem" onClick={act(async () => {
                if (isRecording()) return setRecording(false);
                if (await confirmUser({
                  title: 'Record this tab for debugging?',
                  message: 'Amble will send future game prompts, generated replies, version code and errors to the site team’s Vercel logs, including private games. Avoid personal information. Recording ends when you stop it or reload. Session ' + session,
                  confirmLabel: 'Start recording',
                })) setRecording(true);
              })}>
                {recording ? 'Stop recording' : 'Record a debug session'}
              </button>
            )}
            {DEV_TOOLS && (
              <button role="menuitem" onClick={act(() => void downloadBuildHistory())}>
                Download build history
              </button>
            )}
            <span className="more-rule" role="separator" />
            {restore && (
              <button
                role="menuitem"
                onClick={act(() => {
                  restore.run();
                  setRestore(null);
                })}
              >
                Restore {restore.what}
              </button>
            )}
            <button role="menuitem" disabled={compiling} onClick={act(() => void compile(undefined, { fresh: true }))}>
              Make it again
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
