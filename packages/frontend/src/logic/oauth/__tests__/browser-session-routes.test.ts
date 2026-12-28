import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  raw: undefined as string | undefined,
  oauthState: 'test-state' as string | undefined,
  grant: true,
  restoreError: null as Error | null,
}));
const did = 'did:plc:route-migration';
const routeTestSecret = randomBytes(32).toString('hex');
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === '__Host-oauth_did') return state.raw ? { value: state.raw } : undefined;
      if (name === '__Host-oauth_state') return state.oauthState ? { value: state.oauthState } : undefined;
      return undefined;
    },
  }),
}));
vi.mock('../client', () => ({
  getOAuthClient: async () => ({
    callback: async () => { state.grant = true; return { session: { did: 'did:plc:route-migration' } }; },
    revoke: async () => { state.grant = false; },
  }),
  restoreSession: async () => {
    if (state.restoreError) throw state.restoreError;
    if (!state.grant) throw new Error('session was deleted');
    return { did: 'did:plc:route-migration' };
  },
  getSafeTokenInfo: async () => ({ aud: 'https://pds.example.com', scope: 'atproto' }),
  isDeletedSessionError: (error: Error) => error.message === 'session was deleted',
  isUnsafeOAuthResourceError: () => false,
}));
vi.mock('../origin', () => ({
  getRequestOrigin: () => 'https://skyblur.uk',
  isAllowedOrigin: (request: Request) => {
    const origin = request.headers.get('origin');
    return !origin || origin === 'https://skyblur.uk';
  },
}));
vi.mock('@atcute/client', () => ({
  Client: class { async post() { return { ok: true, data: { stored: true }, headers: new Headers() }; } },
}));

