/**
 * Aritmética decimal para mezclas (g/ml) y costos.
 * Normaliza en escala fija (6 decimales) solo para evitar drift de float;
 * no redondea cantidades de negocio a 2 decimales en cálculos internos.
 */
import { formatCurrency } from "@/lib/format"

const SCALE = 1_000_000

function toScaled(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round(n * SCALE)
}

function fromScaled(n: number): number {
  return n / SCALE
}

export function add(...values: number[]): number {
  const total = values.reduce((acc, v) => acc + toScaled(v), 0)
  return fromScaled(total)
}

export function subtract(a: number, b: number): number {
  return fromScaled(toScaled(a) - toScaled(b))
}

export function multiply(a: number, b: number): number {
  return fromScaled((toScaled(a) * toScaled(b)) / SCALE)
}

export function divide(a: number, b: number): number {
  if (!Number.isFinite(b) || b === 0) return 0
  return fromScaled(Math.round((toScaled(a) * SCALE) / toScaled(b)))
}

export function clampNonNegative(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Regla de tres: cantidad base × (peso objetivo / peso maestro). */
export function ruleOfThree(baseQty: number, baseWeight: number, targetWeight: number): number {
  const safeTarget = Number.isFinite(targetWeight) ? Math.max(0, targetWeight) : 0
  if (baseWeight <= 0) return 0
  return multiply(baseQty, divide(safeTarget, baseWeight))
}

export function proportionalCost(qty: number, costPerUnit: number): number {
  return multiply(qty, costPerUnit)
}

export function parseQuantityInput(raw: string): number {
  const normalized = raw.trim().replace(",", ".")
  if (!normalized) return 0
  const v = Number(normalized)
  return Number.isFinite(v) ? Math.max(0, v) : 0
}

/** Permite escribir decimales parciales (ej. "0.") sin forzar número en cada tecla. */
export function sanitizeDecimalTyping(raw: string): string {
  const normalized = raw.replace(",", ".")
  if (normalized === "") return ""
  if (!/^\d*\.?\d*$/.test(normalized)) return raw.slice(0, -1)
  return normalized
}

/** Solo dígitos enteros; vacío permitido mientras se escribe. */
export function sanitizeIntegerTyping(raw: string): string {
  if (raw === "") return ""
  return raw.replace(/\D/g, "")
}

/** Convierte un número a texto de input (sin separadores de miles). */
export function numberToDecimalInput(value: number, maxFractionDigits = 6): string {
  if (!Number.isFinite(value) || value <= 0) return ""
  const fixed = value.toFixed(maxFractionDigits)
  return fixed.replace(/\.?0+$/, "")
}

/** Entero positivo para cantidades de piezas; vacío o inválido → fallback. */
export function parsePositiveIntInput(raw: string, fallback = 1, min = 1): number {
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  const v = parseInt(trimmed, 10)
  if (!Number.isFinite(v) || v < min) return fallback
  return v
}

/** Parseo de conteo físico: vacío = null; conserva decimales del usuario (ej. 1520.355). */
export function parsePhysicalStockInput(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".")
  if (normalized === "") return null
  const v = Number(normalized)
  return Number.isFinite(v) ? Math.max(0, v) : null
}

/** Diferencia de conciliación: stock físico − stock teórico (sin redondeo de negocio). */
export function auditStockDifference(physical: number, theoretical: number): number {
  return subtract(physical, theoretical)
}

/** Impacto $ de una línea: |diferencia| × costo unitario. */
export function auditLineImpact(difference: number, costPerUnit: number): number {
  const absDiff = difference < 0 ? multiply(difference, -1) : difference
  return proportionalCost(absDiff, costPerUnit)
}

/** Suma de impactos monetarios de auditoría. */
export function auditTotalDiscrepancy(impacts: number[]): number {
  return impacts.length > 0 ? add(...impacts) : 0
}

export function isAuditDifferenceZero(difference: number): boolean {
  return difference === 0 || Math.abs(difference) < 1 / SCALE
}

/** Solo UI: diferencia con signo y hasta 3 decimales (no modifica el número en estado). */
export function formatAuditDifferenceDisplay(difference: number, maxFractionDigits = 3): string {
  if (!Number.isFinite(difference) || isAuditDifferenceZero(difference)) return "0"
  const body = formatQuantityDisplay(Math.abs(difference), maxFractionDigits)
  return difference < 0 ? `-${body}` : `+${body}`
}

/** Visualización: cantidades (g, ml) — hasta 3 decimales, sin alterar el valor en estado. */
export function formatQuantityDisplay(value: number, maxFractionDigits = 3): string {
  if (!Number.isFinite(value)) return "0"
  return value.toLocaleString(undefined, {
    maximumFractionDigits: maxFractionDigits,
    minimumFractionDigits: 0,
  })
}

/** Visualización: costo unitario (ej. $/g) — hasta 4 decimales. */
export function formatUnitCostDisplay(value: number, maxFractionDigits = 4): string {
  if (!Number.isFinite(value)) return "0"
  return value.toLocaleString(undefined, {
    maximumFractionDigits: maxFractionDigits,
    minimumFractionDigits: 0,
  })
}

/** Visualización: totales monetarios en UI (solo string; no altera el valor numérico). */
export function formatMoneyDisplay(
  value: number,
  maxFractionDigits = 2,
  minFractionDigits?: number
): string {
  const min = minFractionDigits ?? (maxFractionDigits === 2 ? 2 : Math.min(2, maxFractionDigits))
  if (!Number.isFinite(value)) {
    return formatCurrency(0)
  }
  if (maxFractionDigits === 2 && min === 2) {
    return formatCurrency(value)
  }
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: min,
    maximumFractionDigits: maxFractionDigits,
  }).format(value)
}
