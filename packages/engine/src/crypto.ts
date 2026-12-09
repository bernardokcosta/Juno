/**
 * Isomorphic cryptographically secure RNG using standard Web Crypto API
 * (available globally in Node 22+/24+ and all modern browsers).
 */
export function randomInt(minOrMax: number, max?: number): number {
  const lo = max === undefined ? 0 : minOrMax;
  const hi = max === undefined ? minOrMax : max;
  const range = hi - lo;
  if (!Number.isSafeInteger(range) || range <= 0) {
    throw new RangeError(`Invalid randomInt range: [${lo}, ${hi})`);
  }
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / range) * range;
  let value: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    value = buf[0]!;
  } while (value >= limit);
  return lo + (value % range);
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export const secureRandomInt = randomInt;
export const secureRandomUUID = randomUUID;
