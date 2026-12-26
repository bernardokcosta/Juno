function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Cards and moves have an `id`, players a `userId`: a card played from the middle must not shift the others. */
function keyOf(item: unknown): unknown {
  return isRecord(item) ? item.id ?? item.userId : undefined;
}

/**
 * `next`, with every part that equals its old self swapped for the old object. Each answer
 * from the server is parsed anew, so without this no memoized card or seat could tell that
 * nothing happened to it.
 */
export function keepUnchanged<T>(prev: unknown, next: T): T;
export function keepUnchanged(prev: unknown, next: unknown): unknown {
  if (Object.is(prev, next)) return prev;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const byKey = new Map(prev.map(item => [keyOf(item), item] as const));
    const kept = next.map((item: unknown, i) => {
      const key = keyOf(item);
      return keepUnchanged(key === undefined ? prev[i] : byKey.get(key), item);
    });
    return kept.length === prev.length && kept.every((item, i) => Object.is(item, prev[i])) ? prev : kept;
  }
  if (isRecord(prev) && isRecord(next)) {
    const keys = Object.keys(next);
    const kept: Record<string, unknown> = {};
    let same = keys.length === Object.keys(prev).length;
    for (const key of keys) {
      kept[key] = keepUnchanged(prev[key], next[key]);
      same &&= key in prev && Object.is(kept[key], prev[key]);
    }
    return same ? prev : kept;
  }
  return next;
}
