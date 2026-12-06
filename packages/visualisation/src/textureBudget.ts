/**
 * Bounded LRU GPU texture budget tracker with reference-counting pins
 * so actively rendered mesh textures are never disposed while still in use.
 */
export interface DisposableResource {
  dispose: () => void;
}

export class LruTextureBudget<T extends DisposableResource> {
  private readonly entries = new Map<string, T>();
  private readonly refCounts = new Map<string, number>();

  constructor(private readonly maxEntries = 4) {
    if (maxEntries < 1) {
      throw new Error('maxEntries must be >= 1');
    }
  }

  retain(key: string): void {
    this.refCounts.set(key, (this.refCounts.get(key) ?? 0) + 1);
  }

  release(key: string): void {
    const curr = this.refCounts.get(key) ?? 0;
    if (curr <= 1) this.refCounts.delete(key);
    else this.refCounts.set(key, curr - 1);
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

    if (this.entries.size > this.maxEntries) {
      for (const candidateKey of Array.from(this.entries.keys())) {
        if (this.entries.size <= this.maxEntries) break;
        if (candidateKey === key) continue;
        if ((this.refCounts.get(candidateKey) ?? 0) > 0) continue;
        const oldest = this.entries.get(candidateKey)!;
        oldest.dispose();
        this.entries.delete(candidateKey);
        evicted.push(candidateKey);
      }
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
    this.refCounts.clear();
  }
}
