"use client"

import { useCallback, useEffect, useState } from "react"
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useSession } from "@/components/session-provider"
import { useTranslation } from "@/components/language-context"
import { fetchInventoryItems, filterCriticalStockItems, type InventoryItem } from "@/lib/inventory-store"
import { ROLE_DISTRIBUIDOR } from "@/lib/session-types"
import { formatQuantityDisplay } from "@/lib/precision-math"

type CriticalAlert = {
  branchName: string
  item: InventoryItem
}

export function InventoryAlertsBell() {
  const session = useSession()
  const { t } = useTranslation()
  const [alerts, setAlerts] = useState<CriticalAlert[]>([])
  const [loading, setLoading] = useState(false)

  const loadAlerts = useCallback(async () => {
    const orgId = session.organizationId
    if (!orgId) {
      setAlerts([])
      return
    }

    setLoading(true)
    try {
      const branchId = session.operationalBranchId ?? session.personaHomeBranchId
      if (branchId) {
        const inv = await fetchInventoryItems(orgId, branchId)
        const branchName = session.branches.find((b) => b.id === branchId)?.name ?? ""
        setAlerts(
          filterCriticalStockItems(inv).map((item) => ({
            branchName,
            item,
          }))
        )
        return
      }

      if (session.role === ROLE_DISTRIBUIDOR && session.branches.length > 0) {
        const entries = await Promise.all(
          session.branches.map(async (branch) => {
            const inv = await fetchInventoryItems(orgId, branch.id)
            return filterCriticalStockItems(inv).map((item) => ({
              branchName: branch.name,
              item,
            }))
          })
        )
        setAlerts(entries.flat())
        return
      }

      setAlerts([])
    } catch {
      setAlerts([])
    } finally {
      setLoading(false)
    }
  }, [
    session.organizationId,
    session.operationalBranchId,
    session.personaHomeBranchId,
    session.branches,
    session.role,
  ])

  useEffect(() => {
    void loadAlerts()
  }, [loadAlerts])

  useEffect(() => {
    const onFocus = () => void loadAlerts()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [loadAlerts])

  const count = alerts.length
  const showGlobalBranch = session.role === ROLE_DISTRIBUIDOR && !session.operationalBranchId

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-muted-foreground hover:text-foreground size-11 shrink-0"
          aria-label={t("header.notifications")}
        >
          <Bell className="w-5 h-5" />
          {count > 0 ? (
            <Badge className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 flex items-center justify-center bg-primary text-primary-foreground text-[10px] border-0">
              {count > 9 ? "9+" : count}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="px-4 py-3 border-b border-border">
          <p className="text-sm font-semibold text-foreground">{t("header.criticalStockTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("header.criticalStockSubtitle")}</p>
        </div>
        <div className="max-h-64 overflow-y-auto p-2">
          {loading && alerts.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">{t("header.criticalStockLoading")}</p>
          ) : count === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">{t("header.criticalStockEmpty")}</p>
          ) : (
            <ul className="space-y-1">
              {alerts.map(({ branchName, item }) => (
                <li
                  key={`${branchName}-${item.id}`}
                  className="rounded-md px-2 py-2 text-sm hover:bg-secondary/80"
                >
                  <p className="font-medium text-foreground leading-tight">{item.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {showGlobalBranch ? `${branchName} · ` : ""}
                    {formatQuantityDisplay(item.quantity, 2)} / {formatQuantityDisplay(item.minStock, 2)}{" "}
                    {item.unit}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