describe('OAuth cookie migration through route handlers', () => {
  beforeEach(() => {
    vi.resetModules();
    state.raw = undefined; state.grant = true; state.restoreError = null;
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('USE_AWS_REAL_DB', 'false');
    vi.stubEnv('OAUTH_STORE_TABLE_NAME', '');
    vi.stubEnv('DATA_ENCRYPTION_KEY', '');
    vi.stubEnv('SESSION_SECRET', routeTestSecret);
    (globalThis as unknown as { skyblurOAuthMemoryStore?: Map<string, unknown> }).skyblurOAuthMemoryStore?.clear();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('replaces a legacy cookie during session restoration without another OAuth authorization', async () => {
    state.raw = `${did}.${createHmac('sha256', routeTestSecret).update(did).digest('base64url')}`;
    const { GET } = await import('@/app/api/oauth/session/route');
    const response = await GET(new Request('https://skyblur.uk/api/oauth/session'));
    expect(await response.json()).toMatchObject({ authenticated: true, did });
    const cookie = response.cookies.get('__Host-oauth_did');
    expect(cookie?.value).toMatch(/^v1\./);
    expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'lax', path: '/' });
    state.raw = cookie!.value;
    const restored = await GET(new Request('https://skyblur.uk/api/oauth/session'));
    expect(await restored.json()).toMatchObject({ authenticated: true });
    expect(restored.cookies.get('__Host-oauth_did')).toBeUndefined();
  });

  it('enforces individual revocation on protected XRPC without signing out another device', async () => {
    const { issueBrowserSession } = await import('../browser-session');
    const first = await issueBrowserSession(did);
    const second = await issueBrowserSession(did);
    const { POST: xrpc } = await import('@/app/xrpc/[method]/route');
    const context = { params: Promise.resolve({ method: 'uk.skyblur.post.store' }) };
    const request = () => new Request('https://skyblur.uk/xrpc/uk.skyblur.post.store', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    });
    state.raw = first;
    expect((await xrpc(request(), context)).status).toBe(200);
    const { POST: localLogout } = await import('@/app/api/oauth/soft-logout/route');
    await localLogout(new Request('https://skyblur.uk/api/oauth/soft-logout', { method: 'POST' }));
    expect((await xrpc(request(), context)).status).toBe(401);
    state.raw = second;
    expect((await xrpc(request(), context)).status).toBe(200);
    expect(state.grant).toBe(true);
  });

  it('full logout prevents legacy-cookie revival after the next callback', async () => {
    const legacy = `${did}.${createHmac('sha256', routeTestSecret).update(did).digest('base64url')}`;
    state.raw = legacy;
    const { POST } = await import('@/app/api/oauth/logout/route');
    await POST(new Request('https://skyblur.uk/api/oauth/logout', { method: 'POST' }));
    expect(state.grant).toBe(false);
    const { GET: callback } = await import('@/app/api/oauth/callback/route');
    const response = await callback(new Request('https://skyblur.uk/api/oauth/callback?code=test&state=test-state'));
    const fresh = response.cookies.get('__Host-oauth_did')?.value;
    expect(fresh).toMatch(/^v1\./);
    const { GET: session } = await import('@/app/api/oauth/session/route');
    expect(await (await session(new Request('https://skyblur.uk/api/oauth/session'))).json()).toEqual({ authenticated: false });
    state.raw = fresh;
    expect(await (await session(new Request('https://skyblur.uk/api/oauth/session'))).json()).toMatchObject({ authenticated: true });
  });

  it('does not issue a login cookie when persistent binding storage fails', async () => {
    const { DynamoOAuthStore } = await import('../dynamo-store');
    vi.spyOn(DynamoOAuthStore.prototype, 'set').mockRejectedValue(new Error('store unavailable'));
    const { GET } = await import('@/app/api/oauth/callback/route');
    const response = await GET(new Request('https://skyblur.uk/api/oauth/callback?code=test&state=test-state'));
    expect(response.cookies.get('__Host-oauth_did')).toBeUndefined();
    expect(response.headers.get('location')).toContain('loginError=callback_failed');
  });

  it('reports full logout failure when the durable revocation cannot be saved', async () => {
    const { issueBrowserSession, getBrowserSession } = await import('../browser-session');
    state.raw = await issueBrowserSession(did);
    const { DynamoOAuthStore } = await import('../dynamo-store');
    vi.spyOn(DynamoOAuthStore.prototype, 'setIfOwner').mockRejectedValue(new Error('store unavailable'));
    const { POST } = await import('@/app/api/oauth/logout/route');
    const response = await POST(new Request('https://skyblur.uk/api/oauth/logout', { method: 'POST' }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false });
    expect(response.cookies.get('__Host-oauth_did')).toBeUndefined();
    expect(state.grant).toBe(true);
    expect((await getBrowserSession(state.raw))?.did).toBe(did);
  });

  it('rejects cross-origin POST requests on protected routes to prevent CSRF', async () => {
    const { POST: xrpc } = await import('@/app/xrpc/[method]/route');
    const crossOriginReq = new Request('https://skyblur.uk/xrpc/uk.skyblur.post.store', {
      method: 'POST',
      headers: { 'origin': 'https://evil.com', 'content-type': 'application/json' },
      body: '{}',
    });
    const response = await xrpc(crossOriginReq, { params: Promise.resolve({ method: 'uk.skyblur.post.store' }) });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: 'Forbidden' });

    const { POST: logout } = await import('@/app/api/oauth/logout/route');
    const crossOriginLogout = new Request('https://skyblur.uk/api/oauth/logout', {
      method: 'POST',
      headers: { 'origin': 'https://evil.com' },
    });
    const logoutRes = await logout(crossOriginLogout);
    expect(logoutRes.status).toBe(403);

    const { POST: softLogout } = await import('@/app/api/oauth/soft-logout/route');
    const crossOriginSoftLogout = new Request('https://skyblur.uk/api/oauth/soft-logout', {
      method: 'POST',
      headers: { 'origin': 'https://evil.com' },
    });
    const softLogoutRes = await softLogout(crossOriginSoftLogout);
    expect(softLogoutRes.status).toBe(403);
  });

  it('falls back to public Skyblur fetch when optional-session restoration throws unexpectedly', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ text: 'public post', visibility: 'public' }),
    );
    const { issueBrowserSession } = await import('../browser-session');
    state.raw = await issueBrowserSession(did);
    state.restoreError = new Error('transient oauth failure');
    vi.stubEnv('SKYBLUR_API_ORIGIN', 'https://api.skyblur.example///');

    try {
      const { POST: xrpc } = await import('@/app/xrpc/[method]/route');
      const response = await xrpc(
        new Request('https://skyblur.uk/xrpc/uk.skyblur.post.getPost', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ uri: 'at://did:plc:repo/uk.skyblur.post/123' }),
        }),
        { params: Promise.resolve({ method: 'uk.skyblur.post.getPost' }) },
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ text: 'public post', visibility: 'public' });
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
        'https://api.skyblur.example/xrpc/uk.skyblur.post.getPost',
      );
      expect(warnSpy).toHaveBeenCalledWith('[xrpc] Falling back to public Skyblur fetch:', expect.objectContaining({
        method: 'uk.skyblur.post.getPost',
      }));
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
