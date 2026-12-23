export function passportOptions(origin: string) {
  return {
    callbackUrl: `${origin}/api/oauth/atpassport`,
    requiredParams: ["redirect_uri"] as const,
  };
}

export function stateCookieOptions(origin: string) {
  return origin.startsWith("http:") ? { name: "atpstate", secure: false } : undefined;
}
