import { useState } from 'react';
import { flushBlocks } from '../actions';
import { keepConflictCopy, saveNow, useSaveFailure } from '../games';
import { downloadProject } from '../project/persistence';
import { useStore } from '../store';
import { Key } from './Keys';

export function SaveRecovery() {
  const kind = useSaveFailure(s => s.kind);
  const [busy, setBusy] = useState(false);
  if (!kind) return null;
  const conflict = kind === 'conflict';
  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (conflict) await keepConflictCopy();
      else await saveNow();
    } catch {
      useStore.getState().notify('Could not save a copy. Download your changes first.', 'error');
    } finally { setBusy(false); }
  };
  return (
    <aside className="save-recovery">
      <span role="alert">{conflict ? 'Another tab changed or deleted this project. Your edits are unsaved.' : 'Changes not saved. Check available storage.'}</span>
      <Key small onClick={() => void retry()} disabled={busy}>{conflict ? 'Save separate copy' : 'Retry save'}</Key>
      <Key small onClick={() => { flushBlocks(); downloadProject(useStore.getState().project); }}>Download current file</Key>
    </aside>
  );
}
