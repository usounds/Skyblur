import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuthorize = vi.fn();
vi.mock('@/logic/oauth/client', () => ({
  getOAuthClient: vi.fn(async () => ({ authorize: mockAuthorize })),
}));

import { GET } from '../route';

describe('/api/oauth/login route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://skyblur.uk');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('rejects malformed or mistyped handles with JSON or redirect', async () => {
    const jsonRes = await GET(
      new Request('https://skyblur.uk/api/oauth/login?handle=invalid&redirect_uri=/console', {
        headers: { accept: 'application/json' },
      }),
    );
    expect(jsonRes.status).toBe(400);
    expect(await jsonRes.json()).toEqual({ error: 'invalid_handle', message: 'Invalid handle.' });

    const typoRes = await GET(
      new Request('https://skyblur.uk/api/oauth/login?handle=alice.bsky.socal&redirect_uri=/en'),
    );
    expect(typoRes.status).toBe(307);
    expect(typoRes.headers.get('location')).toBe('https://skyblur.uk/en?loginError=invalid_handle');
  });

  it('initiates OAuth authorization for account handles and default pds in redirect and JSON modes', async () => {
    mockAuthorize.mockResolvedValueOnce({
      url: new URL('https://bsky.social/oauth/authorize?req=1'),
      stateId: 'state-1',
    });
    const redirectRes = await GET(
      new Request('https://skyblur.uk/api/oauth/login?handle=Alice.Bsky.Social&redirect_uri=/en&prompt=login'),
    );
    expect(redirectRes.status).toBe(307);
    expect(redirectRes.headers.get('location')).toBe('https://bsky.social/oauth/authorize?req=1');
    expect(redirectRes.headers.get('cache-control')).toBe('no-store');
    expect(mockAuthorize).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { type: 'account', identifier: 'alice.bsky.social' },
        prompt: 'login',
      }),
    );

    mockAuthorize.mockResolvedValueOnce({
      url: new URL('https://bsky.social/oauth/authorize?req=2'),
      stateId: 'state-2',
    });
    const jsonRes = await GET(
      new Request('https://skyblur.uk/api/oauth/login', {
        headers: { accept: 'application/json' },
      }),
    );
    expect(jsonRes.status).toBe(200);
    expect(await jsonRes.json()).toEqual({ url: 'https://bsky.social/oauth/authorize?req=2' });
    expect(mockAuthorize).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: { type: 'pds', serviceUrl: 'https://bsky.social' } }),
    );
  });

  it('returns invalid_handle response when authorize fails with resolution or unexpected error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    mockAuthorize.mockRejectedValueOnce(new Error('failed to resolve handle alice.example'));
    const res1 = await GET(
      new Request('https://skyblur.uk/api/oauth/login?handle=alice.example', {
        headers: { accept: 'application/json' },
      }),
    );
    expect(res1.status).toBe(400);

    mockAuthorize.mockRejectedValueOnce(new Error('network error'));
    const res2 = await GET(new Request('https://skyblur.uk/api/oauth/login'));
    expect(res2.status).toBe(307);
    expect(res2.headers.get('location')).toContain('loginError=invalid_handle');
  });
});
