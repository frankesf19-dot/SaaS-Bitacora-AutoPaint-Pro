import type { SerializedEvidenceStateMap } from "@/lib/evidence-types"
import type { InventoryMovementLine } from "@/lib/inventory-store"
import { persistInventoryMovements } from "@/lib/inventory-store"
import type { InventoryItem } from "@/lib/inventory-store"
import type { OrderSummaryLine } from "@/lib/order-summary"
import type { JobOrderType, SupplyType } from "@/lib/supply-types"
import { supabase } from "@/lib/supabase/client"
import { mapJobOrderRow, toInventoryUnit } from "@/lib/supabase/mappers"
import { PROFILE_SELECT_COLUMNS, JOB_ORDER_LIST_SELECT_COLUMNS, WASTE_LOG_LIST_SELECT_COLUMNS } from "@/lib/supabase"
import { canCloseOrderWithWaste } from "@/lib/waste-governance"
import {
  formatSupabaseError,
  isMissingColumnError,
  isProfileUuid,
  optionalTextToNull,
  resolveJobOrderAssignedTo,
} from "@/lib/job-order-payload"

export interface CriticalWasteApproval {
  approved: boolean
  approvedAt: string
  approvedBy: string
  wastePct: number
  note?: string
}

export interface JobOrderSnapshot {
  orderNum: string
  otType: JobOrderType
  client: string
  serviceSource: string
  advisorConsultant: string
  piramide: string
  brand: string
  line: string
  year: string
  vin?: string
  plates: string
  colorCode: string
  colorName: string
  painter: string
  toneVariant?: string
  pieces: Array<{ label: string; quantity: number; mode: "internal" | "external" | "both" | "fading" }>
  processives: Array<{ name: string; qty: number; unit: string; costPerUnit: number; supplyType?: SupplyType; lineSubtotal?: number }>
  formulaCode?: string
  summaryLines?: OrderSummaryLine[]
  criticalWasteApproval?: CriticalWasteApproval
  closedAt?: string
  closedBy?: string
}

export interface SavedWorkOrder {
  id: string
  orderNum: string
  company_id: string
  branchId?: string
  assignedOperatorId?: string
  status: "active" | "cancelled" | "draft" | "completed"
  vehicleLabel: string
  formulaId: string
  formulaName: string
  targetWeight: number
  realPrepared: number
  suggestedPrice: number
  confirmedAt?: string | null
  otType?: JobOrderType
  serviceSource?: string
  advisorConsultant?: string
  lines: InventoryMovementLine[]
  mixPersistLines?: Array<{
    productCode: string
    description: string
    unit: string
    costPerUnit: number
    theoreticalQty: number
    actualQty: number
    mixingRatio: string | null
    supplyType: SupplyType
    lineSubtotal: number
  }>
  createdAt: string
  snapshot?: JobOrderSnapshot
  draftWizard?: {
    step: number
    vehicle?: Record<string, string | undefined>
    mix?: {
      formulaId?: string
      targetWeight?: number
      appliedWeight?: number
      realPrepared?: number
    }
    pieces?: Array<{ label: string; quantity: number; mode: "internal" | "external" | "both" | "fading" }>
    processives?: Array<{ name: string; qty: number; unit: string; costPerUnit: number; inventoryId?: string }>
    mixRows?: Array<{ productCode: string; description: string; unit: string; costPerUnit: number; theoreticalQty: number }>
    mixOtAdjusted?: boolean
    evidence?: SerializedEvidenceStateMap
  }
}

export interface WasteLogEntry {
  id: string
  company_id: string
  orderId: string
  orderNum: string
  formulaId: string
  theoretical: number
  real: number
  waste: number
  reason: "Merma por Preparación"
  createdAt: string
}

export interface PersistJobOrderInput {
  /** Ignorado en escritura; la org se resuelve desde public.profiles del userId. */
  organizationId?: string
  workshopId: string
  userId?: string
  order: SavedWorkOrder
  inventoryItems: InventoryItem[]
  inventoryLinesIn?: InventoryMovementLine[]
  inventoryLinesOut?: InventoryMovementLine[]
  waste?: {
    theoretical: number
    real: number
    waste: number
  }
  /** Si true, no borra ni reescribe job_order_mix_lines (p. ej. borrador en pasos 1–2). */
  skipMixLinesUpdate?: boolean
}

