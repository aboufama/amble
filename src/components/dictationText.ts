/** The words of talking instead of typing (Dictation.tsx): what goes in the box, and what to say when listening fails. */

/** What was in the box, then what was said: one space between them, a capital to start with, never longer than the box takes. */
export function joinSpoken(before: string, said: string, max: number): string {
  const b = before.trimEnd();
  const s = said.replace(/\s+/g, ' ').trim();
  if (!s) return before;
  const joined = b ? `${b} ${s}` : s.charAt(0).toUpperCase() + s.slice(1);
  return joined.slice(0, max);
}

/** Why listening stopped, in words for the author (null: nothing to say). */
export function whyNotHeard(error: string): string | null {
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'Let Amble use the microphone (the browser asks at the top of the page), then press Talk again.';
  if (error === 'audio-capture') return "Amble can't find a microphone on this computer.";
  // (Only where the model on this computer can't take over: see Dictation.tsx.)
  if (error === 'network' || error === 'service-not-allowed' || error === 'language-not-supported') return "Talking isn't working in this browser. You can type instead.";
  // Nothing was said, or it was stopped: the key just goes back up.
  return null;
}
