export const DEFAULT_FAVICON = "/icon.svg"
const DYNAMIC_ATTR = "data-dynamic-brand"

export function buildFaviconHref(logoUrl: string | null | undefined): string {
  const raw = logoUrl?.trim() || DEFAULT_FAVICON
  return `${raw}${raw.includes("?") ? "&" : "?"}v=${Date.now()}`
}

/** Elimina todos los favicons y crea otros nuevos con cache-buster. */
export function applyBrandFavicon(logoUrl: string | null | undefined) {
  if (typeof document === "undefined") return

  const href = buildFaviconHref(logoUrl)

  document
    .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')
    .forEach((el) => el.remove())

  for (const rel of ["icon", "shortcut icon", "apple-touch-icon"] as const) {
    const link = document.createElement("link")
    link.rel = rel
    link.href = href
    link.setAttribute(DYNAMIC_ATTR, "true")
    document.head.appendChild(link)
  }
}

declare global {
  interface Window {
    __applyBrandFavicon?: (logoUrl: string | null | undefined) => void
  }
}

export function registerBrandFaviconGlobal() {
  if (typeof window === "undefined") return
  window.__applyBrandFavicon = applyBrandFavicon
}
