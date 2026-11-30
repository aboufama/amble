/**
 * Builds a page game (a 3D game: see page.ts). A new game is one request, streamed: its name, its
 * characters and their portraits show on the map as they arrive, and the page that follows is the
 * game. Characters modelled while the author answered questions (earlyModels.ts) are not written
 * again: the game calls them, and their scripts go into its page. A change is a request for a few
 * edits to the page; so is a fix. Before anyone sees a page it is checked (it parses, and it plays
 * for a moment, hidden, without an error); what is wrong is sent back to be put right, a few times
 * over, and a page that is still broken is never handed over.
 */
import { AiError, chatText, effectiveSettings, type AiSettings, type Transport } from './openai';
import { harness } from './harness';
import { answersGuide } from './ask';
import { creativeSeed, sparksGuide } from './sparks';
import { modelsGuide, withModels } from './earlyModels';
import { applyEdits, checkPage, editUser, EDIT_SYSTEM, mendPage, PAGE_SYSTEM, pageNotes, pageOf, pageUser, parseEdits, readPage, watchPage, type PageInfo } from './page';
import { traceEvent } from '../project/traces';
import { pageTrial } from './trial';
import type { PieceRequest } from './codegen';
import type { CompileOptions } from './compile';
import { svgDataUrl } from '../project/images';
import { uid } from '../project/ids';
import type { CompiledAsset, CompiledGame, CompiledIssue, CompiledSprite, Project } from '../project/types';

export interface PageBuild {
  previous: CompiledGame | null;
  /** Start over (a new kind of world, "Build everything again"). */
  fresh: boolean;
  /** The words in use: the game's idea (kind "game") and everything else the author asked for. */
  inUse: PieceRequest[];
  brief: string;
  style: string;
  inputHash: string;
  warnings: string[];
  issues: CompiledIssue[];
  transport(): Promise<Transport>;
  /** The model's own name for what built it (shown in the menus). */
  modelName(t: Transport, s: AiSettings): string;
}

/** Is this project's game a page (a 3D game made for Amble's 3D)? */
export const isPageGame = (project: Project): boolean => project.mode === '3d' && project.engine3d === 1;

/** How many times a page with something wrong is sent back to be put right before it is given up on. */
const FIX_ROUNDS = 3;

/** How long a page usually is, in characters: for the progress bar. */
const USUAL = 30_000;

