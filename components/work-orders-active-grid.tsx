"use client"

import { cn } from "@/lib/utils"
import {
  readWorkOrdersForBranch,
  type SavedWorkOrder,
} from "@/lib/work-orders-store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Calendar,
  Car,
  Clock,
  Layers,
  Pencil,
  Printer,
  User,
  Wrench,
} from "lucide-react"

// ─── Demo seed por sede ──────────────────────────────────────────────────────
type DemoOrderSeed = {
  id: string
  vehicle: string
  plates: string
  client: string
  painter: string
  pieces: number
  status: string
  startDate: string
  daysElapsed: number
  publicPrice: number
}

const ACTIVE_ORDERS_BY_BRANCH: Record<string, DemoOrderSeed[]> = {
  "branch-gdl-matriz": [
    { id: "OT-GDL-048", vehicle: "Toyota Camry 2022", plates: "JAL-123", client: "Seguros Atlas", painter: "Carlos Vega", pieces: 4, status: "En Proceso", startDate: "17 jun", daysElapsed: 2, publicPrice: 10800 },
    { id: "OT-GDL-049", vehicle: "Honda Civic 2021", plates: "JAL-789", client: "Qualitas", painter: "Pedro Torres", pieces: 6, status: "Preparación", startDate: "18 jun", daysElapsed: 1, publicPrice: 14250 },
    { id: "OT-GDL-050", vehicle: "Nissan Sentra 2023", plates: "JAL-456", client: "AXA Seguros", painter: "Luis Hernández", pieces: 3, status: "En Proceso", startDate: "15 jun", daysElapsed: 4, publicPrice: 9200 },
    { id: "OT-GDL-051", vehicle: "Mazda 3 2022", plates: "JAL-012", client: "Particular", painter: "Carlos Vega", pieces: 2, status: "Secado", startDate: "16 jun", daysElapsed: 3, publicPrice: 6800 },
  ],
  "branch-mt-centro": [
    { id: "OT-MTY-201", vehicle: "Kia Rio 2021", plates: "NL-201", client: "GNP Seguros", painter: "Luis Hernández", pieces: 3, status: "En Proceso", startDate: "19 jun", daysElapsed: 1, publicPrice: 8300 },
    { id: "OT-MTY-202", vehicle: "VW Jetta 2020", plates: "NL-202", client: "Particular", painter: "Pedro Torres", pieces: 5, status: "Preparación", startDate: "17 jun", daysElapsed: 2, publicPrice: 12100 },
    { id: "OT-MTY-203", vehicle: "Nissan Versa 2022", plates: "NL-203", client: "HDI Seguros", painter: "Carlos Vega", pieces: 4, status: "Control Calidad", startDate: "14 jun", daysElapsed: 5, publicPrice: 9900 },
    { id: "OT-MTY-204", vehicle: "Mazda CX-30 2023", plates: "NL-204", client: "AXA Seguros", painter: "Luis Hernández", pieces: 6, status: "En Proceso", startDate: "16 jun", daysElapsed: 3, publicPrice: 15800 },
  ],
  "branch-cun": [
    { id: "OT-CUN-501", vehicle: "Honda City 2022", plates: "QROO-501", client: "Mapfre", painter: "Andrés Morales", pieces: 2, status: "Secado", startDate: "18 jun", daysElapsed: 1, publicPrice: 7400 },
    { id: "OT-CUN-502", vehicle: "Toyota Yaris 2021", plates: "QROO-502", client: "Particular", painter: "Andrés Morales", pieces: 3, status: "En Proceso", startDate: "16 jun", daysElapsed: 3, publicPrice: 8600 },
    { id: "OT-CUN-503", vehicle: "Ford Focus 2020", plates: "QROO-503", client: "Qualitas", painter: "Pedro Torres", pieces: 5, status: "Preparación", startDate: "15 jun", daysElapsed: 4, publicPrice: 11700 },
    { id: "OT-CUN-504", vehicle: "Chevrolet Aveo 2023", plates: "QROO-504", client: "Seguros Atlas", painter: "Carlos Vega", pieces: 4, status: "En Proceso", startDate: "17 jun", daysElapsed: 2, publicPrice: 10100 },
  ],
}

export type UnifiedOrder = {
  id: string
  orderNum: string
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
  daysElapsed: number
  publicPrice: number
  isOpen: boolean
  isDraft: boolean
  supplies: string[]
}

function dashboardOrdersStorageKey(branchId: string) {
  return `autopaint:dashboard-orders:v3:${branchId}`
}

