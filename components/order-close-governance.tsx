"use client"

import { useCallback, useMemo, useState } from "react"
import { AlertTriangle, Lock, Unlock } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { can } from "@/lib/permissions"
import type { UserRole } from "@/lib/session-types"
import {
  approveCriticalWaste,
  completeWorkOrder,
  type SavedWorkOrder,
} from "@/lib/work-orders-store"
import {
  CRITICAL_WASTE_THRESHOLD_PCT,
  canCloseOrderWithWaste,
  computePrepWastePct,
} from "@/lib/waste-governance"
import { toast } from "@/hooks/use-toast"

export function OrderCloseGovernancePanel({
  organizationId,
  workshopId,
  userId,
  role,
  orders,
  onOrdersChanged,
}: {
  organizationId: string
  workshopId: string
  userId: string
  role: UserRole
  orders: SavedWorkOrder[]
  onOrdersChanged: () => void
}) {
  const canClose = can(role, "orders.close_order")
  const canApproveWaste = can(role, "orders.approve_critical_waste")
  const activeOrders = useMemo(() => orders.filter((o) => o.status === "active"), [orders])

  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({})
  const [pendingId, setPendingId] = useState<string | null>(null)

  const handleApprove = useCallback(
    async (orderId: string, enabled: boolean) => {
      if (!enabled || !canApproveWaste) return
      setPendingId(orderId)
      try {
        await approveCriticalWaste(
          organizationId,
          workshopId,
          orderId,
          userId,
          approvalNotes[orderId]
        )
        toast({
          title: "Merma crítica aprobada",
          description: "El Gerente ya puede cerrar esta OT.",
          className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
        })
        onOrdersChanged()
      } catch (e) {
        toast({
          variant: "destructive",
          title: "No se pudo aprobar",
          description: e instanceof Error ? e.message : "Error desconocido",
        })
      } finally {
        setPendingId(null)
      }
    },
    [approvalNotes, canApproveWaste, onOrdersChanged, organizationId, userId, workshopId]
  )

  const handleClose = useCallback(
    async (orderId: string) => {
      if (!canClose) return
      setPendingId(orderId)
      try {
        await completeWorkOrder(organizationId, workshopId, orderId, userId)
        toast({
          title: "Orden cerrada",
          description: "La OT se marcó como completada.",
          className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
        })
        onOrdersChanged()
      } catch (e) {
        toast({
          variant: "destructive",
          title: "Cierre bloqueado",
          description: e instanceof Error ? e.message : "No se pudo cerrar la orden.",
        })
      } finally {
        setPendingId(null)
      }
    },
    [canClose, onOrdersChanged, organizationId, userId, workshopId]
  )

  if (!canClose && !canApproveWaste) return null
  if (activeOrders.length === 0) return null

  return (
    <Card className="border-amber-300/50 bg-amber-50/30 dark:bg-amber-950/15">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-700" />
          Cierre de órdenes · Control de merma
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Si la merma de preparación supera el {CRITICAL_WASTE_THRESHOLD_PCT}%, el cierre queda bloqueado hasta
          aprobación de Gerente o Distribuidor.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {activeOrders.map((order) => {
          const wastePct = computePrepWastePct(order.targetWeight, order.realPrepared)
          const approved = order.snapshot?.criticalWasteApproval?.approved === true
          const gate = canCloseOrderWithWaste({
            targetWeight: order.targetWeight,
            realPrepared: order.realPrepared,
            criticalWasteApproved: approved,
          })
          const busy = pendingId === order.id

          return (
            <div
              key={order.id}
              className={cn(
                "rounded-xl border p-4 space-y-3",
                gate.requiresApproval && !approved
                  ? "border-red-300/70 bg-red-50/40 dark:bg-red-950/20"
                  : "border-border bg-card"
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm">{order.orderNum}</p>
                  <p className="text-xs text-muted-foreground">{order.vehicleLabel}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="text-[10px]">
                    Merma {wastePct.toFixed(1)}%
                  </Badge>
                  {gate.requiresApproval && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        approved
                          ? "border-emerald-300 text-emerald-800 bg-emerald-50"
                          : "border-red-300 text-red-800 bg-red-50"
                      )}
                    >
                      {approved ? "Aprobada" : "Crítica"}
                    </Badge>
                  )}
                </div>
              </div>

              {gate.requiresApproval && !approved && (
                <div className="flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Desperdicio por encima del {CRITICAL_WASTE_THRESHOLD_PCT}% (teórico{" "}
                    {order.targetWeight} g → real {order.realPrepared} g). Revise la causa antes de autorizar el
                    cierre.
                  </span>
                </div>
              )}

              {canApproveWaste && gate.requiresApproval && !approved && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`approve-${order.id}`} className="text-sm font-medium flex items-center gap-2">
                      <Unlock className="w-4 h-4 text-primary" />
                      Autorizar Merma Crítica
                    </Label>
                    <Switch
                      id={`approve-${order.id}`}
                      disabled={busy}
                      checked={false}
                      onCheckedChange={(checked) => void handleApprove(order.id, checked)}
                    />
                  </div>
                  <Input
                    placeholder="Motivo / observación de supervisión (opcional)"
                    value={approvalNotes[order.id] ?? ""}
                    onChange={(e) =>
                      setApprovalNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                    }
                    className="text-sm"
                  />
                </div>
              )}

              {canClose && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !gate.allowed}
                  title={
                    !gate.allowed
                      ? `Cierre bloqueado: merma ${wastePct.toFixed(1)}% sin aprobación`
                      : undefined
                  }
                  className={cn(
                    gate.allowed
                      ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                      : "opacity-60"
                  )}
                  onClick={() => void handleClose(order.id)}
                >
                  {busy ? "Procesando…" : "Cerrar orden"}
                </Button>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
