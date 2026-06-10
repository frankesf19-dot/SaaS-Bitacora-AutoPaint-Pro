// Hydration-safe number formatting utilities

const DEFAULT_LOCALE = "es-MX"

export function formatNumber(value: number, locale: string = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(locale).format(value)
}

/** Símbolo $ fijo (operación en México) con separadores según idioma */
export function formatCurrency(value: number, locale: string = DEFAULT_LOCALE): string {
  return `$${formatNumber(value, locale)}`
}

export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`
}

export function formatDate(date: Date): string {
  // Use fixed format: "17 jun 2024"
  const day = date.getDate()
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  const month = months[date.getMonth()]
  return `${day} ${month}`
}
