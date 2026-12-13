import type { Expansion } from '../compiler/expansion';

// Editor preference only. Never travels with a project or a remix.
const storageKey = 'amble.declined-expansions.v1';
function load(): string[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(items)) return items.filter(x => typeof x === 'string').slice(-64);
  } catch { /* Storage may be unavailable. */ }
  return [];
}
const declined = new Set(load());

export function declinedExpansion(projectId: string, kind: Expansion) {
  return declined.has(JSON.stringify([projectId, kind]));
}

export function declineExpansion(projectId: string, kind: Expansion) {
  declined.add(JSON.stringify([projectId, kind]));
  if (declined.size > 64) declined.delete(declined.values().next().value!);
  try { localStorage.setItem(storageKey, JSON.stringify([...declined])); }
  catch { /* Keep the preference in memory for this session. */ }
}
