import { describe, expect, it, vi } from 'vitest';
import path from 'path';
import { readTermsMarkdown, resolveTermsFilePath } from '../termsFile';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'test-nonce' }),
}));

vi.mock('@mantine/core', () => ({
  Container: ({ children }: { children?: unknown }) => children,
}));

vi.mock('../TermsContent', () => ({
  default: () => null,
}));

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
    expect(() => readTermsMarkdown(input)).toThrow('Invalid file path');
  });

  it('reads markdown terms files for valid locales', () => {
    expect(readTermsMarkdown('ja')).toContain('利用規約');
    expect(readTermsMarkdown('en')).toContain('Terms of Use');
  });

  it('generates localized metadata and renders JSON-LD for en and ja', async () => {
    const { generateTermsMetadata, renderTermsPage } = await import('../TermsPage');

    expect(generateTermsMetadata('ja')).toMatchObject({
      title: '利用規約 - Skyblur',
      alternates: { canonical: '/ja/termofuse' },
    });
    expect(generateTermsMetadata('en', { canonical: '/custom', url: 'https://example.com' })).toMatchObject({
      title: 'Terms of Use - Skyblur',
      alternates: { canonical: '/custom' },
      openGraph: { url: 'https://example.com' },
    });

    const jaTree = await renderTermsPage('ja');
    const enTree = await renderTermsPage('en');
    expect(JSON.stringify(jaTree)).toContain('application/ld+json');
    expect(JSON.stringify(jaTree)).toContain('test-nonce');
    expect(JSON.stringify(enTree)).toContain('Terms of Use');
  });
});