function isUnifiedOrder(value: unknown): value is UnifiedOrder {
  if (!value || typeof value !== "object") return false
  const v = value as Partial<UnifiedOrder>
  return (
    typeof v.id === "string" &&
    typeof v.orderNum === "string" &&
    typeof v.vehicle === "string" &&
    typeof v.brand === "string" &&
    typeof v.line === "string" &&
    typeof v.year === "string" &&
    typeof v.plates === "string" &&
    typeof v.client === "string" &&
    typeof v.piramide === "string" &&
    typeof v.painter === "string" &&
    typeof v.colorCode === "string" &&
    typeof v.colorName === "string" &&
    typeof v.toneVariant === "string" &&
    typeof v.formulaName === "string" &&
    typeof v.formulaCode === "string" &&
    typeof v.vin === "string" &&
    typeof v.pieces === "number" &&
    typeof v.startDate === "string" &&
    typeof v.daysElapsed === "number" &&
    typeof v.publicPrice === "number" &&
    typeof v.isOpen === "boolean" &&
    (typeof v.isDraft === "boolean" || typeof v.isDraft === "undefined") &&
    Array.isArray(v.supplies)
  )
}

export function readDashboardOrders(branchId: string): UnifiedOrder[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(dashboardOrdersStorageKey(branchId))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isUnifiedOrder)
  } catch {
    return []
  }
}

