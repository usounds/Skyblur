import { AtPassport } from "@atpassport/client";
import { passportOptions } from "@/logic/oauth/atpassport";
import { getRequestOrigin } from "@/logic/oauth/origin";
import { sanitizeRedirect } from "@/logic/oauth/redirect";

export function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const params = new URL(request.url).searchParams;
  const config = passportOptions(origin);
  const passport = new AtPassport({
    ...config,
    lang: params.get("lang") === "ja" ? "ja" : "en",
  });
  const response = passport.createLoginRedirect({
    redirect_uri: sanitizeRedirect(params.get("redirect_uri"), origin),
  });
  console.info("AtPassport: fallback login initiated", {
    origin,
    baseUrl: config.baseUrl,
  });
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
