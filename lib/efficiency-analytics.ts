import { supabase } from "@/lib/supabase/client"
import { WASTE_LOG_LIST_SELECT_COLUMNS } from "@/lib/supabase"
import { safeAverage, safeNumber, safeRatio } from "@/lib/analytics-safe"
import { computePrepWastePct } from "@/lib/waste-governance"

export type WasteAlertLevel = "ok" | "warning" | "critical"

export interface PainterEfficiencyRow {
  painterName: string
  branchId: string
  branchName: string
  orderCount: number
  wasteSampleCount: number
  avgWastePct: number
  warrantyCount: number
  sandpaperPerPiece: number | null
  processivesPerPiece: number | null
  wasteAlert: WasteAlertLevel
  processDeviation: boolean
}

export interface PainterEfficiencyReport {
  rows: PainterEfficiencyRow[]
  networkAvgWastePct: number
  networkSandpaperPerPiece: number | null
  networkProcessivesPerPiece: number | null
  hasSufficientData: boolean
}

const SANDPAPER_PATTERN = /lija|abrasiv|sand\s*paper|papel\s*lija/i
const PROCESS_DEVIATION_FACTOR = 1.3
const WASTE_WARNING_OVER_NETWORK = 1.15
const WASTE_CRITICAL_OVER_NETWORK = 1.35
const WASTE_ABSOLUTE_CRITICAL_PCT = 5

function isSandpaperName(name: string): boolean {
  return SANDPAPER_PATTERN.test(name)
}

function normalizePainter(name: string | null | undefined): string {
  const trimmed = name?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : "Sin asignar"
}

function wasteAlertLevel(avgWastePct: number, networkAvg: number): WasteAlertLevel {
  const baseline = Math.max(networkAvg, 0.5)
  if (avgWastePct >= baseline * WASTE_CRITICAL_OVER_NETWORK || avgWastePct > WASTE_ABSOLUTE_CRITICAL_PCT) {
    return "critical"
  }
  if (avgWastePct > baseline * WASTE_WARNING_OVER_NETWORK) {
    return "warning"
  }
  return "ok"
}

