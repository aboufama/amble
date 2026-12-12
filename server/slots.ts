// One FIFO per process. Slots are handed off directly to the oldest live waiter.
// Count bytes too, since a single edit can contain an entire game.
export class Slots {
  active = 0;
  bytes = 0;
  private readonly waiting = new Set<() => void>();
  get queued() { return this.waiting.size; }

  wait(size: number, signal: AbortSignal, ms: number): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      const finish = (ok: boolean) => {
        if (!this.waiting.delete(grant)) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        this.bytes -= size;
        resolve(ok);
      };
      const grant = () => finish(true);
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, ms);
      timer.unref?.();
      this.bytes += size;
      this.waiting.add(grant);
      signal.addEventListener('abort', cancel, { once: true });
    });
  }

  release() {
    const grant = this.waiting.values().next().value;
    if (grant) grant();
    else this.active--;
  }
}
