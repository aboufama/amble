import { myShares, removeFromHub, shareOf, shareToHub, titleCard } from './hub';
import type { Project } from '../project/types';
import { hasBuild } from '../project/world';

// A publishing choice belongs to the creating browser. Never trust a field in a
// downloaded game, a backup or a remix to authorize a new publication.
const pendingKey = (id: string) => 'amble:publish-first:' + id;
const pending = new Map<string, boolean>();
const uploading = new Set<string>();
export const galleryAvailable = typeof location !== 'undefined' && location.hostname !== 'aboufama.github.io';

export function visibility(id: string) {
  if (uploading.has(id)) return 'Publishing';
  const shared = shareOf(id);
  if (shared) return shared.share.unconfirmed ? 'Check sharing' : 'Public';
  if (pending.has(id)) return pending.get(id) ? 'Public when ready' : 'Private';
  try {
    if (localStorage.getItem(pendingKey(id))) return 'Public when ready';
  } catch { /* no browser storage */ }
  return 'Private';
}

export function setFirstPublication(id: string, publish: boolean) {
  try {
    if (publish) localStorage.setItem(pendingKey(id), '1');
    else localStorage.removeItem(pendingKey(id));
    pending.delete(id);
  } catch { pending.set(id, publish); }
  window.dispatchEvent(new Event('amble-visibility'));
}

function exclusive(id: string, run: () => Promise<void>) {
  return navigator.locks ? navigator.locks.request('amble-share:' + id, run) : run();
}

export async function makePrivate(id: string) {
  setFirstPublication(id, false);
  await exclusive(id, async () => {
    for (const [link, share] of Object.entries(myShares())) {
      if (share.projectId === id) await removeFromHub(link);
    }
  });
}

export async function publishFirst(game: Project, cover: () => Promise<string | null>) {
  const { id } = game;
  if (!hasBuild(game) || visibility(id) !== 'Public when ready') return;
  const thumb = await cover().catch(() => null);
  await exclusive(id, async () => {
    // The eye can be switched off while the first frame is being drawn.
    if (visibility(id) !== 'Public when ready') return;
    uploading.add(id);
    try {
      setFirstPublication(id, false);
      const title = game.title.trim() || 'Untitled game';
      await shareToHub(game, { title, author: '', about: '', thumb: thumb ?? titleCard(title) });
    } finally {
      uploading.delete(id);
      window.dispatchEvent(new Event('amble-visibility'));
    }
  });
}
