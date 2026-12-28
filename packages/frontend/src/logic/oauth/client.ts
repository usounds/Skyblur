import type { OutgoingHttpHeaders } from "node:http";
import { BodyLimitError, readBodyBytes } from "@skyblur/shared/boundedBody";
import {
  CompositeDidDocumentResolver,
  CompositeHandleResolver,
  LocalActorResolver,
  PlcDidDocumentResolver,
  WebDidDocumentResolver,
  WellKnownHandleResolver,
} from "@atcute/identity-resolver";
import { NodeDnsHandleResolver } from "@atcute/identity-resolver-node";
import {
  OAuthClient,
  type ClientAssertionPrivateJwk,
  type OAuthSession,
  type ProtectedResourceMetadataCache,
} from "@atcute/oauth-node-client";

import { pinnedHttpsRequest } from "../publicNetwork.server";
import { scopeList } from "./constants";
import { DynamoOAuthStore, requestOAuthLock } from "./dynamo-store";
import { isValidServerSideHandle, normalizeOAuthHandle } from "./handle";

const ALLOWED_OAUTH_METHODS = new Set(["GET", "HEAD", "POST"]);

const oauthClients = new Map<string, OAuthClient>();
type CachedOAuthMetadataResponse = {
  body: string;
  contentType: string | null;
};
const protectedResourceMetadataFallbackStore = new DynamoOAuthStore<
  string,
  CachedOAuthMetadataResponse
>("pr-metadata");
const disabledProtectedResourceMetadataCache: ProtectedResourceMetadataCache = {
  get: () => undefined,
  set: () => undefined,
  delete: () => undefined,
  clear: () => undefined,
};

export class UnsafeOAuthResourceError extends Error {
  constructor(url: string) {
    super(`Unsafe OAuth resource URL: ${url}`);
    this.name = "UnsafeOAuthResourceError";
  }
}

function getFetchUrl(input: RequestInfo | URL) {
  return new URL(
    typeof input === "string" || input instanceof URL ? input : input.url,
  );
}

function isIpv4Literal(hostname: string) {
  const parts = hostname.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) {
    return false;
  }

  return parts.every((part) => {
    const value = Number(part);
    return Number.isInteger(value) && value >= 0 && value <= 255;
  });
}

function isIpLiteral(hostname: string) {
  return isIpv4Literal(hostname) || hostname.includes(":");
}

function isUnsafeHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const normalizedHost = normalizeOAuthHandle(host);

  return (
    !normalizedHost ||
    isIpLiteral(host) ||
    !isValidServerSideHandle(normalizedHost)
  );
}

export function isSafeOAuthResourceUrl(value: string | URL) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    !isUnsafeHost(url.hostname)
  );
}

export function assertSafeOAuthResourceUrl(value: string | URL) {
  if (!isSafeOAuthResourceUrl(value)) {
    throw new UnsafeOAuthResourceError(String(value));
  }
}

function isRetryableOAuthFetch(input: RequestInfo | URL, init?: RequestInit) {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  return method.toUpperCase() === "GET" || method.toUpperCase() === "HEAD";
}

