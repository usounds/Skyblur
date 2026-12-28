import { isDid } from '@atcute/lexicons/syntax';
import { isValidServerSideHandle } from './oauth/handle';
import { isPublicAddress, pinnedHttpsRequest } from './publicNetwork.server';

export { isPublicAddress };

function validateUrl(url: URL) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !isValidServerSideHandle(url.hostname)) throw new Error('Unsafe PDS URL');
}

/** Resolve once, then pin the validated address for the actual TLS connection. */
export async function readPublicUrl(url: URL, maxBytes: number, signal: AbortSignal): Promise<Response> {
  validateUrl(url);
  return pinnedHttpsRequest(url, {
    method: 'GET',
    headers: { accept: '*/*', 'accept-encoding': 'identity' },
    maxBytes,
    signal,
    createUnsafeError: () => new Error('Unsafe PDS address'),
    createRedirectError: () => new Error('PDS redirect rejected'),
  });
}

export async function resolvePublicPds(did: string, signal: AbortSignal) {
  if (!isDid(did)) throw new Error('Invalid DID');
  let documentUrl: URL;
  if (did.startsWith('did:plc:')) {
    if (!/^did:plc:[a-z2-7]{24}$/.test(did)) throw new Error('Invalid PLC DID');
    documentUrl = new URL(`https://plc.directory/${did}`);
  } else if (did.startsWith('did:web:')) {
    const parts = did.slice(8).split(':').map(decodeURIComponent);
    const host = parts.shift()!;
    if (!isValidServerSideHandle(host) || parts.some((part) => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')) {
      throw new Error('Invalid web DID');
    }
    documentUrl = new URL(`https://${host}/${parts.length ? `${parts.join('/')}/did.json` : '.well-known/did.json'}`);
  } else throw new Error('Unsupported DID');
  const response = await readPublicUrl(documentUrl, 64 * 1024, signal);
  if (!response.ok) throw new Error('DID resolution failed');
  const document = await response.json() as { id?: string; service?: { id?: string; type?: string; serviceEndpoint?: unknown }[] };
  if (document.id !== did) throw new Error('DID document mismatch');
  const endpoint = document.service?.find((service) =>
    (service.id === '#atproto_pds' || service.id === `${did}#atproto_pds`)
    && service.type === 'AtprotoPersonalDataServer')?.serviceEndpoint;
  if (typeof endpoint !== 'string') throw new Error('PDS not found');
  const url = new URL(endpoint);
  validateUrl(url);
  if (url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid PDS endpoint');
  return url;
}
