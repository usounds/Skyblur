import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../route";
import { GET as login } from "../login/route";

afterEach(() => vi.unstubAllEnvs());

it("starts fallback login with a server-issued HttpOnly state cookie and a local destination", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://preview.atpassport.net");
  const response = login(new Request("https://skyblur.uk/api/oauth/atpassport/login?lang=ja&redirect_uri=%2Fen"));
  const url = new URL(response.headers.get("location")!);
  expect(response.status).toBe(302);
  expect(url.origin).toBe("https://preview.atpassport.net");
  expect(url.pathname).toBe("/ja/authentication");
  expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  expect(response.headers.get("set-cookie")).toContain(`__Host-atpstate=${url.searchParams.get("atpstate")}`);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
});

it("supports Apps directory initiation from the configured issuer", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://preview.atpassport.net");
  const response = GET(new Request("https://skyblur.uk/api/oauth/atpassport?iss=https%3A%2F%2Fpreview.atpassport.net&login_hint=alice.bsky.social"));
  const url = new URL(response.headers.get("location")!);
  expect(response.status).toBe(302);
  expect(url.origin).toBe("https://preview.atpassport.net");
  expect(url.searchParams.get("login_hint")).toBe("alice.bsky.social");
  expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
});

it("forwards a boarding token and login hint for Apps initiation without leaking it into the callback", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://preview.atpassport.net");
  const boardingToken = "A".repeat(43);
  const requestUrl = new URL("https://skyblur.uk/api/oauth/atpassport");
  requestUrl.search = new URLSearchParams({
    iss: "https://preview.atpassport.net",
    login_hint: "alice.bsky.social",
    boarding_token: boardingToken,
  }).toString();
  const response = GET(new Request(requestUrl));
  const url = new URL(response.headers.get("location")!);
  expect(response.status).toBe(302);
  expect(url.origin).toBe("https://preview.atpassport.net");
  expect(url.searchParams.get("login_hint")).toBe("alice.bsky.social");
  expect(url.searchParams.get("boarding_token")).toBe(boardingToken);
  const callbackUrl = new URL(url.searchParams.get("callback")!);
  expect(callbackUrl.searchParams.has("boarding_token")).toBe(false);
  expect(callbackUrl.searchParams.has("login_hint")).toBe(false);
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
});

it("rejects malformed or duplicate boarding tokens during initiation", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://preview.atpassport.net");
  const cases: Array<Array<[string, string]>> = [
    [["boarding_token", "A".repeat(42)]],
    [["boarding_token", `${"A".repeat(42)}!`]],
    [
      ["boarding_token", "A".repeat(43)],
      ["boarding_token", "B".repeat(43)],
    ],
  ];
  for (const entries of cases) {
    const requestUrl = new URL("https://skyblur.uk/api/oauth/atpassport");
    const search = new URLSearchParams({
      iss: "https://preview.atpassport.net",
      login_hint: "alice.bsky.social",
    });
    for (const [key, value] of entries) search.append(key, value);
    requestUrl.search = search.toString();
    const response = GET(new Request(requestUrl));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://skyblur.uk/console?loginError=callback_failed");
  }
});

it.each(["iframe", "frame", "fencedframe", "embed", "object"])("rejects embedded %s initiation requests", (dest) => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://atpassport.net");
  const response = GET(new Request("https://skyblur.uk/api/oauth/atpassport?iss=https%3A%2F%2Fatpassport.net&login_hint=alice.bsky.social", {
    headers: { "sec-fetch-dest": dest },
  }));
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("https://skyblur.uk/console?loginError=callback_failed");
});

it("rejects embedded callback requests", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  const url = new URL("/api/oauth/atpassport", "https://skyblur.uk");
  url.search = new URLSearchParams({
    username: "Alice.Bsky.Social",
    did: "did:plc:ewvi7nxzyoun6zhxrhs64oiz",
    pdsurl: "https://bsky.social",
    atpstate: "abc",
    redirect_uri: "/en",
  }).toString();
  const response = GET(new Request(url, {
    headers: { cookie: "__Host-atpstate=abc", "sec-fetch-dest": "iframe" },
  }));
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("https://skyblur.uk/console?loginError=callback_failed");
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
});

it("rejects initiation from an unconfigured issuer", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://atpassport.net");
  const response = GET(new Request("https://skyblur.uk/api/oauth/atpassport?iss=https%3A%2F%2Fevil.example&login_hint=alice.bsky.social"));
  expect(response.headers.get("location")).toBe("https://skyblur.uk/console?loginError=callback_failed");
});

function callback(params: Record<string, string>, cookie = "__Host-atpstate=abc", origin = "https://skyblur.uk", requestOrigin = origin) {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", origin);
  const url = new URL("/api/oauth/atpassport", requestOrigin);
  url.search = new URLSearchParams({
    username: "Alice.Bsky.Social",
    did: "did:plc:ewvi7nxzyoun6zhxrhs64oiz",
    pdsurl: "https://bsky.social",
    atpstate: "abc",
    redirect_uri: "/en",
    ...params,
  }).toString();
  const response = GET(new Request(url, { headers: { cookie } }));
  const cleared = response.headers.get("set-cookie");
  expect(cleared).toContain("Max-Age=0");
  expect(cleared).toContain(origin.startsWith("https:") ? "__Host-atpstate=" : "atpstate=");
  expect(cleared?.includes("Secure")).toBe(origin.startsWith("https:"));
  return new URL(response.headers.get("location")!);
}

it("validates a proxied callback using the configured public origin", () => {
  const url = callback({}, "__Host-atpstate=abc", "https://dev.skyblur.uk", "https://localhost:4500");
  expect(url.href).toBe("https://dev.skyblur.uk/api/oauth/login?handle=alice.bsky.social&redirect_uri=https%3A%2F%2Fdev.skyblur.uk%2Fen");
});

it("accepts Apps initiation through the internal proxy URL", () => {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://dev.skyblur.uk");
  vi.stubEnv("NEXT_PUBLIC_ATPASSPORT_URL", "https://atpassport.net");
  const response = GET(new Request("https://localhost:4500/api/oauth/atpassport?iss=https%3A%2F%2Fatpassport.net&login_hint=alice.bsky.social"));
  expect(response.status).toBe(302);
  expect(new URL(response.headers.get("location")!).origin).toBe("https://atpassport.net");
});

it("only forwards the normalized username and local destination to OAuth", () => {
  const url = callback({});
  expect(url.pathname).toBe("/api/oauth/login");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    handle: "alice.bsky.social",
    redirect_uri: "https://skyblur.uk/en",
  });
});

it("uses the local cookie on HTTP localhost", () => {
  expect(callback({}, "atpstate=abc", "http://localhost:4500").pathname).toBe("/api/oauth/login");
});

it("returns to login on cancellation or expired state", () => {
  expect(callback({ error: "access_denied" }).href).toBe("https://skyblur.uk/console");
  expect(callback({}, "").href).toBe("https://skyblur.uk/console");
});

it("rejects mismatched state and malformed callbacks", () => {
  const cases: Record<string, string>[] = [
    { atpstate: "wrong" },
    { did: "invalid" },
    { pdsurl: "" },
    { boarding_token: "A".repeat(43) },
  ];
  for (const params of cases) {
    expect(callback(params).href).toBe("https://skyblur.uk/console?loginError=callback_failed");
  }
});

it.each(["//evil.org", "http://skyblur.uk/en", "javascript:alert(1)"])("rejects redirect %s", (redirect_uri) => {
  expect(callback({ redirect_uri }).searchParams.get("redirect_uri")).toBe("https://skyblur.uk/console");
});
