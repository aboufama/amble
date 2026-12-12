/**
 * Builds a page game (a 3D game: see page.ts). A new game is one request, streamed: its name, its
 * characters and their portraits show on the map as they arrive, and the page that follows is the
 * game. When the author is asked questions first, the page is begun from the idea alone the moment
 * the questions go up (writeAhead), and their answers are then added to it as a change: by the time
 * they have answered, most of the game is written. A change is a request for a few edits to the
 * page; so is a fix. Before anyone sees a page it is checked (it parses, and it plays
 * for a moment, hidden, without an error); what is wrong is sent back to be put right, a few times
 * over, and a page that is still broken is never handed over.
 */
import { AiError, chatText, effectiveSettings, type AiSettings, type Transport } from './openai';
import { styleDirection } from '../project/styles';
import { DIAL_STOPS, projectDial, projectStyle } from '../project/controls';
import { piecesInUse, planProject, removedPageRules } from './plan';
import { harness } from './harness';
import { answersGuide } from './ask';
import { aheadGuide, answersChange, applyEdits, checkPage, editUser, EDIT_SYSTEM, mendPage, PAGE_SYSTEM, pageNotes, pageOf, pageUser, parseEdits, readPage, watchPage, type Ahead, type PageInfo } from './page';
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

// Keep speculative and normal builds on the same brief. The dial also forms part of the game piece key.
export function pageRules(project: Project, pieces = piecesInUse(planProject(project))): string[] {
  const size = DIAL_STOPS[projectDial(project)];
  return [`Use the author’s exact title for <title> and in the game: ${JSON.stringify(project.title)}`, `Size: ${size.label}. ${size.hint}`, styleDirection(projectStyle(project)), ...pieces.filter((r) => r.kind !== 'game').map((r) => r.words)];
}

/** How many times a page with something wrong is sent back to be put right before it is given up on. */
const FIX_ROUNDS = 3;

/** A page written ahead is kept once this much of a usual page is written when the answers come in; with less, it is written again with the answers in it. */
const AHEAD_WORTH = 0.25;

/** How long a page usually is, in characters: for the progress bar. */
const USUAL = 30_000;

