import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCookies = vi.fn();
const mockHeaders = vi.fn();

vi.mock('next/headers', () => ({
  cookies: () => mockCookies(),
  headers: () => mockHeaders(),
}));

vi.mock('../main', () => ({
  default: () => null,
}));

import PostPage, { generateMetadata } from '../page';

describe('post/[did]/[rkey]/page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookies.mockResolvedValue({ get: () => ({ value: 'en' }) });
    mockHeaders.mockResolvedValue({ get: () => 'en-US' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('generates metadata with handle when profile fetch succeeds and handles abort/errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ did: 'did:plc:alice', handle: 'alice.bsky.social' }))
        .mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'AbortError' }))
        .mockRejectedValueOnce(new Error('network fail')),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const meta1 = await generateMetadata({ params: Promise.resolve({ did: 'did%3Aplc%3Aalice', rkey: 'r1' }) });
    expect(meta1.description).toContain('@alice.bsky.social');

    mockCookies.mockResolvedValue({ get: () => ({ value: 'ja' }) });
    const meta2 = await generateMetadata({ params: Promise.resolve({ did: 'did:plc:alice', rkey: 'r1' }) });
    expect(meta2.description).toBe('伏せた投稿を参照');

    const meta3 = await generateMetadata({ params: Promise.resolve({ did: 'did:plc:alice', rkey: 'r1' }) });
    expect(meta3.robots).toEqual({ index: false, follow: false });
  });

  it('renders PostPage server wrapper with alternate link', async () => {
    const el = await PostPage({ params: Promise.resolve({ did: 'did%3Aplc%3Aalice', rkey: 'r1' }) });
    expect(el).toBeTruthy();
  });
});