function isRetryableOAuthStatus(status: number) {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function isProtectedResourceMetadataFetch(input: RequestInfo | URL, init?: RequestInit) {
  if (!isRetryableOAuthFetch(input, init)) return false;

  const url = getFetchUrl(input);
  return url.pathname === "/.well-known/oauth-protected-resource";
}

function protectedResourceMetadataCacheKey(input: RequestInfo | URL) {
  return getFetchUrl(input).origin;
}

async function cacheProtectedResourceMetadata(input: RequestInfo | URL, response: Response, body: string) {
  if (response.status !== 200) return;

  try {
    await protectedResourceMetadataFallbackStore.set(protectedResourceMetadataCacheKey(input), {
      body,
      contentType: response.headers.get("content-type"),
    });
  } catch (error) {
    console.warn("[OAuth] Failed to cache protected resource metadata fallback.", error);
  }
}

async function getCachedProtectedResourceMetadata(input: RequestInfo | URL) {
  try {
    const cached = await protectedResourceMetadataFallbackStore.get(
      protectedResourceMetadataCacheKey(input),
    );
    if (!cached || typeof cached.body !== "string" || new TextEncoder().encode(cached.body).byteLength > 1024) return undefined;

    return new Response(cached.body, {
      status: 200,
      headers: cached.contentType ? { "content-type": cached.contentType } : undefined,
    });
  } catch (error) {
    console.warn("[OAuth] Failed to read protected resource metadata fallback.", error);
    return undefined;
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveRequestBody(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  headers: Headers,
  signal?: AbortSignal,
): Promise<Uint8Array | undefined> {
  const rawBody = init?.body;
  if (rawBody === undefined) {
    if (input instanceof Request && input.body !== null) {
      return new Uint8Array(await input.arrayBuffer());
    }
    return undefined;
  }
  if (rawBody === null) return undefined;
  if (typeof rawBody === "string") return new TextEncoder().encode(rawBody);
  if (rawBody instanceof Uint8Array) return rawBody;
  if (rawBody instanceof ArrayBuffer) return new Uint8Array(rawBody);
  if (ArrayBuffer.isView(rawBody)) {
    return new Uint8Array(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
  }
  if (rawBody instanceof URLSearchParams) {
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
    }
    return new TextEncoder().encode(rawBody.toString());
  }
  if (rawBody instanceof Blob) return new Uint8Array(await rawBody.arrayBuffer());
  if (rawBody instanceof ReadableStream) {
    return readBodyBytes(rawBody, 5 * 1024 * 1024, signal ?? AbortSignal.timeout(10_000));
  }
  throw new UnsafeOAuthResourceError("Unsupported request body type");
}

function toOutgoingHeaders(headers: Headers, body?: Uint8Array): OutgoingHttpHeaders {
  const outgoing: OutgoingHttpHeaders = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === "host" || lower === "connection") return;
    outgoing[lower] = value;
  });
  outgoing["accept-encoding"] = "identity";
  if (body && outgoing["content-length"] === undefined) {
    outgoing["content-length"] = String(body.byteLength);
  }
  return outgoing;
}

export const guardedOAuthFetch: typeof fetch = async (input, init) => {
  const url = getFetchUrl(input);
  assertSafeOAuthResourceUrl(url);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (!ALLOWED_OAUTH_METHODS.has(method)) {
    throw new UnsafeOAuthResourceError(url.href);
  }

  const retryable = method === "GET" || method === "HEAD";
  const fallbackable = isProtectedResourceMetadataFetch(input, init);
  const attempts = retryable ? 3 : 1;
  // The SDK also uses this fetch for authenticated XRPC. Keep those resource
  // responses streaming; discovery and OAuth endpoints never carry a user token.
  const requestHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const resourceRequest = /^\/xrpc\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+){2,}$/.test(url.pathname)
    && /^(DPoP|Bearer) /i.test(requestHeaders.get("authorization") ?? "");
  const parentSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const signal = resourceRequest ? parentSignal : AbortSignal.any([AbortSignal.timeout(10_000), ...(parentSignal ? [parentSignal] : [])]);
  const maxBytes = fallbackable ? 1024 : 64 * 1024;
  const body = await resolveRequestBody(input, init, requestHeaders, signal);
  const outgoingHeaders = toOutgoingHeaders(requestHeaders, body);

  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      signal?.throwIfAborted();
      const response = await pinnedHttpsRequest(url, {
        method,
        headers: outgoingHeaders,
        body,
        maxBytes,
        streaming: resourceRequest,
        signal,
        createUnsafeError: (target) => new UnsafeOAuthResourceError(target.href),
        createRedirectError: (target) => new UnsafeOAuthResourceError(target.href),
      });
      if (!resourceRequest && fallbackable) {
        await cacheProtectedResourceMetadata(input, response, await response.clone().text());
      }
      if (!retryable || !isRetryableOAuthStatus(response.status) || attempt === attempts - 1) {
        if (fallbackable && isRetryableOAuthStatus(response.status)) {
          const cached = await getCachedProtectedResourceMetadata(input);
          if (cached) return cached;
        }
        return response;
      }
      void response.body?.cancel().catch(() => {});
      lastError = new Error(`OAuth metadata fetch returned ${response.status}`);
    } catch (error) {
      lastError = error;
      if (error instanceof BodyLimitError || error instanceof UnsafeOAuthResourceError || signal?.aborted) throw error;
      if (!retryable || attempt === attempts - 1) {
        if (fallbackable) {
          const cached = await getCachedProtectedResourceMetadata(input);
          if (cached) return cached;
        }
        throw error;
      }
    }

    await sleep(150 * (attempt + 1));
  }

  throw lastError;
};

