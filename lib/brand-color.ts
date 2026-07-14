export const DEFAULT_PRIMARY_HEX = "#0b7dd4"

const BRAND_CSS_VARS = [
  "--primary",
  "--ring",
  "--accent",
  "--sidebar-primary",
  "--sidebar-ring",
  "--sidebar-accent",
  "--chart-1",
] as const

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = hex.trim().replace(/^#/, "")
  const full =
    normalized.length === 3
      ? normalized
          .split("")
          .map((c) => c + c)
          .join("")
      : normalized
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function brandTint(hex: string, mix: string, weight: string): string {
  return `color-mix(in srgb, ${hex} ${weight}, ${mix})`
}

export function normalizePrimaryHex(input: string | null | undefined): string | null {
  if (!input?.trim()) return null
  const raw = input.trim()
  const withHash = raw.startsWith("#") ? raw : `#${raw}`
  return hexToRgb(withHash) ? withHash.toLowerCase() : null
}

export function contrastingForegroundOklch(hex: string): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return "oklch(0.99 0 0)"
  return relativeLuminance(rgb.r, rgb.g, rgb.b) > 0.55 ? "oklch(0.20 0.02 240)" : "oklch(0.99 0 0)"
}

export function applyBrandTheme(primaryHex: string): void {
  if (typeof document === "undefined") return
  const hex = normalizePrimaryHex(primaryHex)
  if (!hex) return
  const root = document.documentElement
  const fg = contrastingForegroundOklch(hex)
  for (const key of BRAND_CSS_VARS) {
    root.style.setProperty(key, hex)
  }
  root.style.setProperty("--sidebar-accent", brandTint(hex, "white", "14%"))
  root.style.setProperty("--primary-foreground", fg)
  root.style.setProperty("--accent-foreground", fg)
  root.style.setProperty("--sidebar-primary-foreground", fg)
  root.style.setProperty("--sidebar-accent-foreground", fg)
}

export function resetBrandTheme(): void {
  if (typeof document === "undefined") return
  const root = document.documentElement
  for (const key of [
    ...BRAND_CSS_VARS,
    "--primary-foreground",
    "--accent-foreground",
    "--sidebar-primary-foreground",
    "--sidebar-accent-foreground",
  ]) {
    root.style.removeProperty(key)
  }
}
