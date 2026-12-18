/**
 * Remembers resized column widths per grid, keyed by the column names, so a grid that remounts
 * with the same columns (after Apply re-runs the statement, or a re-run of the same query)
 * keeps the widths the user chose.
 */

/** Most grids remembered at once; the oldest entry is dropped beyond this. */
export const MAX_REMEMBERED_GRIDS = 100

/** Identity of a column layout: names in order. Widths only carry over to the same layout. */
export function columnSignature(names: readonly string[]): string {
  return JSON.stringify(names)
}

/**
 * Values kept per grid and column layout, least recently remembered dropped first. A value is
 * only recalled for the same grid key and the same column names in the same order.
 */
export class ColumnMemory<T> {
  private readonly entries = new Map<string, T>()

  constructor(private readonly limit: number = MAX_REMEMBERED_GRIDS) {}

  recall(gridKey: string, names: readonly string[]): T | undefined {
    return this.entries.get(this.key(gridKey, names))
  }

  remember(gridKey: string, names: readonly string[], value: T): void {
    const key = this.key(gridKey, names)
    // Re-inserting moves the entry to the end, so eviction drops the least recently changed.
    this.entries.delete(key)
    this.entries.set(key, value)
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  /** Drops every grid whose key starts with `prefix`, such as all grids of a closed tab. */
  forgetPrefix(prefix: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.entries.delete(key)
    }
  }

  get size(): number {
    return this.entries.size
  }

  private key(gridKey: string, names: readonly string[]): string {
    return `${gridKey}\u0000${columnSignature(names)}`
  }
}

export class WidthMemory extends ColumnMemory<readonly number[]> {
  override recall(gridKey: string, names: readonly string[]): readonly number[] | undefined {
    const widths = super.recall(gridKey, names)
    return widths && widths.length === names.length ? widths : undefined
  }

  override remember(gridKey: string, names: readonly string[], widths: readonly number[]): void {
    super.remember(gridKey, names, [...widths])
  }
}
