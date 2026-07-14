import { subtract } from "@/lib/precision-math"
import { AlertTriangle, CheckCircle2, type LucideIcon } from "lucide-react"

export type InventoryStockStatus = "ok" | "low" | "critical"

/** Misma lógica que el módulo de Inventario (ratio cantidad / mínimo). */
export function getInventoryStockStatus(quantity: number, minStock: number): InventoryStockStatus {
  if (minStock <= 0) return "ok"
  const ratio = quantity / minStock
  if (ratio <= 0.5) return "critical"
  if (ratio <= 1.0) return "low"
  return "ok"
}

export type StockStatusBadgeConfig = {
  labelKey: "status.ok" | "status.low" | "status.critical"
  color: string
  bg: string
  icon: LucideIcon
}

export const STOCK_STATUS_BADGE_CONFIG: Record<InventoryStockStatus, StockStatusBadgeConfig> = {
  ok: {
    labelKey: "status.ok",
    color: "text-emerald-400",
    bg: "bg-emerald-500/10 border-emerald-500/30",
    icon: CheckCircle2,
  },
  low: {
    labelKey: "status.low",
    color: "text-amber-400",
    bg: "bg-amber-500/10 border-amber-500/30",
    icon: AlertTriangle,
  },
  critical: {
    labelKey: "status.critical",
    color: "text-red-400",
    bg: "bg-red-500/10 border-red-500/30",
    icon: AlertTriangle,
  },
}

/** Stock suficiente hoy, pero la mezcla dejaría el inventario en o por debajo del mínimo. */
export function willMixLeaveStockAtOrBelowMinimum(
  currentStock: number,
  gramsToUse: number,
  minStock: number
): boolean {
  if (minStock <= 0) return false
  if (gramsToUse > currentStock) return false
  const after = subtract(currentStock, gramsToUse)
  return after <= minStock
}
