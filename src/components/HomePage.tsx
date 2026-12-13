import { earlierProject, earlierProjects } from '../project/legacy';
import { staticSite } from '../project/cloud';
import { isRecording, setRecording, subscribeRecording } from '../telemetry';
import { Visibility } from './Visibility';
import { AccountButton } from './Account';
import { useCallback, useEffect, useSyncExternalStore, useRef, useState } from 'react';
import { useStore } from '../store';
import { getPlayer } from '../actions';
import { EXAMPLES, blankProject, loadExample, type Example } from '../project/examples';
import { ideaProject } from '../project/idea';
import { HomeDoodles } from './HomeDoodles';
import { IdeaBox } from './IdeaBox';

import type { Project } from '../project/types';
import { confirmUser } from '../prompt';
import { copyGame, openGame, pictureOpenGame, remixGame, removeGame, saveNow, switchToGame, type OpenOptions } from '../games';
import { listGames, thumbsOf, whenChanged, type GameInfo } from '../project/myGames';
import { AmbleMark } from './icons';
import { Key } from './Keys';
import { LineIcon } from './LineIcons';
import { likeGame, listHub, myLikes, myShares, openHubProject, playLink, removeFromHub, reportHub, shareLink, thumbUrl, type HubEntry, type HubList } from '../hub/hub';

/** Where a visit starts. 'editor' starts it in the editor (no switch for it in the app: the browser tests set it). */
const START = 'amble:start';
/** Set in a tab once Amble has loaded in it. It lasts through a reload and goes with the tab. */
const TAB = 'amble:tab';

/**
 * Is this a new visit: a tab that has not had Amble in it yet? A new visit starts on Home, so on a
 * shared computer the next person gets their own start and not the last person's game (which is in
 * Your projects, one click away). A reload, or coming back to the page, stays where it was.
 */
export function newVisit(): boolean {
  // Asked once per page load: the first answer marks the tab, and a second ask must not read that mark.
  visit ??= readVisit();
  return visit;
}

let visit: boolean | undefined;

function readVisit(): boolean {
  try {
    if (import.meta.env.DEV && localStorage.getItem(START) === 'editor') return false;
    if (sessionStorage.getItem(TAB)) return false;
    sessionStorage.setItem(TAB, '1');
    return true;
  } catch {
    // Nothing can be kept in this browser: there is no game to come back to.
    return true;
  }
}

/** Opens Home at Your projects (File > My games). */
export function showMyGames(): void {
  useStore.getState().openHome(true);
  window.setTimeout(() => document.getElementById('my-games')?.scrollIntoView({ block: 'start' }), 60);
}

/** How many of My games show before "Show all". */
const MY_GAMES_SHOWN = 8;

/** Home's address. The editor's is the page without it. */
const HOME_HASH = '#home';

/** Is the page at Home's address? (A page loaded there starts on Home.) */
export function atHome(): boolean {
  return window.location.hash === HOME_HASH;
}

/**
 * Keeps Home and the address in step, once the page has loaded. Opening Home from the editor adds
 * a history entry (#home), so the browser's Back button returns to the editor and Forward comes
 * back. Leaving Home any other way steps back over that entry, so Back never lands on a Home that
 * was left. A visit starts on Home with no entry under it to go back to: only the address changes.
 */
