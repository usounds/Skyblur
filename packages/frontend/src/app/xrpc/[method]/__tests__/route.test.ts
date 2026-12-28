import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetBrowserSession, mockRestoreSession, mockGetOAuthClient, mockClientGet, mockClientPost } = vi.hoisted(() => ({
  mockGetBrowserSession: vi.fn(),
  mockRestoreSession: vi.fn(),
  mockGetOAuthClient: vi.fn(),
  mockClientGet: vi.fn(),
  mockClientPost: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: () => ({ value: 'v1.token' }),
  })),
}));

vi.mock('@/logic/oauth/browser-session', () => ({
  getBrowserSession: mockGetBrowserSession,
}));

vi.mock('@/logic/oauth/client', () => ({
  getOAuthClient: mockGetOAuthClient,
  restoreSession: mockRestoreSession,
  isDeletedSessionError: (err: unknown) => err instanceof Error && err.message === 'deleted',
  isUnsafeOAuthResourceError: (err: unknown) => err instanceof Error && err.message === 'unsafe',
}));

vi.mock('@atcute/client', () => ({
  Client: vi.fn(function () {
    return { get: mockClientGet, post: mockClientPost };
  }),
}));

import { GET, POST } from '../route';

describe('/xrpc/[method] route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://skyblur.uk');
    vi.stubEnv('SKYBLUR_API_ORIGIN', '');
    mockGetOAuthClient.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('proxies public skyblur methods and handles JSON, non-JSON, and upstream fetch failures', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ text: 'plain' }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ error: 'NotFound' }, { status: 404 }))
      .mockResolvedValueOnce(new Response('oops', { status: 500, headers: { 'content-type': 'text/plain' } }))
      .mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    vi.stubGlobal('fetch', fetchMock);

    const ctx = { params: Promise.resolve({ method: 'uk.skyblur.post.decryptByCid' }) };
    const okRes = await GET(new Request('https://skyblur.uk/xrpc/uk.skyblur.post.decryptByCid?cid=1&empty='), ctx);
    expect(okRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.objectContaining({ href: 'https://api.skyblur.uk/xrpc/uk.skyblur.post.decryptByCid?cid=1' }),
      expect.objectContaining({ method: 'GET' }),
    );

    const errJsonRes = await GET(new Request('https://skyblur.uk/xrpc/uk.skyblur.post.decryptByCid'), ctx);
    expect(errJsonRes.status).toBe(404);
    expect(await errJsonRes.json()).toEqual({ error: 'NotFound' });

    const err500Res = await GET(new Request('https://skyblur.uk/xrpc/uk.skyblur.post.decryptByCid'), ctx);
    expect(err500Res.status).toBe(500);
    expect(await err500Res.json()).toMatchObject({ error: 'UpstreamSkyblurError', upstreamStatus: 500 });

    const fetchErrRes = await GET(new Request('https://skyblur.uk/xrpc/uk.skyblur.post.decryptByCid'), ctx);
    expect(fetchErrRes.status).toBe(502);
    expect(fetchErrRes.headers.get('x-skyblur-upstream-error')).toBe('fetch_failed');
  });

  it('rejects GET on custom uk.skyblur.* methods and handles optional-session fallback', async () => {
    const disallowed = await GET(new Request('https://skyblur.uk/xrpc/uk.skyblur.post.store'), {
      params: Promise.resolve({ method: 'uk.skyblur.post.store' }),
    });
    expect(disallowed.status).toBe(405);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockGetBrowserSession.mockRejectedValueOnce(new Error('session failure'));
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ post: 'public' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('SKYBLUR_API_ORIGIN', 'https://previewapi.skyblur.uk///');

    const getPostRes = await POST(
      new Request('https://skyblur.uk/xrpc/uk.skyblur.post.getPost', {
        method: 'POST',
        headers: { origin: 'https://skyblur.uk', 'content-type': 'application/json' },
        body: '{}',
      }),
      { params: Promise.resolve({ method: 'uk.skyblur.post.getPost' }) },
    );
    expect(getPostRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.objectContaining({ href: 'https://previewapi.skyblur.uk/xrpc/uk.skyblur.post.getPost' }),
      expect.any(Object),
    );
  });

  it('enforces auth, proxies app.bsky GET with retries/timeout, and redacts auth headers', async () => {
    mockGetBrowserSession.mockResolvedValueOnce(null);
    const unauth = await GET(new Request('https://skyblur.uk/xrpc/app.bsky.actor.getProfile'), {
      params: Promise.resolve({ method: 'app.bsky.actor.getProfile' }),
    });
    expect(unauth.status).toBe(401);

    mockGetBrowserSession.mockResolvedValue({ did: 'did:plc:alice' });
    mockRestoreSession.mockResolvedValue({ did: 'did:plc:alice' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    mockClientGet
      .mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        data: { error: 'ExpiredToken' },
        headers: new Headers({
          'www-authenticate': 'DPoP error="invalid_token" nonce="secret-nonce" access_token="tok"',
          'dpop-nonce': 'nonce-123',
        }),
      });

    const res = await GET(
      new Request('https://skyblur.uk/xrpc/app.bsky.feed.searchPosts?q=%20hello%20&empty='),
      { params: Promise.resolve({ method: 'app.bsky.feed.searchPosts' }) },
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('x-skyblur-upstream-auth-error')).toContain('nonce="<redacted>"');
    expect(res.headers.get('x-skyblur-upstream-auth-error')).toContain('access_token="<redacted>"');
    expect(res.headers.get('x-skyblur-upstream-dpop-nonce')).toBe('present');
    expect(mockClientGet).toHaveBeenCalledTimes(2);
  });

  it('handles POST origin rejection, binary payload proxying, and session upstream fetch failure', async () => {
    const crossOrigin = await POST(
      new Request('https://skyblur.uk/xrpc/com.atproto.repo.createRecord', {
        method: 'POST',
        headers: { origin: 'https://evil.example' },
      }),
      { params: Promise.resolve({ method: 'com.atproto.repo.createRecord' }) },
    );
    expect(crossOrigin.status).toBe(403);

    mockGetBrowserSession.mockResolvedValue({ did: 'did:plc:alice' });
    mockRestoreSession.mockResolvedValue({ did: 'did:plc:alice' });
    mockClientPost.mockResolvedValueOnce({ ok: true, status: 200, data: { cid: 'bafy1' }, headers: new Headers() });

    const binRes = await POST(
      new Request('https://skyblur.uk/xrpc/com.atproto.repo.uploadBlob', {
        method: 'POST',
        headers: { origin: 'https://skyblur.uk', 'content-type': 'image/png' },
        body: new Uint8Array([1, 2, 3]),
      }),
      { params: Promise.resolve({ method: 'com.atproto.repo.uploadBlob' }) },
    );
    expect(binRes.status).toBe(200);
    expect(mockClientPost).toHaveBeenCalledWith(
      'com.atproto.repo.uploadBlob',
      expect.objectContaining({ encoding: 'image/png' }),
    );

    mockClientPost.mockRejectedValueOnce(
      Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }),
    );
    const errRes = await POST(
      new Request('https://skyblur.uk/xrpc/com.atproto.repo.createRecord', {
        method: 'POST',
        headers: { origin: 'https://skyblur.uk', 'content-type': 'application/json' },
        body: '{}',
      }),
      { params: Promise.resolve({ method: 'com.atproto.repo.createRecord' }) },
    );
    expect(errRes.status).toBe(502);
  });
});
