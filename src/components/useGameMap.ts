import { useMemo } from 'react';
import { gameMap, is3d } from '../project/gameMap';
import type { MapCharacter } from '../project/gameMap';
import { modelKey } from '../player/pageFrame';
import { useStore } from '../store';

const NONE: Record<string, string> = {};

/**
 * The game's map as the editor shows it. A 3D world's picture is the version's snapshot of it being
 * played. Keep 2D costumes out of every 3D character surface, including the change bar and sheet.
 * A missing portrait reserves space until the page supplies a rendered model.
 */
export function useGameMap(): MapCharacter[] {
  const project = useStore((s) => s.project);
  const snapshot = useStore((s) => (is3d(s.project) ? (s.versions.find((v) => v.id === s.versionAt) ?? s.versions[0])?.thumb : undefined));
  const models = useStore((s) => (s.models.game === s.project.id && is3d(s.project) ? s.models.pictures : NONE));
  return useMemo(() => {
    const map = gameMap(project, snapshot);
    if (!is3d(project)) return map;
    return map.map((c) => {
      if (c.world) return c;
      return { ...c, picture: models[modelKey(c.name)] ?? '' };
    });
  }, [project, snapshot, models]);
}
