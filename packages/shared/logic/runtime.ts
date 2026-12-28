/**
 * Removes trailing slash characters without regex backtracking.
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

/**
 * Generates non-negative millisecond jitter using Web Crypto CSPRNG.
 */
export function randomJitterMs(minMs: number, spanMs: number): number {
  if (spanMs <= 0) return minMs;
  const randomUnit = crypto.getRandomValues(new Uint32Array(1))[0] / 0x1_0000_0000;
  return minMs + Math.floor(randomUnit * spanMs);
}
