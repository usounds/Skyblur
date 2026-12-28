import { describe, expect, it } from 'vitest';
import path from 'path';
import { resolveTermsFilePath } from '../termsFile';

/**
 * Security tests for TermsPage file inclusion vulnerability mitigation.
 *
 * These tests verify that resolveTermsFilePath restricts terms files to an
 * allowlist of supported locales and rejects path traversal or arbitrary paths.
 */
describe('TermsPage security - file inclusion vulnerability mitigation', () => {
  const baseFull = path.resolve(process.cwd(), 'src', 'locales', 'terms');

  it('resolves valid locale "en" inside the terms directory', () => {
    expect(resolveTermsFilePath('en')).toBe(path.join(baseFull, 'en.md'));
  });

  it('resolves valid locale "ja" inside the terms directory', () => {
    expect(resolveTermsFilePath('ja')).toBe(path.join(baseFull, 'ja.md'));
  });

  it.each([
    '../../../etc/passwd',
    '..',
    '/etc/passwd',
    '../../sensitive-file',
    '../outside',
    '..%2F..%2Fetc%2Fpasswd',
    '',
  ])('rejects invalid or traversal locale input: %s', (input) => {
    expect(() => resolveTermsFilePath(input)).toThrow('Invalid file path');
  });
});
