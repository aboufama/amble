import { useEffect, useState, type ReactElement } from 'react';
import { useStore, findTarget, type Tab } from './store';
import { loadStartingGame } from './project/myGames';
import { startAutosave } from './games';
import { MenuBar } from './components/MenuBar';
import { BlocksEditor } from './components/BlocksEditor';
import { CostumesPane } from './components/CostumesPane';
import { SoundsPane } from './components/SoundsPane';
import { MapChangeBar, StagePanel } from './components/StagePanel';
import { ProblemsDialog } from './components/ProblemsDialog';
import { SpritePane } from './components/SpritePane';
import { PromptDialog, SettingsDialog, Toast } from './components/Dialogs';
import { ShareDialog } from './components/ShareDialog';
import { usePlayLinks } from './hub/links';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomePage, atHome, newVisit, useHomeAddress } from './components/HomePage';
import { BlocksTabIcon, BrushTabIcon, SpeakerTabIcon } from './components/icons';
import { GameMap } from './components/GameMap';
import { SidePanel } from './components/SidePanel';
import { TopBar } from './components/TopBar';
import { CodeView } from './components/CodeView';
import { Questions } from './components/Questions';
import { LookQuestion } from './components/LookQuestion';
import { NewProjectStart } from './components/NewProjectStart';

function useAutosave() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void loadStartingGame().then((p) => {
      if (p) useStore.getState().setProject(p);
      // A new visit starts on Home ("What do you want to make?", Your projects, the demos), whatever game was open
      // here last; so does a page loaded at Home's address. A reload in the editor stays in the editor.
      if (newVisit()) useStore.getState().openHome(false);
      else if (atHome()) useStore.getState().openHome(Boolean(p));
      setLoaded(true);
    });
  }, []);
  // Every change to the open game is saved to My games (games.ts).
  useEffect(() => (loaded ? startAutosave() : undefined), [loaded]);
  return loaded;
}

export function App() {
  const loaded = useAutosave();
  // (Links first: a new visit opens Home, which then takes the address, and a #play link must be read before that.)
  usePlayLinks(loaded);
  useHomeAddress(loaded);
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const dialog = useStore((s) => s.dialog);
  const home = useStore((s) => s.home);
  const stageSize = useStore((s) => s.stageSize);
  const isStage = useStore((s) => findTarget(s.project, s.selectedId)?.kind === 'stage');
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);

  const tabs: Array<{ id: Tab; label: string; icon: ReactElement }> = [
    { id: 'code', label: 'Code', icon: <BlocksTabIcon size={22} /> },
    { id: 'costumes', label: isStage ? 'Backdrops' : 'Costumes', icon: <BrushTabIcon size={22} /> },
    { id: 'sounds', label: 'Sounds', icon: <SpeakerTabIcon size={22} /> },
  ];

  if (!loaded) return <div className="app-loading">Loading…</div>;

  return (
    <>
      {/* The editor. Under Home it stays as it is (its blocks, the open project), out of sight and out of reach. */}
      <div className="app" inert={home}>
        {view === 'map' ? <TopBar /> : <MenuBar />}
        <main className={`gui-body stage-${stageSize} view-${view}`}>
          {view === 'map' && (
            <section className="map-area">
              <div className="map-area-main">
                <ErrorBoundary label="map">
                  <GameMap />
                </ErrorBoundary>
                <ErrorBoundary label="look inside">
                  <CodeView />
                </ErrorBoundary>
                <ErrorBoundary label="questions">
                  <Questions />
                  <LookQuestion />
                </ErrorBoundary>
              </div>
              <ErrorBoundary label="change bar">
                <MapChangeBar />
              </ErrorBoundary>
            </section>
          )}
          {/* Inside the game: its blocks, costumes and sounds (kept mounted, so the blocks are there when they're needed). */}
          <section className="editor-wrapper" hidden={view !== 'inside'}>
            {view === 'inside' && (
              <ErrorBoundary label="questions">
                <Questions />
                <LookQuestion />
              </ErrorBoundary>
            )}
            <div className="gui-tabs" role="tablist">
              <button className="inside-back" onClick={() => setView('map')} title="Back to the map of your characters">
                ← Map
              </button>
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} className={`gui-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
            <div className="tab-body">
              <ErrorBoundary label="block editor">
                <BlocksEditor visible={view === 'inside' && tab === 'code'} />
              </ErrorBoundary>
              {view === 'inside' && tab === 'costumes' && (
                <ErrorBoundary label="costume editor">
                  <CostumesPane />
                </ErrorBoundary>
              )}
              {view === 'inside' && tab === 'sounds' && (
                <ErrorBoundary label="sound editor">
                  <SoundsPane />
                </ErrorBoundary>
              )}
            </div>
          </section>
          <section className="stage-and-target">
            <ErrorBoundary label="stage">
              <StagePanel />
            </ErrorBoundary>
            {view === 'map' ? (
              <ErrorBoundary label="side panel">
                <SidePanel />
              </ErrorBoundary>
            ) : (
              <ErrorBoundary label="sprite list">
                <SpritePane />
              </ErrorBoundary>
            )}
          </section>
        </main>
        <ProblemsDialog />
      </div>
      <ErrorBoundary label="new project">
        <NewProjectStart />
      </ErrorBoundary>
      {home && (
        <ErrorBoundary label="home">
          <HomePage />
        </ErrorBoundary>
      )}
      {dialog === 'settings' && <SettingsDialog />}
      {dialog === 'share' && <ShareDialog />}
      <PromptDialog />
      <Toast />
    </>
  );
}
