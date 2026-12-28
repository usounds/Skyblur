import Header from "@/components/Header";
import HtmlLang from "@/components/HtmlLang";
import { ColorSchemeScript, mantineHtmlProps, Text } from '@mantine/core';
import '@mantine/core/styles.css';
import { Notifications } from "@mantine/notifications";
import '@mantine/notifications/styles.css';
import type { Metadata } from "next";
import "./globals.css";
import Link from "next/link";
import Script from "next/script"
import { cookies, headers } from "next/headers";
import { BlueskyIcon, GithubIcon, BuyMeACoffeeIcon } from "@/components/Icons";
import en from "@/locales/en";
import ja from "@/locales/ja";
import { Viewport } from "next";
import { Inter } from "next/font/google";
import { detectLocaleFromAcceptLanguage, normalizeLocale, resolveLocale } from "@/logic/locale";
import { AppMantineProvider } from "@/components/AppMantineProvider";

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-inter",
  display: "swap",
});

export async function generateMetadata() {
  const cookieStore = await cookies();
  const headersList = await headers();

  const langCookie = cookieStore.get('lang')?.value;
  const acceptLanguage = headersList.get('accept-language');
  const lang = normalizeLocale(headersList.get('x-skyblur-locale')) ?? resolveLocale(langCookie, acceptLanguage);
  const isHybridFallback = !langCookie && !detectLocaleFromAcceptLanguage(acceptLanguage);

  const locale = lang === 'en' ? en : ja;
  const description = isHybridFallback
    ? `${ja.Common_OGDescription} / ${en.Common_OGDescription}`
    : locale.Common_OGDescription;

  const title = locale.Common_Title;

  return {
    metadataBase: new URL('https://skyblur.uk'),
    title: title,
    description: locale.Common_Description,
    manifest: lang === 'ja' ? '/manifest.ja.webmanifest' : '/manifest.en.webmanifest',
    other: {
      google: "notranslate",
    },
    openGraph: {
      title: title,
      description: description,
      siteName: "Skyblur",
      locale: lang === 'ja' ? 'ja_JP' : 'en_US',
      type: 'website',
      images: ['/ogp.png'],
    },
    twitter: {
      card: 'summary_large_image',
      title: title,
      description: description,
      images: ['/ogp.png'],
    },
  };
}

import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const headersList = await headers();
  const nonce = headersList.get('x-nonce') ?? undefined;
  const lang = normalizeLocale(headersList.get('x-skyblur-locale')) ?? resolveLocale(cookieStore.get('lang')?.value, headersList.get('accept-language'));

  return (
    <html {...mantineHtmlProps} lang={lang} translate="no" className={`${inter.variable} notranslate`} suppressHydrationWarning>
      <body>
        <Script
          id="console-back-forward-recovery"
          nonce={nonce}
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
(function () {
  function shouldRecoverConsoleFallback() {
    if (!location.pathname.startsWith("/console")) return false;
    if (!document.body || !document.body.innerText.includes("Loading...")) return false;
    return !document.querySelector("[data-nextjs-scroll-focus-boundary]");
  }

  window.addEventListener("pageshow", function (event) {
    var isBackForward = event.persisted;

    try {
      isBackForward = isBackForward || performance.getEntriesByType("navigation").some(function (entry) {
        return entry.type === "back_forward";
      });
    } catch (_) {}

    if (!isBackForward) return;

    window.setTimeout(function () {
      if (!shouldRecoverConsoleFallback()) return;

      var reloadKey = "skyblur.back-forward-reload:" + location.href;
      if (sessionStorage.getItem(reloadKey) === "1") return;

      sessionStorage.setItem(reloadKey, "1");
      location.reload();
    }, 100);
  });
})();
            `,
          }}
        />
        <ServiceWorkerRegister />
        <HtmlLang initialLocale={lang} />
        <ColorSchemeScript nonce={nonce} />
        <AppMantineProvider nonce={nonce}>
          <Notifications position="top-right" zIndex={1000} />
          <Header initialLocale={lang} />
          <main>
            {children}
          </main>
          <footer
            className="flex gap-6 flex-wrap items-center justify-center py-4 mt-4"
            style={{ color: 'var(--mantine-color-dimmed)' }}
          >
            <div className="text-center mb-4">
              <div className="mb-2">
                <Text size="sm" c="inherit">Developed by usounds.work</Text>
              </div>
              <div className="flex justify-center space-x-4 mb-4">
                <Link
                  prefetch={false}
                  href="https://bsky.app/profile/skyblur.uk"
                  target="_blank"
                  className="transition duration-100 hover:opacity-80"
                  aria-label="Bluesky"
                >
                  <BlueskyIcon size={20} />
                </Link>
                <Link
                  prefetch={false}
                  href="https://github.com/usounds/Skyblur"
                  target="_blank"
                  className="transition duration-100 hover:opacity-80"
                  aria-label="GitHub"
                >
                  <GithubIcon size={20} />
                </Link>
              </div>
              <div className="flex justify-center">
                <Link
                  prefetch={false}
                  href="https://www.buymeacoffee.com/usounds"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg font-semibold text-xs text-black bg-[#FFDD00] hover:opacity-85 transition duration-100 shadow-sm"
                  style={{ height: '36px' }}
                >
                  <BuyMeACoffeeIcon size={18} />
                  <span>Buy me a coffee</span>
                </Link>
              </div>
            </div>

          </footer>
        </AppMantineProvider>
        <Script
          src="https://static.cloudflareinsights.com/beacon.min.js"
          nonce={nonce}
          data-cf-beacon='{"token": "300d80e7a0bd450f823bfd0231dc3ce9"}'
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
