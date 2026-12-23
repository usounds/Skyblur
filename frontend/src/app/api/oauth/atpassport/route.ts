import { AtPassport, AtPassportError, clearAtpstateCookie, readAtpstateCookie } from "@atpassport/client";
import { NextResponse } from "next/server";

import { passportOptions, stateCookieOptions } from "@/logic/oauth/atpassport";
import { getRequestOrigin } from "@/logic/oauth/origin";
import { sanitizeRedirect } from "@/logic/oauth/redirect";

export function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const options = stateCookieOptions(origin);
  const destination = new URL("/console", origin);

  try {
    const passport = new AtPassport(passportOptions(origin));
    const state = readAtpstateCookie(request.headers.get("cookie"), options);
    const { username, customParams } = passport.parseCallback(request, state);
    destination.pathname = "/api/oauth/login";
    destination.searchParams.set("handle", username);
    destination.searchParams.set("redirect_uri", sanitizeRedirect(customParams.redirect_uri, origin));
  } catch (error) {
    if (!(error instanceof AtPassportError)) throw error;
    if (error.code !== "access_denied" && error.code !== "missing_state") {
      destination.searchParams.set("loginError", "callback_failed");
    }
  }

  const response = NextResponse.redirect(destination);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Set-Cookie", clearAtpstateCookie(options));
  return response;
}