export function useHomeAddress(loaded: boolean): void {
  useEffect(() => {
    if (!loaded) return;
    /** Stepping back over Home's entry: history.back() lands a moment later, with a popstate. */
    let leaving = false;
    const toAddress = () => {
      if (leaving) return;
      const { home, homeFromEditor } = useStore.getState();
      if (home && !atHome()) {
        if (homeFromEditor) window.history.pushState({ ambleHome: true }, '', HOME_HASH);
        else window.history.replaceState(null, '', HOME_HASH);
      } else if (!home && atHome()) {
        // The entry under one of ours is the editor's. (A page opened at #home has none: the address loses its #home.)
        if ((window.history.state as { ambleHome?: boolean } | null)?.ambleHome && window.history.length > 1) {
          leaving = true;
          window.history.back();
        } else window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    };
    const fromAddress = () => {
      if (leaving) {
        // Our own step back has landed. (Home may have been opened again meanwhile.)
        leaving = false;
        toAddress();
        return;
      }
      const s = useStore.getState();
      if (atHome() && !s.home) s.openHome(true);
      else if (!atHome() && s.home) s.closeHome();
    };
    toAddress();
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.home !== prev.home) toAddress();
    });
    window.addEventListener('popstate', fromAddress);
    window.addEventListener('hashchange', fromAddress);
    return () => {
      unsubscribe();
      window.removeEventListener('popstate', fromAddress);
      window.removeEventListener('hashchange', fromAddress);
    };
  }, [loaded]);
}

function Credit({ author }: { author?: string }) {
  const name = author?.trim() || 'Anonymous';
  return (
    <span className="home-demo-desc creator">
      <span aria-hidden="true">{author?.trim() ? Array.from(name)[0].toUpperCase() : '?'}</span>
      by <bdi>{name}</bdi>
    </span>
  );
}

/**
 * Home: a page of its own, in place of the editor (which stays as it is underneath). Say what you
 * want to make and set the dial (how much of the game Amble makes), and Amble makes
 * the game. Under it, Your projects (a new project first, then the games made here, then one example
 * to play), and at the bottom everyone's games: the ones people shared, with a search. It shows by
 * itself when a visit starts, and from the back key in the editor's top bar.
 */
