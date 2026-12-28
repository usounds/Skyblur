import { describe, expect, it } from 'vitest';
import { randomJitterMs, trimTrailingSlashes } from '@skyblur/shared/runtime';

describe('@skyblur/shared/runtime', () => {
  it('trims trailing slashes without altering interior slashes', () => {
    expect(trimTrailingSlashes('https://pds.example///')).toBe('https://pds.example');
    expect(trimTrailingSlashes('https://pds.example')).toBe('https://pds.example');
    expect(trimTrailingSlashes('///')).toBe('');
    expect(trimTrailingSlashes('')).toBe('');
  });

  it('generates millisecond jitter within [minMs, minMs + spanMs)', () => {
    expect(randomJitterMs(250, 0)).toBe(250);
    for (let i = 0; i < 20; i += 1) {
      const value = randomJitterMs(200, 600);
      expect(value).toBeGreaterThanOrEqual(200);
      expect(value).toBeLessThan(800);
    }
  });
});
