import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../route';

describe('/.well-known/did.json route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fetches upstream DID document for preview, dev, and production hosts and falls back on error', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: 'did:web:preview.skyblur.uk' }))
      .mockResolvedValueOnce(new Response('fail', { status: 502 }))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://preview.skyblur.uk');
    const previewRes = await GET(new Request('https://preview.skyblur.uk/.well-known/did.json'));
    expect(await previewRes.json()).toEqual({ id: 'did:web:preview.skyblur.uk' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://previewapi.skyblur.uk/api/did-document?host=preview.skyblur.uk',
      expect.any(Object),
    );

    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://dev.skyblur.uk');
    const devFallback = await (await GET(new Request('https://dev.skyblur.uk/.well-known/did.json'))).json();
    expect(devFallback).toMatchObject({
      id: 'did:web:dev.skyblur.uk',
      service: [
        { id: '#skyblur_appview', serviceEndpoint: 'https://dev.skyblur.uk' },
        { id: '#skyblur_api', serviceEndpoint: 'https://devapi.skyblur.uk' },
      ],
    });

    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://skyblur.uk');
    const prodFallback = await (await GET(new Request('https://skyblur.uk/.well-known/did.json'))).json();
    expect(prodFallback).toMatchObject({
      id: 'did:web:skyblur.uk',
      service: [
        { id: '#skyblur_appview', serviceEndpoint: 'https://skyblur.uk' },
        { id: '#skyblur_api', serviceEndpoint: 'https://api.skyblur.uk' },
      ],
    });
  });

  it('allows localhost without NEXT_PUBLIC_BASE_URL and throws outside localhost', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', '');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ id: 'did:web:localhost:4500' })));

    const localRes = await GET(
      new Request('http://localhost:4500/.well-known/did.json', { headers: { 'x-forwarded-host': 'localhost:4500' } }),
    );
    expect(await localRes.json()).toEqual({ id: 'did:web:localhost:4500' });

    await expect(
      GET(new Request('https://example.com/.well-known/did.json', { headers: { host: 'example.com' } })),
    ).rejects.toThrow('NEXT_PUBLIC_BASE_URL is required outside localhost');
  });
});
