import type { SavedWorkOrder } from "@/lib/work-orders-store"
import { isRevenueOrder } from "@/lib/supply-types"

export type PeriodFilter = "month" | "year"

export type WeekOption = {
  id: string
  label: string
  start: Date
  end: Date
  fractionOfMonth?: number
}

export const MONTH_ORDER = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]

export function monthIndexFromAbbrev(month: string): number {
  const idx = MONTH_ORDER.indexOf(month)
  return idx >= 0 ? idx : 0
}

export function monthAbbrevFromIndex(idx: number): string {
  return MONTH_ORDER[idx] ?? "Ene"
}

function endOfDay(date: Date): Date {
  const d = new Date(date)
  d.setHours(23, 59, 59, 999)
  return d
}

export function getPeriodDateRange(
  periodFilter: PeriodFilter,
  opts: { year: number; monthIdx: number; week?: WeekOption | null }
): { start: Date; end: Date } {
  if (opts.week) {
    return { start: new Date(opts.week.start), end: new Date(opts.week.end) }
  }
  if (periodFilter === "month") {
    return {
      start: new Date(opts.year, opts.monthIdx, 1),
      end: new Date(opts.year, opts.monthIdx + 1, 0),
    }
  }
  return {
    start: new Date(opts.year, 0, 1),
    end: new Date(opts.year, 11, 31),
  }
}

export function isDateInRange(date: Date, range: { start: Date; end: Date }): boolean {
  const t = date.getTime()
  return t >= range.start.getTime() && t <= endOfDay(range.end).getTime()
}

export function getMonthWeekOptions(year: number, monthIdx: number, cutoffDay?: number): WeekOption[] {
  const first = new Date(year, monthIdx, 1)
  const last = new Date(year, monthIdx + 1, 0)
  const effectiveLast =
    typeof cutoffDay === "number" ? new Date(year, monthIdx, Math.min(cutoffDay, last.getDate())) : last
  if (effectiveLast < first) return []
  const totalDaysInMonth = last.getDate()
  const out: WeekOption[] = []
  let cursor = new Date(first)
  let idx = 1
  while (cursor <= effectiveLast) {
    const end = new Date(cursor)
    end.setDate(Math.min(cursor.getDate() + 6, effectiveLast.getDate()))
    const days = end.getDate() - cursor.getDate() + 1
    out.push({
      id: `w${idx}`,
      label: `${cursor.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit" })} - ${end.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit" })}`,
      start: new Date(cursor),
      end: new Date(end),
      fractionOfMonth: days / totalDaysInMonth,
    })
    cursor = new Date(end)
    cursor.setDate(end.getDate() + 1)
    idx += 1
  }
  return out
}

/** Semanas del año calendario (bloques de 7 días desde el 1 de enero). */
export function getYearWeekOptions(year: number): WeekOption[] {
  const yearEnd = new Date(year, 11, 31)
  const out: WeekOption[] = []
  let cursor = new Date(year, 0, 1)
  let idx = 1
  while (cursor <= yearEnd) {
    const end = new Date(cursor)
    end.setDate(cursor.getDate() + 6)
    if (end > yearEnd) end.setTime(yearEnd.getTime())
    out.push({
      id: `yw${idx}`,
      label: `${cursor.toLocaleDateString("es-MX", { day: "2-digit", month: "short" })} - ${end.toLocaleDateString("es-MX", { day: "2-digit", month: "short" })}`,
      start: new Date(cursor),
      end: new Date(end),
    })
    cursor = new Date(end)
    cursor.setDate(end.getDate() + 1)
    idx += 1
  }
  return out
}

export function orderOtType(order: SavedWorkOrder): string {
  return order.snapshot?.otType ?? order.otType ?? "NORMAL"
}

export function orderRevenueAmount(order: SavedWorkOrder): number {
  if (order.status === "draft") return 0
  if (!isRevenueOrder(orderOtType(order))) return 0
  const price = Number(order.suggestedPrice)
  return Number.isFinite(price) && price > 0 ? price : 0
}

