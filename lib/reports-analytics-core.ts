import type { SupabaseClient } from "@supabase/supabase-js"
import { safeAverage, safeNumber, safePercent, safeRatio } from "@/lib/analytics-safe"
import { computePrepWastePct } from "@/lib/waste-governance"
import type { SupplyType } from "@/lib/supply-types"
import type { ReportDateRange } from "@/lib/reports-analytics"
import { formatReportPeriod } from "@/lib/reports-analytics"

type OrderRow = {
  id: string
  order_num: string
  plates: string
  brand: string
  line: string
  year: string
  painter: string
  created_at: string
  formula_name: string | null
  snapshot: { closedAt?: string } | null
  ot_type?: string
}

type MixLineRow = {
  job_order_id: string
  product_code: string
  description: string
  unit: string
  actual_qty: number | string
  theoretical_qty: number | string
  mixing_ratio: string | null
  supply_type: SupplyType | null
  line_subtotal: number | string
}

type ProcessiveRow = {
  job_order_id: string
  name: string
  qty: number | string
  unit: string
  cost_per_unit: number | string
  supply_type: SupplyType | null
  line_subtotal: number | string
}

type WasteRow = {
  job_order_id: string
  theoretical: number | string
  real_amount: number | string
}

function orderReferenceDate(row: OrderRow): string {
  return (row.snapshot?.closedAt ?? row.created_at).slice(0, 10)
}

function filterOrdersByRange(orders: OrderRow[], range: ReportDateRange): OrderRow[] {
  return orders.filter((o) => {
    const d = orderReferenceDate(o)
    return d >= range.from && d <= range.to
  })
}

function lineSubtotal(value: number | string | null | undefined, fallback = 0): number {
  const n = Number(value)
  if (Number.isFinite(n)) return n
  return Number.isFinite(fallback) ? fallback : 0
}

function sumCostsForOrder(
  orderId: string,
  mixByOrder: Map<string, MixLineRow[]>,
  procByOrder: Map<string, ProcessiveRow[]>,
  supplyType: SupplyType
): number {
  let total = 0
  for (const line of mixByOrder.get(orderId) ?? []) {
    const st = line.supply_type ?? "SISTEMA_PRINCIPAL"
    if (st === supplyType) {
      total += lineSubtotal(line.line_subtotal)
    }
  }
  for (const proc of procByOrder.get(orderId) ?? []) {
    const st = proc.supply_type ?? "COMPLEMENTARIOS_ALIADOS"
    if (st === supplyType) {
      total += lineSubtotal(
        proc.line_subtotal,
        safeNumber(proc.qty) * safeNumber(proc.cost_per_unit)
      )
    }
  }
  return total
}

async function loadReportContext(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
) {
  if (workshopIds.length === 0) {
    return {
      orders: [] as OrderRow[],
      mixByOrder: new Map<string, MixLineRow[]>(),
      procByOrder: new Map<string, ProcessiveRow[]>(),
      wasteByOrder: new Map<string, WasteRow[]>(),
    }
  }

  const { data: orderRows, error: ordersError } = await db
    .from("job_orders")
    .select(
      "id, order_num, plates, brand, line, year, painter, created_at, formula_name, snapshot, ot_type"
    )
    .eq("organization_id", organizationId)
    .in("workshop_id", workshopIds)
    .eq("status", "completed")

  if (ordersError) throw ordersError

  const orders = filterOrdersByRange((orderRows ?? []) as OrderRow[], range)
  const orderIds = orders.map((o) => o.id)

  if (orderIds.length === 0) {
    return {
      orders,
      mixByOrder: new Map<string, MixLineRow[]>(),
      procByOrder: new Map<string, ProcessiveRow[]>(),
      wasteByOrder: new Map<string, WasteRow[]>(),
    }
  }

  const [mixRes, procRes, wasteRes] = await Promise.all([
    db.from("job_order_mix_lines").select("*").in("job_order_id", orderIds),
    db.from("job_order_processives").select("*").in("job_order_id", orderIds),
    db
      .from("waste_logs")
      .select("job_order_id, theoretical, real_amount")
      .in("job_order_id", orderIds),
  ])

  if (mixRes.error) throw mixRes.error
  if (procRes.error) throw procRes.error
  if (wasteRes.error) throw wasteRes.error

  const mixByOrder = new Map<string, MixLineRow[]>()
  for (const row of (mixRes.data ?? []) as MixLineRow[]) {
    const list = mixByOrder.get(row.job_order_id) ?? []
    list.push(row)
    mixByOrder.set(row.job_order_id, list)
  }

  const procByOrder = new Map<string, ProcessiveRow[]>()
  for (const row of (procRes.data ?? []) as ProcessiveRow[]) {
    const list = procByOrder.get(row.job_order_id) ?? []
    list.push(row)
    procByOrder.set(row.job_order_id, list)
  }

  const wasteByOrder = new Map<string, WasteRow[]>()
  for (const row of (wasteRes.data ?? []) as WasteRow[]) {
    const list = wasteByOrder.get(row.job_order_id) ?? []
    list.push(row)
    wasteByOrder.set(row.job_order_id, list)
  }

  return { orders, mixByOrder, procByOrder, wasteByOrder }
}

