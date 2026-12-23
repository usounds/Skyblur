import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../route";

afterEach(() => vi.unstubAllEnvs());

function callback(params: Record<string, string>, cookie = "__Host-atpstate=abc", origin = "https://skyblur.uk") {
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", origin);
  const url = new URL("/api/oauth/atpassport", origin);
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
  const cases: Record<string, string>[] = [{ atpstate: "wrong" }, { did: "invalid" }, { pdsurl: "" }];
  for (const params of cases) {
    expect(callback(params).href).toBe("https://skyblur.uk/console?loginError=callback_failed");
  }
});

it.each(["//evil.org", "http://skyblur.uk/en", "javascript:alert(1)"])("rejects redirect %s", (redirect_uri) => {
  expect(callback({ redirect_uri }).searchParams.get("redirect_uri")).toBe("https://skyblur.uk/console");
});
