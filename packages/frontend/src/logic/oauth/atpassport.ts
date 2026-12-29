export function getAtPassportUrl() {
  return process.env.NEXT_PUBLIC_ATPASSPORT_URL || "https://atpassport.net";
}

export function passportOptions(origin: string) {
  return {
    baseUrl: getAtPassportUrl(),
    callbackUrl: `${origin}/api/oauth/atpassport`,
    cookie: stateCookieOptions(origin),
    requiredParams: ["redirect_uri"] as const,
  };
}

export function stateCookieOptions(origin: string) {
  return origin.startsWith("http:") ? { name: "atpstate", secure: false } : undefined;
}
