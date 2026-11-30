/**
 * Draws a page's 3D models without showing the page: a hidden frame, locked like the stage's
 * (pageFrame.ts), runs it and sends back a picture of each model its script names
 * (window.ambleModels). For a game written ahead of its author's answers (src/compiler/pageBuild.ts): its models show on the map while they are still answering.
 */
import { CHANNEL } from './protocol';
import { modelPictures, pageDocument } from './pageFrame';

/** Each model's picture, by name in lower case ({} when the page names none, can't run, or takes too long). */
export function drawModels(page: string, signal?: AbortSignal, timeoutMs = 9000): Promise<Record<string, string>> {
  // (Not where there is no real browser to run it in, like the unit tests' jsdom.)
  if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent) || signal?.aborted) return Promise.resolve({});
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.title = 'Model';
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:240px;border:0;pointer-events:none;';
    const end = (pictures: Record<string, string>) => {
      window.clearTimeout(timer);
      window.removeEventListener('message', hear);
      signal?.removeEventListener('abort', stop);
      frame.remove();
      resolve(pictures);
    };
    const hear = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow) return;
      const msg = event.data as { channel?: string; type?: string; pictures?: unknown } | null;
      if (msg?.channel === CHANNEL && msg.type === 'models') end(modelPictures(msg.pictures));
    };
    const stop = () => end({});
    const timer = window.setTimeout(stop, timeoutMs);
    window.addEventListener('message', hear);
    signal?.addEventListener('abort', stop);
    frame.srcdoc = pageDocument(page, { origin: window.location.origin, base: new URL(import.meta.env?.BASE_URL ?? '/', window.location.href).href, run: false, models: true });
    document.body.append(frame);
  });
}
