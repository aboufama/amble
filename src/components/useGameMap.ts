import { useMemo } from 'react';
import { gameMap, is3d } from '../project/gameMap';
import type { MapCharacter } from '../project/gameMap';
import { modelKey } from '../player/pageFrame';
import { useStore } from '../store';

const NONE: Record<string, string> = {};

/**
 * The game's map as the editor shows it. A 3D world's picture is the version's snapshot of it being
 * played, and a 3D game's characters are its own models, as its page drew them on the stage (until
 * then, and for a game that names no models, the flat portraits the page came with).
 */
export function useGameMap(): MapCharacter[] {
  const project = useStore((s) => s.project);
  const snapshot = useStore((s) => (is3d(s.project) ? (s.versions.find((v) => v.id === s.versionAt) ?? s.versions[0])?.thumb : undefined));
  const models = useStore((s) => (s.models.game === s.project.id && is3d(s.project) ? s.models.pictures : NONE));
  return useMemo(() => {
    const map = gameMap(project, snapshot);
    if (models === NONE) return map;
    return map.map((c) => {
      const model = c.world ? undefined : models[modelKey(c.name)];
      return model ? { ...c, picture: model } : c;
    });
  }, [project, snapshot, models]);
}
