import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockDecryptByCid,
  mockGetDidDoc,
  mockEncrypt,
  mockGetPost,
  mockResolveHandle,
  mockUploadBlob,
  mockStore,
  mockDeleteStored,
  mockIngest,
  mockState,
  mockPublicCursor,
  mockPublicMirrorSource,
  mockInspectRecord,
  mockInspectRecords,
  mockInspectStatus,
  mockResolveQuarantined,
  mockGetOAuthClient,
  mockGetRequestOrigin,
  mockRestoreSession,
  mockClientGet,
  mockClientPost,
} = vi.hoisted(() => ({
  mockDecryptByCid: vi.fn(),
  mockGetDidDoc: vi.fn(),
  mockEncrypt: vi.fn(),
  mockGetPost: vi.fn(),
  mockResolveHandle: vi.fn(),
  mockUploadBlob: vi.fn(),
  mockStore: vi.fn(),
  mockDeleteStored: vi.fn(),
  mockIngest: vi.fn(),
  mockState: vi.fn(),
  mockPublicCursor: vi.fn(),
  mockPublicMirrorSource: vi.fn(),
  mockInspectRecord: vi.fn(),
  mockInspectRecords: vi.fn(),
  mockInspectStatus: vi.fn(),
  mockResolveQuarantined: vi.fn(),
  mockGetOAuthClient: vi.fn(),
  mockGetRequestOrigin: vi.fn(),
  mockRestoreSession: vi.fn(),
  mockClientGet: vi.fn(),
  mockClientPost: vi.fn(),
}));

vi.mock('@/api/decryptByCid', () => ({ handle: mockDecryptByCid }));
vi.mock('@/api/DidDocCache', () => ({ handle: mockGetDidDoc }));
vi.mock('@/api/ecnrypt', () => ({ handle: mockEncrypt }));
vi.mock('@/api/getPost', () => ({ handle: mockGetPost }));
vi.mock('@/api/resolveHandle', () => ({ handle: mockResolveHandle }));
vi.mock('@/api/uploadBlob', () => ({ handle: mockUploadBlob }));
vi.mock('@/api/store', () => ({ handle: mockStore }));
vi.mock('@/api/deleteStored', () => ({ handle: mockDeleteStored }));
vi.mock('@/api/jetstream', () => ({
  ingest: mockIngest,
  state: mockState,
  publicCursor: mockPublicCursor,
  publicMirrorSource: mockPublicMirrorSource,
  inspectRecord: mockInspectRecord,
  inspectRecords: mockInspectRecords,
  inspectStatus: mockInspectStatus,
  resolveQuarantinedFrame: mockResolveQuarantined,
}));
vi.mock('@/api/RestrictedPostDO', () => ({ RestrictedPostDO: class {} }));
vi.mock('@/api/PostMirrorDO', () => ({ PostMirrorDO: class {} }));
vi.mock('@/api/JetstreamIngestDO', () => ({ JetstreamIngestDO: class {} }));
vi.mock('@/scheduled/backup', () => ({ handleBackup: vi.fn() }));
vi.mock('@/logic/ATPOauth', () => ({
  getOAuthClient: mockGetOAuthClient,
  getRequestOrigin: mockGetRequestOrigin,
  restoreSession: mockRestoreSession,
  scopeList: 'atproto transition:generic',
}));
vi.mock('@atcute/client', () => ({
  Client: vi.fn(function () {
    return { get: mockClientGet, post: mockClientPost };
  }),
}));

import worker, { OAuthStoreDO, type Env } from '../index';

async function signTestDid(did: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(did));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
  return `${did}.${b64}`;
}

function createEnv(overrides: Partial<Env> = {}): Env {
  return {
    APPVIEW_HOST: 'skyblur.uk',
    OAUTH_PRIVATE_KEY_JWK: JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'x', y: 'y', d: 'secret' }),
    ...overrides,
  } as Env;
}

