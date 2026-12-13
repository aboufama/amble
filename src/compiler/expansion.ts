/** A model can nominate an editor action, never supply executable instructions
 * or arbitrary button text. Accepting submits a normal, versioned change. */
export const expansions = {
  JOURNEY: {
    question: 'Turn this into a three-stage journey?',
    action: 'Build stages',
    wish: 'Build a three-stage journey. Keep the current game intact as the first stage. Hand-design two distinct, solvable stages that teach a deeper use of the same skills. Give each a different mood and a satisfying transition. A retry resets just the current stage. Finish with a real ending and replay. Use a single list of stage definitions with a shared load and reset path. Verify that every stage is winnable with the actual game rules. Keep the title uncluttered.',
  },
  SELECT: {
    question: 'Let players revisit unlocked stages?',
    action: 'Build stage select',
    wish: 'Add a compact stage selection menu in the world’s style. Let players return to any unlocked stage without losing their furthest unlock this session. Keep the original start action and the direct next-stage flow. Include a keyboard and pointer route back to the menu. Show locked stages clearly. Avoid extra title copy, new counters and unrelated changes. Preserve all levels, controls and outcomes.',
  },
} as const;
export type Expansion = keyof typeof expansions;

export function expansionChoices(previous: string[], changes: string[]): Expansion[] {
  if (previous.length < 2 || !changes.length || changes.some(c => Object.values(expansions).some(x => x.wish === c))) return [];
  const asks = changes.join(' ');
  // The idea and look are setup, not evidence a child wants more complexity.
  // Keep early edits unchanged except when the author asks to go further.
  const growing = /\b(?:(?:longer|bigger|deeper|another) (?:journey|adventure|world)|(?:journey|adventure) (?:beyond|continues?)|(?:next|more|harder) challenges?|go further|outgrow\w*|revisit|mastery|campaign|unlock (?:more|new))\b/i.test(asks);
  if (previous.length < 4 && !growing) return [];
  if (/\b(?:no|avoid|without|don't|do not|never)\b.{0,40}\b(?:menu|stages?|levels?|campaign|chapters?)\b/i.test([...previous, ...changes].join('\n'))) return [];
  const history = [...previous, ...changes].join(' ');
  if (/\b(?:(?:one|single)[- ](?:level|stage|chapter) only|only (?:one|a single) (?:level|stage|chapter)|keep (?:it|this|the game) (?:simple|small))\b/i.test(history)) return [];
  const multiple = /\b(?:multiple|several|more|two|three|four|five|six|many|[2-9]|\d{2,})[- ](?:levels?|stages?|chapters?|islands?|worlds?)\b|(?:stage|level|chapter) (?:two|three|[2-9])\b/i.test(history);
  if (/\b(?:stage|level|chapter) (?:select\w*|menu|picker)\b/i.test(history)) return [];
  if (/\b(?:add|build|create|give me|make)\b.{0,30}\b(?:stages|levels|chapters|campaign|menu)\b/i.test(asks)) return [];
  return multiple ? ['SELECT'] : ['JOURNEY'];
}

export function expansionGuide(choices: Expansion[]) {
  if (!choices.length) return '';
  const rules = [
    choices.includes('JOURNEY') && 'JOURNEY if one complete replayable challenge could support two genuinely different further stages using existing mechanics.',
    choices.includes('SELECT') && 'SELECT only if multiple playable stages already exist and players cannot revisit them directly.',
  ].filter(Boolean);
  return '\nAfter completing the requested edit, decide if the game has outgrown its current structure. Never implement an unsolicited expansion. ' +
    rules.join(' ') + ' If neither clearly improves this game, choose NONE. Close every edit with its required end marker. As a separate final line AFTER the last end marker, append exactly @@ OFFER followed by a space and one of ' + [...choices, 'NONE'].join(', ') + '. No explanation.';
}

export function readExpansion(reply: string, allowed: Expansion[]) {
  const match = /(?:^|\n)@@ OFFER ([A-Z_]+)\s*$/.exec(reply);
  const offer = allowed.find(kind => kind === match?.[1]);
  return { text: match ? reply.slice(0, match.index).trimEnd() : reply, offer };
}
