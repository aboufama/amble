import { useMemo } from 'react';
import { gameMap, is3d } from '../project/gameMap';
import type { MapCharacter } from '../project/gameMap';
import { useStore } from '../store';

/** The game's map as the editor shows it: a 3D world's picture is the version's snapshot of it being played. */
export function useGameMap(): MapCharacter[] {
  const project = useStore((s) => s.project);
  const snapshot = useStore((s) => (is3d(s.project) ? (s.versions.find((v) => v.id === s.versionAt) ?? s.versions[0])?.thumb : undefined));
  return useMemo(() => gameMap(project, snapshot), [project, snapshot]);
}
