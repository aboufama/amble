import { useSyncExternalStore } from 'react';
import { galleryAvailable, makePrivate, setFirstPublication, visibility } from '../hub/visibility';
import { useStore } from '../store';
import { confirmUser } from '../prompt';
import { LineIcon } from './LineIcons';

function subscribe(change: () => void) {
  window.addEventListener('amble-visibility', change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener('amble-visibility', change);
    window.removeEventListener('storage', change);
  };
}

export function useVisibility(id: string) {
  return useSyncExternalStore(subscribe, () => visibility(id));
}

export function Eye({ visible }: { visible: boolean }) {
  return <LineIcon name={visible ? 'eye' : 'eyeOff'} size={17} />;
}

export function Visibility({ id, title, built, onShare }: { id: string; title: string; built: boolean; onShare(): void }) {
  const state = useVisibility(id);
  if (!galleryAvailable) return null;
  const visible = state !== 'Private';
  const toggle = async () => {
    try {
      if (!visible) {
        if (built) onShare();
        else setFirstPublication(id, true);
        return;
      }
      if (state !== 'Public when ready' && !await confirmUser({
        title: 'Make this project private?',
        message: 'This removes all public versions of “' + title + '” shared from this browser. Their links will stop working. Copies others already made will stay with them.',
        confirmLabel: 'Make private',
      })) return;
      await makePrivate(id);
    } catch (err) {
      useStore.getState().notify((err as Error).message, 'error');
    }
  };
  return (
    <button type="button" className="visibility-eye" aria-label={state + ' · ' + title}
      title={visible ? 'Make private' : 'Make public so anyone can play and remix'}
      disabled={state === 'Publishing'} onClick={() => void toggle()}>
      <Eye visible={visible} />{state}
    </button>
  );
}
