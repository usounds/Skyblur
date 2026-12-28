import path from 'path';
import type { Locales } from '@/state/Locale';

/**
 * Resolves the markdown file path for a validated terms locale without interpolating user input.
 */
export function resolveTermsFilePath(lang: Locales | string): string {
  const termsDir = path.resolve(process.cwd(), 'src', 'locales', 'terms');
  switch (lang) {
    case 'ja':
      return path.join(termsDir, 'ja.md');
    case 'en':
      return path.join(termsDir, 'en.md');
    default:
      throw new Error('Invalid file path');
  }
}
