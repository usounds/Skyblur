import fs from 'node:fs';
import path from 'node:path';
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

/**
 * Reads the markdown terms document using literal file paths only.
 */
export function readTermsMarkdown(lang: Locales | string): string {
  switch (lang) {
    case 'ja':
      return fs.readFileSync('src/locales/terms/ja.md', 'utf-8');
    case 'en':
      return fs.readFileSync('src/locales/terms/en.md', 'utf-8');
    default:
      throw new Error('Invalid file path');
  }
}
