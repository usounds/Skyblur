import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveHandleAction } from '../HandleResolverAction';
import { resolveHandleViaDoH, resolveHandleViaHttp, ResolverError } from '../HandleDidredolver';

vi.mock('../HandleResolverAction', () => ({
  resolveHandleAction: vi.fn(),
}));

describe('HandleDidredolver', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('resolves handles via HTTP server action or throws ResolverError', async () => {
    vi.mocked(resolveHandleAction).mockResolvedValueOnce({ ok: true, did: 'did:plc:alice123' });
    await expect(resolveHandleViaHttp('alice.bsky.social')).resolves.toBe('did:plc:alice123');

    vi.mocked(resolveHandleAction).mockResolvedValueOnce({ ok: false, error: 'Not found', status: 404 });
    await expect(resolveHandleViaHttp('alice.bsky.social')).rejects.toThrow(new ResolverError('Not found'));

    vi.mocked(resolveHandleAction).mockResolvedValueOnce({ ok: false, error: '', status: 404 });
    await expect(resolveHandleViaHttp('alice.bsky.social')).rejects.toThrow('failed to resolve alice.bsky.social');
  });

  it('resolves TXT records via DoH and handles errors cleanly', async () => {
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);

    mockFetch.mockResolvedValueOnce(
      new Response('upstream plain error', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } }),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('upstream plain error');

    mockFetch.mockResolvedValueOnce(
      new Response('fail', { status: 502, headers: { 'content-type': 'application/json' } }),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('failed to resolve alice.bsky.social');

    mockFetch.mockResolvedValueOnce(
      new Response('{}', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('unexpected response from DoH server');

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ wrong: true }), { status: 200, headers: { 'content-type': 'application/dns-json' } }),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('unexpected DoH response');

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          Status: 0,
          Answer: [
            { name: '_atproto.alice.bsky.social', type: 16, data: '"did=did:plc:first"', TTL: 60 },
            { name: '_atproto.alice.bsky.social', type: 16, data: '"did=did:plc:second"', TTL: 60 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/dns-json' } },
      ),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('handle returned multiple did values');

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          Status: 0,
          Answer: [
            { name: '_atproto.alice.bsky.social', type: 1, data: '1.2.3.4', TTL: 60 },
            { name: '_atproto.alice.bsky.social', type: 16, data: '"unrelated"', TTL: 60 },
            { name: '_atproto.alice.bsky.social', type: 16, data: '"did=not-a-did"', TTL: 60 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/dns-json' } },
      ),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).rejects.toThrow('failed to resolve alice.bsky.social');

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          Status: 0,
          Answer: [
            { name: '_atproto.alice.bsky.social', type: 16, data: '"other=value"', TTL: 60 },
            { name: '_atproto.alice.bsky.social', type: 16, data: '"did=did:plc:ewvi7nxzyoun6zhxrhs64oiz"', TTL: 60 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/dns-json' } },
      ),
    );
    await expect(resolveHandleViaDoH('alice.bsky.social')).resolves.toBe('did:plc:ewvi7nxzyoun6zhxrhs64oiz');
  });
});
