import type { GameInfo } from './myGames';
import { isProject } from './persistence';
import { migrateProject } from './migrate';

// Read-only bridge. Never create a database, delete old games or transfer a
// previous visitor's project into a guest/account library on page load.
async function read(key: string): Promise<unknown> {
  if (typeof indexedDB === 'undefined') return;
  if (indexedDB.databases && !(await indexedDB.databases()).some(d => d.name === 'keyval-store')) return;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('keyval-store');
    request.onupgradeneeded = () => { request.transaction?.abort(); resolve(undefined); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const get = db.transaction('keyval', 'readonly').objectStore('keyval').get(key);
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      } catch (e) { reject(e); } finally { db.close(); }
    };
  });
}

export async function earlierProjects(): Promise<Pick<GameInfo, 'id' | 'title'>[]> {
  const list = await read('amble:games');
  const games = Array.isArray(list) ? list.filter(g => typeof g?.id === 'string' && typeof g.title === 'string') : [];
  const old = await read('amble:project');
  if (isProject(old) && !games.some(g => g.id === old.id)) games.push({ id: '', title: old.title });
  return games;
}

export async function earlierProject(id: string) {
  const game = await read(id ? 'amble:game:' + id : 'amble:project');
  if (!isProject(game)) throw new Error('Could not read that earlier project.');
  return migrateProject(game);
}