export interface WorkOrderSearchHit {
  workshopId: string
  orderId: string
  orderNum: string
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[%_,\\]/g, " ").trim()
}

export async function searchWorkOrders(
  organizationId: string,
  workshopIds: string[],
  query: string
): Promise<WorkOrderSearchHit[]> {
  const q = query.trim()
  if (!q || workshopIds.length === 0) return []

  const pattern = `%${escapeIlikePattern(q)}%`
  const { data, error } = await supabase
    .from("job_orders")
    .select("id, order_num, workshop_id")
    .eq("organization_id", organizationId)
    .in("workshop_id", workshopIds)
    .or(
      [
        `order_num.ilike.${pattern}`,
        `plates.ilike.${pattern}`,
        `vin.ilike.${pattern}`,
        `vehicle_label.ilike.${pattern}`,
        `client.ilike.${pattern}`,
        `painter.ilike.${pattern}`,
        `color_code.ilike.${pattern}`,
        `color_name.ilike.${pattern}`,
      ].join(",")
    )
    .order("created_at", { ascending: false })
    .limit(25)

  if (error) throw error

  return (data ?? []).map((row) => ({
    workshopId: row.workshop_id as string,
    orderId: row.id as string,
    orderNum: row.order_num as string,
  }))
}

export type FetchWorkOrdersOptions = {
  /** Si se indica, la org se resuelve desde public.profiles (ignora hints obsoletos del cliente). */
  userId?: string
}

type MixLineDbRow = {
  job_order_id: string
  [key: string]: unknown
}

/** Lectura de mezcla: RPC operacional (RLS financiero) con fallback directo pre-migración. */
async function fetchMixLinesForOrders(
  orderIds: string[]
): Promise<{ data: MixLineDbRow[] | null; error: Error | null }> {
  if (orderIds.length === 0) {
    return { data: [], error: null }
  }

  const rpc = await supabase.rpc("get_job_order_mix_lines_operational", {
    p_order_ids: orderIds,
  })

  if (!rpc.error && rpc.data) {
    return { data: rpc.data as MixLineDbRow[], error: null }
  }

  const direct = await supabase
    .from("job_order_mix_lines")
    .select("*")
    .in("job_order_id", orderIds)

  if (direct.error) {
    return { data: null, error: direct.error }
  }
  return { data: (direct.data ?? []) as MixLineDbRow[], error: null }
}

export async function fetchWorkOrders(
  organizationId: string,
  workshopId: string,
  options?: FetchWorkOrdersOptions
): Promise<SavedWorkOrder[]> {
  const resolvedOrgId =
    options?.userId && isProfileUuid(options.userId)
      ? await resolveProfileOrganizationId(options.userId, organizationId)
      : organizationId

  const { data: orders, error } = await supabase
    .from("job_orders")
    .select(JOB_ORDER_LIST_SELECT_COLUMNS)
    .eq("organization_id", resolvedOrgId)
    .eq("workshop_id", workshopId)
    .in("status", ["draft", "active", "completed", "cancelled"])
    .order("created_at", { ascending: false })

  if (error) throw error
  if (!orders?.length) return []

  const orderIds = orders.map((o) => o.id)

  const [piecesRes, mixRes, procRes] = await Promise.all([
    supabase.from("job_order_pieces").select("*").eq("organization_id", resolvedOrgId).in("job_order_id", orderIds),
    fetchMixLinesForOrders(orderIds),
    supabase.from("job_order_processives").select("*").eq("organization_id", resolvedOrgId).in("job_order_id", orderIds),
  ])

  if (piecesRes.error) throw piecesRes.error
  if (procRes.error) throw procRes.error

  if (mixRes.error) throw mixRes.error

  return orders.map((row) =>
    mapJobOrderRow(
      row,
      (piecesRes.data ?? []).filter((p) => p.job_order_id === row.id),
      (mixRes.data ?? []).filter((m) => m.job_order_id === row.id),
      (procRes.data ?? []).filter((p) => p.job_order_id === row.id)
    )
  )
}

export { formatSupabaseError } from "@/lib/job-order-payload"

