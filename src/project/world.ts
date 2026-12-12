import type { Project } from './types';

/** The compiler, player and map must agree. Projects from before the Three.js engine
 * have no engine3d marker and use the compatibility path in migrateProject. */
export const is3d = (project: Project): boolean => project.mode === '3d' && project.engine3d === 1;
