import { useMemo } from 'react';
import { hasGameLine } from '../actions';
import { makeGameHere } from '../games';
import { isBlankProject } from '../project/examples';
import { ideaProject } from '../project/idea';
import { useStore } from '../store';
import { HomeDoodles } from './HomeDoodles';
import { IdeaBox } from './IdeaBox';

/** Is this project still new: empty as it was made, with no idea and nothing built? */
export function useNewProject(): boolean {
  const project = useStore((s) => s.project);
  return useMemo(() => !project.compiled?.code.length && !hasGameLine(project) && isBlankProject(project), [project]);
}

/**
 * A new project's page: under the editor's top bar (the way back, and the project's name to set),
 * the same box as Home's, where Home's is, and nothing else until there is a game. The idea typed
 * here becomes this project (games.ts: makeGameHere).
 */
export function NewProjectStart() {
  const fresh = useNewProject();
  const home = useStore((s) => s.home);
  const view = useStore((s) => s.view);
  const busy = useStore((s) => s.compile.status === 'running');
  if (!fresh || home || view !== 'map') return null;
  return (
    <section className="home new-start" aria-label="New project">
      <HomeDoodles />
      <div className="home-page">
        <IdeaBox busy={busy} onMake={({ words, dial, mode, makes }) => void makeGameHere(ideaProject(words, dial, '', mode), makes)} />
      </div>
    </section>
  );
}
