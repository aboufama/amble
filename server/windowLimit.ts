// Expire oldest keys first, retaining live counters during large bursts. At the hard
// ceiling decline new keys until space opens, rather than clearing everybody's quota.
export class WindowLimit {
  private readonly entries = new Map<string, { until: number; count: number }>();
  constructor(private readonly duration: number, private readonly capacity = 50_000) {}
  exceeded(key: string, maximum: number, now: number) {
    if (maximum <= 0) return false;
    for (const [id, item] of this.entries) {
      if (item.until > now) break;
      this.entries.delete(id);
    }
    let item = this.entries.get(key);
    if (!item) {
      if (this.entries.size >= this.capacity) return true;
      item = { until: now + this.duration, count: 0 };
      this.entries.set(key, item);
    }
    return ++item.count > maximum;
  }
  clear() { this.entries.clear(); }
}
