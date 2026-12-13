import { useState } from 'react';
import { keepConflictCopy, saveNow, useSaveFailure } from '../games';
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
      useStore.getState().notify('Could not save a copy. Keep this tab open and retry.', 'error');
    } finally { setBusy(false); }
  };
  return (
    <aside className="save-recovery">
      <span role="alert">{conflict ? 'Another tab changed or deleted this project. Your edits are unsaved.' :
        kind === 'session' ? 'Save paused. Allow cookies or sign back in to the same account. Keep this tab open.' :
        kind === 'size' ? 'This project exceeds the online save limit. Keep this tab open.' :
        'Amble couldn’t save online. Keep this tab open and retry.'}</span>
      <Key small onClick={() => void retry()} disabled={busy}>{conflict ? 'Save separate copy' : 'Retry save'}</Key>
    </aside>
  );
}
