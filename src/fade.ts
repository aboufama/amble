import { flushSync } from 'react-dom';

/**
 * A change of screen (Home to the editor, a new project's page to its first question) as a short
 * cross-fade and not a cut: the browser pictures the page before and after and fades between them
 * (the View Transitions API; its length is in theme.css). Where the browser has none, or less motion
 * is asked for, the change just happens.
 */
export function fade(change: () => void): void {
  const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
  if (!doc.startViewTransition || still) return change();
  try {
    doc.startViewTransition(() => flushSync(change));
  } catch {
    change();
  }
}