describe('backend worker index', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRequestOrigin.mockReturnValue('https://api.skyblur.uk');
    mockDecryptByCid.mockImplementation(() => Response.json({ ok: 'decrypt' }));
    mockGetDidDoc.mockImplementation(() => Response.json({ ok: 'diddoc' }));
    mockEncrypt.mockImplementation(() => Response.json({ ok: 'encrypt' }));
    mockGetPost.mockImplementation(() => Response.json({ ok: 'getPost' }));
    mockResolveHandle.mockImplementation(() => Response.json({ ok: 'resolveHandle' }));
    mockUploadBlob.mockImplementation(() => Response.json({ ok: 'uploadBlob' }));
    mockStore.mockImplementation(() => Response.json({ ok: 'store' }));
    mockDeleteStored.mockImplementation(() => Response.json({ ok: 'deleteStored' }));
    mockIngest.mockImplementation(() => Response.json({ ok: 'ingest' }));
    mockState.mockImplementation(() => Response.json({ ok: 'state' }));
    mockPublicCursor.mockImplementation(() => Response.json({ ok: 'cursor' }));
    mockPublicMirrorSource.mockImplementation(() => Response.json({ ok: 'source' }));
    mockInspectRecord.mockImplementation(() => Response.json({ ok: 'record' }));
    mockInspectRecords.mockImplementation(() => Response.json({ ok: 'records' }));
    mockInspectStatus.mockImplementation(() => Response.json({ ok: 'status' }));
    mockResolveQuarantined.mockImplementation(() => Response.json({ ok: 'resolveQuarantined' }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('handles OAuthStoreDO lock, unlock, get, put, delete, and validation', async () => {
    const map = new Map<string, unknown>();
    const storage = {
      get: vi.fn(async (k: string) => map.get(k)),
      put: vi.fn(async (k: string, v: unknown) => {
        map.set(k, v);
      }),
      delete: vi.fn(async (k: string) => map.delete(k)),
    };
    const storeDo = new OAuthStoreDO({ storage } as unknown as DurableObjectState, createEnv());

    expect((await storeDo.fetch(new Request('https://do/'))).status).toBe(400);

    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    expect((await storeDo.fetch(new Request('https://do/lock?key=k1'))).status).toBe(200);
    expect((await storeDo.fetch(new Request('https://do/lock?key=k1'))).status).toBe(423);
    vi.advanceTimersByTime(25_000);
    expect((await storeDo.fetch(new Request('https://do/lock?key=k1'))).status).toBe(200);
    expect((await storeDo.fetch(new Request('https://do/unlock?key=k1'))).status).toBe(200);

    expect((await storeDo.fetch(new Request('https://do/?key=item1'))).status).toBe(404);
    expect(
      (
        await storeDo.fetch(
          new Request('https://do/?key=item1', {
            method: 'PUT',
            body: JSON.stringify({ hello: 'world' }),
          }),
        )
      ).status,
    ).toBe(200);

    const getRes = await storeDo.fetch(new Request('https://do/?key=item1'));
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ hello: 'world' });

    expect((await storeDo.fetch(new Request('https://do/?key=item1', { method: 'DELETE' }))).status).toBe(200);
    expect((await storeDo.fetch(new Request('https://do/?key=item1', { method: 'PATCH' }))).status).toBe(405);
  });

  it('serves root, metadata, jwks, did-document, retired oauth endpoints, and cors headers', async () => {
    const env = createEnv();

    const rootRes = await worker.fetch(
      new Request('https://api.skyblur.uk/', { headers: { Origin: 'https://sub.skyblur.uk' } }),
      env,
      {} as ExecutionContext,
    );
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('Access-Control-Allow-Origin')).toBe('https://sub.skyblur.uk');

    const badCorsRes = await worker.fetch(
      new Request('https://api.skyblur.uk/', { headers: { Origin: 'https://evil.example' } }),
      env,
      {} as ExecutionContext,
    );
    expect(badCorsRes.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const metaRes = await worker.fetch(new Request('https://api.skyblur.uk/oauth/client-metadata.json'), env, {} as ExecutionContext);
    expect(metaRes.status).toBe(200);
    expect(await metaRes.json()).toMatchObject({
      client_id: 'https://api.skyblur.uk/oauth/client-metadata.json',
      token_endpoint_auth_method: 'private_key_jwt',
    });

    const missingJwks = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/jwks.json'),
      createEnv({ OAUTH_PRIVATE_KEY_JWK: undefined }),
      {} as ExecutionContext,
    );
    expect(missingJwks.status).toBe(500);

    const jwksRes = await worker.fetch(new Request('https://api.skyblur.uk/oauth/jwks.json'), env, {} as ExecutionContext);
    expect(jwksRes.status).toBe(200);
    const jwksBody = (await jwksRes.json()) as { keys: Array<{ d?: string; kid: string; alg: string }> };
    expect(jwksBody.keys[0].d).toBeUndefined();
    expect(jwksBody.keys[0].kid).toBe('k1');
    expect(jwksBody.keys[0].alg).toBe('ES256');

    const didRes = await worker.fetch(new Request('https://api.skyblur.uk/api/did-document?host=preview.skyblur.uk'), env, {} as ExecutionContext);
    expect(didRes.status).toBe(200);
    expect(await didRes.json()).toMatchObject({ id: 'did:web:preview.skyblur.uk' });

    expect((await worker.fetch(new Request('https://api.skyblur.uk/oauth/login'), env, {} as ExecutionContext)).status).toBe(410);
    expect((await worker.fetch(new Request('https://api.skyblur.uk/oauth/callback'), env, {} as ExecutionContext)).status).toBe(410);
  });

  it('enforces CSRF protection on mutable non-exempt routes', async () => {
    const env = createEnv();

    const blocked = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/soft-logout', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      {} as ExecutionContext,
    );
    expect(blocked.status).toBe(403);

    const viaReferer = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/soft-logout', {
        method: 'POST',
        headers: { Referer: 'https://preview.skyblur.uk/settings' },
      }),
      env,
      {} as ExecutionContext,
    );
    expect(viaReferer.status).toBe(200);
    expect(viaReferer.headers.get('Set-Cookie')).toContain('oauth_did=');
  });

  it('handles /oauth/session and /oauth/logout including retry and revoke error fallback', async () => {
    const env = createEnv();
    const secret = env.OAUTH_PRIVATE_KEY_JWK!;

    expect(
      await (
        await worker.fetch(
          new Request('https://api.skyblur.uk/oauth/session'),
          createEnv({ OAUTH_PRIVATE_KEY_JWK: undefined }),
          {} as ExecutionContext,
        )
      ).json(),
    ).toEqual({ authenticated: false });

    expect(await (await worker.fetch(new Request('https://api.skyblur.uk/oauth/session'), env, {} as ExecutionContext)).json()).toEqual({
      authenticated: false,
    });

    expect(
      await (
        await worker.fetch(
          new Request('https://api.skyblur.uk/oauth/session', { headers: { Cookie: 'oauth_did=nodot' } }),
          env,
          {} as ExecutionContext,
        )
      ).json(),
    ).toEqual({ authenticated: false });

    expect(
      await (
        await worker.fetch(
          new Request('https://api.skyblur.uk/oauth/session', { headers: { Cookie: 'oauth_did=did:plc:alice.wrong' } }),
          env,
          {} as ExecutionContext,
        )
      ).json(),
    ).toEqual({ authenticated: false });

    const signed = await signTestDid('did:plc:alice', secret);
    const revoke = vi.fn().mockRejectedValueOnce(new Error('revoke failed'));
    mockGetOAuthClient.mockResolvedValue({ revoke });
    mockRestoreSession
      .mockRejectedValueOnce(Object.assign(new Error('refresh'), { name: 'TokenRefreshError' }))
      .mockResolvedValueOnce({
        did: 'did:plc:alice',
        getTokenInfo: vi.fn().mockResolvedValue({ aud: 'https://pds.example', scope: 'atproto' }),
      });

    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: Parameters<typeof setTimeout>[0]) => {
      if (typeof cb === 'function') cb();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);
    const sessionRes = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/session', { headers: { Cookie: `oauth_did=${signed}` } }),
      env,
      {} as ExecutionContext,
    );
    vi.restoreAllMocks();
    expect(sessionRes.status).toBe(200);
    expect(await sessionRes.json()).toEqual({
      authenticated: true,
      did: 'did:plc:alice',
      pds: 'https://pds.example',
      scope: 'atproto',
    });

    mockRestoreSession.mockRejectedValueOnce(new Error('unexpected restore error'));
    const failedSessionRes = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/session', { headers: { Cookie: `oauth_did=${signed}` } }),
      env,
      {} as ExecutionContext,
    );
    expect(await failedSessionRes.json()).toEqual({ authenticated: false });

    const logoutMissingSecret = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/logout', { method: 'POST', headers: { Origin: 'https://skyblur.uk' } }),
      createEnv({ OAUTH_PRIVATE_KEY_JWK: undefined }),
      {} as ExecutionContext,
    );
    expect(logoutMissingSecret.status).toBe(500);

    const logoutRes = await worker.fetch(
      new Request('https://api.skyblur.uk/oauth/logout', {
        method: 'POST',
        headers: { Origin: 'https://skyblur.uk', Cookie: `oauth_did=${signed}` },
      }),
      env,
      {} as ExecutionContext,
    );
    expect(logoutRes.status).toBe(200);
    expect(revoke).toHaveBeenCalledWith('did:plc:alice');
    expect(logoutRes.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('routes delegated xrpc, internal jetstream/mirror endpoints, uploadBlob, and catch-all xrpc proxy', async () => {
    const env = createEnv();
    const secret = env.OAUTH_PRIVATE_KEY_JWK!;
    const signed = await signTestDid('did:plc:alice', secret);

    const getRoutes = [
      ['/internal/jetstream/state', mockState],
      ['/status/jetstream/cursor', mockPublicCursor],
      ['/status/jetstream/source', mockPublicMirrorSource],
      ['/internal/mirror/record', mockInspectRecord],
      ['/internal/mirror/records', mockInspectRecords],
      ['/internal/mirror/status', mockInspectStatus],
      ['/xrpc/uk.skyblur.admin.resolveHandle', mockResolveHandle],
    ] as const;

    for (const [path, spy] of getRoutes) {
      const res = await worker.fetch(new Request(`https://api.skyblur.uk${path}`), env, {} as ExecutionContext);
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalled();
    }

    const postRoutes = [
      '/xrpc/uk.skyblur.post.encrypt',
      '/xrpc/uk.skyblur.post.store',
      '/xrpc/uk.skyblur.post.deleteStored',
      '/xrpc/uk.skyblur.post.decryptByCid',
      '/xrpc/uk.skyblur.post.getPost',
      '/internal/jetstream/ingest',
      '/internal/mirror/quarantine/resolve',
    ];
    for (const path of postRoutes) {
      const res = await worker.fetch(
        new Request(`https://api.skyblur.uk${path}`, {
          method: 'POST',
          headers: { Origin: 'https://skyblur.uk' },
          body: '{}',
        }),
        env,
        {} as ExecutionContext,
      );
      expect(res.status).toBe(200);
    }

    expect(
      (
        await worker.fetch(
          new Request('https://api.skyblur.uk/xrpc/uk.skyblur.admin.getDidDocument', { headers: { Origin: 'https://bad.example' } }),
          env,
          {} as ExecutionContext,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await worker.fetch(
          new Request('https://api.skyblur.uk/xrpc/uk.skyblur.admin.getDidDocument', { headers: { Origin: 'https://skyblur.uk' } }),
          env,
          {} as ExecutionContext,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await worker.fetch(
          new Request('https://api.skyblur.uk/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', body: 'x' }),
          env,
          {} as ExecutionContext,
        )
      ).status,
    ).toBe(401);

    mockGetOAuthClient.mockResolvedValue({});
    mockRestoreSession.mockResolvedValue({ did: 'did:plc:alice' });
    expect(
      (
        await worker.fetch(
          new Request('https://api.skyblur.uk/xrpc/com.atproto.repo.uploadBlob', {
            method: 'POST',
            headers: { Cookie: `oauth_did=${signed}` },
            body: 'x',
          }),
          env,
          {} as ExecutionContext,
        )
      ).status,
    ).toBe(200);
    expect(mockUploadBlob).toHaveBeenCalled();

    // Catch-all XRPC proxy auth failures and GET/POST JSON/binary paths
    expect(
      (
        await worker.fetch(
          new Request('https://api.skyblur.uk/xrpc/app.bsky.actor.getProfile?actor=alice'),
          env,
          {} as ExecutionContext,
        )
      ).status,
    ).toBe(401);

    mockClientGet.mockResolvedValueOnce({ ok: true, data: { handle: 'alice.bsky.social' } });
    const proxyGet = await worker.fetch(
      new Request('https://api.skyblur.uk/xrpc/app.bsky.actor.getProfile?actor=alice', {
        headers: { Cookie: `oauth_did=${signed}`, 'Cache-Control': 'no-cache' },
      }),
      env,
      {} as ExecutionContext,
    );
    expect(proxyGet.status).toBe(200);
    expect(proxyGet.headers.get('Cache-Control')).toBe('no-store');
    expect(await proxyGet.json()).toEqual({ handle: 'alice.bsky.social' });

    mockClientPost.mockResolvedValueOnce({ ok: false, data: { error: 'InvalidRequest' } });
    const proxyPostJson = await worker.fetch(
      new Request('https://api.skyblur.uk/xrpc/com.atproto.repo.createRecord', {
        method: 'POST',
        headers: { Cookie: `oauth_did=${signed}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo: 'did:plc:alice' }),
      }),
      env,
      {} as ExecutionContext,
    );
    expect(proxyPostJson.status).toBe(400);

    mockClientPost.mockResolvedValueOnce({ ok: true, data: { cid: 'bafy123' } });
    const proxyPostBin = await worker.fetch(
      new Request('https://api.skyblur.uk/xrpc/com.atproto.repo.applyWrites', {
        method: 'POST',
        headers: { Cookie: `oauth_did=${signed}`, 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array([1, 2, 3]),
      }),
      env,
      {} as ExecutionContext,
    );
    expect(proxyPostBin.status).toBe(200);

    mockRestoreSession.mockRejectedValueOnce(new Error('pds down'));
    const proxyErr = await worker.fetch(
      new Request('https://api.skyblur.uk/xrpc/app.bsky.actor.getProfile?actor=alice', {
        headers: { Cookie: `oauth_did=${signed}` },
      }),
      env,
      {} as ExecutionContext,
    );
    expect(proxyErr.status).toBe(500);
  });
});