export const guardedWellKnownFetch: typeof fetch = (input, init) => {
  const url = getFetchUrl(input);
  const handle = normalizeOAuthHandle(url.hostname);

  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.pathname !== "/.well-known/atproto-did" ||
    !handle ||
    !isValidServerSideHandle(handle)
  ) {
    throw new TypeError("Blocked unsafe handle resolution request");
  }

  return guardedOAuthFetch(input, init);
};

export function getPublicJwks() {
  const privateKeyRaw = process.env.OAUTH_PRIVATE_KEY_JWK;
  if (!privateKeyRaw) {
    throw new Error("OAUTH_PRIVATE_KEY_JWK is not set");
  }

  const privateKey = JSON.parse(privateKeyRaw);
  const { d: _d, ...publicKey } = privateKey;
  if (!publicKey.kid) publicKey.kid = "k1";
  if (!publicKey.alg) publicKey.alg = "ES256";
  return { keys: [publicKey] };
}

export async function getOAuthClient(origin: string) {
  if (oauthClients.has(origin)) {
    return oauthClients.get(origin)!;
  }

  const privateKeyRaw = process.env.OAUTH_PRIVATE_KEY_JWK;
  if (!privateKeyRaw) {
    throw new Error("OAUTH_PRIVATE_KEY_JWK is not set");
  }

  const privateKey: ClientAssertionPrivateJwk = {
    ...JSON.parse(privateKeyRaw),
    kid: "k1",
    alg: "ES256",
  };

  const client = new OAuthClient({
    fetch: guardedOAuthFetch,
    metadata: {
      client_id: `${origin}/oauth-client-metadata.json`,
      redirect_uris: [`${origin}/api/oauth/callback`],
      jwks_uri: `${origin}/api/oauth/jwks.json`,
      scope: scopeList,
    },
    keyset: [privateKey],
    stores: {
      sessions: new DynamoOAuthStore("session"),
      states: new DynamoOAuthStore("state"),
      prMetadata: disabledProtectedResourceMetadataCache,
    },
    requestLock: requestOAuthLock,
    actorResolver: new LocalActorResolver({
      handleResolver: new CompositeHandleResolver({
        methods: {
          dns: new NodeDnsHandleResolver(),
          http: new WellKnownHandleResolver({ fetch: guardedWellKnownFetch }),
        },
      }),
      didDocumentResolver: new CompositeDidDocumentResolver({
        methods: {
          plc: new PlcDidDocumentResolver({ fetch: guardedOAuthFetch }),
          web: new WebDidDocumentResolver({ fetch: guardedOAuthFetch }),
        },
      }),
    }),
  });

  oauthClients.set(origin, client);
  return client;
}

export async function restoreSession(oauth: OAuthClient, did: string): Promise<OAuthSession> {
  const session = await oauth.restore(did as never, { refresh: false });
  const tokenInfo = await session.getTokenInfo(false);
  assertSafeOAuthResourceUrl(tokenInfo.aud);
  return session;
}

export async function getSafeTokenInfo(session: OAuthSession) {
  const tokenInfo = await session.getTokenInfo();
  assertSafeOAuthResourceUrl(tokenInfo.aud);
  return tokenInfo;
}

export function isUnsafeOAuthResourceError(error: unknown) {
  return error instanceof UnsafeOAuthResourceError;
}

export function isDeletedSessionError(error: unknown) {
  const err = error as { name?: string; message?: string };
  return (
    err?.name === "TokenRefreshError" ||
    err?.message?.includes("session was deleted") ||
    err?.message?.includes("session not found")
  );
}
