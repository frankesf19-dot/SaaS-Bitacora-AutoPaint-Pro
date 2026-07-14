"use client"

import { useMemo, useState } from "react"
import { formatCurrency } from "@/lib/format"
import { cn } from "@/lib/utils"
import { fetchWorkOrders, type SavedWorkOrder } from "@/lib/work-orders-store"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { OrderEvidenceLightbox } from "@/components/order-evidence-lightbox"
import { ACTION_PRESS_CLASS } from "@/lib/ui/action-button"
import type { JobOrderType } from "@/lib/supply-types"
import { isCourtesyOrder, isReworkOrder } from "@/lib/supply-types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Eye,
  Calendar,
  Car,
  Clock,
  Layers,
  Loader2,
  Pencil,
  User,
  Wrench,
  AlertTriangle,
} from "lucide-react"

export type UnifiedOrder = {
  id: string
  orderNum: string
  otType: string
  isRework: boolean
  isCourtesy: boolean
  vehicle: string
  brand: string
  line: string
  year: string
  plates: string
  client: string
  piramide: string
  painter: string
  colorCode: string
  colorName: string
  toneVariant: string
  formulaName: string
  formulaCode: string
  vin: string
  pieces: number
  startDate: string
  createdAt: string
  daysElapsed: number
  publicPrice: number
  isOpen: boolean
  isDraft: boolean
  status: SavedWorkOrder["status"]
  supplies: string[]
}

export type OrderStatusTab = "all" | "active" | "draft" | "closed"

export function filterUnifiedOrdersByStatus(
  orders: UnifiedOrder[],
  tab: OrderStatusTab
): UnifiedOrder[] {
  if (tab === "all") return orders
  if (tab === "active") return orders.filter((o) => o.status === "active")
  if (tab === "draft") return orders.filter((o) => o.status === "draft")
  return orders.filter((o) => o.status === "completed" || o.status === "cancelled")
}

export function savedOrdersToUnified(savedOrders: SavedWorkOrder[]): UnifiedOrder[] {
  return savedOrders.map((o) => {
    const otType = (o.snapshot?.otType ?? o.otType ?? "NORMAL") as JobOrderType
    const isRework = isReworkOrder(otType)
    const isCourtesy = isCourtesyOrder(otType)
    return {
    id: o.id,
    orderNum: o.snapshot?.orderNum || o.orderNum,
    otType,
    isRework,
    isCourtesy,
    vehicle: o.vehicleLabel,
    brand: o.snapshot?.brand || "",
    line: o.snapshot?.line || "",
    year: o.snapshot?.year || "",
    plates: o.snapshot?.plates || "-",
    client: o.snapshot?.client || "Bitácora",
    piramide: o.snapshot?.piramide || "",
    painter: o.snapshot?.painter || "-",
    colorCode: o.snapshot?.colorCode || "",
    colorName: o.snapshot?.colorName || "",
    toneVariant: o.snapshot?.toneVariant || "",
    formulaName: o.formulaName,
    formulaCode: o.snapshot?.formulaCode || "",
    vin: o.snapshot?.vin || "",
    pieces: o.snapshot?.pieces?.reduce((acc, p) => acc + p.quantity, 0) || 0,
    startDate: new Date(o.createdAt).toLocaleDateString("es-MX", { day: "2-digit", month: "short" }),
    createdAt: o.createdAt,
    daysElapsed: Math.max(
      0,
      Math.floor((Date.now() - new Date(o.createdAt).getTime()) / (1000 * 60 * 60 * 24))
    ),
    publicPrice: o.suggestedPrice,
    isOpen: o.status !== "cancelled" && o.status !== "completed",
    isDraft: o.status === "draft",
    status: o.status,
    supplies:
      o.snapshot?.processives?.map((p) => `${p.name} (${p.qty} ${p.unit})`) ||
      o.lines.map((l) => `${l.description} (${l.quantity.toFixed(1)} ${l.unit})`),
  }
  })
}

export async function getUnifiedOrdersForBranch(
  organizationId: string,
  branchId: string,
  userId?: string
): Promise<UnifiedOrder[]> {
  const saved = await fetchWorkOrders(organizationId, branchId, userId ? { userId } : undefined)
  return savedOrdersToUnified(saved)
}

