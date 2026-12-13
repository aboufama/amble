/** Sample by distance travelled. A slow render frame and two fast ones leave
 * the same path. Never connect a respawn, wrap or invisible interval. */
export class TrailPath {
  private carried = 0;
  constructor(private x: number, private y: number, private visible: boolean, readonly spacing: number) {}
  step(x: number, y: number, visible: boolean, emit: (x: number, y: number, nx: number, ny: number) => void) {
    const dx = x - this.x, dy = y - this.y;
    const length = Math.hypot(dx, dy);
    if (!visible || !this.visible || length > 100 || !Number.isFinite(length)) {
      this.carried = 0;
    } else if (length > 0) {
      const nx = dx / length, ny = dy / length;
      for (let t = this.spacing - this.carried; t <= length; t += this.spacing) {
        emit(this.x + nx * t, this.y + ny * t, nx, ny);
      }
      this.carried = (this.carried + length) % this.spacing;
    }
    this.x = x;
    this.y = y;
    this.visible = visible;
  }
}
