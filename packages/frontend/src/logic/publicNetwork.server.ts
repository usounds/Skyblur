import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { OutgoingHttpHeaders } from 'node:http';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import { BodyLimitError } from '@skyblur/shared/boundedBody';

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, prefix, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
blocked.addSubnet('2001::', 23, 'ipv6');
blocked.addSubnet('2001:db8::', 32, 'ipv6');
blocked.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

export async function resolvePublicAddresses(
  hostname: string,
  signal?: AbortSignal,
  createUnsafeError: () => Error = () => new Error('Unsafe network address'),
): Promise<LookupAddress[]> {
  signal?.throwIfAborted();
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    if (!signal) return;
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });

  const addresses = await (signal
    ? Promise.race([lookup(hostname, { all: true }), aborted]).finally(() => signal.removeEventListener('abort', onAbort))
    : lookup(hostname, { all: true }));

  signal?.throwIfAborted();
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw createUnsafeError();
  }

  return addresses;
}

export type PinnedHttpsOptions = {
  method?: string;
  headers?: OutgoingHttpHeaders;
  body?: Uint8Array;
  maxBytes?: number;
  streaming?: boolean;
  signal?: AbortSignal;
  createUnsafeError?: (url: URL) => Error;
  createRedirectError?: (url: URL) => Error;
};

/** Resolve once, then pin the validated address for the actual TLS connection without following redirects. */
export async function pinnedHttpsRequest(url: URL, options: PinnedHttpsOptions = {}): Promise<Response> {
  const {
    method = 'GET',
    headers = { accept: '*/*', 'accept-encoding': 'identity' },
    body,
    maxBytes = 64 * 1024,
    streaming = false,
    signal,
    createUnsafeError,
    createRedirectError,
  } = options;

  const addresses = await resolvePublicAddresses(
    url.hostname,
    signal,
    () => createUnsafeError?.(url) ?? new Error('Unsafe network address'),
  );
  const selected = addresses[0];

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    };
    const finishResolve = (response: Response) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(response);
    };

    let req: ReturnType<typeof request> | undefined;
    const onAbort = () => {
      const reason = signal?.reason ?? new DOMException('Aborted', 'AbortError');
      req?.destroy?.(reason instanceof Error ? reason : undefined);
      finishReject(reason);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    req = request(url, {
      method,
      agent: false,
      signal,
      headers,
      // Preserve hostname for Host/TLS, without a second DNS resolution.
      lookup: (_hostname, lookupOptions, callback) => lookupOptions.all
        ? callback(null, [selected])
        : callback(null, selected.address, selected.family),
    }, (res) => {
      const status = res.statusCode ?? 502;
      if (status >= 300 && status < 400) {
        res.destroy();
        finishReject(createRedirectError?.(url) ?? new Error('Redirect rejected'));
        return;
      }

      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) responseHeaders.append(key, item);
        } else {
          responseHeaders.set(key, value);
        }
      }

      if (streaming) {
        if ([101, 204, 205, 304].includes(status)) {
          res.resume();
          finishResolve(new Response(null, { status, statusText: res.statusMessage ?? '', headers: responseHeaders }));
          return;
        }
        finishResolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
          status,
          statusText: res.statusMessage ?? '',
          headers: responseHeaders,
        }));
        return;
      }

      if (Number(res.headers['content-length']) > maxBytes
        || (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')) {
        res.destroy();
        finishReject(new BodyLimitError());
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      res.on('error', finishReject);
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          res.destroy(new BodyLimitError());
        } else {
          chunks.push(chunk);
        }
      });
      res.on('end', () => {
        responseHeaders.delete('content-length');
        responseHeaders.delete('content-encoding');
        if (!responseHeaders.has('content-type')) {
          responseHeaders.set('content-type', 'application/octet-stream');
        }
        finishResolve(new Response(
          [101, 204, 205, 304].includes(status) ? null : Buffer.concat(chunks),
          { status, statusText: res.statusMessage ?? '', headers: responseHeaders },
        ));
      });
    });

    req.on('error', finishReject);
    if (body && body.byteLength > 0) {
      req.write(body);
    }
    req.end();
  });
}