export function filterUnifiedOrdersByQuery(orders: UnifiedOrder[], query: string): UnifiedOrder[] {
  const q = query.trim().toLowerCase()
  if (!q) return orders
  return orders.filter(
    (o) =>
      o.orderNum.toLowerCase().includes(q) ||
      o.plates.toLowerCase().includes(q) ||
      o.vin.toLowerCase().includes(q) ||
      o.vehicle.toLowerCase().includes(q) ||
      o.client.toLowerCase().includes(q) ||
      o.painter.toLowerCase().includes(q) ||
      o.colorCode.toLowerCase().includes(q) ||
      o.colorName.toLowerCase().includes(q) ||
      o.brand.toLowerCase().includes(q) ||
      o.line.toLowerCase().includes(q) ||
      o.formulaCode.toLowerCase().includes(q) ||
      o.formulaName.toLowerCase().includes(q)
  )
}

export function ActiveOrdersGrid({
  orders,
  onEdit,
  canEditOt,
  hideCost,
  title = "Ordenes de Trabajo Activas",
  branchSubtitle,
  showStatusTabs = true,
  defaultStatusTab = "all",
  organizationId,
  userId,
  editLoadingOrderId = null,
}: {
  orders: UnifiedOrder[]
  onEdit: (id: string) => void
  canEditOt: boolean
  /** ID de la OT cuyo botón Editar está en carga (evita doble clic). */
  editLoadingOrderId?: string | null
  hideCost?: boolean
  title?: string
  /** Ej. nombre de taller cuando vista corporativa por sede */
  branchSubtitle?: string
  showStatusTabs?: boolean
  defaultStatusTab?: OrderStatusTab
  organizationId?: string
  userId?: string
}) {
  const [statusTab, setStatusTab] = useState<OrderStatusTab>(defaultStatusTab)
  const [evidenceOrder, setEvidenceOrder] = useState<{ id: string; orderNum: string } | null>(null)
  const activeCount = useMemo(() => orders.filter((o) => o.status === "active").length, [orders])
  const draftCount = useMemo(() => orders.filter((o) => o.status === "draft").length, [orders])
  const closedCount = useMemo(
    () => orders.filter((o) => o.status === "completed" || o.status === "cancelled").length,
    [orders]
  )
  const visibleOrders = useMemo(
    () => filterUnifiedOrdersByStatus(orders, statusTab),
    [orders, statusTab]
  )

  return (
    <Card className="border shadow-sm">
      <CardHeader className="pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <Wrench className="w-4 h-4 text-primary" />
              {title}
            </CardTitle>
            {branchSubtitle && (
              <p className="text-xs text-muted-foreground mt-0.5">{branchSubtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary">{orders.length} en sede</Badge>
            <Badge variant="outline">{activeCount} activas</Badge>
          </div>
        </div>
        {showStatusTabs && (
          <Tabs value={statusTab} onValueChange={(v) => setStatusTab(v as OrderStatusTab)}>
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="all">Todas ({orders.length})</TabsTrigger>
              <TabsTrigger value="active">Activas ({activeCount})</TabsTrigger>
              <TabsTrigger value="draft">Borradores ({draftCount})</TabsTrigger>
              <TabsTrigger value="closed">Cerradas ({closedCount})</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </CardHeader>
      <CardContent>
        {visibleOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              {orders.length === 0
                ? "No hay órdenes registradas en esta sede."
                : "No hay órdenes con este filtro de estado."}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {orders.length === 0
                ? "Las OT confirmadas aparecerán aquí sin filtro por fecha."
                : "Pruebe otra pestaña o limpie la búsqueda del encabezado."}
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleOrders.map((order) => (
            <div
              key={order.id}
              className={cn(
                "p-4 rounded-2xl border bg-card hover:shadow-lg transition-all",
                order.isRework
                  ? "border-red-300/80 bg-red-50/40 hover:border-red-400/60 dark:border-red-900/60 dark:bg-red-950/25"
                  : order.isCourtesy
                    ? "border-blue-200/80 bg-blue-50/30 hover:border-blue-300/60 dark:border-blue-900/50 dark:bg-blue-950/20"
                    : "hover:border-primary/30",
                !order.isOpen && "opacity-80"
              )}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <span
                  className={cn(
                    "font-bold text-sm",
                    order.isRework
                      ? "text-red-700 dark:text-red-300"
                      : order.isCourtesy
                        ? "text-blue-700 dark:text-blue-300"
                        : "text-primary"
                  )}
                >
                  {order.orderNum}
                </span>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  {order.isRework && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-sm border font-semibold bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800">
                      <AlertTriangle className="w-3 h-3" />
                      Retrabajo
                    </span>
                  )}
                  {order.isCourtesy && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-sm border font-semibold bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800">
                      Cortesía
                    </span>
                  )}
                  <span
                    className={cn(
                      "inline-flex text-[10px] px-2 py-0.5 rounded-sm border font-semibold",
                      order.isDraft
                        ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200"
                        : order.isOpen
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200"
                          : "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/30 dark:text-red-200"
                    )}
                  >
                    {order.isDraft ? "OT borrador" : order.isOpen ? "Abierta" : "Cerrada"}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (canEditOt && !editLoadingOrderId) onEdit(order.id)
                    }}
                    disabled={
                      !order.isOpen || !canEditOt || (editLoadingOrderId !== null && editLoadingOrderId !== order.id)
                    }
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-sm border border-border bg-secondary hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer min-w-[4.5rem] justify-center"
                  >
                    {editLoadingOrderId === order.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Pencil className="w-3 h-3" />
                    )}
                    {editLoadingOrderId === order.id
                      ? "Cargando…"
                      : canEditOt
                        ? "Editar"
                        : "Solo lectura"}
                  </button>
                  {organizationId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setEvidenceOrder({ id: order.id, orderNum: order.orderNum })
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-sm border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200 cursor-pointer",
                        ACTION_PRESS_CLASS
                      )}
                    >
                      <Eye className="w-3 h-3" />
                      Ver Fotos
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <Car className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="font-medium text-foreground truncate">{order.vehicle}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <User className="w-3 h-3 shrink-0" />
                  <span>{order.client}</span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>Marca: {order.brand || "-"}</span>
                  <span>Línea/Tipo: {order.line || "-"}</span>
                  <span>Año: {order.year || "-"}</span>
                  <span>Pintor: {order.painter || "-"}</span>
                  <span>Placas: {order.plates || "-"}</span>
                  <span>VIN: {order.vin || "-"}</span>
                  <span>Código color: {order.colorCode || "-"}</span>
                  <span>Nombre color: {order.colorName || "-"}</span>
                  <span className="col-span-2 sm:col-span-1">Pirámide: {order.piramide || "-"}</span>
                  <span className="col-span-2 sm:col-span-1">Variante: {order.toneVariant || "-"}</span>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="w-3 h-3" />
                    <span>{order.startDate}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-muted-foreground" />
                    <span
                      className={cn(
                        "font-medium",
                        order.daysElapsed > 3 ? "text-amber-600" : "text-muted-foreground"
                      )}
                    >
                      {order.daysElapsed}d
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-muted-foreground">
                    <Layers className="w-3 h-3" />
                    <span>{order.pieces}</span>
                    <span>pzas</span>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-border mt-2">
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      {order.isRework ? "Costo de falla (no ingreso)" : "Costo"}
                    </p>
                    {hideCost ? (
                      <p className="text-lg font-extrabold text-muted-foreground tracking-tight">—</p>
                    ) : order.isRework ? (
                      <p className="text-lg font-extrabold text-red-600 dark:text-red-400 tracking-tight tabular-nums">
                        {formatCurrency(order.publicPrice)}
                      </p>
                    ) : (
                      <p className="text-lg font-extrabold text-sky-600 tracking-tight tabular-nums">
                        {formatCurrency(order.publicPrice)}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground pt-2 border-t border-border mt-2">
                  <span>Código fórmula: {order.formulaCode || "-"}</span>
                  <span>Nombre fórmula: {order.formulaName || "-"}</span>
                </div>
                <div className="pt-2 border-t border-border mt-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
                    Insumos
                  </p>
                  <div className="flex flex-wrap gap-1 mb-1">
                    {order.supplies.map((s, idx) => (
                      <span
                        key={`${s}-${idx}`}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-secondary border border-border"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        )}
      </CardContent>
      {organizationId && evidenceOrder && (
        <OrderEvidenceLightbox
          open={Boolean(evidenceOrder)}
          onOpenChange={(open) => {
            if (!open) setEvidenceOrder(null)
          }}
          orderId={evidenceOrder.id}
          orderNum={evidenceOrder.orderNum}
          organizationId={organizationId}
          userId={userId}
        />
      )}
    </Card>
  )
}