export interface VehicleCostReportRow {
  orderNum: string
  plates: string
  model: string
  painter: string
  paintCost: number
  auxiliaryCost: number
  totalCost: number
  closedAt: string
}

export interface VehicleCostReport {
  rows: VehicleCostReportRow[]
  avgCostPerOrder: number
  periodLabel: string
}

export async function fetchVehicleCostReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<VehicleCostReport> {
  const { orders, mixByOrder, procByOrder } = await loadReportContext(
    db,
    organizationId,
    workshopIds,
    range
  )

  const rows: VehicleCostReportRow[] = orders.map((o) => {
    const paintCost = sumCostsForOrder(o.id, mixByOrder, procByOrder, "SISTEMA_PRINCIPAL")
    const auxiliaryCost = sumCostsForOrder(
      o.id,
      mixByOrder,
      procByOrder,
      "COMPLEMENTARIOS_ALIADOS"
    )
    return {
      orderNum: o.order_num,
      plates: o.plates || "—",
      model: `${o.brand} ${o.line} ${o.year}`.trim(),
      painter: o.painter?.trim() || "Sin asignar",
      paintCost,
      auxiliaryCost,
      totalCost: paintCost + auxiliaryCost,
      closedAt: orderReferenceDate(o),
    }
  })

  rows.sort((a, b) => b.closedAt.localeCompare(a.closedAt))

  const avgCostPerOrder = safeAverage(rows.map((r) => r.totalCost))

  return {
    rows,
    avgCostPerOrder,
    periodLabel: formatReportPeriod(range),
  }
}

export interface PainterPerformanceRow {
  painterName: string
  vehiclesWorked: number
  paintSpend: number
  auxiliarySpend: number
  avgWastePct: number
  reworkCount: number
  reworkIndexPct: number
}

export interface PainterPerformanceReport {
  rows: PainterPerformanceRow[]
  periodLabel: string
}

function normalizePainter(name: string | null | undefined): string {
  const trimmed = name?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : "Sin asignar"
}

export async function fetchPainterPerformanceReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<PainterPerformanceReport> {
  const { orders, mixByOrder, procByOrder, wasteByOrder } = await loadReportContext(
    db,
    organizationId,
    workshopIds,
    range
  )

  type Agg = {
    vehiclesWorked: number
    paintSpend: number
    auxiliarySpend: number
    wastePcts: number[]
    reworkCount: number
  }

  const byPainter = new Map<string, Agg>()

  const ensure = (name: string): Agg => {
    let agg = byPainter.get(name)
    if (!agg) {
      agg = {
        vehiclesWorked: 0,
        paintSpend: 0,
        auxiliarySpend: 0,
        wastePcts: [],
        reworkCount: 0,
      }
      byPainter.set(name, agg)
    }
    return agg
  }

  for (const o of orders) {
    const painter = normalizePainter(o.painter)
    const agg = ensure(painter)
    agg.vehiclesWorked += 1
    agg.paintSpend += sumCostsForOrder(o.id, mixByOrder, procByOrder, "SISTEMA_PRINCIPAL")
    agg.auxiliarySpend += sumCostsForOrder(
      o.id,
      mixByOrder,
      procByOrder,
      "COMPLEMENTARIOS_ALIADOS"
    )
    const otType = String((o as OrderRow & { ot_type?: string }).ot_type ?? "").toUpperCase()
    if (otType === "RETRABAJO") agg.reworkCount += 1

    for (const w of wasteByOrder.get(o.id) ?? []) {
      agg.wastePcts.push(
        computePrepWastePct(safeNumber(w.theoretical), safeNumber(w.real_amount))
      )
    }
  }

  const rows: PainterPerformanceRow[] = Array.from(byPainter.entries())
    .map(([painterName, agg]) => ({
      painterName,
      vehiclesWorked: agg.vehiclesWorked,
      paintSpend: agg.paintSpend,
      auxiliarySpend: agg.auxiliarySpend,
      avgWastePct: safeAverage(agg.wastePcts),
      reworkCount: agg.reworkCount,
      reworkIndexPct: safePercent(agg.reworkCount, agg.vehiclesWorked),
    }))
    .sort((a, b) => b.paintSpend - a.paintSpend)

  return {
    rows,
    periodLabel: formatReportPeriod(range),
  }
}

