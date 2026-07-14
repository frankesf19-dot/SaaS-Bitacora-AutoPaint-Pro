import { safeAverage, safeNumber } from "@/lib/analytics-safe"
import { isDateInRange } from "@/lib/dashboard-period"
import { isReworkOrder } from "@/lib/supply-types"
import { computePrepWastePct } from "@/lib/waste-governance"
import type { SavedWorkOrder } from "@/lib/work-orders-store"

/** Puntaje base por taller antes de penalizaciones. */
export const WORKSHOP_EFFICIENCY_BASE = 100

/** Resta por cada 1% de merma promedio en el periodo. */
export const WORKSHOP_EFFICIENCY_WASTE_PENALTY_PER_PCT = 1.5

/** Resta por cada OT completada de tipo retrabajo en el periodo. */
export const WORKSHOP_EFFICIENCY_REWORK_PENALTY = 20

export type PeriodDateRange = { start: Date; end: Date }

export type WasteLogEfficiencyInput = {
  job_order_id: string
  theoretical: number
  real_amount: number
  created_at: string
}

export function clampWorkshopEfficiencyScore(score: number): number {
  if (!Number.isFinite(score)) return 0
  return Math.max(0, Math.min(100, score))
}

/** OTs completadas con ot_type RETRABAJO en el periodo filtrado. */
export function countCompletedReworkOrders(orders: SavedWorkOrder[]): number {
  return orders.filter(
    (o) => o.status === "completed" && isReworkOrder(o.snapshot?.otType ?? o.otType)
  ).length
}

export function averageWastePctForLogs(logs: WasteLogEfficiencyInput[]): number {
  if (logs.length === 0) return 0
  const pcts = logs.map((w) =>
    computePrepWastePct(safeNumber(w.theoretical), safeNumber(w.real_amount))
  )
  return safeAverage(pcts)
}

/** Mermas de OT completadas registradas dentro del rango de fechas del periodo. */
export function wasteLogsForEfficiencyInPeriod(
  logs: WasteLogEfficiencyInput[],
  periodOrders: SavedWorkOrder[],
  range: PeriodDateRange
): WasteLogEfficiencyInput[] {
  const completedIds = new Set(
    periodOrders.filter((o) => o.status === "completed").map((o) => o.id)
  )
  if (completedIds.size === 0) return []
  return logs.filter((log) => {
    if (!completedIds.has(log.job_order_id)) return false
    const created = new Date(log.created_at)
    if (Number.isNaN(created.getTime())) return false
    return isDateInRange(created, range)
  })
}

/**
 * Eficiencia dinámica del taller en el periodo:
 * 100 − (mermaPromedio% × 1.5) − (retrabajosCompletados × 20), acotado [0, 100].
 */
export function computeWorkshopEfficiencyScore(input: {
  avgWastePct: number
  reworkCount: number
}): number {
  const wastePenalty = safeNumber(input.avgWastePct) * WORKSHOP_EFFICIENCY_WASTE_PENALTY_PER_PCT
  const reworkPenalty = safeNumber(input.reworkCount) * WORKSHOP_EFFICIENCY_REWORK_PENALTY
  return clampWorkshopEfficiencyScore(WORKSHOP_EFFICIENCY_BASE - wastePenalty - reworkPenalty)
}

/**
 * Devuelve null si en el periodo no hay mermas ni retrabajos medibles
 * (el taller sigue listado en el gráfico pero sin barra).
 */
export function computeBranchEfficiencyFromPeriodData(
  periodOrders: SavedWorkOrder[],
  wasteLogs: WasteLogEfficiencyInput[],
  range: PeriodDateRange
): number | null {
  const periodWaste = wasteLogsForEfficiencyInPeriod(wasteLogs, periodOrders, range)
  const reworkCount = countCompletedReworkOrders(periodOrders)
  if (periodWaste.length === 0 && reworkCount === 0) return null
  const avgWastePct = averageWastePctForLogs(periodWaste)
  return Math.round(computeWorkshopEfficiencyScore({ avgWastePct, reworkCount }))
}
