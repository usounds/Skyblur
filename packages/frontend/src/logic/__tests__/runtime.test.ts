import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomJitterMs, replaceBracketedSegments, toRejectionError, trimTrailingPunctuation, trimTrailingSlashes } from '@skyblur/shared/runtime';

describe('@skyblur/shared/runtime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('trims trailing slashes without altering interior slashes', () => {
    expect(trimTrailingSlashes('https://api.skyblur.uk///')).toBe('https://api.skyblur.uk');
    expect(trimTrailingSlashes('https://api.skyblur.uk')).toBe('https://api.skyblur.uk');
    expect(trimTrailingSlashes('///')).toBe('');
    expect(trimTrailingSlashes('')).toBe('');
  });

  it('generates unbiased millisecond jitter within [minMs, minMs + spanMs)', () => {
    expect(randomJitterMs(250, 0)).toBe(250);
    expect(() => randomJitterMs(0, 0x1_0000_0000)).toThrow(RangeError);
    for (let i = 0; i < 20; i += 1) {
      const value = randomJitterMs(250, 500);
      expect(value).toBeGreaterThanOrEqual(250);
      expect(value).toBeLessThan(750);
    }
  });

  it('rejects values >= limit to avoid modulo bias', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues')
      .mockImplementationOnce((arr) => { (arr as Uint32Array)[0] = 0xffff_ffff; return arr; })
      .mockImplementationOnce((arr) => { (arr as Uint32Array)[0] = 7; return arr; });
    expect(randomJitterMs(250, 500)).toBe(257);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('normalizes arbitrary rejection reasons into Error instances', () => {
    const original = new Error('boom');
    expect(toRejectionError(original, 'fallback')).toBe(original);
    expect(toRejectionError('string reason', 'fallback').message).toBe('string reason');
    expect(toRejectionError({ message: 'object reason' }, 'fallback').message).toBe('object reason');
    expect(toRejectionError({ message: '' }, 'fallback').message).toBe('fallback');
    expect(toRejectionError(null, 'fallback').message).toBe('fallback');
  });

  it('strips trailing Unicode punctuation in linear time', () => {
    expect(trimTrailingPunctuation('tag。！？…')).toBe('tag');
    expect(trimTrailingPunctuation('tag_name.,')).toBe('tag_name');
    expect(trimTrailingPunctuation('日本語タグ')).toBe('日本語タグ');
    expect(trimTrailingPunctuation('...')).toBe('');
    expect(trimTrailingPunctuation('')).toBe('');
  });

  it('replaces bracketed segments linearly including multiline and nested openers', () => {
    expect(replaceBracketedSegments('hello [secret] and [more\ntext]', (s) => `<${s}>`)).toBe(
      'hello <secret> and <more\ntext>',
    );
    expect(replaceBracketedSegments('plain text', (s) => `<${s}>`)).toBe('plain text');
    expect(replaceBracketedSegments('a [b [c] d [unclosed', (s) => `*${s}*`)).toBe('a *b [c* d [unclosed');
  });
});