/** UUID de organización del perfil autenticado (fuente de verdad; ignora hints del cliente). */
export async function resolveProfileOrganizationId(
  userId: string,
  _hintedOrgId?: string
): Promise<string> {
  if (!isProfileUuid(userId)) {
    throw new Error("Sesión inválida: no se pudo identificar al usuario.")
  }

  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_SELECT_COLUMNS)
    .eq("id", userId)
    .maybeSingle()

  if (error) throw error

  const profileOrgId = data?.organization_id
  if (!profileOrgId || !isProfileUuid(profileOrgId)) {
    throw new Error("El perfil no tiene una organización válida asignada.")
  }

  return profileOrgId
}

async function resolveSessionOrganizationId(
  userId: string | undefined,
  hintedOrgId?: string
): Promise<string> {
  if (!userId || !isProfileUuid(userId)) {
    throw new Error("Sesión inválida: no se pudo identificar al usuario.")
  }
  return resolveProfileOrganizationId(userId, hintedOrgId)
}

async function resolvePersistedOrderId(
  organizationId: string,
  workshopId: string,
  order: SavedWorkOrder
): Promise<{ orderId: string; existsInDb: boolean }> {
  let orderId = order.id
  let existsInDb = false

  if (isProfileUuid(orderId)) {
    const { data, error } = await supabase
      .from("job_orders")
      .select("id")
      .eq("id", orderId)
      .eq("organization_id", organizationId)
      .maybeSingle()
    if (error) throw error
    existsInDb = data?.id === orderId
  }

  const orderNum = order.orderNum?.trim()
  if (!existsInDb && orderNum) {
    const { data, error } = await supabase
      .from("job_orders")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("workshop_id", workshopId)
      .eq("order_num", orderNum)
      .maybeSingle()
    if (error) throw error
    if (data?.id) {
      orderId = data.id as string
      existsInDb = true
    }
  }

  return { orderId, existsInDb }
}

async function insertJobOrderChildRows(
  table: "job_order_pieces" | "job_order_mix_lines" | "job_order_processives",
  rows: Record<string, unknown>[]
): Promise<void> {
  if (rows.length === 0) return
  const { error } = await supabase.from(table).insert(rows)
  if (!error) return

  const optionalCols = ["sort_order", "supply_type", "mixing_ratio", "line_subtotal"] as const
  let pending = rows
  let lastError = error

  for (const col of optionalCols) {
    if (!isMissingColumnError(lastError, col)) break
    pending = pending.map((row) => {
      const next = { ...row }
      delete next[col]
      return next
    })
    const retry = await supabase.from(table).insert(pending)
    if (!retry.error) return
    lastError = retry.error
  }

  throw lastError
}

/** Borrado físico previo a reinsertar hijos — evita filas huérfanas tras sustituciones. */
async function deleteJobOrderChildRows(
  table: "job_order_pieces" | "job_order_mix_lines" | "job_order_processives",
  orderId: string
): Promise<void> {
  const { error } = await supabase.from(table).delete().eq("job_order_id", orderId)
  if (error) throw error
}

export type ReplaceMixLineInput = {
  productCode: string
  description: string
  unit: string
  costPerUnit: number
  theoreticalQty: number
  actualQty: number
  mixingRatio?: string | null
  supplyType?: SupplyType
  lineSubtotal?: number
}

function mixLinesToRpcPayload(lines: ReplaceMixLineInput[]) {
  return lines.map((l, idx) => ({
    product_code: l.productCode,
    description: l.description,
    unit: toInventoryUnit(l.unit),
    cost_per_unit: l.costPerUnit,
    theoretical_qty: l.theoreticalQty,
    actual_qty: l.actualQty,
    mixing_ratio: l.mixingRatio ?? null,
    supply_type: l.supplyType ?? "SISTEMA_PRINCIPAL",
    line_subtotal: l.lineSubtotal ?? l.theoreticalQty * l.costPerUnit,
    sort_order: idx,
  }))
}

