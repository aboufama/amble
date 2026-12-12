import { useEffect, useRef, useState } from 'react';
import type { Dial } from '../blocks/spec';
import { DEFAULT_DIAL } from '../project/controls';
import { resolveTransport } from '../compiler/openai';
import { knownServerConfig } from '../compiler/devServer';
import { guessMode } from '../project/idea';
import type { WorldMode } from '../project/types';
import { useStore } from '../store';
import { Eye } from './Visibility';
import { galleryAvailable } from '../hub/visibility';
import { GameDial } from './GameDial';
import { Key } from './Keys';

/**
 * "What do you want to make?": the idea, and under it in the same box the dial (how much of the game
 * Amble makes) and the button that makes it. One box in two places, the same in both: on
 * Home, and on a new project's own page (NewProjectStart.tsx), where it stands where Home's does.
 */
export function IdeaBox({ busy, onMake }: { busy: boolean; onMake(idea: { words: string; dial: Dial; mode: WorldMode; makes: boolean; publish: boolean }): void }) {
  const notify = useStore((s) => s.notify);
  const setDialog = useStore((s) => s.setDialog);
  const [publish, setPublish] = useState(galleryAvailable);
  const [idea, setIdea] = useState('');
  const [dial, setDial] = useState<Dial>(DEFAULT_DIAL);
  // Can words be built here? (A key in Settings, the site's own key, or a ChatGPT sign-in.) Unknown at first.
  const [account, setAccount] = useState<boolean | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Ready to type (on a phone that would raise the keyboard over the page: there, a tap does it).
    if (!window.matchMedia('(pointer: coarse)').matches) input.current?.focus();
    resolveTransport(useStore.getState().settings).then(
      (t) => setAccount(Boolean(t)),
      () => setAccount(false),
    );
  }, []);

  const words = idea.trim();
  // On "My blocks" Amble makes nothing: the sentence goes on the stage, and the blocks are the game.
  const makes = dial > 0;
  // (2D or 3D is the first question after this, with a picture of each: here it is only guessed from the idea, as the one to offer first.)
  const mode: WorldMode = guessMode(words);
  const make = () => {
    if (!words || busy) return;
    if (makes && account === false) {
      // Nothing to build with. On the site that is not the visitor's to fix; on a copy of one's own, Settings is where a key goes.
      if (knownServerConfig()?.hosted) return notify("Amble can't make games right now. Try later.", 'error');
      notify('Making a game from an idea needs an API key here. Add one in Settings, then try again.', 'error');
      setDialog('settings');
      return;
    }
    onMake({ words, dial, mode, makes, publish });
  };

  return (
    <div className="home-make">
      <label className="home-label" htmlFor="home-idea">
        What do you want to make?
      </label>
      <div className="home-composer">
        <textarea
          id="home-idea"
          ref={input}
          value={idea}
          rows={2}
          maxLength={600}
          placeholder="Type your game idea here"
          onChange={(e) => setIdea(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!e.repeat) make();
            }
          }}
        />
        <div className="home-knobs">
          <div className="home-knob-set">
            <div className="home-knob">
              <span className="home-knob-label">Size</span>
              <GameDial look="page" value={dial} onChange={setDial} />
            </div>
          </div>
          <Key kind="accent" className="home-make-button" disabled={!words || busy} onClick={make}>
            Make my game
          </Key>
        </div>
      </div>
      {galleryAvailable && (
        <div className="visibility-note">
          <button type="button" className="visibility-eye" aria-pressed={publish} disabled={busy} onClick={() => setPublish(!publish)}>
            <Eye visible={publish} />{publish ? 'Public' : 'Private'}
          </button>
          <span aria-live="polite">{publish
            ? 'Anyone can see your idea and remix your first playable game. Click the eye to make it private.'
            : 'Your project stays private unless you share it.'}</span>
        </div>
      )}
      {makes && account === false && <p className="home-note">{knownServerConfig()?.hosted ? "Amble can't make games right now." : 'Needs an API key (Settings).'}</p>}
    </div>
  );
}
