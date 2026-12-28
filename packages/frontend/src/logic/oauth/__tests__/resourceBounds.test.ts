import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const store = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn() }));
const { lookup, request } = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock('../dynamo-store', () => ({ DynamoOAuthStore: class { set = store.set; get = store.get; }, requestOAuthLock: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup }));
vi.mock('node:https', () => ({ request }));
import { guardedOAuthFetch } from '../client';

function mockUpstream(body: string | Uint8Array, headers: Record<string, string> = {}) {
  request.mockImplementationOnce((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & { write: () => void; end: () => void; destroy: () => void };
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = () => {
      const response = Object.assign(new PassThrough(), { statusCode: 200, statusMessage: '', headers });
      callback(response);
      response.end(body);
    };
    return req;
  });
}

beforeEach(() => { lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]); });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('rejects oversized OAuth metadata before caching or retrying it', async () => {
  mockUpstream('x'.repeat(1025));
  await expect(guardedOAuthFetch('https://pds.example.com/.well-known/oauth-protected-resource')).rejects.toThrow('Body size limit');
  expect(store.set).not.toHaveBeenCalled(); expect(request).toHaveBeenCalledOnce();
});
it('cancels a stalled metadata body using the caller signal', async () => {
  const controller = new AbortController();
  const destroy = vi.fn();
  request.mockImplementationOnce((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & { write: () => void; end: () => void; destroy: typeof destroy };
    req.write = vi.fn();
    req.destroy = destroy;
    req.end = () => {
      const response = Object.assign(new PassThrough(), { statusCode: 200, statusMessage: '', headers: {} });
      callback(response);
    };
    return req;
  });
  const pending = guardedOAuthFetch('https://pds.example.com/.well-known/oauth-protected-resource', { signal: controller.signal });
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(store.set).not.toHaveBeenCalled(); expect(destroy).toHaveBeenCalledOnce();
});
it('rejects previously cached oversized metadata on fallback', async () => {
  store.get.mockResolvedValue({ body: 'x'.repeat(1025), contentType: 'application/json' });
  request.mockImplementation(() => {
    const req = new EventEmitter() as EventEmitter & { write: () => void; end: () => void; destroy: () => void };
    req.write = vi.fn(); req.destroy = vi.fn();
    req.end = () => { queueMicrotask(() => req.emit('error', new Error('offline'))); };
    return req;
  });
  await expect(guardedOAuthFetch('https://pds.example.com/.well-known/oauth-protected-resource')).rejects.toThrow('offline');
});

it('keeps authenticated large XRPC lists streaming', async () => {
  const body = JSON.stringify({ records: Array.from({ length: 100 }, () => ({ value: { text: 'x'.repeat(1000) } })) });
  mockUpstream(body, { 'content-type': 'application/json' });
  const response = await guardedOAuthFetch('https://pds.example.com/xrpc/com.atproto.repo.listRecords', { headers: { Authorization: 'DPoP synthetic-access-token' } });
  expect(response.bodyUsed).toBe(false);
  expect(await response.text()).toBe(body);
});
it('preserves authenticated binary XRPC responses byte-for-byte', async () => {
  const bytes = new Uint8Array([0, 128, 255, 192, 175]);
  mockUpstream(bytes);
  const response = await guardedOAuthFetch('https://pds.example.com/xrpc/com.atproto.sync.getBlob', { headers: { Authorization: 'DPoP synthetic-access-token' } });
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
});
it('cannot bypass discovery bounds merely by choosing an XRPC-shaped endpoint', async () => {
  mockUpstream('x'.repeat(65 * 1024));
  await expect(guardedOAuthFetch('https://pds.example.com/xrpc/com.example.metadata')).rejects.toThrow('Body size limit');
});
