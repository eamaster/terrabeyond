/**
 * Bounded LRU GPU texture budget tracker so repeatedly focusing planets
 * never causes unbounded GPU memory growth.
 */
export interface DisposableResource {
  dispose: () => void;
}

export class LruTextureBudget<T extends DisposableResource> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly maxEntries = 4) {
    if (maxEntries < 1) {
      throw new Error('maxEntries must be >= 1');
    }
  }

  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // Refresh recency
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, resource: T): string[] {
    const evicted: string[] = [];
    if (this.entries.has(key)) {
      const old = this.entries.get(key)!;
      if (old !== resource) {
        old.dispose();
      }
      this.entries.delete(key);
    }
    this.entries.set(key, resource);

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.entries.get(oldestKey)!;
      oldest.dispose();
      this.entries.delete(oldestKey);
      evicted.push(oldestKey);
    }
    return evicted;
  }

  size(): number {
    return this.entries.size;
  }

  disposeAll(): void {
    for (const resource of this.entries.values()) {
      resource.dispose();
    }
    this.entries.clear();
  }
}
