import type { ListItem } from './types.js';

export const parentOf = (item: ListItem): string | null => item.parentId ?? null;
export const pinValue = (item: ListItem): number => item.pinOrder ?? item.pinnedAt ?? 0;

export function compareItems(a: ListItem, b: ListItem): number {
  if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
  return a.isPinned
    ? pinValue(a) - pinValue(b)
    : b.metadata.lastModified - a.metadata.lastModified;
}

export function nextPinOrder(items: Iterable<ListItem>): number {
  let maxPin = -1;
  for (const item of items) {
    if (item.isPinned) {
      maxPin = Math.max(maxPin, pinValue(item));
    }
  }
  return maxPin + 1;
}

/**
 * Validates that `orderedIds` is a permutation of `pinned` and returns the
 * ordered item references when valid, or `null` otherwise.
 */
export function resolvePinnedOrder<T extends ListItem>(
  pinned: readonly T[],
  orderedIds: readonly string[],
): T[] | null {
  if (orderedIds.length !== pinned.length) return null;
  const byId = new Map<string, T>(pinned.map(item => [item.id, item]));
  const seen = new Set<string>();
  const resolved: T[] = [];
  for (const id of orderedIds) {
    if (seen.has(id)) return null;
    const item = byId.get(id);
    if (!item) return null;
    seen.add(id);
    resolved.push(item);
  }
  return resolved;
}

/** Keep a batch newer than its destination while preserving its input order. */
export function batchTimestampCeiling(now: number, maximum: number, count: number): number {
  return Math.max(now, maximum) + count + 1;
}
