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
 * Generates unbiased millisecond jitter in [minMs, minMs + floor(spanMs)) using rejection sampling.
 */
export function randomJitterMs(minMs: number, spanMs: number): number {
  const span = Math.floor(spanMs);
  if (!Number.isFinite(span) || span <= 0) return minMs;
  const maxUint32 = 0x1_0000_0000;
  if (span >= maxUint32) {
    throw new RangeError('spanMs must be less than 2^32');
  }
  const limit = maxUint32 - (maxUint32 % span);
  const buffer = new Uint32Array(1);
  let value: number;
  do {
    value = crypto.getRandomValues(buffer)[0];
  } while (value >= limit);
  return minMs + (value % span);
}