/** Fecha de referencia para KPIs: confirmación de la OT (o cierre / creación como respaldo). */
export function orderDashboardDate(order: SavedWorkOrder): Date | null {
  const raw =
    order.confirmedAt ??
    order.snapshot?.closedAt ??
    (order.status !== "draft" ? order.createdAt : null)
  if (!raw) return null
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

function orderPeriodDate(order: SavedWorkOrder): Date | null {
  if (order.status === "draft") {
    const d = new Date(order.createdAt)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return orderDashboardDate(order)
}

export function orderMaterialCost(order: SavedWorkOrder): number {
  if (order.mixPersistLines?.length) {
    return order.mixPersistLines.reduce((acc, line) => acc + (line.lineSubtotal || 0), 0)
  }
  const processives = order.snapshot?.processives
  if (processives?.length) {
    return processives.reduce(
      (acc, p) => acc + (p.lineSubtotal ?? (p.qty || 0) * (p.costPerUnit || 0)),
      0
    )
  }
  return 0
}

export function filterOrdersInPeriod(
  orders: SavedWorkOrder[],
  periodFilter: PeriodFilter,
  opts: {
    year: number
    monthIdx?: number
    week?: WeekOption | null
    narrowMonthInYear?: boolean
  }
): SavedWorkOrder[] {
  return orders.filter((order) => {
    const d = orderPeriodDate(order)
    if (!d) return false

    if (periodFilter === "month") {
      if (opts.week) {
        return d >= opts.week.start && d <= endOfDay(opts.week.end)
      }
      const monthIdx = opts.monthIdx ?? d.getMonth()
      return d.getFullYear() === opts.year && d.getMonth() === monthIdx
    }

    // year
    if (opts.week) {
      return (
        d.getFullYear() === opts.year &&
        d >= opts.week.start &&
        d <= endOfDay(opts.week.end)
      )
    }
    if (opts.narrowMonthInYear && opts.monthIdx !== undefined) {
      return d.getFullYear() === opts.year && d.getMonth() === opts.monthIdx
    }
    return d.getFullYear() === opts.year
  })
}

export function groupOrdersByMonth(
  orders: SavedWorkOrder[],
  year: number
): Array<{ month: string; monthIdx: number; ingresos: number; costo: number; utilidad: number }> {
  const buckets = new Map<number, { ingresos: number; costo: number }>()
  for (const order of orders) {
    const d = orderDashboardDate(order)
    if (!d || d.getFullYear() !== year) continue
    const idx = d.getMonth()
    const bucket = buckets.get(idx) ?? { ingresos: 0, costo: 0 }
    bucket.ingresos += orderRevenueAmount(order)
    bucket.costo += orderMaterialCost(order)
    buckets.set(idx, bucket)
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a - b)
    .map(([monthIdx, vals]) => ({
      month: monthAbbrevFromIndex(monthIdx),
      monthIdx,
      ingresos: vals.ingresos,
      costo: vals.costo,
      utilidad: vals.ingresos - vals.costo,
    }))
}

export function previousMonthYear(year: number, monthIdx: number): { year: number; monthIdx: number } {
  if (monthIdx <= 0) return { year: year - 1, monthIdx: 11 }
  return { year, monthIdx: monthIdx - 1 }
}

/** Utilidad (ingresos − costo) de un taller en un mes calendario. */
export function branchProfitForMonth(
  orders: SavedWorkOrder[],
  year: number,
  monthIdx: number
): number {
  const monthOrders = filterOrdersInPeriod(orders, "month", { year, monthIdx })
  const ingresos = monthOrders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
  const costo = monthOrders.reduce((acc, o) => acc + orderMaterialCost(o), 0)
  return ingresos - costo
}

export function computeProfitDelta(current: number, previous: number): number {
  return current - previous
}

/** Variación % vs periodo anterior; si el anterior fue 0, usa ±100 como señal direccional. */
export function computeProfitDeltaPct(current: number, previous: number): number {
  const cur = Number.isFinite(current) ? current : 0
  const prev = Number.isFinite(previous) ? previous : 0
  const delta = cur - prev
  if (delta === 0) return 0
  if (prev === 0) return cur > 0 ? 100 : -100
  const pct = (delta / Math.abs(prev)) * 100
  return Number.isFinite(pct) ? pct : 0
}

export function deltaVariationClass(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "text-slate-500"
  return value > 0 ? "text-emerald-600" : "text-red-600"
}

export function formatSignedDeltaCurrency(
  value: number,
  formatCurrency: (amount: number) => string
): string {
  if (!Number.isFinite(value)) return "—"
  if (value === 0) return formatCurrency(0)
  if (value > 0) return `+${formatCurrency(value)}`
  return formatCurrency(value)
}

export function formatSignedDeltaPercent(value: number): string {
  if (!Number.isFinite(value)) return "—"
  if (value === 0) return "0.0%"
  if (value > 0) return `+${value.toFixed(1)}%`
  return `${value.toFixed(1)}%`
}
