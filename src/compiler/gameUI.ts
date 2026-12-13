/** Wording for controls, HUD and outcomes. The speaker's words have their own rules. */
export const UI_WRITING = `For game UI, write for the player's next decision. Preserve the author's wording, language, requested UI, dialogue, captions and accessibility options.
- Use a specific verb on a button. Name what resets when there's a choice (Retry level vs Restart run). Never invent ranks, lore, hints, praise or a second line to fill space.
- Teach ONE useful action at a time: actual key + verb. On success retire it, including on retry, then teach the next unfamiliar action when relevant. Track actions separately. No countdown, permanent help strip or restart reminder. Keep essential objectives visible and full bindings in howToPlay.
- One home per fact. Align changing digits. Label ambiguous gauges and counts, include real targets or units. If a unit already names the value, omit the heading. Give the most important number priority. Compose one instrument from the game’s materials. No card per stat.
- At the finish, clear play prompts and redundant HUD. Give the actual result or cause, an earned value if useful, and the real next action. Leave the decisive moment visible.`;

/** Applies to generated games, never the surrounding editor. Keep accessibility text
 * and things the author actually asked for, including menus in older projects. */
export const UI_LAYOUT = `# Interface rules, also on later edits
- Open-ended polish means improving the existing play loop, timing or legibility and removing distractions. Avoid adding content, counters or effects to signal effort. Keep the author's choices. No unsolicited modes, shops, settings, tutorials or achievements. No marketing copy, eyebrow, tagline, fake status, repeated title, decorative subtitle or feature list.
- A default title screen has the game's exact title once and ONE prominent start action (1–3 plain words). No other visible copy. Hide play counters, tutorials and key legends until play starts. Place replay near an edge. Keep it clickable.
- Art-direct the menu as part of the game. Frame the actual protagonist and a landmark in the live world. Put the title and action together in deliberate negative space clear of the hero, with generous margins at both 480×360 and widescreen. Use the world's material or silhouette as the button shape and its reward color for focus. Pick one display face, one readable text face, one primary accent, high contrast even over motion. No dashboard, stacked chips, generic floating card or web gradient button.
- Give controls legible names, predictable order, visible focus and real hover/press feedback without layout shifts. Start instantly on Enter or click. No auto-start on unrelated keys. A submenu must have a visible keyboard-accessible way back. Reuse the start and reset path safely on every replay.
- Use the edges for HUD. Integrate new mechanics into existing feedback. Keep the center and path clear.`;

export const GAME_UI = `${UI_LAYOUT}\n${UI_WRITING}`;

export const PAGE_UI = `${GAME_UI}
- On desktop, hide touch pads. Use tabular digits and stable widths. Keep controls, captions and counters legible and separate even at 480×360. Reserve space for live changes. Make [hidden] override layout CSS.
- For new or redesigned HTML title menus, put data-amble-menu on the visible container, the exact game title in one h1, and data-amble-start on the single real button. Use a short verb (Play, Start, Ride). Hide all other visible UI during the title. Only if the author requested more title choices or text, mark the container data-amble-menu="custom". No autoplay or destructive DOM removal on start. Hide the menu on Enter and click. For a Three.js title with a featured character, pose it facing the viewer in front of a perspective camera and aim at its center. During the title ONLY, instead of renderer.render(scene,camera), call the built-in window.ambleFrameTitle(renderer,scene,camera,hero,'right') every frame. Pass the real hero group. It frames the entire hero in the right half at every aspect ratio. Keep text in the left 46%. No manual view offsets. Preserve existing menu markup and behavior on unrelated edits.`;

/** Give long-running projects a place for their earliest design constraints too.
 * Full instructions are still attached to the project. This is only the reminder. */
export function designHistory(words: string[], budget = 4000): string {
  const rules = words.map(x => x.trim()).filter(Boolean);
  const all = rules.join('\n');
  if (all.length <= budget) return all;
  // Recent changes stay verbatim when possible. Reserve half for the original
  // premise and older requests, in chronological order.
  const earlier = rules.slice();
  const recent: string[] = [];
  let left = budget;
  while (earlier.length > 1 && left - earlier.at(-1)!.length - 1 >= budget / 2) {
    const rule = earlier.pop()!;
    recent.unshift(rule);
    left -= rule.length + 1;
  }
  const limit = Math.floor((left + 1) / earlier.length) - 1;
  if (limit < 24) return all.slice(0, Math.floor(budget / 4)) + '\n…\n' + all.slice(-(budget - Math.floor(budget / 4) - 3));
  return [...earlier.map(rule => rule.length <= limit ? rule : rule.slice(0, limit - 1) + '…'), ...recent].join('\n');
}

/** A routine idea keeps the first-game prompt. New UI is opt-in through
 * ordinary language, never through a setting or an extra planning call. */
export function asksForUI(requests: readonly (string | undefined)[]) {
  return requests.some(words => words && /\b(?:ui|hud|interface|menus?|title (?:card|screen)|pause screen|results? screen|keycaps?|control hints?|health bar|scoreboard|tutorial|button labels?|on[- ]screen controls)\b/i.test(words));
}