export interface MixedProductRow {
  date: string
  orderNum: string
  formulaName: string
  productCode: string
  description: string
  mixingRatio: string
  actualQty: number
  unit: string
  cost: number
  supplyType: SupplyType
}

export interface MixedProductsReport {
  rows: MixedProductRow[]
  periodLabel: string
}

export async function fetchMixedProductsReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<MixedProductsReport> {
  const { orders, mixByOrder } = await loadReportContext(db, organizationId, workshopIds, range)

  const orderMeta = new Map(
    orders.map((o) => [
      o.id,
      {
        orderNum: o.order_num,
        formulaName: o.formula_name ?? "—",
        date: orderReferenceDate(o),
      },
    ])
  )

  const rows: MixedProductRow[] = []

  for (const [orderId, lines] of mixByOrder) {
    const meta = orderMeta.get(orderId)
    if (!meta) continue
    for (const line of lines) {
      rows.push({
        date: meta.date,
        orderNum: meta.orderNum,
        formulaName: meta.formulaName,
        productCode: line.product_code,
        description: line.description,
        mixingRatio: line.mixing_ratio?.trim() || "—",
        actualQty: Number(line.actual_qty ?? line.theoretical_qty ?? 0),
        unit: line.unit,
        cost: lineSubtotal(line.line_subtotal),
        supplyType: line.supply_type ?? "SISTEMA_PRINCIPAL",
      })
    }
  }

  rows.sort((a, b) => b.date.localeCompare(a.date) || a.orderNum.localeCompare(b.orderNum))

  return {
    rows,
    periodLabel: formatReportPeriod(range),
  }
}

export interface WasteAuditRow {
  date: string
  orderNum: string
  painter: string
  formulaName: string
  theoretical: number
  realPrepared: number
  wasteAmount: number
  wastePct: number
  moneyLost: number
}

export interface WasteAuditReport {
  rows: WasteAuditRow[]
  totalMoneyLost: number
  periodLabel: string
}

