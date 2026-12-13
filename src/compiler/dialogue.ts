/**
 * Steering for generated character speech only. Editing strings after generation
 * risks breaking literal clues, translations, event keys and authored dialogue.
 * Inspect creator requests, never generated code or the UI rules themselves.
 */
const speech = /\b(?:dialog(?:ue)?s?|conversations?|banter|monologues?|speech[- ]bubbles?|cut[ -]?scenes?|narrat(?:e|ed|es|ing|ion|or)|story[- ]driven|visual novels?|talk(?:ing|s)?|speak(?:ing|s)?|sa(?:y|ys|ying|id)|quips?|voice lines?|(?:npc|character|enemy) (?:barks?|lines?|asks?|replies)|asks? (?:you|the player))\b/i;

const guidance = `
When writing dialogue, give each speaker a reason to speak to this listener now. Let their relationship, mood and the game's setting shape the words. Say the part the listener needs. Trust what they can see or infer. Stop where someone could answer. Keep a second thought if it changes something or carries a needed fact. Skip automatic praise, invented backstory, extra advice, explaining the joke or spelling out the scene brief. Vary rhythm by speaker. Keep the author's exact lines, language, register, names, facts and clues. Never add dialogue just to follow this rule.`;

const omit = new RegExp(String.raw`\b(?:no|without|remove|delete|disable|skip) (?:any |all |the )?` + speech.source, 'gi');

export function dialogueGuide(requests: readonly (string | undefined)[]): string {
  return requests.some(words => words && speech.test(words.replace(omit, ''))) ? guidance : '';
}
