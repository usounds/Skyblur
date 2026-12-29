import { AtPassport, AtPassportError, clearAtpstateCookie, readAtpstateCookie } from "@atpassport/client";
import { NextResponse } from "next/server";

import { passportOptions, stateCookieOptions } from "@/logic/oauth/atpassport";
import { getRequestOrigin } from "@/logic/oauth/origin";
import { sanitizeRedirect } from "@/logic/oauth/redirect";

export function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const requestUrl = new URL(request.url);
  const callbackUrl = new URL(origin);
  callbackUrl.pathname = requestUrl.pathname;
  callbackUrl.search = requestUrl.search;
  const callbackRequest = new Request(callbackUrl, request);
  const config = passportOptions(origin);
  const options = stateCookieOptions(origin);
  const destination = new URL("/console", origin);
  let setCookie = clearAtpstateCookie(options);

  try {
    const passport = new AtPassport(config);
    const redirect = passport.createStartRedirectIfRequested(callbackRequest, {
      redirect_uri: sanitizeRedirect(requestUrl.searchParams.get("redirect_uri"), origin),
    });
    if (redirect) {
      console.info("AtPassport: Apps login initiated", { origin, baseUrl: config.baseUrl });
      redirect.headers.set("Referrer-Policy", "no-referrer");
      return redirect;
    }
    const callback = passport.handleCallbackRequest(callbackRequest);
    setCookie = callback.setCookie;
    const { username, customParams } = callback.result;
    destination.pathname = "/api/oauth/login";
    destination.searchParams.set("handle", username);
    destination.searchParams.set("redirect_uri", sanitizeRedirect(customParams.redirect_uri, origin));
    console.info("AtPassport: callback validated, continuing to OAuth", { origin });
  } catch (error) {
    if (!(error instanceof AtPassportError)) throw error;
    console.warn("AtPassport: callback rejected", {
      code: error.code,
      message: error.message,
      serviceError: error.serviceError,
      expectedCallback: config.callbackUrl,
      actualOrigin: requestUrl.origin,
      actualPath: requestUrl.pathname,
      baseUrl: config.baseUrl,
      issuerMatches: requestUrl.searchParams.has("iss")
        ? requestUrl.searchParams.get("iss") === config.baseUrl.replace(/\/$/, "")
        : undefined,
      hasLoginHint: requestUrl.searchParams.has("login_hint"),
      hasState: requestUrl.searchParams.has("atpstate"),
      hasStateCookie: Boolean(readAtpstateCookie(request.headers.get("cookie"), options)),
      hasRedirectUri: requestUrl.searchParams.has("redirect_uri"),
    });
    if (error.code !== "access_denied" && error.code !== "missing_state") {
      destination.searchParams.set("loginError", "callback_failed");
    }
  }

  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Set-Cookie", setCookie);
  return response;
}