/** DELETE + INSERT atómico de job_order_mix_lines vía RPC (fallback cliente si RPC ausente). */
export async function replaceJobOrderMixLines(
  organizationId: string,
  orderId: string,
  lines: ReplaceMixLineInput[],
  options?: { stripDraftMixRows?: boolean }
): Promise<void> {
  const payload = mixLinesToRpcPayload(lines)
  const stripDraftMixRows = options?.stripDraftMixRows ?? true

  const rpc = await supabase.rpc("replace_job_order_mix_lines", {
    p_order_id: orderId,
    p_lines: payload,
    p_strip_draft_mix_rows: stripDraftMixRows,
  })

  if (!rpc.error) return

  const rpcMissing =
    rpc.error.message?.includes("replace_job_order_mix_lines") ||
    rpc.error.code === "PGRST202"

  if (!rpcMissing) throw rpc.error

  await deleteJobOrderChildRows("job_order_mix_lines", orderId)
  if (payload.length > 0) {
    await insertJobOrderChildRows(
      "job_order_mix_lines",
      payload.map((row) => ({
        organization_id: organizationId,
        job_order_id: orderId,
        ...row,
      }))
    )
  }

  if (stripDraftMixRows) {
    const { data: orderRow, error: readError } = await supabase
      .from("job_orders")
      .select("draft_wizard")
      .eq("id", orderId)
      .eq("organization_id", organizationId)
      .maybeSingle()
    if (readError) throw readError
    const draft = orderRow?.draft_wizard as Record<string, unknown> | null
    if (draft && "mixRows" in draft) {
      const { mixRows: _removed, ...rest } = draft
      const { error: updateError } = await supabase
        .from("job_orders")
        .update({ draft_wizard: Object.keys(rest).length > 0 ? rest : null })
        .eq("id", orderId)
        .eq("organization_id", organizationId)
      if (updateError) throw updateError
    }
  }
}

export async function updateJobOrderMixMetadata(
  organizationId: string,
  orderId: string,
  fields: {
    targetWeight?: number
    realPrepared?: number
    formulaId?: string | null
    formulaName?: string | null
  }
): Promise<void> {
  const patch: Record<string, unknown> = {}
  if (fields.targetWeight !== undefined) patch.target_weight = fields.targetWeight
  if (fields.realPrepared !== undefined) patch.real_prepared = fields.realPrepared
  if (fields.formulaId !== undefined) {
    patch.formula_id = fields.formulaId && isProfileUuid(fields.formulaId) ? fields.formulaId : null
  }
  if (fields.formulaName !== undefined) patch.formula_name = fields.formulaName
  if (Object.keys(patch).length === 0) return

  const { error } = await supabase
    .from("job_orders")
    .update(patch)
    .eq("id", orderId)
    .eq("organization_id", organizationId)
  if (error) throw error
}

