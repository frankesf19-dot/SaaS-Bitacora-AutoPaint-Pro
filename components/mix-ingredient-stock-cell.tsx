"use client"

import { useTranslation } from "@/components/language-context"
import { cn } from "@/lib/utils"
import type { MixIngredient } from "@/lib/bitacora-mix-step"
import { formatQuantityDisplay } from "@/lib/precision-math"
import {
  getInventoryStockStatus,
  STOCK_STATUS_BADGE_CONFIG,
  willMixLeaveStockAtOrBelowMinimum,
} from "@/lib/inventory-stock-status"
import { AlertTriangle } from "lucide-react"

type MixIngredientStockCellProps = {
  ingredient: MixIngredient
  className?: string
}

export function MixIngredientStockCell({ ingredient, className }: MixIngredientStockCellProps) {
  const { t } = useTranslation()
  const { stock, minStock, grams, unit } = ingredient
  const insufficient = grams > stock
  const status = getInventoryStockStatus(stock, minStock)
  const badge = status !== "ok" ? STOCK_STATUS_BADGE_CONFIG[status] : null
  const BadgeIcon = badge?.icon
  const postMixWarning = willMixLeaveStockAtOrBelowMinimum(stock, grams, minStock)

  return (
    <td className={cn("px-3 py-2 text-right align-top", className)}>
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center justify-end gap-2 flex-wrap">
          <span
            className={cn(
              "font-semibold whitespace-nowrap tabular-nums",
              insufficient ? "text-red-600" : "text-foreground"
            )}
          >
            {formatQuantityDisplay(stock, 3)} {unit}
          </span>
          {badge && BadgeIcon && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border shrink-0",
                badge.bg,
                badge.color
              )}
            >
              <BadgeIcon className="w-3 h-3" />
              {t(badge.labelKey)}
            </span>
          )}
        </div>
        {postMixWarning && (
          <p
            className="text-[10px] leading-tight text-orange-600 dark:text-orange-400 flex items-start justify-end gap-1 max-w-[240px] text-right"
            title="Esta mezcla dejará el stock en nivel crítico"
          >
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" aria-hidden />
            <span>Esta mezcla dejará el stock en nivel crítico</span>
          </p>
        )}
      </div>
    </td>
  )
}
