import { hasBuild } from '../project/world';
import { useMemo } from 'react';
import { hasGameLine } from '../actions';
import { makeGameHere } from '../games';
import { isBlankProject } from '../project/examples';
import { ideaProject } from '../project/idea';
import { useStore } from '../store';
import { IdeaBox } from './IdeaBox';

/** Is this project still new: empty as it was made, with no idea and nothing built? */
export function useNewProject(): boolean {
  const project = useStore((s) => s.project);
  return useMemo(() => !hasBuild(project) && !hasGameLine(project) && isBlankProject(project), [project]);
}

/**
 * The idea box opens over the blurred editor. The title and navigation stay usable.
 */
export function NewProjectStart() {
  const fresh = useNewProject();
  const home = useStore((s) => s.home);
  const view = useStore((s) => s.view);
  const busy = useStore((s) => s.compile.status === 'running');
  if (!fresh || home || view !== 'map') return null;
  return (
    <section className="home new-start" aria-label="New project">
      <div className="home-page">
        <IdeaBox busy={busy} onMake={({ words, dial, mode, makes, publish }) => void makeGameHere(ideaProject(words, dial, '', mode), makes, publish)} />
      </div>
    </section>
  );
}
