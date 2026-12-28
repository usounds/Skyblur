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

const SINGLE_UNICODE_PUNCTUATION_REGEX = /^\p{P}$/u;

/**
 * Strips trailing Unicode punctuation without polynomial regex backtracking.
 */
export function trimTrailingPunctuation(value: string): string {
  const chars = Array.from(value);
  let end = chars.length;
  while (end > 0 && SINGLE_UNICODE_PUNCTUATION_REGEX.test(chars[end - 1])) {
    end -= 1;
  }
  return end === chars.length ? value : chars.slice(0, end).join('');
}

/**
 * Replaces non-nested bracketed `[inner]` segments in linear time without regex backtracking.
 */
export function replaceBracketedSegments(
  input: string,
  replacer: (inner: string) => string,
): string {
  let result = '';
  let cursor = 0;

  while (cursor < input.length) {
    const open = input.indexOf('[', cursor);
    if (open === -1) break;
    const close = input.indexOf(']', open + 1);
    if (close === -1) break;

    result += input.slice(cursor, open) + replacer(input.slice(open + 1, close));
    cursor = close + 1;
  }

  return cursor === 0 ? input : result + input.slice(cursor);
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

/**
 * Normalizes an arbitrary rejection or DOM error reason into an Error instance.
 */
export function toRejectionError(reason: unknown, fallbackMessage: string): Error {
  if (reason instanceof Error) {
    return reason;
  }
  if (typeof reason === "string" && reason.length > 0) {
    return new Error(reason);
  }
  if (
    typeof reason === "object" &&
    reason !== null &&
    "message" in reason &&
    typeof reason.message === "string" &&
    reason.message.length > 0
  ) {
    return new Error(reason.message);
  }
  return new Error(fallbackMessage);
}
