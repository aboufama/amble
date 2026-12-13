import { track } from '../telemetry';
import { GameConflict, gameLike, hasGame, saveGame } from './myGames';
import { CloudError } from './cloud';
export type SaveIssue = 'storage' | 'conflict' | 'session' | 'size';
import type { Project } from './types';

/** Serializes immutable snapshots. A switch must wait for a successful write, including the retry. */
export class Autosave {
  private saved = '';
  private like = '';
  private dirty = false;
  private timer?: number;
  private writing = Promise.resolve(true);

  private pendingWrites = 0;
  private problem: SaveIssue | null = null;
  constructor(private current: () => Project, private onFailure: (kind: SaveIssue) => void,
    private onRecovered: () => void = () => {}) {}

  unsaved() { return this.dirty || this.pendingWrites > 0 || !!this.problem; }

  private clearFailure() {
    if (this.problem) this.onRecovered();
    this.problem = null;
  }

  private remember(project: Project) {
    this.saved = JSON.stringify(project);
    this.like = gameLike(project);
  }

  opened(project: Project) {
    this.discard();
    this.remember(project);
    this.clearFailure();
    this.writing = Promise.resolve(true);
  }

  discard() {
    window.clearTimeout(this.timer);
    this.dirty = false;
  }

  changed(force = false) {
    if (force) this.saved = this.like = '';
    this.discard();
    this.dirty = true;
    this.timer = window.setTimeout(() => void this.save(), 800);
  }

  pending() {
    return this.writing;
  }

  save(): Promise<boolean> {
    if (!this.dirty) return this.writing;
    this.discard();
    const project = this.current();
    const started = performance.now();
    this.pendingWrites++;
    this.writing = this.writing.then(async () => {
      try {
        if (JSON.stringify(project) === this.saved) return true;
        // Opening a demo can normalize the blocks without an actual edit.
        if (gameLike(project) === this.like && !(await hasGame(project.id))) return true;
        try {
          await saveGame(project);
        } catch (e) {
          if (e instanceof GameConflict || (e instanceof CloudError && e.status < 500)) throw e;
          track('save-retry');
          await new Promise(resolve => setTimeout(resolve, 350));
          await saveGame(project);
        }
        this.remember(project);
        track('saved', Math.round(performance.now() - started));
        return true;
      } catch (error) {
        console.warn('Saving the game failed', error);
        if (this.pendingWrites === 1) this.dirty = true;
        track('save-failed', Math.round(performance.now() - started), true);
        this.problem = error instanceof GameConflict ? 'conflict'
          : error instanceof CloudError && error.status === 401 ? 'session'
          : error instanceof CloudError && error.status === 413 ? 'size' : 'storage';
        this.onFailure(this.problem);
        return false;
      }
    }).then(ok => {
      this.pendingWrites--;
      if (ok && !this.dirty && !this.pendingWrites) this.clearFailure();
      return ok;
    });
    return this.writing;
  }

  /** Capture edits made during a cloud save before replacing the editor's project. */
  async beforeSwitch(flush: () => void): Promise<boolean> {
    flush();
    const id = this.current().id;
    for (;;) {
      const pending = this.save();
      if (!(await pending) || this.current().id !== id) return false;
      if (pending === this.writing && !this.dirty) return true;
    }
  }
}