export function writeDashboardOrders(branchId: string, items: UnifiedOrder[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(dashboardOrdersStorageKey(branchId), JSON.stringify(items))
}

export function mergeWithSavedOrders(base: UnifiedOrder[], savedOrders: SavedWorkOrder[]): UnifiedOrder[] {
  const map = new Map(base.map((item) => [item.id, item]))
  for (const o of savedOrders) {
    const existing = map.get(o.orderNum)
    if (existing) {
      map.set(o.orderNum, {
        ...existing,
        orderNum: existing.orderNum || o.snapshot?.orderNum || o.orderNum,
        brand: existing.brand || o.snapshot?.brand || "",
        line: existing.line || o.snapshot?.line || "",
        year: existing.year || o.snapshot?.year || "",
        client: existing.client || o.snapshot?.client || "Bitácora",
        painter: existing.painter || o.snapshot?.painter || "-",
        colorCode: existing.colorCode || o.snapshot?.colorCode || "",
        colorName: existing.colorName || o.snapshot?.colorName || "",
        formulaCode: existing.formulaCode || o.snapshot?.formulaCode || "",
        formulaName: existing.formulaName || o.formulaName || "",
        vin: existing.vin || o.snapshot?.vin || "",
        piramide: existing.piramide || o.snapshot?.piramide || "",
        toneVariant: existing.toneVariant || o.snapshot?.toneVariant || "",
        supplies:
          existing.supplies.length > 0
            ? existing.supplies
            : (o.snapshot?.processives?.map((p) => `${p.name} (${p.qty} ${p.unit})`) ||
              o.lines.map((l) => `${l.description} (${l.quantity.toFixed(1)} ${l.unit})`)),
        isOpen: o.status !== "cancelled",
        isDraft: o.status === "draft",
      })
      continue
    }
    map.set(o.orderNum, {
      id: o.orderNum,
      orderNum: o.snapshot?.orderNum || o.orderNum,
      vehicle: o.vehicleLabel,
      brand: o.snapshot?.brand || "",
      line: o.snapshot?.line || "",
      year: o.snapshot?.year || "",
      plates: "-",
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
      daysElapsed: 0,
      publicPrice: o.suggestedPrice,
      isOpen: o.status !== "cancelled",
      isDraft: o.status === "draft",
      supplies: (o.snapshot?.processives?.map((p) => `${p.name} (${p.qty} ${p.unit})`) ||
        o.lines.map((l) => `${l.description} (${l.quantity.toFixed(1)} ${l.unit})`)),
    })
  }
  return Array.from(map.values())
}

function hasLegacySharedSeed(orders: UnifiedOrder[]): boolean {
  const legacyIds = new Set(["OT-048", "OT-049", "OT-050", "OT-051", "OT-052", "OT-053"])
  if (orders.length !== legacyIds.size) return false
  return orders.every((o) => legacyIds.has(o.id))
}

export function buildDefaultUnifiedOrders(branchId: string): UnifiedOrder[] {
  const activeOrders = ACTIVE_ORDERS_BY_BRANCH[branchId] ?? ACTIVE_ORDERS_BY_BRANCH["branch-gdl-matriz"] ?? []
  return activeOrders.map((o, idx) => ({
    id: o.id,
    orderNum: o.id,
    vehicle: o.vehicle,
    brand: o.vehicle.split(" ")[0] || "",
    line: o.vehicle.split(" ").slice(1, -1).join(" ") || "",
    year: o.vehicle.split(" ").slice(-1)[0] || "",
    plates: o.plates,
    client: o.client,
    piramide: ["A", "B", "C", "A", "B", "C"][idx % 6] || "A",
    painter: o.painter,
    colorCode: ["NH-830M", "B-92P", "R-526", "1G3", "3R3", "2Q"][idx % 6] || "NH-830M",
    colorName: ["Lunar Silver Metallic", "Negro Azabache", "Rojo Candy", "Gris Grafito", "Rojo Bicapa", "Blanco Perla"][idx % 6] || "Lunar Silver Metallic",
    toneVariant: ["Más amarillento", "Sin ajuste", "Más oscuro", "Más perlado", "Menos saturado", "Sin ajuste"][idx % 6] || "Sin ajuste",
    formulaName: ["Blanco Perlado", "Gris Metálico", "Rojo Bicapa", "Negro Profundo", "Grafito", "Perla Ártica"][idx % 6] || "Blanco Perlado",
    formulaCode: ["PRR35", "GM-210", "RB-901", "NB-505", "GF-310", "PA-111"][idx % 6] || "PRR35",
    vin: `VIN${o.id.replace("OT-", "")}AUTO`,
    pieces: o.pieces,
    startDate: o.startDate,
    daysElapsed: o.daysElapsed,
    publicPrice: o.publicPrice,
    isOpen: true,
    isDraft: false,
    supplies: ["Lija Seco P800 (2 pzas)", "Thinner Ultra Fino (120 ml)", "Masking Tape 1\" (1 rollo)"],
  }))
}

export function getUnifiedOrdersForBranch(branchId: string): UnifiedOrder[] {
  const persisted = readDashboardOrders(branchId)
  if (persisted.length > 0 && !hasLegacySharedSeed(persisted)) {
    return mergeWithSavedOrders(persisted, readWorkOrdersForBranch(branchId))
  }
  const seeded = buildDefaultUnifiedOrders(branchId)
  if (persisted.length > 0 && hasLegacySharedSeed(persisted)) {
    writeDashboardOrders(branchId, seeded)
  }
  return mergeWithSavedOrders(seeded, readWorkOrdersForBranch(branchId))
}

export function printOrderSummary(order: UnifiedOrder) {
  const w = window.open("", "_blank")
  if (!w) return
  w.document.open()
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Orden ${order.id}</title>
  <style>body{font-family:Inter,Arial,sans-serif;padding:18px;color:#18181b}h1{font-size:18px}p{font-size:13px;margin:6px 0}</style>
  </head><body>
  <h1>Orden de Trabajo ${order.id}</h1>
  <p><strong>Orden #:</strong> ${order.orderNum}</p>
  <p><strong>Vehículo:</strong> ${order.vehicle}</p>
  <p><strong>Marca/Línea/Año:</strong> ${order.brand} ${order.line} ${order.year}</p>
  <p><strong>Placas:</strong> ${order.plates}</p>
  <p><strong>VIN:</strong> ${order.vin || "-"}</p>
  <p><strong>Cliente:</strong> ${order.client}</p>
  <p><strong>Pirámide:</strong> ${order.piramide || "-"}</p>
  <p><strong>Pintor:</strong> ${order.painter}</p>
  <p><strong>Código/Color:</strong> ${order.colorCode} / ${order.colorName}</p>
  <p><strong>Fórmula:</strong> ${order.formulaCode} ${order.formulaName}</p>
  <p><strong>Variante:</strong> ${order.toneVariant || "-"}</p>
  <p><strong>Piezas:</strong> ${order.pieces}</p>
  <p><strong>Precio público:</strong> $${order.publicPrice.toFixed(2)}</p>
  <p><strong>Estado admin:</strong> ${order.isOpen ? "Orden Abierta" : "Orden Cerrada"}</p>
  <p><strong>Insumos:</strong> ${order.supplies.length ? order.supplies.join(", ") : "Sin insumos"}</p>
  </body></html>`)
  w.document.close()
  w.focus()
  setTimeout(() => {
    w.print()
  }, 150)
}

export function ActiveOrdersGrid({
  orders,
  onEdit,
  canEditOt,
  hideCost,
  title = "Ordenes de Trabajo Activas",
  branchSubtitle,
}: {
  orders: UnifiedOrder[]
  onEdit: (id: string) => void
  canEditOt: boolean
  hideCost?: boolean
  title?: string
  /** Ej. nombre de taller cuando vista corporativa por sede */
  branchSubtitle?: string
}) {
  const openCount = orders.filter((o) => o.isOpen && !o.isDraft).length

  return (
    <Card className="border shadow-sm">
      <CardHeader className="pb-3">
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
          <Badge variant="secondary">{openCount} activas</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {orders.map((order) => (
            <div
              key={order.id}
              className={cn(
                "p-4 rounded-2xl border bg-card hover:shadow-lg hover:border-primary/30 transition-all",
                !order.isOpen && "opacity-80"
              )}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="font-bold text-primary text-sm">{order.orderNum}</span>
                <div className="flex items-center gap-2 shrink-0">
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
                      if (canEditOt) onEdit(order.id)
                    }}
                    disabled={!order.isOpen || !canEditOt}
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-sm border border-border bg-secondary hover:bg-muted disabled:opacity-60 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    {canEditOt ? "Editar" : "Solo lectura"}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      printOrderSummary(order)
                    }}
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full border border-border bg-secondary hover:bg-muted cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    Imprimir Orden
                  </button>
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
                    <p className="text-[11px] text-muted-foreground">Costo</p>
                    {hideCost ? (
                      <p className="text-lg font-extrabold text-muted-foreground tracking-tight">—</p>
                    ) : (
                      <p className="text-lg font-extrabold text-sky-600 tracking-tight">
                        ${order.publicPrice.toFixed(0)} MXN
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
      </CardContent>
    </Card>
  )
}
