/**
 * Questions for the player while their game is made from an idea. The idea leaves things open (the
 * world it happens in, what the hero looks like, the colours), and the model used to make them up:
 * a disco nobody asked for. Instead, one quick request asks the player about them, right away, while
 * the game is written; their picks reach the art, which waits a few seconds for them (the code takes
 * longer than that anyway, so the build is no longer for it).
 */
import { chatJson, type AiSettings, type Transport } from './openai';

export interface Question {
  ask: string;
  choices: string[];
}

/** A question and what the player picked (null: they let Amble choose). */
export interface Pick {
  ask: string;
  answer: string | null;
}

const ASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ask', 'choices'],
        properties: { ask: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
} as const;

export const ASK_SYSTEM = `You help a child make a video game from their idea. The game is being written right now; while they wait, you ask them a few quick questions about what their idea leaves open, so the game looks the way they want instead of the way someone guessed.

Ask about how it looks: the place or world it happens in, what the hero or the main characters look like, the colours or the mood. Only what the idea doesn't already say. Never ask about the rules, the controls or how to play: that is already being written.

- QUESTION_COUNT
- Each question at most 7 words, in words a 7-year-old can read, naming the thing from their idea ("What does your dragon look like?").
- 3 choices each: 1 to 4 words, things you can picture, clearly different from each other, every one of them fun. No "other" and no "you choose": the page adds that.

Reply with JSON: { "questions": [{ "ask", "choices" }] }.`;

/** The questions for an idea (none when it can't ask: the build goes on without them). */
/** The questions request's instructions, for at most `max` questions. */
export function askSystem(max: number): string {
  return ASK_SYSTEM.replace(
    '- QUESTION_COUNT',
    max <= 1 ? '- 1 question, about the thing that changes the look most; none when the idea already says it.' : '- 2 questions, about the two things that change the look most; 1 when the idea already says most of it; none when it says everything.',
  );
}

export async function askAboutIdea(idea: string, t: Transport, settings: AiSettings, signal?: AbortSignal, max = 2): Promise<Question[]> {
  const reply = await chatJson<{ questions?: Question[] }>(t, {
    model: settings.model,
    system: askSystem(max),
    user: `Their idea: "${idea.trim().slice(0, 600)}"`,
    schema: ASK_SCHEMA as unknown as Record<string, unknown>,
    schemaName: 'amble_ask',
    reasoningEffort: 'low',
    kind: 'code',
    signal,
  });
  return cleanQuestions(reply.questions).slice(0, Math.max(1, max));
}

export function cleanQuestions(raw: unknown, max = 2, minChoices = 2): Question[] {
  if (!Array.isArray(raw)) return [];
  const out: Question[] = [];
  for (const q of raw) {
    const ask = String((q as Question)?.ask ?? '').trim().slice(0, 80);
    const choices = (Array.isArray((q as Question)?.choices) ? (q as Question).choices : [])
      .map((c) => String(c ?? '').trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, 3);
    if (ask && choices.length >= minChoices) out.push({ ask, choices: minChoices ? choices : [] });
    if (out.length >= max) break;
  }
  return out;
}

/** Before a new game is written: open questions the author answers in their own words. */
export const WRITE_SYSTEM = `You help a child make a video game from their idea. Before the game is written, you ask them a few questions so the game is theirs: their own characters, world and ideas, not ones someone made up.

Ask open questions about what their idea leaves open and what would make the game more fun and more theirs, each about something different:
- who the hero is and what makes them special (a name, a power, a look),
- the world it happens in, and what it looks like,
- the danger or the rival, and what happens when it catches you,
- what you collect, build or win, and a surprise or a funny twist.
Only what the idea doesn't already say. Never about controls or buttons.

- QUESTION_COUNT
- Each question at most 9 words, in words a 7-year-old can read, naming the thing from their idea ("What is your dragon's secret power?").
- Open questions only, with no suggested answers: the child writes their own, and every idea in the game is theirs.

Reply with JSON: { "questions": [{ "ask", "choices" }] }, with "choices" always [].`;

/** The written-answers request's instructions, for `max` questions. */
export function writeSystem(max: number): string {
  return WRITE_SYSTEM.replace('- QUESTION_COUNT', `- ${Math.max(1, max)} questions; fewer only when the idea already says that much.`);
}

/** The questions to ask before a new game is written (none when it can't ask: the build goes on without them). */
export async function questionsForIdea(idea: string, t: Transport, settings: AiSettings, signal?: AbortSignal, max = 3): Promise<Question[]> {
  const reply = await chatJson<{ questions?: Question[] }>(t, {
    model: settings.model,
    system: writeSystem(max),
    user: `Their idea: "${idea.trim().slice(0, 600)}"`,
    schema: ASK_SCHEMA as unknown as Record<string, unknown>,
    schemaName: 'amble_ask',
    reasoningEffort: 'low',
    kind: 'code',
    signal,
  });
  return cleanQuestions(reply.questions, max, 0);
}

/** For the code writer, when the author has answered questions about their game before it was written. */
export function answersGuide(answers: string): string {
  return `## The author's answers
Before you started, the author answered these questions about their game, in their own words. Build every answer in, plainly and generously: they are what makes this game theirs (their names, powers, places and twists), and the art follows them too.
${answers}`;
}

/** For the code writer, while the player is asked about the look. */
export const ASKING_GUIDE = `## The look is the player's
While you write, the player is answering a few questions about how their game looks (the world it happens in, what the characters look like, the colours), and the art follows their picks. So keep to what their idea says: add no theme, setting or story it doesn't ask for (no surprise disco, pirates or space), and describe the cast and backdrops plainly, as what they are in the idea, so the picks can dress them.`;

/** The picks, in words for the artist (and for anyone reading the build). "" when nothing was picked. */
export function picksText(picks: Pick[]): string {
  return picks
    .filter((p) => p.answer?.trim())
    .map((p) => `${p.ask.replace(/\?*$/, '?')} ${p.answer!.trim().replace(/[.!]*$/, '')}.`)
    .join(' ');
}
