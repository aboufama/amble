#!/usr/bin/env node
/**
 * Writes the map notes and the next ideas (CompiledGame.map / .next) into shipped demos built before
 * builds wrote them: one small request per demo reads its code and says, in a few words per
 * character, its part, what it does, and what happens when it meets the others.
 *
 *   node scripts/map-demos.mjs [demo-name ...]     (all demos without notes when none are named)
 *
 * Uses OPENAI_API_KEY and OPENAI_BASE_URL from .env.local (OpenRouter or OpenAI).
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(join(root, '.env.local'), 'utf8')
    .split('\n')
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
);
const base = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const routed = base.includes('openrouter');
const model = routed ? 'openai/gpt-6.2-sol' : 'gpt-6.2-sol';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['map', 'next'],
  properties: {
    map: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'role', 'does', 'meets'],
        properties: {
          name: { type: 'string' },
          role: { type: 'string', description: 'Its part, 1 to 3 words a kid would say: "you", "chases you", "the prize", "the boss".' },
          does: { type: 'array', items: { type: 'string' }, description: '2 or 3 things it does, 2 to 4 words each: "arrows to walk", "faster each wave".' },
          meets: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['who', 'then'], properties: { who: { type: 'string', description: 'Only the other character\'s name, exactly as in the list.' }, then: { type: 'string', description: 'What happens, 2 to 5 words: "catches you: -1 life", "eaten: +1", "bring it home: +1".' } } },
          },
        },
      },
    },
    next: { type: 'array', items: { type: 'string' }, description: 'Three ideas for the next change, 2 to 5 words each, each a different kind of change.' },
  },
};

async function notesFor(game) {
  const c = game.compiled;
  const all = [...game.sprites.map((s) => s.name), ...c.sprites.map((s) => s.name)];
  const sch = structuredClone(schema);
  sch.properties.map.items.properties.name.enum = [...all, 'World'];
  sch.properties.world = { type: 'string', description: "The world's own name, 1 to 3 words: \"Cake Castle\"." };
  sch.required = [...sch.required, 'world'];
  sch.properties.map.items.properties.meets.items.properties.who.enum = all;
  const code = c.code.map((x) => `### ${x.targetName}\n${x.source}`).join('\n\n');
  const cast = c.sprites.map((s) => `- ${s.name}: ${s.description}`).join('\n');
  const body = {
    model,
    messages: [
      { role: 'system', content: 'You read a 2D game\'s code and write the map a kid sees of it: for every character, its part, what it does, and what happens when it meets the others, in a few plain words each. List every meeting that matters (touching, catching, eating, collecting, hitting: wherever in the code it is handled, the stage\'s code too), each told once, on the character that does it. The first entry is the world itself (the stage), named "World", role "the world", and in "does" its acts, scenes or rules ("4 floors to climb", "new music each floor"). Every phrase is 2 to 5 plain words, like a label on a toy box ("eats it: +1", "costs a heart"), never a sentence. Then three ideas for what to change next.' },
      { role: 'user', content: `# ${game.title}\nHow to play: ${c.howToPlay}\n\n## Characters\n${cast}\n\n## Code\n${code}` },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'amble_map', strict: true, schema: sch } },
    reasoning_effort: 'low',
    ...(routed ? { provider: { only: ['azure', 'openai'], order: ['azure', 'openai'] } } : {}),
  };
  const res = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const json = await res.json();
  return JSON.parse(json.choices[0].message.content);
}

const dir = join(root, 'public/demos');
const named = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith('.amble') && (!named.length || named.includes(f.replace(/\.amble$/, ''))));
for (const f of files) {
  const path = join(dir, f);
  const game = JSON.parse(readFileSync(path, 'utf8'));
  if (!game.compiled?.sprites?.length) continue;
  if (game.compiled.map?.length && !named.length) continue;
  const names = new Set([...game.sprites.map((s) => s.name), ...game.compiled.sprites.map((s) => s.name)]);
  const got = await notesFor(game);
  if (process.env.DEBUG_MAP) console.log(JSON.stringify(got.map.map((n) => [n.name, n.meets])));
  game.compiled.map = got.map
    .filter((n) => names.has(n.name) || n.name === 'World')
    .map((n) => ({ ...n, name: n.name === 'World' ? `World: ${got.world}` : n.name, meets: n.meets.filter((m) => names.has(m.who) && m.who !== n.name) }));
  game.compiled.next = got.next.slice(0, 3);
  writeFileSync(path, JSON.stringify(game));
  console.log(f, game.compiled.map.map((n) => `${n.name} (${n.role}): ${n.does.join(', ')} | ${n.meets.map((m) => `${m.who}: ${m.then}`).join('; ')}`).join('\n  '), '\n  next:', game.compiled.next.join(' / '));
}
