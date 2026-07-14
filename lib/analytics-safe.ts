/** Utilidades defensivas para KPIs, reportes y dashboards analíticos. */

/** Interpreta null/undefined/NaN de la BD como 0 operativo. */
export function safeNumber(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** División segura: denominador 0 → fallback (por defecto 0). */
export function safeRatio(numerator: unknown, denominator: unknown, fallback = 0): number {
  const num = safeNumber(numerator)
  const den = safeNumber(denominator)
  if (den === 0) return fallback
  const result = num / den
  return Number.isFinite(result) ? result : fallback
}

/** Porcentaje (numerador/denominador × 100) con protección ante división entre cero. */
export function safePercent(numerator: unknown, denominator: unknown, fallback = 0): number {
  return safeRatio(numerator, denominator, fallback / 100) * 100
}

/** Promedio seguro; arreglo vacío → fallback. */
export function safeAverage(values: unknown[], fallback = 0): number {
  if (values.length === 0) return fallback
  const sum = values.reduce<number>((acc, v) => acc + safeNumber(v), 0)
  return safeRatio(sum, values.length, fallback)
}

/** Porcentaje formateado; NaN/Infinity → «—». */
export function formatPercentDisplay(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "—"
  return `${value.toFixed(decimals)}%`
}
