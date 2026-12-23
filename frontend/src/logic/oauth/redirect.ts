import { getLocalizedPublicPage } from "@/logic/localePath";

type OAuthRedirectLocation = Pick<Location, "href" | "origin" | "pathname">;

export function getOAuthLoginRedirectUrl(location: OAuthRedirectLocation) {
  return getLocalizedPublicPage(location.pathname) === ""
    ? `${location.origin}/console`
    : location.href;
}

export function sanitizeRedirect(value: string | null, origin: string) {
  if (!value) return `${origin}/console`;

  try {
    const url = new URL(value, origin);
    url.searchParams.delete("loginError");

    if (url.origin === origin && url.protocol === new URL(origin).protocol && !url.username && !url.password) {
      return url.toString();
    }
  } catch {
    return `${origin}/console`;
  }

  return `${origin}/console`;
}