export async function fetchWasteAuditReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<WasteAuditReport> {
  if (workshopIds.length === 0) {
    return { rows: [], totalMoneyLost: 0, periodLabel: formatReportPeriod(range) }
  }

  const fromIso = `${range.from}T00:00:00.000Z`
  const toIso = `${range.to}T23:59:59.999Z`

  const { data: wasteRows, error: wasteError } = await db
    .from("waste_logs")
    .select("job_order_id, order_num, theoretical, real_amount, waste_amount, created_at")
    .eq("organization_id", organizationId)
    .in("workshop_id", workshopIds)
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .order("created_at", { ascending: false })

  if (wasteError) throw wasteError
  if (!wasteRows?.length) {
    return { rows: [], totalMoneyLost: 0, periodLabel: formatReportPeriod(range) }
  }

  const orderIds = [...new Set(wasteRows.map((w) => w.job_order_id))]
  const [ordersRes, mixRes] = await Promise.all([
    db.from("job_orders").select("id, painter, formula_name").in("id", orderIds),
    db.from("job_order_mix_lines").select("*").in("job_order_id", orderIds),
  ])

  if (ordersRes.error) throw ordersRes.error
  if (mixRes.error) throw mixRes.error

  const orderMeta = new Map(
    (ordersRes.data ?? []).map((o) => [
      o.id,
      { painter: o.painter ?? "Sin asignar", formulaName: o.formula_name ?? "—" },
    ])
  )

  const paintCostByOrder = new Map<string, number>()
  for (const line of (mixRes.data ?? []) as MixLineRow[]) {
    const st = line.supply_type ?? "SISTEMA_PRINCIPAL"
    if (st !== "SISTEMA_PRINCIPAL") continue
    paintCostByOrder.set(
      line.job_order_id,
      (paintCostByOrder.get(line.job_order_id) ?? 0) + lineSubtotal(line.line_subtotal)
    )
  }

  const rows: WasteAuditRow[] = wasteRows.map((w) => {
    const meta = orderMeta.get(w.job_order_id)
    const theoretical = safeNumber(w.theoretical)
    const realPrepared = safeNumber(w.real_amount)
    const wasteAmount = safeNumber(w.waste_amount)
    const paintCost = paintCostByOrder.get(w.job_order_id) ?? 0
    const moneyLost =
      realPrepared > 0 && wasteAmount > 0 ? safeRatio(wasteAmount, realPrepared) * paintCost : 0
    return {
      date: w.created_at.slice(0, 10),
      orderNum: w.order_num,
      painter: meta?.painter?.trim() || "Sin asignar",
      formulaName: meta?.formulaName ?? "—",
      theoretical,
      realPrepared,
      wasteAmount,
      wastePct: computePrepWastePct(theoretical, realPrepared),
      moneyLost,
    }
  })

  const totalMoneyLost = rows.reduce((acc, r) => acc + r.moneyLost, 0)

  return { rows, totalMoneyLost, periodLabel: formatReportPeriod(range) }
}

export interface ReworkQualityRow {
  date: string
  orderNum: string
  plates: string
  model: string
  painter: string
  paintCost: number
  auxiliaryCost: number
  totalCost: number
}

export interface ReworkQualityReport {
  rows: ReworkQualityRow[]
  totalExtraCost: number
  reworkCount: number
  periodLabel: string
}

async function loadReworkOrdersInRange(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
) {
  if (workshopIds.length === 0) {
    return {
      orders: [] as OrderRow[],
      mixByOrder: new Map<string, MixLineRow[]>(),
      procByOrder: new Map<string, ProcessiveRow[]>(),
    }
  }

  const { data: orderRows, error } = await db
    .from("job_orders")
    .select("id, order_num, plates, brand, line, year, painter, created_at, snapshot, ot_type")
    .eq("organization_id", organizationId)
    .in("workshop_id", workshopIds)
    .in("status", ["active", "completed"])

  if (error) throw error

  const orders = (orderRows ?? []).filter((o) => {
    const otType = String((o as OrderRow & { ot_type?: string }).ot_type ?? "").toUpperCase()
    if (otType !== "RETRABAJO") return false
    return filterOrdersByRange([o as OrderRow], range).length > 0
  }) as OrderRow[]

  const orderIds = orders.map((o) => o.id)
  if (orderIds.length === 0) {
    return { orders, mixByOrder: new Map<string, MixLineRow[]>(), procByOrder: new Map<string, ProcessiveRow[]>() }
  }

  const [mixRes, procRes] = await Promise.all([
    db.from("job_order_mix_lines").select("*").in("job_order_id", orderIds),
    db.from("job_order_processives").select("*").in("job_order_id", orderIds),
  ])

  if (mixRes.error) throw mixRes.error
  if (procRes.error) throw procRes.error

  const mixByOrder = new Map<string, MixLineRow[]>()
  for (const row of (mixRes.data ?? []) as MixLineRow[]) {
    const list = mixByOrder.get(row.job_order_id) ?? []
    list.push(row)
    mixByOrder.set(row.job_order_id, list)
  }

  const procByOrder = new Map<string, ProcessiveRow[]>()
  for (const row of (procRes.data ?? []) as ProcessiveRow[]) {
    const list = procByOrder.get(row.job_order_id) ?? []
    list.push(row)
    procByOrder.set(row.job_order_id, list)
  }

  return { orders, mixByOrder, procByOrder }
}

