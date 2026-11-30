/**
 * Questions for the player while their game is made from an idea. The idea leaves things open (the
 * world it happens in, what the hero looks like, the colours), and the model used to make them up:
 * a disco nobody asked for. Instead, one quick request asks the player about them, right away, while
 * the game is written; their picks reach the art, which waits a few seconds for them (the code takes
 * longer than that anyway, so the build is no longer for it).
 */
import { chatJson, type AiSettings, type Transport } from './openai';
import { FOR_CHILDREN } from './kids';
import { watchReply } from './stream';
import { cleanStarter, MAX_STARTERS, type Starter } from './starters';
import type { WorldMode } from '../project/types';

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
- ${FOR_CHILDREN}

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

/** Before a new game is written: open questions the author answers in their own words, and the first things to draw meanwhile. */
export const WRITE_SYSTEM = `You help a child make a video game from their idea. Before the game is written, you ask them a few questions so the game is theirs: their own characters, world and ideas, not ones someone made up.

# Questions
Ask about what THIS idea leaves open and what would make the game more fun and more theirs. No two games get the same questions: read the idea, find what is most worth asking about it, and ask that. The message lists a few angles to draw on this time; use the ones that fit this idea, in any order, or better ones of your own.
- How many: QUESTION_COUNT
- Each about something different, and each worded its own way: don't start them all with the same words, and don't reuse a stock question ("What makes X special?", "What happens when...?") unless it is truly the best one for this idea.
- Name the things from their idea ("What is your dragon's secret power?"), never "your hero" or "your game".
- At most 10 words each, in words a 7-year-old can read. Open questions only, with no suggested answers and no examples: the child writes their own, and every idea in the game is theirs.
- Never about controls or buttons, and never something the idea already says.
- Never ask about the child themself: their name, age, school, family or where they live.
- ${FOR_CHILDREN}

STARTERS

Reply with JSON: { "questions": [{ "ask", "choices" }], "starters": [...] }, the questions first, with "choices" always [].`;

const STARTERS_ON = `# Starters
While they answer, the first FIRST are started, so their game is ready sooner. In "starters", name 1 to 3 things that will be in the game whatever they answer, because the idea itself says so: WHICH.
- Only what the idea already settles. Never something one of your questions asks about (if you ask what the dragon looks like, the dragon is not a starter). None is fine: [].
- "kind": KIND
- "name": one or two words, as it would be named in the game ("Hen", "Golden Egg").
- "looks": one sentence saying its shapes, colours and face, plainly, adding nothing the idea doesn't say or imply.
- "size": SIZE
- "moves": MOVES`;

const STARTERS_OFF = `"starters" is always [].`;

/** Things a question can be about. A few are drawn at random for each game, so the questions differ from game to game. */
export const ANGLES = [
  'a name for someone in it',
  'a secret power, and what it costs',
  'a weakness or a fear',
  'what someone wears or carries',
  'where it happens, and what the place is made of',
  'the weather, the time of day or the mood',
  'who or what gets in the way, and why',
  'what the rival wants',
  'what happens when you get caught or hit',
  'what you collect, and what it does',
  'a sound or a thing someone says',
  'how you win, and what happens then',
  'a helper or a pet, and what it does',
  'a surprise that happens now and then',
  'what gets harder as the game goes on',
  'something hidden for the curious',
  'a rule that is backwards or silly',
  'a vehicle, tool or gadget',
  'what the creatures of this world eat or do',
  'the one thing you must never touch',
  'what a second level would add',
  'a boss, and its trick',
  'what makes people laugh in it',
  'what changes when you are doing well',
] as const;

/** `n` different angles, drawn with `rand`. */
export function drawAngles(rand: () => number = Math.random, n = 5): string[] {
  const pool = [...ANGLES] as string[];
  const out: string[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length) % pool.length, 1)[0]);
  return out;
}

