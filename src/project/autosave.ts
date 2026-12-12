import { track } from '../telemetry';
import { gameLike, hasGame, saveGame } from './myGames';
import { dropAllTraces } from './traces';
import type { Project } from './types';

/** Serializes immutable snapshots. A switch must wait for a successful write, including the retry. */
export class Autosave {
  private saved = '';
  private like = '';
  private dirty = false;
  private timer?: number;
  private writing = Promise.resolve(true);

  constructor(private current: () => Project, private onFailure: () => void) {}

  private remember(project: Project) {
    this.saved = JSON.stringify(project);
    this.like = gameLike(project);
  }

  opened(project: Project) {
    this.discard();
    this.remember(project);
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
    this.writing = this.writing.then(async () => {
      try {
        if (JSON.stringify(project) === this.saved) return true;
        // Opening a demo can normalize the blocks without an actual edit.
        if (gameLike(project) === this.like && !(await hasGame(project.id))) return true;
        try {
          await saveGame(project);
        } catch {
          track('save-retry');
          await dropAllTraces().catch(() => undefined);
          await saveGame(project);
        }
        this.remember(project);
        track('saved', Math.round(performance.now() - started));
        return true;
      } catch (error) {
        console.warn('Saving the game failed', error);
        this.dirty = true;
        track('save-failed', Math.round(performance.now() - started), true);
        this.onFailure();
        return false;
      }
    });
    return this.writing;
  }

  /** Capture edits made while IndexedDB was busy before replacing the editor's project. */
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