export async function fetchReworkQualityReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<ReworkQualityReport> {
  const { orders, mixByOrder, procByOrder } = await loadReworkOrdersInRange(
    db,
    organizationId,
    workshopIds,
    range
  )

  const rows: ReworkQualityRow[] = orders.map((o) => {
    const paintCost = sumCostsForOrder(o.id, mixByOrder, procByOrder, "SISTEMA_PRINCIPAL")
    const auxiliaryCost = sumCostsForOrder(
      o.id,
      mixByOrder,
      procByOrder,
      "COMPLEMENTARIOS_ALIADOS"
    )
    return {
      date: orderReferenceDate(o),
      orderNum: o.order_num,
      plates: o.plates || "—",
      model: `${o.brand} ${o.line} ${o.year}`.trim(),
      painter: o.painter?.trim() || "Sin asignar",
      paintCost,
      auxiliaryCost,
      totalCost: paintCost + auxiliaryCost,
    }
  })

  rows.sort((a, b) => b.date.localeCompare(a.date))
  const totalExtraCost = rows.reduce((acc, r) => acc + r.totalCost, 0)

  return {
    rows,
    totalExtraCost,
    reworkCount: rows.length,
    periodLabel: formatReportPeriod(range),
  }
}

export interface InventoryMovementReportRow {
  date: string
  time: string
  productName: string
  productCode: string
  direction: "in" | "out"
  quantity: number
  unit: string
  reason: string
  userName: string
}

export interface InventoryMovementReport {
  rows: InventoryMovementReportRow[]
  periodLabel: string
}

const SYSTEM_MOVEMENT_PATTERN =
  /reserva wizard|cleanup|liberación reserva|edición ot|cancelar edición|confirmación ot/i

function isManualInventoryMovement(jobOrderId: string | null, reason: string | null): boolean {
  if (reason?.startsWith("Auditoría:")) return true
  if (jobOrderId) return false
  if (!reason?.trim()) return true
  return !SYSTEM_MOVEMENT_PATTERN.test(reason)
}

export async function fetchInventoryMovementsReport(
  db: SupabaseClient,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<InventoryMovementReport> {
  if (workshopIds.length === 0) {
    return { rows: [], periodLabel: formatReportPeriod(range) }
  }

  const fromIso = `${range.from}T00:00:00.000Z`
  const toIso = `${range.to}T23:59:59.999Z`

  const { data: movements, error } = await db
    .from("inventory_movements")
    .select(
      "id, inventory_item_id, direction, quantity, unit, reason, created_at, created_by, job_order_id"
    )
    .eq("organization_id", organizationId)
    .in("workshop_id", workshopIds)
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .order("created_at", { ascending: false })

  if (error) throw error

  const manual = (movements ?? []).filter((m) =>
    isManualInventoryMovement(m.job_order_id, m.reason)
  )

  if (manual.length === 0) {
    return { rows: [], periodLabel: formatReportPeriod(range) }
  }

  const itemIds = [...new Set(manual.map((m) => m.inventory_item_id))]
  const userIds = [...new Set(manual.map((m) => m.created_by).filter(Boolean))] as string[]

  const [itemsRes, profilesRes] = await Promise.all([
    db.from("inventory_items").select("id, name, product_code").in("id", itemIds),
    userIds.length > 0
      ? db.from("profiles").select("id, display_name").in("id", userIds)
      : Promise.resolve({ data: [] as { id: string; display_name: string }[], error: null }),
  ])

  if (itemsRes.error) throw itemsRes.error
  if (profilesRes.error) throw profilesRes.error

  const itemMap = new Map(
    (itemsRes.data ?? []).map((i) => [i.id, { name: i.name, code: i.product_code ?? "—" }])
  )
  const profileMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.display_name || "Usuario"])
  )

  const rows: InventoryMovementReportRow[] = manual.map((m) => {
    const item = itemMap.get(m.inventory_item_id)
    const created = new Date(m.created_at)
    return {
      date: m.created_at.slice(0, 10),
      time: created.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }),
      productName: item?.name ?? "Producto",
      productCode: item?.code ?? "—",
      direction: m.direction as "in" | "out",
      quantity: Number(m.quantity),
      unit: m.unit,
      reason: m.reason?.trim() || "Ajuste manual",
      userName: m.created_by ? profileMap.get(m.created_by) ?? "Usuario" : "Sistema",
    }
  })

  return { rows, periodLabel: formatReportPeriod(range) }
}
