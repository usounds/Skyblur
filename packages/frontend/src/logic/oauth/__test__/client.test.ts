import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { lookup, request } = vi.hoisted(() => ({
  lookup: vi.fn(),
  request: vi.fn(),
}));
vi.mock("node:dns/promises", () => ({ lookup }));
vi.mock("node:https", () => ({ request }));

import {
  guardedOAuthFetch,
  guardedWellKnownFetch,
  isSafeOAuthResourceUrl,
  isUnsafeOAuthResourceError,
  restoreSession,
} from "../client";

function mockHttpsResponse(
  body: string | Uint8Array,
  status = 200,
  headers: Record<string, string> = { "content-type": "application/json" },
) {
  request.mockImplementationOnce((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & {
      write: (chunk: unknown) => void;
      end: () => void;
      destroy: () => void;
    };
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = () => {
      const response = Object.assign(new PassThrough(), {
        statusCode: status,
        statusMessage: "",
        headers,
      });
      callback(response);
      response.end(body);
    };
    return req;
  });
}

function mockHttpsError(error: Error) {
  request.mockImplementationOnce(() => {
    const req = new EventEmitter() as EventEmitter & {
      write: (chunk: unknown) => void;
      end: () => void;
      destroy: () => void;
    };
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = () => {
      queueMicrotask(() => req.emit("error", error));
    };
    return req;
  });
}

describe("OAuth client SSRF guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USE_AWS_REAL_DB", "false");
    vi.stubEnv("OAUTH_STORE_TABLE_NAME", "");
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("accepts public HTTPS resource URLs", () => {
    expect(isSafeOAuthResourceUrl("https://bsky.social")).toBe(true);
    expect(isSafeOAuthResourceUrl("https://pds.example.com")).toBe(true);
  });

  it("rejects local, IP literal, ported, credentialed, and non-HTTPS resource URLs", () => {
    expect(isSafeOAuthResourceUrl("http://bsky.social")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://127.0.0.1")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://[::1]")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://localhost.localdomain")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://pds.internal")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://pds.example.com:8443")).toBe(false);
    expect(isSafeOAuthResourceUrl("https://user:pass@pds.example.com")).toBe(false);
  });

  it("blocks unsafe fetch targets before DNS or network", async () => {
    mockHttpsResponse("{}");

    await expect(guardedOAuthFetch("https://127.0.0.1/.well-known/did.json")).rejects.toThrow(
      "Unsafe OAuth resource URL",
    );
    await expect(guardedOAuthFetch("https://pds.example.com:8443/.well-known/did.json")).rejects.toThrow(
      "Unsafe OAuth resource URL",
    );
    await expect(guardedOAuthFetch("https://pds.example.com/.well-known/did.json", { method: "DELETE" })).rejects.toThrow(
      "Unsafe OAuth resource URL",
    );
    expect(lookup).not.toHaveBeenCalled();

    await expect(guardedOAuthFetch("https://pds.example.com/.well-known/did.json")).resolves.toBeInstanceOf(Response);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    "127.0.0.1",
    "169.254.169.254",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "::1",
    "fc00::1",
    "fe80::1",
  ])("blocks DNS resolution to private/reserved address %s before connecting", async (address) => {
    lookup.mockResolvedValueOnce([{ address, family: address.includes(":") ? 6 : 4 }]);

    await expect(guardedOAuthFetch("https://pds.example.com/.well-known/did.json")).rejects.toSatisfy(
      isUnsafeOAuthResourceError,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("blocks mixed public and private DNS answers before connecting", async () => {
    lookup.mockResolvedValueOnce([
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ]);

    await expect(guardedOAuthFetch("https://pds.example.com/.well-known/did.json")).rejects.toSatisfy(
      isUnsafeOAuthResourceError,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("pins DNS to the validated address and rejects redirects without following", async () => {
    request.mockImplementationOnce((_url, options, callback) => {
      options.lookup("pds.example.com", {}, (_err: unknown, address: string, family: number) => {
        expect(address).toBe("93.184.216.34");
        expect(family).toBe(4);
      });
      const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
      req.destroy = vi.fn();
      req.end = () => {
        const response = Object.assign(new PassThrough(), {
          statusCode: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
        callback(response);
      };
      return req;
    });

    await expect(guardedOAuthFetch("https://pds.example.com/.well-known/did.json")).rejects.toSatisfy(
      isUnsafeOAuthResourceError,
    );
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("enforces well-known path and blocks handle redirects", async () => {
    expect(() => guardedWellKnownFetch("https://alice.example.com/other")).toThrow(
      "Blocked unsafe handle resolution request",
    );
    expect(() => guardedWellKnownFetch("https://alice.example.com:8443/.well-known/atproto-did")).toThrow(
      "Blocked unsafe handle resolution request",
    );
    expect(request).not.toHaveBeenCalled();

    mockHttpsResponse("", 302, { location: "https://127.0.0.1/" });
    await expect(guardedWellKnownFetch("https://alice.example.com/.well-known/atproto-did")).rejects.toSatisfy(
      isUnsafeOAuthResourceError,
    );
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("retries safe OAuth discovery fetches on transient failures", async () => {
    mockHttpsError(new TypeError("network reset"));
    mockHttpsResponse("temporary", 503);
    mockHttpsResponse("{}", 200);

    const response = await guardedOAuthFetch("https://morel.us-east.host.bsky.network/.well-known/oauth-protected-resource");

    expect(response.status).toBe(200);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("falls back to cached protected resource metadata after retryable fetch failures", async () => {
    const metadata = {
      resource: "https://morel.us-east.host.bsky.network",
      authorization_servers: ["https://bsky.social"],
    };
    mockHttpsResponse(JSON.stringify(metadata), 200, { "content-type": "application/json" });
    mockHttpsError(new TypeError("network reset"));
    mockHttpsError(new TypeError("network reset"));
    mockHttpsError(new TypeError("network reset"));

    const first = await guardedOAuthFetch(
      "https://morel.us-east.host.bsky.network/.well-known/oauth-protected-resource",
    );
    const fallback = await guardedOAuthFetch(
      "https://morel.us-east.host.bsky.network/.well-known/oauth-protected-resource",
    );

    await expect(first.json()).resolves.toEqual(metadata);
    await expect(fallback.json()).resolves.toEqual(metadata);
    expect(fallback.headers.get("content-type")).toContain("application/json");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("does not retry non-idempotent OAuth fetches", async () => {
    mockHttpsError(new TypeError("network reset"));

    await expect(
      guardedOAuthFetch("https://bsky.social/oauth/par", { method: "POST", body: "a=1" }),
    ).rejects.toThrow("network reset");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rejects restored sessions with unsafe token audiences", async () => {
    const session = {
      getTokenInfo: vi.fn(() => Promise.resolve({
        aud: "https://127.0.0.1",
        scope: "atproto",
      })),
    };
    const oauth = {
      restore: vi.fn(() => Promise.resolve(session)),
    };

    await expect(restoreSession(oauth as never, "did:plc:test")).rejects.toSatisfy(
      isUnsafeOAuthResourceError,
    );
    expect(oauth.restore).toHaveBeenCalledWith("did:plc:test", { refresh: false });
    expect(session.getTokenInfo).toHaveBeenCalledWith(false);
  });
});