export async function persistJobOrder(input: PersistJobOrderInput): Promise<SavedWorkOrder> {
  const { workshopId, userId, order } = input
  const organizationId = await resolveSessionOrganizationId(userId, input.organizationId)
  const snap = order.snapshot

  const assignedTo = resolveJobOrderAssignedTo({
    assignedPainterId: order.assignedOperatorId,
    painterName: snap?.painter,
    painterProfiles: [],
    userId,
  })

  const row = {
    organization_id: organizationId,
    workshop_id: workshopId,
    order_num: order.orderNum.trim(),
    status: order.status,
    assigned_to: assignedTo,
    client: snap?.client?.trim() || "",
    piramide: snap?.piramide?.trim() || "",
    ot_type: snap?.otType ?? order.otType ?? "NORMAL",
    service_source: optionalTextToNull(snap?.serviceSource ?? order.serviceSource ?? snap?.client) ?? "",
    advisor_consultant: snap?.advisorConsultant?.trim() || "",
    brand: snap?.brand?.trim() || "",
    line: snap?.line?.trim() || "",
    year: snap?.year?.trim() || "",
    vin: optionalTextToNull(snap?.vin),
    plates: snap?.plates?.trim() || "",
    color_code: snap?.colorCode?.trim() || "",
    color_name: snap?.colorName?.trim() || "",
    painter: snap?.painter?.trim() || "",
    tone_variant: optionalTextToNull(snap?.toneVariant),
    vehicle_size: "Compacto",
    vehicle_label: snap?.brand
      ? `${snap.brand} ${snap.line ?? ""} ${snap.year ?? ""}`.trim()
      : order.vehicleLabel?.trim() || "",
    formula_id: isProfileUuid(order.formulaId) ? order.formulaId : null,
    formula_name: order.formulaName || null,
    formula_code: optionalTextToNull(snap?.formulaCode),
    target_weight: order.targetWeight,
    real_prepared: order.realPrepared,
    suggested_price: order.suggestedPrice,
    snapshot: snap ?? null,
    draft_wizard: order.draftWizard ?? null,
    ...(order.status === "active"
      ? { confirmed_at: order.confirmedAt ?? new Date().toISOString() }
      : order.status === "draft" || order.status === "cancelled"
        ? { confirmed_at: null }
        : {}),
    created_by: isProfileUuid(userId) ? userId : null,
  }

  let { orderId, existsInDb } = await resolvePersistedOrderId(organizationId, workshopId, order)

  if (existsInDb) {
    const { error } = await supabase
      .from("job_orders")
      .update(row)
      .eq("id", orderId)
      .eq("organization_id", organizationId)
    if (error) throw error
  } else {
    const { data, error } = await supabase
      .from("job_orders")
      .insert(row)
      .select("id")
      .single()
    if (error) throw error
    orderId = data.id as string
  }

  await deleteJobOrderChildRows("job_order_pieces", orderId)
  if (!input.skipMixLinesUpdate) {
    await deleteJobOrderChildRows("job_order_mix_lines", orderId)
  }
  await deleteJobOrderChildRows("job_order_processives", orderId)

  if (snap?.pieces?.length) {
    await insertJobOrderChildRows(
      "job_order_pieces",
      snap.pieces.map((p, idx) => ({
        organization_id: organizationId,
        job_order_id: orderId,
        label: p.label,
        quantity: p.quantity,
        mode: p.mode,
        sort_order: idx,
      }))
    )
  }

  if (!input.skipMixLinesUpdate) {
    if (order.mixPersistLines?.length) {
      await insertJobOrderChildRows(
        "job_order_mix_lines",
        order.mixPersistLines.map((l, idx) => ({
          organization_id: organizationId,
          job_order_id: orderId,
          product_code: l.productCode,
          description: l.description,
          unit: toInventoryUnit(l.unit),
          cost_per_unit: l.costPerUnit,
          theoretical_qty: l.theoreticalQty,
          actual_qty: l.actualQty,
          mixing_ratio: l.mixingRatio,
          supply_type: l.supplyType,
          line_subtotal: l.lineSubtotal,
          sort_order: idx,
        }))
      )
    } else if (order.lines.length) {
      await insertJobOrderChildRows(
        "job_order_mix_lines",
        order.lines.map((l, idx) => ({
          organization_id: organizationId,
          job_order_id: orderId,
          product_code: l.productCode,
          description: l.description,
          unit: toInventoryUnit(l.unit),
          cost_per_unit: 0,
          theoretical_qty: l.quantity,
          actual_qty: l.quantity,
          sort_order: idx,
        }))
      )
    }
  }

  if (snap?.processives?.length) {
    await insertJobOrderChildRows(
      "job_order_processives",
      snap.processives.map((p, idx) => ({
        organization_id: organizationId,
        job_order_id: orderId,
        name: p.name,
        qty: p.qty,
        unit: toInventoryUnit(p.unit),
        cost_per_unit: p.costPerUnit,
        supply_type: p.supplyType ?? "COMPLEMENTARIOS_ALIADOS",
        line_subtotal: p.lineSubtotal ?? p.qty * p.costPerUnit,
        sort_order: idx,
      }))
    )
  }

  const consumesInventory = order.status === "active" || order.status === "completed"
  let nextInventory = input.inventoryItems

  if (consumesInventory && input.inventoryLinesIn?.length) {
    nextInventory = await persistInventoryMovements(
      organizationId,
      workshopId,
      nextInventory,
      input.inventoryLinesIn,
      "in",
      { jobOrderId: orderId, reason: "Ajuste OT", userId }
    )
  }

  if (consumesInventory && input.inventoryLinesOut?.length) {
    nextInventory = await persistInventoryMovements(
      organizationId,
      workshopId,
      nextInventory,
      input.inventoryLinesOut,
      "out",
      { jobOrderId: orderId, reason: "Consumo OT", userId }
    )
  }

  if (input.waste && input.waste.waste > 0) {
    await supabase.from("waste_logs").delete().eq("job_order_id", orderId).eq("organization_id", organizationId)
    const { error: wasteError } = await supabase.from("waste_logs").insert({
      organization_id: organizationId,
      workshop_id: workshopId,
      job_order_id: orderId,
      order_num: order.orderNum,
      formula_id: order.formulaId || null,
      theoretical: input.waste.theoretical,
      real_amount: input.waste.real,
      waste_amount: input.waste.waste,
      reason: "Merma por Preparación",
      created_by: userId ?? null,
    })
    if (wasteError) throw wasteError
  }

  const result = (await fetchWorkOrders(organizationId, workshopId)).find((o) => o.id === orderId)
  if (!result) throw new Error("No se pudo recuperar la orden guardada")
  void nextInventory
  return result
}