/** The written-answers request's instructions: up to `max` questions, and (with `starters`) the first drawings for a 2D or 3D game. */
export function writeSystem(max: number, mode: WorldMode = '2d', starters = false): string {
  const most = Math.max(1, max);
  const count = most === 1 ? 'one.' : `between 1 and ${most}, as many as this idea needs. A few bare words leave a lot open: ask more. An idea that already says a lot needs one or two. Never pad: every question has to change the game.`;
  const block = !starters
    ? STARTERS_OFF
    : STARTERS_ON.replace('FIRST', mode === '3d' ? '3D models' : 'drawings')
        .replace('WHICH', mode === '3d' ? 'its main character, who chases or helps it, the thing it collects or dodges' : 'its main character, the thing it collects or dodges, the place it happens')
        .replace('KIND', mode === '3d' ? 'always "character": someone or something that moves or is picked up (its 3D model is made now; the place itself is built with the game).' : '"character" (anything that moves, or is picked up) or "scenery" (the backdrop: the whole place, as the picture behind the game).')
        .replace('SIZE', mode === '3d' ? 'meters tall in the game (0.3 to 4).' : 'a character: pixels tall on a 480 x 360 stage (24 to 140); scenery: 0.')
        .replace('MOVES', 'always [].');
  return WRITE_SYSTEM.replace('QUESTION_COUNT', count).replace('STARTERS', block);
}

const WRITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions', 'starters'],
  properties: {
    questions: ASK_SCHEMA.properties.questions,
    starters: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'name', 'looks', 'size', 'moves'],
        properties: { kind: { type: 'string', enum: ['character', 'scenery'] }, name: { type: 'string' }, looks: { type: 'string' }, size: { type: 'number' }, moves: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
} as const;

export interface AskFirstOptions {
  max?: number;
  mode?: WorldMode;
  /** Name the first things to draw too (starters.ts). */
  starters?: boolean;
  rand?: () => number;
  /** The questions, as soon as they are written (the starters follow). */
  onQuestions?(questions: Question[]): void;
  /** Each starter as soon as it is written. */
  onStarter?(starter: Starter): void;
}

/**
 * The questions to ask before a new game is written (none when it can't ask: the build goes on
 * without them), and the first things to draw while they are answered.
 */
export async function questionsForIdea(idea: string, t: Transport, settings: AiSettings, signal?: AbortSignal, opts: AskFirstOptions = {}): Promise<{ questions: Question[]; starters: Starter[] }> {
  const max = opts.max ?? 3;
  const mode = opts.mode ?? '2d';
  let told: Question[] | null = null;
  const starters: Starter[] = [];
  const starter = (raw: unknown) => {
    const s = opts.starters ? cleanStarter(raw, mode) : null;
    if (!s || starters.length >= MAX_STARTERS || starters.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) return;
    starters.push(s);
    opts.onStarter?.(s);
  };
  const questions = (raw: unknown) => {
    if (told) return told;
    told = cleanQuestions(raw, max, 0);
    opts.onQuestions?.(told);
    return told;
  };
  const reply = await chatJson<{ questions?: Question[]; starters?: unknown[] }>(t, {
    model: settings.model,
    system: writeSystem(max, mode, Boolean(opts.starters)),
    user: `Their idea: "${idea.trim().slice(0, 600)}"\nAngles to draw on this time: ${drawAngles(opts.rand).join('; ')}.`,
    schema: WRITE_SCHEMA as unknown as Record<string, unknown>,
    schemaName: 'amble_ask',
    reasoningEffort: 'low',
    kind: 'code',
    signal,
    // The questions show as soon as they are written, and each starter starts as soon as it is.
    onText: watchReply({
      onField: (key, value) => void (key === 'questions' && questions(value)),
      onItem: (key, item) => void (key === 'starters' && told && starter(item)),
    }),
  });
  const asked = questions(reply.questions);
  for (const s of Array.isArray(reply.starters) ? reply.starters : []) starter(s);
  return { questions: asked, starters };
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