export async function fetchPainterEfficiencyMetrics(
  organizationId: string,
  workshopIds: string[],
  branchNames: Record<string, string> = {}
): Promise<PainterEfficiencyReport> {
  if (!organizationId || workshopIds.length === 0) {
    return {
      rows: [],
      networkAvgWastePct: 0,
      networkSandpaperPerPiece: null,
      networkProcessivesPerPiece: null,
      hasSufficientData: false,
    }
  }

  let ordersQuery = supabase
    .from("job_orders")
    .select("id, painter, workshop_id, ot_type")
    .eq("organization_id", organizationId)
    .in("status", ["active", "completed"])

  ordersQuery =
    workshopIds.length === 1
      ? ordersQuery.eq("workshop_id", workshopIds[0]!)
      : ordersQuery.in("workshop_id", workshopIds)

  const { data: orders, error: ordersError } = await ordersQuery
  if (ordersError) throw ordersError

  const orderRows = orders ?? []
  if (orderRows.length === 0) {
    return {
      rows: [],
      networkAvgWastePct: 0,
      networkSandpaperPerPiece: null,
      networkProcessivesPerPiece: null,
      hasSufficientData: false,
    }
  }

  const orderIds = orderRows.map((o) => o.id)
  const orderMeta = new Map(
    orderRows.map((o) => {
      const otType = String((o as { ot_type?: string }).ot_type ?? "").toUpperCase()
      return [
        o.id,
        {
          painter: normalizePainter(o.painter),
          branchId: o.workshop_id,
          branchName: branchNames[o.workshop_id] ?? "Sede",
          isRework: otType === "RETRABAJO",
        },
      ] as const
    })
  )

  let wasteQuery = supabase
    .from("waste_logs")
    .select(WASTE_LOG_LIST_SELECT_COLUMNS)
    .eq("organization_id", organizationId)
  wasteQuery =
    workshopIds.length === 1
      ? wasteQuery.eq("workshop_id", workshopIds[0]!)
      : wasteQuery.in("workshop_id", workshopIds)

  const [wasteRes, piecesRes, procRes] = await Promise.all([
    wasteQuery,
    supabase
      .from("job_order_pieces")
      .select("job_order_id, quantity")
      .eq("organization_id", organizationId)
      .in("job_order_id", orderIds),
    supabase
      .from("job_order_processives")
      .select("job_order_id, name, qty")
      .eq("organization_id", organizationId)
      .in("job_order_id", orderIds),
  ])

  if (wasteRes.error) throw wasteRes.error
  if (piecesRes.error) throw piecesRes.error
  if (procRes.error) throw procRes.error

  const piecesByOrder = new Map<string, number>()
  for (const piece of piecesRes.data ?? []) {
    const prev = piecesByOrder.get(piece.job_order_id) ?? 0
    piecesByOrder.set(piece.job_order_id, prev + safeNumber(piece.quantity))
  }

  type Agg = {
    painterName: string
    branchId: string
    branchName: string
    orderIds: Set<string>
    warrantyOrderIds: Set<string>
    wastePcts: number[]
    sandpaperQty: number
    processivesQty: number
    pieceCount: number
  }

  const byPainterBranch = new Map<string, Agg>()

  const bucketKey = (painter: string, branchId: string) => `${branchId}::${painter.toLowerCase()}`

  const ensureAgg = (painter: string, branchId: string) => {
    const key = bucketKey(painter, branchId)
    let agg = byPainterBranch.get(key)
    if (!agg) {
      agg = {
        painterName: painter,
        branchId,
        branchName: branchNames[branchId] ?? "Sede",
        orderIds: new Set(),
        warrantyOrderIds: new Set(),
        wastePcts: [],
        sandpaperQty: 0,
        processivesQty: 0,
        pieceCount: 0,
      }
      byPainterBranch.set(key, agg)
    }
    return agg
  }

  for (const [orderId, meta] of orderMeta) {
    if (!meta.isRework) continue
    const agg = ensureAgg(meta.painter, meta.branchId)
    agg.warrantyOrderIds.add(orderId)
    agg.orderIds.add(orderId)
  }

  for (const log of wasteRes.data ?? []) {
    const meta = orderMeta.get(log.job_order_id)
    if (!meta) continue
    const agg = ensureAgg(meta.painter, meta.branchId)
    agg.orderIds.add(log.job_order_id)
    const theoretical = safeNumber(log.theoretical)
    const real = safeNumber(log.real_amount)
    agg.wastePcts.push(computePrepWastePct(theoretical, real))
  }

  for (const proc of procRes.data ?? []) {
    const meta = orderMeta.get(proc.job_order_id)
    if (!meta) continue
    const agg = ensureAgg(meta.painter, meta.branchId)
    agg.orderIds.add(proc.job_order_id)
    const qty = safeNumber(proc.qty)
    agg.processivesQty += qty
    if (isSandpaperName(proc.name)) {
      agg.sandpaperQty += qty
    }
  }

  for (const [orderId, meta] of orderMeta) {
    const pieces = piecesByOrder.get(orderId) ?? 0
    if (pieces <= 0) continue
    const agg = ensureAgg(meta.painter, meta.branchId)
    agg.pieceCount += pieces
  }

  const draftRows: Omit<PainterEfficiencyRow, "wasteAlert" | "processDeviation">[] = []

  for (const agg of byPainterBranch.values()) {
    if (agg.wastePcts.length === 0 && agg.processivesQty === 0 && agg.warrantyOrderIds.size === 0) continue

    const avgWastePct = safeAverage(agg.wastePcts)

    const sandpaperPerPiece =
      agg.pieceCount > 0 && agg.sandpaperQty > 0 ? safeRatio(agg.sandpaperQty, agg.pieceCount) : null

    const processivesPerPiece =
      agg.pieceCount > 0 && agg.processivesQty > 0 ? safeRatio(agg.processivesQty, agg.pieceCount) : null

    draftRows.push({
      painterName: agg.painterName,
      branchId: agg.branchId,
      branchName: agg.branchName,
      orderCount: agg.orderIds.size,
      wasteSampleCount: agg.wastePcts.length,
      avgWastePct,
      warrantyCount: agg.warrantyOrderIds.size,
      sandpaperPerPiece,
      processivesPerPiece,
    })
  }

  const wasteRows = draftRows.filter((r) => r.wasteSampleCount > 0)
  const networkAvgWastePct = safeAverage(wasteRows.map((r) => r.avgWastePct))

  const sandpaperValues = draftRows
    .map((r) => r.sandpaperPerPiece)
    .filter((v): v is number => v !== null && v > 0)
  const networkSandpaperPerPiece =
    sandpaperValues.length > 0 ? safeAverage(sandpaperValues) : null

  const processiveValues = draftRows
    .map((r) => r.processivesPerPiece)
    .filter((v): v is number => v !== null && v > 0)
  const networkProcessivesPerPiece =
    processiveValues.length > 0 ? safeAverage(processiveValues) : null

  const rows: PainterEfficiencyRow[] = draftRows
    .map((row) => ({
      ...row,
      wasteAlert: row.wasteSampleCount > 0 ? wasteAlertLevel(row.avgWastePct, networkAvgWastePct) : "ok",
      processDeviation:
        row.processivesPerPiece !== null &&
        networkProcessivesPerPiece !== null &&
        row.processivesPerPiece > networkProcessivesPerPiece * PROCESS_DEVIATION_FACTOR,
    }))
    .sort((a, b) => b.avgWastePct - a.avgWastePct)

  const hasSufficientData =
    (wasteRes.data?.length ?? 0) > 0 ||
    (procRes.data?.length ?? 0) > 0 ||
    orderRows.some((o) => String((o as { ot_type?: string }).ot_type ?? "").toUpperCase() === "RETRABAJO")

  return {
    rows,
    networkAvgWastePct,
    networkSandpaperPerPiece,
    networkProcessivesPerPiece,
    hasSufficientData,
  }
}
