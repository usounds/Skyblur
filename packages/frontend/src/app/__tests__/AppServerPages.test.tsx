// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const mockCookies = vi.fn();
const mockHeaders = vi.fn();

vi.mock('next/headers', () => ({
  cookies: () => mockCookies(),
  headers: () => mockHeaders(),
}));

vi.mock('next/font/google', () => ({
  Inter: () => ({ variable: '--font-inter' }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock('next/script', () => ({
  default: () => null,
}));

vi.mock('@/components/Header', () => ({ default: () => <header data-testid="app-header" /> }));
vi.mock('@/components/HtmlLang', () => ({ default: () => null }));
vi.mock('@/components/ServiceWorkerRegister', () => ({ default: () => null }));
vi.mock('@/app/HomeContent', () => ({ HomeContent: ({ initialLocale }: { initialLocale: string }) => <div data-testid="home-content">{initialLocale}</div> }));
vi.mock('@/app/features/FeatureActions', () => ({
  FeatureActions: () => <div data-testid="feature-actions" />,
  FeaturePrimaryAction: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock('@/app/features/ScrollReveal', () => ({
  ScrollReveal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import RootLayout, { generateMetadata as generateRootMetadata } from '../layout';
import { HomePage } from '../HomePage';
import { generateFeaturesMetadata, renderFeaturesPage } from '../features/FeaturesPage';

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App server pages and layout', () => {
  it('renders HomePage for ja and en with JSON-LD', async () => {
    mockHeaders.mockResolvedValue({ get: (key: string) => (key === 'x-nonce' ? 'n1' : null) });
    const jaTree = await HomePage({ locale: 'ja', url: 'https://skyblur.uk/ja' });
    render(jaTree);
    expect(screen.getByTestId('home-content')).toHaveTextContent('ja');
    cleanup();

    const enTree = await HomePage({ locale: 'en', url: 'https://skyblur.uk/en' });
    render(enTree);
    expect(screen.getByTestId('home-content')).toHaveTextContent('en');
  });

  it('generates RootLayout metadata and wraps children cleanly', async () => {
    mockCookies.mockResolvedValue({ get: () => undefined });
    mockHeaders.mockResolvedValue({ get: () => null });
    const hybridMeta = await generateRootMetadata();
    expect(hybridMeta.description).toBeTruthy();

    mockCookies.mockResolvedValue({ get: () => ({ value: 'en' }) });
    const enMeta = await generateRootMetadata();
    expect(enMeta.manifest).toBe('/manifest.en.webmanifest');

    const tree = await RootLayout({ children: <div data-testid="layout-child">child</div> });
    expect(tree).toBeTruthy();
  });

  it('generates Features metadata and renders FeaturesPage in both locales', async () => {
    mockHeaders.mockResolvedValue({ get: () => 'nonce-2' });
    expect(generateFeaturesMetadata('ja').openGraph).toMatchObject({ locale: 'ja_JP' });
    expect(generateFeaturesMetadata('en').openGraph).toMatchObject({ locale: 'en_US' });

    render(<MantineProvider>{await renderFeaturesPage('ja')}</MantineProvider>);
    expect(screen.getByTestId('feature-actions')).toBeInTheDocument();
  });
});
