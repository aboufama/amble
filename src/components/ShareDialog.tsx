import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { buildNow, flushBlocks, getPlayer } from '../actions';
import { compileNeedsRequest } from '../compiler/compile';
import { copyText, listHub, playLink, shareOf, shareToHub, titleCard } from '../hub/hub';
import { Modal } from './Dialogs';
import { Key } from './Keys';
import { LineIcon } from './LineIcons';

type Step = { kind: 'form' } | { kind: 'sharing'; what: string } | { kind: 'done'; id: string } | { kind: 'error'; message: string };

/**
 * Share: puts the game in the hub, where anyone can open it, play it and make their own version,
 * and gives a link that opens it straight away. A game this browser shared before can be updated
 * (the same link) or shared again as a new one.
 */
export function ShareDialog() {
  const setDialog = useStore((s) => s.setDialog);
  const project = useStore((s) => s.project);
  const before = shareOf(project.id);
  const [title, setTitle] = useState(project.title || '');
  // Empty every time: a shared computer must not show the last child's name.
  const [author, setAuthor] = useState('');
  const [thumb, setThumb] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [copied, setCopied] = useState(false);
  // Is there a hub here to share to? (null while asking.)
  const [hubHere, setHubHere] = useState<boolean | null>(null);
  const close = () => setDialog(null);

  useEffect(() => {
    void listHub().then((h) => setHubHere(h.ok || h.reason !== 'off'));
  }, []);

  useEffect(() => {
    // The card's picture: the stage as it is now.
    void getPlayer()
      ?.snapshot()
      .then((url) => setThumb(url));
  }, []);

  const share = async (asNew: boolean) => {
    try {
      flushBlocks();
      let game = useStore.getState().project;
      if (compileNeedsRequest(game)) {
        // So it plays for everyone the moment they open it, with nothing left to build.
        setStep({ kind: 'sharing', what: 'Building your game first…' });
        try {
          game = await buildNow();
        } catch {
          game = useStore.getState().project;
        }
      }
      setStep({ kind: 'sharing', what: 'Sharing…' });
      const name = title.trim() || 'Untitled game';
      const id = await shareToHub(game, { title: name, author: author.trim(), about: '', thumb: thumb ?? titleCard(name) }, asNew ? undefined : before?.id);
      setStep({ kind: 'done', id });
    } catch (err) {
      setStep({ kind: 'error', message: (err as Error).message });
    }
  };

  if (step.kind === 'done') {
    const link = playLink(step.id);
    return (
      <Modal title="Shared" onClose={close} className="share-modal">
        <div className="share-link">
          <input className="prompt-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Link to your game" />
          <Key
            className="share-copy"
            onClick={async () => {
              setCopied(await copyText(link));
              window.setTimeout(() => setCopied(false), 1600);
            }}
          >
            <LineIcon name="copy" /> {copied ? 'Copied' : 'Copy link'}
          </Key>
        </div>
        <div className="dialog-actions">
          <Key
            onClick={() => {
              close();
              useStore.getState().openHome(true);
              // (Down to the shared games themselves, which are below Your projects.)
              window.setTimeout(() => document.getElementById('everyones-games')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
            }}
          >
            See the hub
          </Key>
          <Key kind="accent" className="ok" onClick={close}>
            Done
          </Key>
        </div>
      </Modal>
    );
  }

  const busy = step.kind === 'sharing';
  return (
    <Modal title="Share your game" onClose={close} className="share-modal">
      <div className="share-top">
        <div className="share-thumb">{thumb ? <img src={thumb} alt="" /> : <span>{title || 'Your game'}</span>}</div>
        <div className="share-fields">
          <label className="share-field">
            <span>Name of the game</span>
            <input className="prompt-input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} disabled={busy} autoFocus />
          </label>
          <label className="share-field">
            <span>Nickname</span>
            <input className="prompt-input" value={author} maxLength={24} onChange={(e) => setAuthor(e.target.value)} disabled={busy} />
          </label>
        </div>
      </div>
      <p className="share-note">Use a nickname, not your real name.</p>
      {hubHere === false && <p className="share-error">Sharing isn't available here.</p>}
      {step.kind === 'error' && <p className="share-error">{step.message}</p>}
      <div className="dialog-actions">
        {busy ? (
          <span className="share-busy">{step.what}</span>
        ) : before ? (
          <>
            <Key onClick={() => void share(true)}>Share as a new game</Key>
            <Key kind="accent" className="ok" onClick={() => void share(false)} disabled={hubHere === false}>
              Update my shared game
            </Key>
          </>
        ) : (
          <>
            <Key onClick={close}>Cancel</Key>
            <Key kind="accent" className="ok" onClick={() => void share(true)} disabled={hubHere === false}>
              Share
            </Key>
          </>
        )}
      </div>
    </Modal>
  );
}
