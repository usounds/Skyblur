import { readResponseText } from '@skyblur/shared/boundedBody';
import type { WebDidFetch } from 'web-did-resolver';
import { isPublicDnsHostname } from '@/logic/publicDnsHostname';

const PLC_DID_PATTERN = /^did:plc:[a-z2-7]{24}$/;
const DID_FETCH_TIMEOUT_MS = 5_000;
const DID_MAX_BYTES = 64 * 1024;
const WEB_DID_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function isValidPlcDid(did: string): boolean {
  return PLC_DID_PATTERN.test(did);
}

function isSafePathSegments(segments: string[]): boolean {
  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment !== '.' &&
      segment !== '..' &&
      WEB_DID_SEGMENT_PATTERN.test(segment),
  );
}

export function isValidWebDid(did: string): boolean {
  if (!did.startsWith('did:web:')) return false;
  const rawParts = did.slice('did:web:'.length).split(':');
  if (!rawParts.length) return false;

  let decodedParts: string[];
  try {
    decodedParts = rawParts.map((part) => decodeURIComponent(part));
  } catch {
    return false;
  }

  const [host, ...pathSegments] = decodedParts;
  if (!host || !isPublicDnsHostname(host)) return false;
  return isSafePathSegments(pathSegments);
}

function assertSafeWebDidUrl(rawUrl: string): URL {
  if (/[\s\\]/.test(rawUrl) || /\/%2e|\/\.\./i.test(rawUrl)) {
    throw new Error('Unsafe did:web URL');
  }

  const url = new URL(rawUrl);
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.search !== '' ||
    url.hash !== '' ||
    !isPublicDnsHostname(url.hostname)
  ) {
    throw new Error('Unsafe did:web host');
  }

  if (url.pathname !== '/.well-known/did.json') {
    if (!url.pathname.endsWith('/did.json')) {
      throw new Error('Unsafe did:web path');
    }
    const segments = url.pathname.slice(1, -'/did.json'.length).split('/');
    if (!segments.length || !isSafePathSegments(segments)) {
      throw new Error('Unsafe did:web path');
    }
  }

  return url;
}

export const guardedWebDidFetch: WebDidFetch = async (rawUrl) => {
  const url = assertSafeWebDidUrl(rawUrl);
  const signal = AbortSignal.timeout(DID_FETCH_TIMEOUT_MS);
  const response = await fetch(url.href, {
    method: 'GET',
    redirect: 'manual',
    signal,
    headers: { accept: 'application/did+ld+json, application/did+json, application/json' },
  });

  if (response.status >= 300 && response.status < 400) {
    void response.body?.cancel().catch(() => {});
    throw new Error('DID resolution redirect rejected');
  }

  const text = await readResponseText(response, DID_MAX_BYTES, signal);
  return {
    status: response.status,
    statusText: response.statusText,
    json: async () => JSON.parse(text),
  };
};