export function HomePage() {
  const recording = useSyncExternalStore(subscribeRecording, isRecording);
  const closeHome = useStore((s) => s.closeHome);
  const notify = useStore((s) => s.notify);
  const openId = useStore((s) => s.project.id);
  const openTitle = useStore((s) => s.project.title);
  // Home was opened from the editor (not at the start of a visit): there is a game there to go back to.
  const fromEditor = useStore((s) => s.homeFromEditor);
  const [busy, setBusy] = useState(false);
  // The hub: games players shared (null while it loads).
  const [hub, setHub] = useState<HubList | null>(null);
  const [mine, setMine] = useState(() => myShares());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Likes: the ones from this browser, and each game's count (from the hub, moved at once by a like here).
  const [liked, setLiked] = useState(() => myLikes());
  const [likes, setLikes] = useState<Record<string, number>>({});
  // My games: every game made here, newest first (null while it loads), and their pictures.
  const [games, setGames] = useState<GameInfo[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [allGames, setAllGames] = useState(false);
  // Everyone's games: what is typed in its search.
  const [search, setSearch] = useState('');

  const [earlier, setEarlier] = useState<Awaited<ReturnType<typeof earlierProjects>>>([]);
  useEffect(() => { void earlierProjects().then(setEarlier).catch(() => undefined); }, []);
  const [libraryError, setLibraryError] = useState(false);
  const refreshGames = async () => {
    const list = await listGames().catch(() => null);
    setLibraryError(!list);
    if (!list) return;
    setGames(list);
    setThumbs(await thumbsOf(list.map((g) => g.id)));
  };

  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);
  const checkedAt = useRef(0);
  const refreshHub = useCallback(async (fresh: boolean) => {
    const id = ++request.current;
    checkedAt.current = Date.now();
    setRefreshing(true);
    const result = await listHub(fresh);
    if (id !== request.current) return;
    setRefreshing(false);
    setHub(result);
    if (result.ok) setLikes(result.likes);
  }, []);

  useEffect(() => {
    void refreshHub(false);
    const changed = () => { setMine(myShares()); void refreshHub(true); };
    window.addEventListener('amble-shares', changed);
    const revisit = () => {
      if (!document.hidden && Date.now() - checkedAt.current > 10_000) void refreshHub(true);
    };
    window.addEventListener('focus', revisit);
    document.addEventListener('visibilitychange', revisit);
    return () => {
      request.current++;
      window.removeEventListener('amble-shares', changed);
      window.removeEventListener('focus', revisit);
      document.removeEventListener('visibilitychange', revisit);
    };
  }, [refreshHub]);

  useEffect(() => {
    const refresh = () => { setGames([]); setThumbs({}); void refreshGames(); };
    window.addEventListener('amble-library-change', refresh);
    // The game in the editor first gets saved as it is now, and pictured, so its card is up to date.
    void saveNow()
      .then(refreshGames)
      .then(() => pictureOpenGame())
      .then(refreshGames)
      .catch(() => undefined);
    return () => window.removeEventListener('amble-library-change', refresh);
  }, []);

  useEffect(() => {
    // The editor is out of sight: a game playing on its stage stops. A build carries on under Home;
    // when it is done its game would start unseen, so that one stops too, and waits for the flag.
    const stop = () => {
      const s = useStore.getState();
      if (s.home && (s.run.state === 'running' || s.run.state === 'paused')) getPlayer()?.stop();
    };
    stop();
    return useStore.subscribe((s, prev) => {
      if (s.run.state !== prev.run.state) stop();
    });
  }, []);

  useEffect(() => {
    // Escape goes back to the editor, unless a dialog over Home takes it (the dialog closes, Home stays).
    let covered = false;
    const before = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const s = useStore.getState();
      covered = Boolean(s.dialog || s.prompt);
    };
    const after = (e: KeyboardEvent) => {
      // (Not while typing: Escape in the idea box or the search must not throw the page, and the words, away.)
      const typing = e.target instanceof HTMLElement && (e.target.matches('input, textarea, select') || e.target.isContentEditable);
      if (e.key === 'Escape' && !covered && !typing) closeHome();
    };
    window.addEventListener('keydown', before, true);
    window.addEventListener('keydown', after);
    return () => {
      window.removeEventListener('keydown', before, true);
      window.removeEventListener('keydown', after);
    };
  }, [closeHome]);

  // Opens a game next to the others: the one in the editor stays saved in My games. The flag builds
  // what needs building (a whole game, for an idea), then plays.
  const open = async (make: () => Promise<Project> | Project, opts: OpenOptions) => {
    if (busy) return;
    setBusy(true);
    try {
      await openGame(await make(), opts);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // The game in the editor comes first, marked as that. At the start of a visit nobody has opened one yet:
  // the game loaded underneath is one of Your projects like the rest.
  const inEditor = fromEditor ? openId : null;
  const credits = new Map<string, string>();
  if (hub?.ok) {
    for (const entry of hub.projects) {
      const local = mine[entry.id];
      if (local && !credits.has(local.projectId)) credits.set(local.projectId, entry.author || 'Anonymous');
    }
  }
  const mineFirst = games ? [...games.filter((g) => g.id === inEditor), ...games.filter((g) => g.id !== inEditor)] : [];

  const openDemo = (ex: Example) => void open(() => loadExample(ex), { play: Boolean(ex.prebuilt) });
  const openHub = (entry: HubEntry) => void open(() => openHubProject(entry.id, entry.updatedAt), { play: true });
  const openMine = async (game: GameInfo, publish = false) => {
    if (busy) return;
    setBusy(true);
    try {
      await switchToGame(game.id, publish);
    } catch (err) {
      notify((err as Error).message, 'error');
      void refreshGames();
    } finally {
      setBusy(false);
    }
  };
  const remix = async (source: string | (() => Promise<Project>)) => {
    if (busy) return;
    setBusy(true);
    try {
      await remixGame(typeof source === 'string' ? source : await source());
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remixButton = (title: string, source: string | (() => Promise<Project>)) => (
    <Key small className="hub-action" aria-label={`Remix ${title}`} title="Edit a separate copy in Your projects" disabled={busy} onClick={() => void remix(source)}>
      <LineIcon name="copy" /> Remix
    </Key>
  );
  const copyMine = async (game: GameInfo) => {
    try {
      await copyGame(game.id);
      await refreshGames();
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };
  const deleteMine = async (game: GameInfo) => {
    if (!(await confirmUser({ title: 'Delete a game', message: `Delete “${game.title}”? It's gone for good. (If you shared it, Everyone's games keeps its copy.)`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await removeGame(game.id, game);
      await refreshGames();
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };
  const share = async (id: string, title: string) => {
    const how = await shareLink(id, title);
    if (how === 'copied') {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1600);
    } else if (how === 'failed') notify(playLink(id), 'info');
  };
  const toggleLike = async (id: string) => {
    const on = !liked[id];
    // At once on the page; the hub's own count follows.
    setLiked((l) => {
      const next = { ...l };
      if (on) next[id] = true;
      else delete next[id];
      return next;
    });
    setLikes((n) => ({ ...n, [id]: Math.max(0, (n[id] ?? 0) + (on ? 1 : -1)) }));
    const count = await likeGame(id, on);
    if (count !== null) return setLikes((n) => ({ ...n, [id]: count }));
    // It didn't count (no hub, or too many at once): the heart goes back to what it was.
    setLiked(myLikes());
    setLikes((n) => ({ ...n, [id]: Math.max(0, (n[id] ?? 0) + (on ? -1 : 1)) }));
  };
  const shareButton = (id: string, title: string) => (
    <Key small className="hub-action" aria-label={`Share ${title}`} title="Copy a link to play this game" onClick={() => void share(id, title)}>
      <LineIcon name="share" /> {copiedId === id ? 'Copied' : 'Share'}
    </Key>
  );
  const remove = async (entry: HubEntry) => {
    if (!(await confirmUser({ title: "Take it out of Everyone's games", message: `Take “${entry.title}” out of Everyone's games? Its link stops working. Your game itself stays in Your projects.`, confirmLabel: 'Take it out', danger: true }))) return;
    try {
      await removeFromHub(entry.id);
      setMine(myShares());
      request.current++;
      setRefreshing(false);
      setHub((h) => (h?.ok ? { ...h, projects: h.projects.filter((p) => p.id !== entry.id) } : h));
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };
  const report = async (entry: HubEntry) => {
    if (!(await confirmUser({ title: 'Report a game', message: `Report “${entry.title}” as something that shouldn't be in Everyone's games (mean, scary, or someone's private details)? Games a few people report are hidden.`, confirmLabel: 'Report it', danger: true }))) return;
    try {
      await reportHub(entry.id);
      // It leaves the reporter's page at once.
      request.current++;
      setRefreshing(false);
      setHub((h) => (h?.ok ? { ...h, projects: h.projects.filter((p) => p.id !== entry.id) } : h));
      notify('Reported.', 'info');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };
  // The one example in Your projects: a game built ahead, so it plays the moment it opens.
  const example: Example | undefined = EXAMPLES.find((ex) => ex.prebuilt) ?? EXAMPLES[0];
  // The example is what is in the editor (opened to play, not made one's own): its card is the way back to it.
  // (A game that is only being looked at has no card of its own in Your projects: it showed there as a second copy.)
  const exampleOpen = Boolean(example && fromEditor && games && !games.some((g) => g.id === openId) && openTitle === example.title);
  // Everyone's games, narrowed by the search: a game's name or its maker's, in any case.
  const wanted = search.trim().toLowerCase();
  const found = hub?.ok ? (wanted ? hub.projects.filter((p) => String(p.title ?? '').toLowerCase().includes(wanted) || String(p.author ?? '').toLowerCase().includes(wanted)) : hub.projects) : [];

  return (
    <section className="home" aria-label="Home" tabIndex={-1}>
      <header className="home-bar">
        {/* The logo: Amble's mark and its name. */}
        <h1 className="home-brand">
          <AmbleMark size={28} inked />
          amble
        </h1>
        {recording && <Key small onClick={() => setRecording(false)}>Stop recording</Key>}
        <AccountButton home />
        {location.hostname === 'aboufama.github.io' && (
          <a className="home-live" href="https://amble-virid.vercel.app/">Open live Amble to make and share games ↗</a>
        )}
      </header>
      <HomeDoodles />
      <div className="home-page">
        <IdeaBox
          busy={busy}
          // (What it looks like is asked next, in the editor, before it is built: LookQuestion.tsx.)
          onMake={({ words, dial, mode, makes, publish }) => void open(() => ideaProject(words, dial, '', mode), { publish, keep: !makes, play: makes, look: makes })}
        />

        {/* Your projects: a new one first, then the games made here (the one in the editor before the rest), then one example to play. */}
        <div className="home-section-head">
          <h2 className="home-heading" id="my-games">
            Your projects
          </h2>
        </div>
        {staticSite && <p>This archive can open earlier projects. <a href="https://amble-virid.vercel.app/">Use Amble online</a> to create and save games.</p>}
        {earlier.length > 0 && <details>
          <summary>Earlier projects on this device ({earlier.length})</summary>
          <p>{staticSite ? 'Open an earlier project to view it.' : 'Choose a project to save a private online copy. Your original will stay untouched.'}</p>
          {earlier.map(g => <Key key={g.id} small disabled={busy} onClick={() => void open(() => earlierProject(g.id), { keep: !staticSite })}>
            {staticSite ? 'Open' : 'Copy online'} · {g.title || 'Untitled game'}
          </Key>)}
        </details>}
        {libraryError && <p role="alert">Your saved projects could not be read. <Key small onClick={() => void refreshGames()}>Retry library</Key></p>}
        <div className="home-demos">
          <button type="button" className="home-demo home-new" onClick={() => void open(() => blankProject(), {})} disabled={busy}>
            <LineIcon name="plus" />
            New project
          </button>
          {(allGames ? mineFirst : mineFirst.slice(0, MY_GAMES_SHOWN)).map((game) => (
            <div key={game.id} className="home-demo hub-card my-game">
              <button className="hub-open" onClick={() => void openMine(game)} disabled={busy} aria-label={`${game.id === inEditor ? 'In the editor' : 'My game'}: ${game.title}`}>
                <span className="home-thumb">
                  {thumbs[game.id] ? <img src={thumbs[game.id]!} alt="" /> : <span className="my-game-tile">{game.title}</span>}
                  {game.id === inEditor && <span className="my-game-open">In the editor</span>}
                </span>
                <span className="home-demo-title">{game.title}</span>
                {credits.has(game.id) && <Credit author={credits.get(game.id)} />}
                <span className="home-demo-desc">Changed {whenChanged(game.updatedAt)}</span>
              </button>
              <div className="hub-actions">
                <Visibility id={game.id} title={game.title} built={game.playable !== false} onShare={() => void openMine(game, true)} />
                {game.playable === false ? (
                  <Key small className="hub-action" aria-label={`Make a copy of ${game.title}`} disabled={busy} onClick={() => void copyMine(game)}>
                    <LineIcon name="copy" /> Make a copy
                  </Key>
                ) : remixButton(game.title, game.id)}
                <Key small className="hub-action" aria-label={`Share ${game.title}`} title={game.playable === false ? 'Finish making this game before sharing it' : 'Share this project'} disabled={busy || game.playable === false} onClick={() => void openMine(game, true)}>
                  <LineIcon name="share" /> Share
                </Key>
                <Key small className="hub-action quiet" aria-label={`Delete ${game.title}`} onClick={() => void deleteMine(game)}>
                  Delete
                </Key>
              </div>
            </div>
          ))}
          {/* One game of Amble's own, to play and to take apart. */}
          {example && (
            <div className="home-demo hub-card">
              <button className="hub-open" onClick={() => (exampleOpen ? closeHome() : openDemo(example))} disabled={busy} aria-label={`Example: ${example.title}`}>
                <span className="home-thumb" data-demo={example.id}>
                  {/* (Only the demos built ahead have a picture: the others show their name.) */}
                  {example.prebuilt ? <img src={`demos/${example.id}.jpg`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} /> : <span className="my-game-tile">{example.title}</span>}
                  <span className="my-game-open example">Example</span>
                </span>
                <span className="home-demo-title">{example.title}</span>
                <Credit author="Amble" />
              </button>
              <div className="hub-actions">
                {remixButton(example.title, () => loadExample(example))}
                {shareButton('demo-' + example.id, example.title)}
              </div>
            </div>
          )}
        </div>
        {mineFirst.length > MY_GAMES_SHOWN && (
          <Key small className="home-more" onClick={() => setAllGames((a) => !a)}>
            {allGames ? 'Show fewer' : `Show all ${mineFirst.length}`}
          </Key>
        )}

        {/* Everyone's games: what people shared, to play and remix, with a search by name or by who made it. (No hub on this site: no section.) */}
        {!(hub && !hub.ok && hub.reason === 'off') && (
          <>
            <div className="home-section-head">
              <div>
                <h2 className="home-heading" id="everyones-games">Everyone's games</h2>
                <p className="hub-note">Play and remix public games from the community.</p>
              </div>
              <div className="home-section-actions">
                <Key small onClick={() => void refreshHub(true)} disabled={refreshing} aria-label="Refresh everyone's games">
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </Key>
                <input type="search" className="home-search" value={search} maxLength={40} placeholder="Search games" aria-label="Search everyone's games" onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            {hub === null ? (
              <p className="home-hub-empty">Looking for games…</p>
            ) : !hub.ok ? (
              <p className="home-hub-empty">Everyone's games can't be reached right now.</p>
            ) : hub.projects.length === 0 ? (
              <p className="home-hub-empty">No games here yet. Share yours from the editor.</p>
            ) : found.length === 0 ? (
              <p className="home-hub-empty">No games match “{search.trim()}”.</p>
            ) : (
              <div className="home-demos">
                {found.map((entry) => (
                  <div key={entry.id} className="home-demo hub-card">
                    <button className="hub-open" onClick={() => openHub(entry)} disabled={busy} aria-label={`${entry.title} by ${entry.author?.trim() || 'Anonymous'}`}>
                      <span className="home-thumb">
                        <span key={entry.updatedAt + '-fallback'} className="my-game-tile" hidden>{entry.title}</span>
                        <img key={entry.updatedAt} src={thumbUrl(entry.id, entry.updatedAt)} alt="" loading="lazy" onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          e.currentTarget.previousElementSibling?.removeAttribute('hidden');
                        }} />
                      </span>
                      <span className="home-demo-title">{entry.title}</span>
                      <Credit author={entry.author} />
                    </button>
                    <div className="hub-actions">
                      {remixButton(entry.title, () => openHubProject(entry.id, entry.updatedAt))}
                      {shareButton(entry.id, entry.title)}
                      <Key small className={`hub-action hub-like ${liked[entry.id] ? 'on' : ''}`} aria-pressed={Boolean(liked[entry.id])} aria-label={`${liked[entry.id] ? 'Unlike' : 'Like'} ${entry.title}`} onClick={() => void toggleLike(entry.id)}>
                        <LineIcon name="heart" />
                        {(likes[entry.id] ?? 0) > 0 && <span className="hub-like-count">{likes[entry.id]}</span>}
                      </Key>
                      {mine[entry.id] ? (
                        <Key small className="hub-action quiet" aria-label={`Take ${entry.title} out of everyone's games`} onClick={() => void remove(entry)}>
                          Remove
                        </Key>
                      ) : (
                        <Key small className="hub-action quiet" aria-label={`Report ${entry.title}`} onClick={() => void report(entry)}>
                          Report
                        </Key>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