export async function buildPageGame(project: Project, opts: CompileOptions, b: PageBuild): Promise<CompiledGame> {
  const previous = b.fresh ? null : b.previous;
  const had = previous?.page ?? '';
  const known = new Set((previous?.pieces ?? []).map((p) => p.key));
  const idea = b.inUse.find((r) => r.kind === 'game');
  const others = b.inUse.filter((r) => r.kind !== 'game');
  const added = others.filter((r) => !known.has(r.key));
  // A new game: no page yet, or its idea itself changed.
  const whole = !had || Boolean(idea && !known.has(idea.key));
  // Problems come with the line they happened on: the line itself says more than its number.
  const lines = had.split('\n');
  const fixing = opts.fixProblems?.length
    ? opts.fixProblems.map((p) => {
        const at = /\[line (\d+)\]/.exec(p);
        const line = at ? lines[Number(at[1]) - 1]?.trim().slice(0, 160) : '';
        return line ? `${p} (at: ${line})` : p;
      })
    : null;

  const done = (page: string, model: string, wrote: boolean): CompiledGame => {
    const info = readPage(page);
    const { sprites, assets } = castOf(info, b.previous);
    return {
      createdAt: wrote ? Date.now() : (previous?.createdAt ?? Date.now()),
      model,
      mode: '3d',
      inputHash: b.inputHash,
      summary: '',
      howToPlay: info.howToPlay || (previous?.howToPlay ?? ''),
      ...(info.title ? { title: info.title } : previous?.title ? { title: previous.title } : {}),
      warnings: [...new Set(b.warnings)],
      // (The page stands as the stage's code: where the editor shows a game's code, it shows the page.)
      code: [{ targetId: project.stage.id, targetName: project.stage.name, className: 'Page', source: '', runSource: '' }],
      sprites,
      assets,
      pieces: b.inUse.map((r) => ({ key: r.key, kind: r.kind, target: r.targetName, block: r.block, code: '' })),
      brief: b.brief,
      style: b.style,
      revised: [],
      questions: [],
      issues: b.issues,
      map: pageNotes(info),
      page,
    };
  };

  // Nothing new to build.
  if (!whole && !added.length && !fixing) return done(had, previous?.model ?? '', false);
  // A 3D game from before pages (it runs on Amble's own 3D engine) stays as it is until something is asked of it: then it is made again, as a page.
  if (!had && previous?.code.length && idea && known.has(idea.key) && !added.length && !fixing) return { ...previous, inputHash: b.inputHash };
  if (opts.offline) {
    b.warnings.push("Your game isn't built yet. It builds once you add a key in Settings, or sign in.");
    return had ? done(had, previous?.model ?? '', false) : { ...emptyGame(b), warnings: [...b.warnings] };
  }

  const t = await b.transport();
  const settings = effectiveSettings(opts.settings, t);
  const model = settings.model;
  const writing = (chars: number) => opts.onProgress?.({ stage: 'writing', message: 'Compiling', chars: Math.round((chars / USUAL) * 14_000) });

  /** Edits to a page, made (a change, or a fix), and what the editor reads from the page kept whole. */
  const change = async (page: string, ask: { changes: string[]; aim?: string; problems?: string[] }): Promise<string> => {
    const { page: next, mended } = mendPage(page, await edit(page, ask));
    if (mended.length) traceEvent('mended', mended);
    return next;
  };
  const edit = async (page: string, ask: { changes: string[]; aim?: string; problems?: string[] }): Promise<string> => {
    const send = (user: string) => chatText(t, { model, system: EDIT_SYSTEM, user, name: 'amble_page_edit', reasoningEffort: 'low', kind: 'code', signal: opts.signal, onProgress: (p) => writing(USUAL * 0.3 + p.chars * 2) });
    const reply = await send(editUser({ page, ...ask }));
    if (/^\s*(?:```(?:html)?\s*)?<!doctype html/i.test(reply)) return pageOf(reply);
    const first = applyEdits(page, parseEdits(reply));
    if (!first.failed.length && first.page !== page) return first.page;
    // Edits that didn't land (their text isn't in the page as written) are asked for once more, against the page as it is now.
    const missed = first.failed.length ? `These edits could not be placed: their FIND text is not in the page exactly once, or a marker line (<<<<<<< FIND, =======, >>>>>>> END) was inside one. Write each again, copying the page's own lines exactly, one whole block per edit:\n${first.failed.map((e) => `<<<<<<< FIND\n${e.find}\n=======\n${e.replace}\n>>>>>>> END`).join('\n')}` : 'Your reply had no edits in it. Reply with edits, in the form asked for.';
    const again = await send(`${editUser({ page: first.page, ...ask })}\n\n${missed}`);
    if (/^\s*(?:```(?:html)?\s*)?<!doctype html/i.test(again)) return pageOf(again);
    const second = applyEdits(first.page, parseEdits(again));
    if (second.page === page) throw new AiError("That change couldn't be made to the game. Try saying it another way.");
    if (second.failed.length) b.warnings.push('Part of that change may be missing: say what is left, and it is added.');
    return second.page;
  };

  /** What is wrong with a page: code that doesn't parse, or else what it reports when it is played, hidden, for a moment. */
  const wrongWith = async (page: string): Promise<string[]> => {
    const plain = checkPage(page);
    if (plain.length) return plain;
    const lines = page.split('\n');
    return (await pageTrial(page, opts.signal)).map((p) => {
      const at = /\[line (\d+)\]/.exec(p);
      const line = at ? lines[Number(at[1]) - 1]?.trim().slice(0, 160) : '';
      return line ? `${p} (at: ${line})` : p;
    });
  };
  /**
   * A game is only handed over with nothing wrong with it. What is wrong is sent back to be put
   * right, and the result is checked again, a few times over; a page still broken after that is not
   * given to anyone (`broken` says what the author is told: the game they had stays as it was).
   */
  const sound = async (page: string, broken: string): Promise<string> => {
    let now = page;
    for (let round = 0; ; round++) {
      const problems = await wrongWith(now);
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!problems.length) return now;
      traceEvent('problems', { round, problems });
      if (round >= FIX_ROUNDS) throw new AiError(broken);
      opts.onProgress?.({ stage: 'repairing', message: 'Fixing the code' });
      try {
        now = await change(now, { changes: [], problems });
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        // (A fix that couldn't be placed: asked for again on the next round, if there is one.)
      }
    }
  };

  if (!whole) {
    opts.onProgress?.({ stage: 'writing', message: 'Compiling', chars: 0 });
    const page = await change(had, { changes: added.map((r) => r.words), ...(opts.aim ? { aim: opts.aim } : {}), ...(fixing ? { problems: fixing } : {}) });
    opts.onProgress?.({ stage: 'checking', message: 'Checking the code' });
    return done(await sound(page, fixing ? "That couldn't be fixed this time. Press Fix to try again." : "That change broke the game, so it wasn't kept. Try saying it another way."), b.modelName(t, settings), true);
  }

  // A whole new game. What it says of itself reaches the map as it is written: its name, its cast, their portraits.
  opts.onProgress?.({ stage: 'thinking', message: 'Thinking up your game' });
  const sparks = harness().sparks ? `\n\n${sparksGuide(creativeSeed())}` : '';
  // The characters modelled while the author answered: the ones that are ready (it waits a little for the rest).
  const early = (await opts.starters?.models?.settle()) ?? [];
  if (opts.starters?.models) traceEvent('models ready', early.map((m) => m.name));
  const modelled = new Set(early.map((m) => m.name.toLowerCase()));
  const told = (opts.answers ? `\n\n${answersGuide(opts.answers)}` : '') + (early.length ? `\n\n${modelsGuide(early)}` : '') + sparks;
  const watch = watchPage({
    title: (title) => opts.onOutline?.({ title }),
    game: (info) => {
      if (info.howToPlay) opts.onOutline?.({ howToPlay: info.howToPlay });
      const notes = pageNotes({ title: '', ...info });
      opts.onCast?.({ note: notes[0] });
      info.characters.forEach((c, i) => opts.onCast?.({ cast: { name: c.name, description: c.role, x: 0, y: 0 }, note: notes[i + 1] }));
    },
    // (One that is modelled already is on the map as its model: its flat portrait doesn't take its place.)
    icon: (name, svg) => void (modelled.has(name.toLowerCase()) || opts.onSketch?.({ target: name, name: 'portrait', kind: 'costume', svg, done: true })),
  });
  const reply = await chatText(t, {
    model,
    system: PAGE_SYSTEM,
    user: pageUser({ idea: idea?.words ?? project.title, rules: others.map((r) => r.words), told }),
    name: 'amble_page',
    reasoningEffort: harness().gameEffort ?? settings.reasoningEffort,
    kind: 'code',
    signal: opts.signal,
    onProgress: (p) => p.phase === 'writing' && writing(p.chars),
    onText: watch,
  });
  const written = pageOf(reply);
  if (!/<html[\s>]/i.test(written) || written.length < 400) throw new AiError("The game didn't come out as a page. Press Play to try again.");
  const page = withModels(written, early);
  opts.onProgress?.({ stage: 'checking', message: 'Checking the code' });
  return done(await sound(page, "Amble couldn't get this game working. Press Play to try again."), b.modelName(t, settings), true);
}

/** A page's characters as the editor keeps them: a sprite each (the same one as before, by name), and its portrait. */
function castOf(info: PageInfo, previous: CompiledGame | null): { sprites: CompiledSprite[]; assets: CompiledAsset[] } {
  const before = new Map((previous?.sprites ?? []).map((s) => [s.name.toLowerCase(), s.id]));
  const sprites: CompiledSprite[] = [];
  const assets: CompiledAsset[] = [];
  for (const c of info.characters) {
    const id = before.get(c.name.toLowerCase()) ?? uid('s');
    sprites.push({ id, name: c.name, description: c.role, x: 0, y: 0, size: 100, direction: 90, visible: true, rotationStyle: 'all around' });
    if (c.icon) {
      assets.push({ id: uid('a'), kind: 'image', name: 'portrait', dataUrl: svgDataUrl(c.icon), mime: 'image/svg+xml', width: 64, height: 64, resolution: 1, centerX: 32, centerY: 32, description: c.role, targetId: id, targetName: c.name, request: 'portrait' });
    }
  }
  return { sprites, assets };
}

function emptyGame(b: PageBuild): CompiledGame {
  return { createdAt: Date.now(), model: '', mode: '3d', inputHash: b.inputHash, summary: '', howToPlay: '', warnings: [], code: [], sprites: [], assets: [], pieces: [], brief: b.brief, style: b.style, revised: [], questions: [], issues: b.issues };
}