export async function buildPageGame(project: Project, opts: CompileOptions, b: PageBuild): Promise<CompiledGame> {
  const previous = b.fresh ? null : b.previous;
  const had = previous?.page ?? '';
  const known = new Set((previous?.pieces ?? []).map((p) => p.key));
  const idea = b.inUse.find((r) => r.kind === 'game');
  const others = b.inUse.filter((r) => r.kind !== 'game');
  const added = others.filter((r) => !known.has(r.key));
  const removed = removedPageRules(previous, b.inUse);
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

  // Keep unresolved diagnostics if no new code was tested.
  if (!whole && !added.length && !removed.length && !fixing) {
    b.warnings.push(...(previous?.warnings ?? []));
    return done(had, previous?.model ?? '', false);
  }
  // A 3D game from before pages (it runs on Amble's own 3D engine) stays as it is until something is asked of it: then it is made again, as a page.
  if (!had && previous?.code.length && idea && known.has(idea.key) && !added.length && !fixing) return { ...previous, inputHash: b.inputHash };
  if (opts.offline) {
    b.warnings.push("Your game isn't built yet. It builds once you add a key in Settings, or sign in.");
    // Keep the inputs of the last successful build. Recording the pending words here would
    // prevent a retry after sign-in and allow Share to publish an unchanged game.
    return { ...(had && previous ? previous : emptyGame(b)), inputHash: b.inputHash, warnings: [...b.warnings] };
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
    const send = (user: string) => chatText(t, { model, system: EDIT_SYSTEM, user: styleDirection(projectStyle(project)) + '\n' + user, name: 'amble_page_edit', reasoningEffort: 'low', kind: 'code', signal: opts.signal, onProgress: (p) => writing(USUAL * 0.3 + p.chars * 2) });
    const reply = await send(editUser({ page, ...ask }));
    if (/^\s*(?:```(?:html)?\s*)?<!doctype html/i.test(reply)) return pageOf(reply);
    const first = applyEdits(page, parseEdits(reply));
    if (!first.failed.length && first.page !== page) return first.page;
    // Edits that didn't land (their text isn't in the page as written) are asked for once more, against the page as it is now.
    const missed = first.failed.length ? `These edits could not be placed: their FIND text is not in the page exactly once, or a marker line (<<<<<<< FIND, =======, >>>>>>> END) was inside one. Write each again, copying the page's own lines exactly, one whole block per edit:\n${first.failed.map((e) => `<<<<<<< FIND\n${e.find}\n=======\n${e.replace}\n>>>>>>> END`).join('\n')}` : 'Your reply had no edits in it. Reply with edits, in the form asked for.';
    const again = await send(`${editUser({ page: first.page, ...ask })}\n\n${missed}`);
    if (/^\s*(?:```(?:html)?\s*)?<!doctype html/i.test(again)) return pageOf(again);
    const second = applyEdits(first.page, parseEdits(again));
    if (second.page === page || second.page === first.page || second.failed.length) throw new AiError("That change couldn't be made to the game. Try saying it another way.");
    return second.page;
  };

  /** What is wrong with a page: code that doesn't parse, or else what it reports when it is played, hidden, for a moment. */
  const wrongWith = async (page: string, warnings: Set<string>): Promise<string[]> => {
    const plain = checkPage(page);
    if (plain.length) return plain;
    const lines = page.split('\n');
    return (await pageTrial(page, opts.signal, 2600, warnings)).map((p) => {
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
      const warnings = new Set<string>();
      const problems = await wrongWith(now, warnings);
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!problems.length) {
        // Give concrete runtime diagnostics one attempt. A failed optional edit must not lose a playable page.
        const actionable = [...warnings].filter(w => /NaN|undefined|missing|invalid|not found|does not exist|cannot|failed/i.test(w));
        if (actionable.length && round < FIX_ROUNDS) {
          traceEvent('page warnings', actionable);
          opts.onProgress?.({ stage: 'repairing', message: 'Checking warnings' });
          try {
            const candidate = await change(now, { changes: [], problems: actionable });
            const remaining = new Set<string>();
            if (candidate !== now && !(await wrongWith(candidate, remaining)).length && remaining.size < warnings.size && [...remaining].every(w => warnings.has(w)) && !opts.signal?.aborted) {
              b.warnings.push(...remaining);
              return candidate;
            }
          } catch (err) {
            if (opts.signal?.aborted) throw err;
            traceEvent('warning repair failed', String(err));
          }
        }
        b.warnings.push(...warnings);
        return now;
      }
      traceEvent('problems', { round, problems });
      if (round >= FIX_ROUNDS) throw new AiError(broken);
      opts.onProgress?.({ stage: 'repairing', message: 'Fixing the code' });
      try {
        now = await change(now, { changes: [], problems });
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        // The service turned it down (out of credit, busy past waiting): more rounds would only be turned down too.
        if (err instanceof AiError && (err.status !== undefined || err.code === 'amble_busy')) throw err;
        // (A fix that couldn't be placed: asked for again on the next round, if there is one.)
      }
    }
  };

  if (!whole) {
    opts.onProgress?.({ stage: 'writing', message: 'Compiling', chars: 0 });
    const changes = [
      ...removed.map((r) => `Undo the effect of this deleted instruction, preserving unrelated features: ${r.block}`),
      ...added.map((r) => r.words),
    ];
    const page = await change(had, { changes, ...(opts.aim ? { aim: opts.aim } : {}), ...(fixing ? { problems: fixing } : {}) });
    opts.onProgress?.({ stage: 'checking', message: 'Checking the code' });
    return done(await sound(page, fixing ? "That couldn't be fixed this time. Press Fix to try again." : "That change broke the game, so it wasn't kept. Try saying it another way."), b.modelName(t, settings), true);
  }

  // A whole new game. What it says of itself reaches the map as it is written: its name and its cast.
  opts.onProgress?.({ stage: 'thinking', message: 'Thinking up your game' });
  const broken = "Amble couldn't get this game working. Press Play to try again.";
  // Written ahead, while the author answered: their answers are added to that page as a change.
  if (opts.ahead) {
    const ahead = opts.ahead;
    if (opts.answers && !ahead.finished() && ahead.written() < USUAL * AHEAD_WORTH) {
      // Answered almost at once: little is written yet, and writing it with the answers in is as quick as adding them after.
      ahead.stop();
      traceEvent('written ahead', 'barely begun: written again with the answers');
    } else {
      const tick = setInterval(() => writing(ahead.written()), 300);
      const base = await ahead.page.finally(() => clearInterval(tick));
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      traceEvent('written ahead', base ? { chars: base.length } : 'did not come out: written again');
      if (base) {
        let page = base;
        if (opts.answers) {
          opts.onProgress?.({ stage: 'writing', message: 'Adding your answers', chars: Math.round(14_000 * 0.8) });
          try {
            page = await change(base, { changes: [answersChange(opts.answers)] });
          } catch (err) {
            if (opts.signal?.aborted) throw err;
            if (err instanceof AiError && (err.status !== undefined || err.code === 'amble_busy')) throw err;
            // The answers couldn't be added as edits: the game is written again with them in (below).
            traceEvent('written ahead', 'the answers could not be added: written again');
            page = '';
          }
        }
        if (page) {
          opts.onProgress?.({ stage: 'checking', message: 'Checking the code' });
          return done(await sound(page, broken), b.modelName(t, settings), true);
        }
      }
    }
  }
  // (No creative seed for a page game: its random material and mood re-themed what was asked for: a fighter jet came out among soap bubbles.)
  const told = opts.answers ? `\n\n${answersGuide(opts.answers)}` : '';
  const watch = watchPage({
    models: opts.onModels,
    title: (title) => opts.onOutline?.({ title }),
    game: (info) => {
      if (info.howToPlay) opts.onOutline?.({ howToPlay: info.howToPlay });
      const notes = pageNotes({ title: '', ...info });
      opts.onCast?.({ note: notes[0] });
      info.characters.forEach((c, i) => opts.onCast?.({ cast: { name: c.name, description: c.role, x: 0, y: 0 }, note: notes[i + 1] }));
    },
  });
  const reply = await chatText(t, {
    model,
    system: PAGE_SYSTEM,
    user: pageUser({ idea: idea?.words ?? project.title, rules: pageRules(project, b.inUse), told }),
    name: 'amble_page',
    reasoningEffort: harness().gameEffort ?? settings.reasoningEffort,
    kind: 'code',
    signal: opts.signal,
    onProgress: (p) => p.phase === 'writing' && writing(p.chars),
    onText: watch,
  });
  const page = pageOf(reply);
  if (!/<html[\s>]/i.test(page) || page.length < 400) throw new AiError("The game didn't come out as a page. Press Play to try again.");
  opts.onProgress?.({ stage: 'checking', message: 'Checking the code' });
  return done(await sound(page, broken), b.modelName(t, settings), true);
}

/**
 * Begins a new game's page from the idea alone, while its author answers `questions` about it: what
 * it says of itself reaches `watch` as it is written (its name, its cast, their portraits), as a
 * whole build's does. The answers are added afterwards (buildPageGame, `opts.ahead`).
 */
export function writeAhead(o: { idea: string; rules: string[]; questions: string[]; transport: Transport; settings: AiSettings; signal?: AbortSignal; watch: Parameters<typeof watchPage>[0] }): Ahead {
  const stop = new AbortController();
  if (o.signal?.aborted) stop.abort();
  o.signal?.addEventListener('abort', () => stop.abort());
  let chars = 0;
  let finished = false;
  const page = (async () => {
    try {
      const reply = await chatText(o.transport, {
        model: o.settings.model,
        system: PAGE_SYSTEM,
        user: pageUser({ idea: o.idea, rules: o.rules, told: `\n\n${aheadGuide(o.questions)}` }),
        name: 'amble_page',
        reasoningEffort: harness().gameEffort ?? o.settings.reasoningEffort,
        kind: 'code',
        signal: stop.signal,
        onProgress: (p) => void (p.phase === 'writing' && (chars = p.chars)),
        onText: watchPage(o.watch),
      });
      const written = pageOf(reply);
      return /<html[\s>]/i.test(written) && written.length >= 400 ? written : null;
    } catch {
      return null;
    } finally {
      finished = true;
    }
  })();
  return { page, written: () => chars, finished: () => finished, stop: () => stop.abort() };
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