export async function deleteWorkOrder(
  organizationId: string,
  orderId: string
): Promise<void> {
  const { error } = await supabase
    .from("job_orders")
    .delete()
    .eq("id", orderId)
    .eq("organization_id", organizationId)
  if (error) throw error
}

export async function approveCriticalWaste(
  organizationId: string,
  workshopId: string,
  orderId: string,
  userId: string,
  note?: string
): Promise<SavedWorkOrder> {
  const orders = await fetchWorkOrders(organizationId, workshopId)
  const order = orders.find((o) => o.id === orderId)
  if (!order) throw new Error("Orden no encontrada.")
  if (order.status !== "active") throw new Error("Solo se aprueba merma en OT activas.")

  const gate = canCloseOrderWithWaste({
    targetWeight: order.targetWeight,
    realPrepared: order.realPrepared,
    criticalWasteApproved: false,
  })
  if (!gate.requiresApproval) {
    throw new Error("Esta OT no supera el umbral de merma crítica.")
  }

  const snapshot: JobOrderSnapshot = {
    ...(order.snapshot ?? ({} as JobOrderSnapshot)),
    criticalWasteApproval: {
      approved: true,
      approvedAt: new Date().toISOString(),
      approvedBy: userId,
      wastePct: gate.wastePct,
      note: note?.trim() || undefined,
    },
  }

  const { error } = await supabase
    .from("job_orders")
    .update({ snapshot })
    .eq("id", orderId)
    .eq("organization_id", organizationId)

  if (error) throw error

  const updated = (await fetchWorkOrders(organizationId, workshopId)).find((o) => o.id === orderId)
  if (!updated) throw new Error("No se pudo recuperar la orden actualizada.")
  return updated
}

export async function completeWorkOrder(
  organizationId: string,
  workshopId: string,
  orderId: string,
  userId: string
): Promise<SavedWorkOrder> {
  const orders = await fetchWorkOrders(organizationId, workshopId)
  const order = orders.find((o) => o.id === orderId)
  if (!order) throw new Error("Orden no encontrada.")
  if (order.status !== "active") throw new Error("Solo se pueden cerrar OT activas.")

  const gate = canCloseOrderWithWaste({
    targetWeight: order.targetWeight,
    realPrepared: order.realPrepared,
    criticalWasteApproved: order.snapshot?.criticalWasteApproval?.approved === true,
  })
  if (!gate.allowed) {
    throw new Error(
      `Merma crítica (${gate.wastePct.toFixed(1)}%). Requiere aprobación de Gerente o Distribuidor antes de cerrar.`
    )
  }

  const snapshot: JobOrderSnapshot = {
    ...(order.snapshot ?? ({} as JobOrderSnapshot)),
    closedAt: new Date().toISOString(),
    closedBy: userId,
  }

  const { error } = await supabase
    .from("job_orders")
    .update({
      status: "completed",
      snapshot,
    })
    .eq("id", orderId)
    .eq("organization_id", organizationId)
    .eq("status", "active")

  if (error) throw error

  const updated = (await fetchWorkOrders(organizationId, workshopId)).find((o) => o.id === orderId)
  if (!updated) throw new Error("No se pudo recuperar la orden cerrada.")
  return updated
}

export async function fetchWasteLogs(
  organizationId: string,
  workshopId: string
): Promise<WasteLogEntry[]> {
  const { data, error } = await supabase
    .from("waste_logs")
    .select(WASTE_LOG_LIST_SELECT_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("workshop_id", workshopId)
    .order("created_at", { ascending: false })

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id,
    company_id: row.organization_id,
    orderId: row.job_order_id,
    orderNum: row.order_num,
    formulaId: row.formula_id ?? "",
    theoretical: Number(row.theoretical),
    real: Number(row.real_amount),
    waste: Number(row.waste_amount),
    reason: "Merma por Preparación",
    createdAt: row.created_at,
  }))
}
