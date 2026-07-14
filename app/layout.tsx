import type { Metadata, Viewport } from "next"
import { Inter, Noto_Sans_SC, Plus_Jakarta_Sans } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import "./globals.css"
import { Providers } from "./providers"

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  weight: ["400", "500", "600", "700"],
})

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
})

const notoSansSC = Noto_Sans_SC({
  subsets: ["latin"],
  variable: "--font-noto-sc",
  weight: ["400", "500", "600", "700"],
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export const metadata: Metadata = {
  title: 'Auto Paint Pro — Bitácora & Analytics',
  description: 'Enterprise SaaS platform for auto paint shop job order management and analytics',
}

const FAVICON_BOOTSTRAP_SCRIPT = `
(function () {
  function applyFavicon(url) {
    var href = (url && String(url).trim()) || '/icon.svg';
    href += (href.indexOf('?') >= 0 ? '&' : '?') + 'v=' + Date.now();
    var links = document.querySelectorAll("link[rel='icon'], link[rel='shortcut icon'], link[rel='apple-touch-icon']");
    for (var i = 0; i < links.length; i++) links[i].remove();
    ['icon', 'shortcut icon', 'apple-touch-icon'].forEach(function (rel) {
      var link = document.createElement('link');
      link.rel = rel;
      link.href = href;
      link.setAttribute('data-dynamic-brand', 'true');
      document.head.appendChild(link);
    });
  }
  window.__applyBrandFavicon = applyFavicon;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { applyFavicon(null); });
  } else {
    applyFavicon(null);
  }
})();
`.trim()

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" className={`${plusJakarta.variable} ${inter.variable} ${notoSansSC.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: FAVICON_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  )
}
