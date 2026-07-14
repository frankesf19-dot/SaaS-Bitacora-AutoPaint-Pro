// Hydration-safe number formatting utilities

const DEFAULT_LOCALE = "es-MX"
const MXN_CURRENCY = "MXN"

const currencyFormatters = new Map<string, Intl.NumberFormat>()

function getCurrencyFormatter(locale: string): Intl.NumberFormat {
  const key = locale || DEFAULT_LOCALE
  let formatter = currencyFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(key, {
      style: "currency",
      currency: MXN_CURRENCY,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    currencyFormatters.set(key, formatter)
  }
  return formatter
}

export function formatNumber(value: number, locale: string = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(locale).format(Number.isFinite(value) ? value : 0)
}

/** Pesos mexicanos con exactamente 2 decimales (estándar contable en UI). */
export function formatCurrency(value: number, locale: string = DEFAULT_LOCALE): string {
  const safe = Number.isFinite(value) ? value : 0
  return getCurrencyFormatter(locale).format(safe)
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "—"
  return `${value.toFixed(decimals)}%`
}

export function formatDate(date: Date): string {
  // Use fixed format: "17 jun 2024"
  const day = date.getDate()
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
  const month = months[date.getMonth()]
  return `${day} ${month}`
}
