"use client"

import { Camera, ClipboardList, FlaskConical } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { AppSession } from "@/components/session-provider"
import { fetchWorkOrders } from "@/lib/work-orders-store"
import { useEffect, useMemo, useState } from "react"
import type { SavedWorkOrder } from "@/lib/work-orders-store"

export function OperadorFocusDashboard({
  session,
  onGoBitacora,
  onGoFormulas,
}: {
  session: AppSession
  onGoBitacora: () => void
  onGoFormulas: () => void
}) {
  const branchId = session.operationalBranchId ?? session.personaHomeBranchId ?? ""
  const [allOrders, setAllOrders] = useState<SavedWorkOrder[]>([])

  useEffect(() => {
    if (!session.organizationId || !branchId) return
    fetchWorkOrders(session.organizationId, branchId)
      .then(setAllOrders)
      .catch(() => setAllOrders([]))
  }, [session.organizationId, branchId])

  const myOrders = useMemo(() => {
    if (!session.operatorId) return allOrders.filter((o) => o.status === "active")
    return allOrders.filter(
      (o) =>
        (o.status === "active" && o.assignedOperatorId === session.operatorId) ||
        (o.status === "active" &&
          session.displayName &&
          o.snapshot?.painter?.toLowerCase() === session.displayName.toLowerCase())
    )
  }, [allOrders, session.displayName, session.operatorId])

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-lg mx-auto md:max-w-none">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div>
          <h2 className="text-xl font-bold text-foreground">Modo pintor · Enfoque</h2>
          <p className="text-sm text-muted-foreground">Solo tus órdenes y registros rápidos</p>
        </div>
        <Badge className={session.roleBadge.className}>{session.roleBadge.label}</Badge>
      </div>

      <Card className="border-primary/30 bg-gradient-to-br from-sky-50 to-background dark:from-sky-950/30">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary shrink-0" />
            Prioridad evidencia fotográfica
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            En cada OT, llega al paso <strong className="text-foreground">Evidencia</strong> y marca fotos antes / después.
          </p>
          <Button className="w-full h-12 text-base shadow-md shadow-primary/20" size="lg" onClick={onGoBitacora}>
            Ir a Bitácora y cargar fotos
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="w-4 h-4" />
            Mis órdenes activas
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {myOrders.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tienes órdenes activas en este momento.</p>
          ) : (
            <ul className="space-y-2">
              {myOrders.map((o) => (
                <li key={o.id} className="rounded-xl border border-border bg-card px-3 py-3 text-sm flex justify-between gap-2">
                  <div>
                    <p className="font-semibold text-primary">{o.orderNum}</p>
                    <p className="text-muted-foreground">{o.vehicleLabel}</p>
                  </div>
                  <Badge variant="outline" className="shrink-0 h-fit">
                    En curso
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-3">
        <Button variant="outline" className="flex-1" onClick={onGoFormulas}>
          <FlaskConical className="w-4 h-4 mr-2" />
          Consultar Fórmulas
        </Button>
      </div>
    </div>
  )
}
