/**
 * Prueba E2E del flujo operativo de bitácora contra Supabase.
 *
 * Uso:
 *   npm run test:e2e-workflow
 *
 * Variables opcionales:
 *   TEST_USER_EMAIL + TEST_USER_PIN  → sesión BITACORISTA existente
 */

import fs from "node:fs"
import path from "node:path"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { JobOrderSnapshot, SavedWorkOrder } from "../lib/work-orders-store"
import { isProfileUuid } from "../lib/job-order-payload"

const ROOT = path.resolve(import.meta.dirname, "..")
const ENV_PATH = path.join(ROOT, ".env.local")

type InventoryRow = {
  id: string
  name: string
  product_code: string | null
  quantity: number
  unit: string
}

type FormulaRow = {
  id: string
  name: string
  client_code: string
  color: string
  assembler: string
  automobile: string
  year: string
  base_weight: number
}

type ComponentRow = {
  id: string
  formula_id: string
  product_code: string
  description: string
  unit: string
  base_qty: number
  cost_per_unit: number
  inventory_item_id: string | null
}

function loadEnv(filePath: string) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`No se encontró ${filePath}`)
  }
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const eq = trimmed.indexOf("=")
    if (eq === -1) continue
    const key = trimmed.slice(0, eq)
    const value = trimmed.slice(eq + 1)
    if (!process.env[key]) process.env[key] = value
  }
}

function logPhase(title: string, payload?: unknown) {
  console.log(`\n${"─".repeat(64)}\n▶ ${title}\n${"─".repeat(64)}`)
  if (payload !== undefined) {
    console.log(typeof payload === "string" ? payload : JSON.stringify(payload, null, 2))
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function formatInventory(rows: InventoryRow[]) {
  return rows.map((r) => ({
    id: r.id.slice(0, 8),
    name: r.name,
    code: r.product_code ?? "—",
    qty: Number(r.quantity),
    unit: r.unit,
  }))
}

async function fetchInventoryForWorkflow(
  admin: SupabaseClient,
  orgId: string,
  workshopId: string
) {
  const { data, error } = await admin
    .from("inventory_items")
    .select("*")
    .eq("organization_id", orgId)
    .eq("workshop_id", workshopId)
    .order("name")
  if (error) throw error
  const { mapInventoryRow } = await import("../lib/supabase/mappers")
  return (data ?? []).map(mapInventoryRow)
}

async function fetchInventoryAdmin(
  admin: SupabaseClient,
  orgId: string,
  workshopId: string
): Promise<InventoryRow[]> {
  const items = await fetchInventoryForWorkflow(admin, orgId, workshopId)
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    product_code: item.productCode ?? null,
    quantity: item.quantity,
    unit: item.unit,
  }))
}

async function fetchOrderState(admin: SupabaseClient, orgId: string, orderId: string) {
  const selectCols = [
    "id",
    "order_num",
    "status",
    "brand",
    "line",
    "year",
    "target_weight",
    "real_prepared",
    "confirmed_at",
    "snapshot",
  ]
  const available: string[] = []
  for (const col of selectCols) {
    if (await columnExists(admin, "job_orders", col)) available.push(col)
  }

  const { data: order, error: orderErr } = await admin
    .from("job_orders")
    .select(available.join(", "))
    .eq("id", orderId)
    .eq("organization_id", orgId)
    .maybeSingle()
  if (orderErr) throw orderErr

  let waste: unknown[] = []
  if (await tableExists(admin, "waste_logs")) {
    const { data, error: wasteErr } = await admin
      .from("waste_logs")
      .select("theoretical, real_amount, waste_amount, reason")
      .eq("job_order_id", orderId)
      .eq("organization_id", orgId)
    if (wasteErr) throw wasteErr
    waste = data ?? []
  }

  let movements: unknown[] = []
  if (await tableExists(admin, "inventory_movements")) {
    const { data, error: movErr } = await admin
      .from("inventory_movements")
      .select("direction, quantity, unit, inventory_item_id")
      .eq("job_order_id", orderId)
      .eq("organization_id", orgId)
    if (movErr) throw movErr
    movements = data ?? []
  }

  return { order, waste, movements }
}

async function resolveWorkshopContext(admin: SupabaseClient) {
  const { data: inventoryRow, error: invErr } = await admin
    .from("inventory_items")
    .select("organization_id, workshop_id")
    .limit(1)

  if (invErr) throw invErr

  if (inventoryRow?.[0]?.organization_id && inventoryRow[0].workshop_id) {
    return {
      orgId: inventoryRow[0].organization_id as string,
      workshopId: inventoryRow[0].workshop_id as string,
    }
  }

  const { data: formulas, error: formulaErr } = await admin
    .from("paint_formulas")
    .select("organization_id, workshop_id")
    .eq("is_active", true)
    .limit(1)

  if (formulaErr) throw formulaErr

  if (formulas?.[0]?.organization_id) {
    const orgId = formulas[0].organization_id as string
    const workshopId = (formulas[0].workshop_id as string | null) ?? null

    if (workshopId) {
      return { orgId, workshopId }
    }

    const { data: workshop, error: wsErr } = await admin
      .from("workshops")
      .select("id")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle()
    if (wsErr || !workshop?.id) throw new Error("No hay sedes activas para la organización con fórmulas.")
    return { orgId, workshopId: workshop.id as string }
  }

  const { data: orgRow, error: orgErr } = await admin
    .from("organizations")
    .select("id")
    .limit(1)
    .maybeSingle()
  if (orgErr || !orgRow?.id) throw new Error("No hay organizaciones en la base de datos.")

  const { data: workshopRow, error: wsErr } = await admin
    .from("workshops")
    .select("id")
    .eq("organization_id", orgRow.id)
    .limit(1)
    .maybeSingle()
  if (wsErr || !workshopRow?.id) throw new Error("No hay sedes en la organización.")

  return { orgId: orgRow.id as string, workshopId: workshopRow.id as string }
}

async function resolveFormula(
  admin: SupabaseClient,
  orgId: string
): Promise<{ formula: FormulaRow; components: ComponentRow[] }> {
  const { data: formulas, error } = await admin
    .from("paint_formulas")
    .select("id, name, client_code, color, assembler, automobile, year, base_weight")
    .eq("organization_id", orgId)
    .eq("is_active", true)
    .order("created_at", { ascending: false })

  if (error) throw error
  assert(formulas?.length, "No hay fórmulas maestras en la organización. Cargue datos semilla primero.")

  const formula =
    formulas.find(
      (f) =>
        String(f.automobile ?? "").toLowerCase().includes("sentra") &&
        String(f.year ?? "") === "2024"
    ) ??
    formulas.find((f) => String(f.automobile ?? "").toLowerCase().includes("sentra")) ??
    formulas.find((f) => String(f.assembler ?? "").toLowerCase().includes("nissan")) ??
    formulas[0]

  const { data: components, error: compErr } = await admin
    .from("formula_components")
    .select("id, formula_id, product_code, description, unit, base_qty, cost_per_unit, inventory_item_id")
    .eq("organization_id", orgId)
    .eq("formula_id", formula.id)
    .order("sort_order")

  if (compErr) throw compErr
  assert(components?.length, `La fórmula «${formula.name}» no tiene ingredientes.`)

  return { formula: formula as FormulaRow, components: components as ComponentRow[] }
}

async function ensureFormula(
  auth: SupabaseClient,
  admin: SupabaseClient,
  orgId: string,
  workshopId: string
): Promise<{
  formula: FormulaRow
  components: ComponentRow[]
  bootstrapFormulaId: string | null
}> {
  try {
    const resolved = await resolveFormula(admin, orgId)
    return { ...resolved, bootstrapFormulaId: null }
  } catch {
    logPhase(
      "Bootstrap",
      "No hay fórmulas semilla; creando fórmula temporal Nissan Sentra 2024 vía save_formula_master"
    )

    const { data: items, error: itemsErr } = await admin
      .from("inventory_items")
      .select("id, name, product_code, unit, cost_per_unit")
      .eq("organization_id", orgId)
      .eq("workshop_id", workshopId)
      .order("name")
      .limit(2)

    if (itemsErr) throw itemsErr
    assert((items ?? []).length >= 2, "Se necesitan al menos 2 ítems en inventario para el bootstrap.")

    const payload = {
      id: null,
      workshop_id: null,
      name: "Blanco Perla Nissan Sentra E2E",
      client_code: "NH-883-E2E",
      assembler_code: "NS-BP-24",
      assembler: "Nissan",
      automobile: "Sentra",
      year: "2024",
      color: "Blanco Perla",
      notes: "Fórmula temporal creada por scripts/test-e2e-workflow.ts",
      base_weight: 100,
      components: items!.map((item, idx) => ({
        inventory_item_id: item.id,
        product_code: item.product_code ?? `E2E-${idx + 1}`,
        description: item.name,
        unit: item.unit,
        base_qty: idx === 0 ? 85 : 15,
        cost_per_unit: Number(item.cost_per_unit),
      })),
    }

    const { data, error } = await auth.rpc("save_formula_master", { p_payload: payload })
    if (error) throw new Error(`Bootstrap save_formula_master: ${error.message}`)

    const formulaId = (data as { formula?: { id?: string } })?.formula?.id
    assert(formulaId, "Bootstrap sin formula.id en respuesta RPC")

    const resolved = await resolveFormula(admin, orgId)
    return { ...resolved, bootstrapFormulaId: formulaId }
  }
}

async function deleteBootstrapFormula(admin: SupabaseClient, orgId: string, formulaId: string) {
  await admin.from("formula_components").delete().eq("formula_id", formulaId).eq("organization_id", orgId)
  await admin.from("paint_formulas").delete().eq("id", formulaId).eq("organization_id", orgId)
}

async function resolveSession(auth: SupabaseClient, admin: SupabaseClient) {
  const email = process.env.TEST_USER_EMAIL?.trim()
  const pin = process.env.TEST_USER_PIN?.trim()

  if (email && pin) {
    const { error } = await auth.auth.signInWithPassword({ email, password: pin })
    if (error) throw new Error(`Login fallido: ${error.message}`)
    const { data: profile, error: profileErr } = await auth
      .from("profiles")
      .select("id, organization_id, workshop_id, role, display_name")
      .maybeSingle()
    if (profileErr || !profile?.organization_id || !profile.workshop_id) {
      throw new Error("No se pudo resolver el perfil de la sesión de prueba.")
    }
    return {
      userId: profile.id as string,
      orgId: profile.organization_id as string,
      workshopId: profile.workshop_id as string,
      painterName: (profile.display_name as string) || "Pintor prueba",
      ephemeral: null as { userId: string } | null,
      cleanup: async () => auth.auth.signOut(),
    }
  }

  const { orgId, workshopId } = await resolveWorkshopContext(admin)

  const { data: orgRow } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle()

  const testEmail = `e2e-bitacora-${Date.now()}@auto-paint-test.local`
  const testPin = "654321"

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: testEmail,
    password: testPin,
    email_confirm: true,
  })
  if (createErr || !created.user?.id) {
    throw new Error(`No se pudo crear usuario efímero: ${createErr?.message ?? "sin id"}`)
  }

  const userId = created.user.id
  const { error: profileErr } = await admin.from("profiles").insert({
    id: userId,
    organization_id: orgId,
    workshop_id: workshopId,
    role: "BITACORISTA",
    display_name: "E2E Bitacorista",
    email: testEmail,
    is_active: true,
  })
  if (profileErr) {
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`No se pudo insertar perfil efímero: ${profileErr.message}`)
  }

  const { error: signInErr } = await auth.auth.signInWithPassword({
    email: testEmail,
    password: testPin,
  })
  if (signInErr) {
    await admin.from("profiles").delete().eq("id", userId)
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`Login efímero fallido: ${signInErr.message}`)
  }

  return {
    userId,
    orgId,
    workshopId,
    painterName: "E2E Bitacorista",
    orgName: (orgRow?.name as string) ?? orgId,
    ephemeral: { userId },
    cleanup: async () => {
      await auth.auth.signOut()
      await admin.from("profiles").delete().eq("id", userId)
      await admin.auth.admin.deleteUser(userId)
    },
  }
}

async function filterExistingColumns(
  admin: SupabaseClient,
  table: string,
  row: Record<string, unknown>
) {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (await columnExists(admin, table, key)) out[key] = value
  }
  return out
}

async function columnExists(admin: SupabaseClient, table: string, column: string) {
  const { error } = await admin.from(table).select(column).limit(1)
  if (!error) return true
  if (/does not exist/i.test(error.message ?? "")) return false
  throw new Error(`Error al inspeccionar ${table}.${column}: ${error.message}`)
}

async function detectJobOrderColumns(admin: SupabaseClient) {
  const candidates = [
    "organization_id",
    "workshop_id",
    "order_num",
    "status",
    "client",
    "brand",
    "line",
    "year",
    "plates",
    "color_code",
    "color_name",
    "painter",
    "assigned_to",
    "ot_type",
    "service_source",
    "advisor_consultant",
    "piramide",
    "vin",
    "tone_variant",
    "vehicle_size",
    "vehicle_label",
    "formula_id",
    "formula_name",
    "formula_code",
    "target_weight",
    "real_prepared",
    "suggested_price",
    "snapshot",
    "draft_wizard",
    "confirmed_at",
    "created_by",
  ]
  const available = new Set<string>()
  for (const col of candidates) {
    if (await columnExists(admin, "job_orders", col)) available.add(col)
  }
  return available
}

type PersistInput = {
  admin: SupabaseClient
  orgId: string
  workshopId: string
  userId: string
  order: SavedWorkOrder
  jobOrderColumns: Set<string>
  inventoryItems: Awaited<ReturnType<typeof import("../lib/inventory-store").fetchInventoryItems>>
  inventoryLinesOut?: Array<{ productCode: string; description: string; quantity: number; unit: string }>
  waste?: { theoretical: number; real: number; waste: number }
}

async function persistJobOrderAdmin(input: PersistInput): Promise<string> {
  const { admin, orgId, workshopId, userId, order, jobOrderColumns } = input
  const snap = order.snapshot

  const row: Record<string, unknown> = {}
  const set = (col: string, value: unknown) => {
    if (jobOrderColumns.has(col)) row[col] = value
  }

  set("organization_id", orgId)
  set("workshop_id", workshopId)
  set("order_num", order.orderNum)
  set("status", order.status)
  set("client", snap?.client ?? "")
  set("brand", snap?.brand ?? "")
  set("line", snap?.line ?? "")
  set("year", snap?.year ?? "")
  set("plates", snap?.plates ?? "")
  set("color_code", snap?.colorCode ?? "")
  set("color_name", snap?.colorName ?? "")
  set("painter", snap?.painter ?? "")
  set("assigned_to", isProfileUuid(order.assignedOperatorId ?? "") ? order.assignedOperatorId : userId)
  set("piramide", snap?.piramide ?? "")
  set("ot_type", snap?.otType ?? order.otType ?? "NORMAL")
  set("service_source", snap?.serviceSource ?? order.serviceSource ?? "")
  set("advisor_consultant", snap?.advisorConsultant ?? "")
  set("vin", snap?.vin ?? null)
  set("tone_variant", snap?.toneVariant ?? null)
  set("vehicle_size", "Compacto")
  set("vehicle_label", order.vehicleLabel)
  set("formula_id", order.formulaId || null)
  set("formula_name", order.formulaName)
  set("formula_code", snap?.formulaCode ?? null)
  set("target_weight", order.targetWeight)
  set("real_prepared", order.realPrepared)
  set("suggested_price", order.suggestedPrice)
  set("snapshot", snap ?? null)
  set("draft_wizard", order.draftWizard ?? null)
  set("confirmed_at", order.status === "active" ? new Date().toISOString() : null)
  set("created_by", userId)

  assert(
    jobOrderColumns.has("organization_id") &&
      jobOrderColumns.has("workshop_id") &&
      jobOrderColumns.has("order_num") &&
      jobOrderColumns.has("status"),
    "La tabla job_orders no tiene las columnas mínimas requeridas."
  )

  let orderId = order.id
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)

  if (isUuid) {
    const { error } = await admin.from("job_orders").update(row).eq("id", orderId).eq("organization_id", orgId)
    if (error) throw error
  } else {
    const { data, error } = await admin.from("job_orders").insert(row).select("id").single()
    if (error) throw error
    orderId = data.id as string
  }

  if (await tableExists(admin, "job_order_pieces")) {
    await admin.from("job_order_pieces").delete().eq("job_order_id", orderId)

    if (snap?.pieces?.length) {
      const rows = await Promise.all(
        snap.pieces.map(async (p, idx) =>
          filterExistingColumns(admin, "job_order_pieces", {
            organization_id: orgId,
            job_order_id: orderId,
            label: p.label,
            quantity: p.quantity,
            mode: p.mode,
            sort_order: idx,
          })
        )
      )
      const { error } = await admin.from("job_order_pieces").insert(rows)
      if (error) throw error
    }
  }

  if (await tableExists(admin, "job_order_mix_lines")) {
    await admin.from("job_order_mix_lines").delete().eq("job_order_id", orderId)
    const lines = order.mixPersistLines ?? []
    if (lines.length) {
      const rows = await Promise.all(
        lines.map(async (l, idx) =>
          filterExistingColumns(admin, "job_order_mix_lines", {
            organization_id: orgId,
            job_order_id: orderId,
            product_code: l.productCode,
            description: l.description,
            unit: l.unit,
            cost_per_unit: l.costPerUnit,
            theoretical_qty: l.theoreticalQty,
            actual_qty: l.actualQty,
            mixing_ratio: l.mixingRatio,
            supply_type: l.supplyType,
            line_subtotal: l.lineSubtotal,
            sort_order: idx,
          })
        )
      )
      const { error } = await admin.from("job_order_mix_lines").insert(rows)
      if (error) throw error
    }
  }

  if (input.inventoryLinesOut?.length) {
    const inventoryStore = await import("../lib/inventory-store")
    const aligned = inventoryStore.alignMovementLinesWithInventory(
      input.inventoryLinesOut,
      input.inventoryItems
    )
    const nextItems = inventoryStore.applyInventoryMovement(input.inventoryItems, aligned, "out")

    for (const line of aligned) {
      const item = inventoryStore.findInventoryItemForLine(line, nextItems)
      if (!item) continue

      const { error: updateError } = await admin
        .from("inventory_items")
        .update({ quantity: item.quantity })
        .eq("id", item.id)
        .eq("organization_id", orgId)
        .eq("workshop_id", workshopId)
      if (updateError) throw updateError

      if (await tableExists(admin, "inventory_movements")) {
        const movementRow = await filterExistingColumns(admin, "inventory_movements", {
          organization_id: orgId,
          workshop_id: workshopId,
          inventory_item_id: item.id,
          job_order_id: orderId,
          direction: "out",
          quantity: line.quantity,
          unit: line.unit,
          reason: "Consumo OT (E2E)",
          created_by: userId,
        })
        const { error: movementError } = await admin.from("inventory_movements").insert(movementRow)
        if (movementError) throw movementError
      }
    }
  }

  if (input.waste && input.waste.waste > 0 && (await tableExists(admin, "waste_logs"))) {
    await admin.from("waste_logs").delete().eq("job_order_id", orderId)
    const wasteRow = await filterExistingColumns(admin, "waste_logs", {
      organization_id: orgId,
      workshop_id: workshopId,
      job_order_id: orderId,
      order_num: order.orderNum,
      formula_id: order.formulaId || null,
      theoretical: input.waste.theoretical,
      real_amount: input.waste.real,
      waste_amount: input.waste.waste,
      reason: "Merma por Preparación",
      created_by: userId,
    })
    const { error: wasteError } = await admin.from("waste_logs").insert(wasteRow)
    if (wasteError) throw wasteError
  }

  return orderId
}

async function tableExists(admin: SupabaseClient, table: string) {
  const { error } = await admin.from(table).select("id").limit(1)
  if (!error) return true
  if (/could not find the table/i.test(error.message ?? "")) return false
  if (/does not exist/i.test(error.message ?? "")) return false
  throw new Error(`Error al inspeccionar tabla ${table}: ${error.message}`)
}

async function completeJobOrderAdmin(
  admin: SupabaseClient,
  orgId: string,
  orderId: string,
  userId: string,
  snapshot: JobOrderSnapshot | undefined
) {
  const nextSnapshot = {
    ...(snapshot ?? ({} as JobOrderSnapshot)),
    closedAt: new Date().toISOString(),
    closedBy: userId,
  }
  const update: Record<string, unknown> = { status: "completed" }
  if (await columnExists(admin, "job_orders", "snapshot")) update.snapshot = nextSnapshot

  const { error } = await admin
    .from("job_orders")
    .update(update)
    .eq("id", orderId)
    .eq("organization_id", orgId)
    .eq("status", "active")
  if (error) throw error
}

async function restoreBaseline(
  admin: SupabaseClient,
  orgId: string,
  workshopId: string,
  orderId: string,
  baseline: Map<string, number>
) {
  for (const [itemId, quantity] of baseline) {
    const { error } = await admin
      .from("inventory_items")
      .update({ quantity })
      .eq("id", itemId)
      .eq("organization_id", orgId)
      .eq("workshop_id", workshopId)
    if (error) throw error
  }

  if (await tableExists(admin, "inventory_movements")) {
    await admin.from("inventory_movements").delete().eq("job_order_id", orderId).eq("organization_id", orgId)
  }
  if (await tableExists(admin, "waste_logs")) {
    await admin.from("waste_logs").delete().eq("job_order_id", orderId).eq("organization_id", orgId)
  }
  if (await tableExists(admin, "job_order_pieces")) {
    await admin.from("job_order_pieces").delete().eq("job_order_id", orderId)
  }
  if (await tableExists(admin, "job_order_mix_lines")) {
    await admin.from("job_order_mix_lines").delete().eq("job_order_id", orderId)
  }
  if (await tableExists(admin, "job_order_processives")) {
    await admin.from("job_order_processives").delete().eq("job_order_id", orderId).eq("organization_id", orgId)
  }
  await admin.from("job_orders").delete().eq("id", orderId).eq("organization_id", orgId)
}

async function assertProductionSchema(
  admin: SupabaseClient,
  jobOrderColumns: Set<string>
) {
  assert(await tableExists(admin, "waste_logs"), "La tabla waste_logs debe existir (migración 00017).")
  assert(
    await tableExists(admin, "inventory_movements"),
    "La tabla inventory_movements debe existir (migración 00017)."
  )
  for (const col of ["target_weight", "real_prepared", "brand", "snapshot", "confirmed_at"]) {
    assert(jobOrderColumns.has(col), `job_orders.${col} debe existir (migración 00017).`)
  }
  assert(
    await columnExists(admin, "job_orders", "updated_at"),
    "job_orders.updated_at falta: el trigger set_updated_at rompe los UPDATE. " +
      "Aplica supabase/migrations/00018_job_orders_updated_at.sql en el SQL Editor de Supabase."
  )
}

async function main() {
  loadEnv(ENV_PATH)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !anonKey || !serviceKey) {
    throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY o SUPABASE_SERVICE_ROLE_KEY.")
  }

  const auth = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { multiply, divide, proportionalCost, subtract, ruleOfThree } = await import(
    "../lib/precision-math"
  )
  const { computePrepWastePct, canCloseOrderWithWaste, CRITICAL_WASTE_THRESHOLD_PCT } = await import(
    "../lib/waste-governance"
  )

  const session = await resolveSession(auth, admin)
  const jobOrderColumns = await detectJobOrderColumns(admin)
  await assertProductionSchema(admin, jobOrderColumns)
  const { formula, components, bootstrapFormulaId } = await ensureFormula(
    auth,
    admin,
    session.orgId,
    session.workshopId
  )

  const orderNum = `TEST-E2E-${Date.now()}`
  const appliedWeight = 400
  const realPrepared = 460
  const prepWaste = subtract(realPrepared, appliedWeight)
  const wastePct = computePrepWastePct(appliedWeight, realPrepared)

  const vehicleSnapshot: JobOrderSnapshot = {
    orderNum,
    otType: "NORMAL",
    client: "GNP Seguros",
    serviceSource: "GNP Seguros",
    advisorConsultant: "Jorge Méndez E2E",
    piramide: "GNP Oro",
    brand: "Nissan",
    line: "Sentra",
    year: "2024",
    vin: "3N1AB8CV8LY123456",
    plates: "E2E-99-01",
    colorCode: "NH-883",
    colorName: formula.color || "Blanco Perla",
    painter: session.painterName,
    pieces: [{ label: "Puerta chofer", quantity: 1, mode: "internal" }],
    processives: [],
    formulaCode: formula.client_code,
  }

  const inventoryBaseline = await fetchInventoryAdmin(admin, session.orgId, session.workshopId)
  const baselineMap = new Map(inventoryBaseline.map((r) => [r.id, Number(r.quantity)]))

  logPhase("Inicio", {
    orgId: session.orgId,
    orgName: "orgName" in session ? session.orgName : undefined,
    workshopId: session.workshopId,
    userId: session.userId,
    formula: {
      id: formula.id,
      name: formula.name,
      automobile: formula.automobile,
      year: formula.year,
      ingredients: components.length,
    },
    mixPlan: { appliedWeight, realPrepared, prepWaste, wastePct: `${wastePct.toFixed(2)}%` },
    inventoryBefore: formatInventory(inventoryBaseline),
  })

  let orderId = ""
  let cleanupDone = false

  let bootstrapDeleted = false

  const cleanup = async () => {
    if (orderId && !cleanupDone) {
      logPhase("Limpieza — revirtiendo OT e inventario")
      await restoreBaseline(admin, session.orgId, session.workshopId, orderId, baselineMap)
      const after = await fetchInventoryAdmin(admin, session.orgId, session.workshopId)
      logPhase("Inventario restaurado", formatInventory(after))
      cleanupDone = true
    }
    if (bootstrapFormulaId && !bootstrapDeleted) {
      await deleteBootstrapFormula(admin, session.orgId, bootstrapFormulaId)
      logPhase("Limpieza — fórmula bootstrap eliminada", { formulaId: bootstrapFormulaId })
      bootstrapDeleted = true
    }
  }

  try {
    // ── Fase 1: borrador ───────────────────────────────────────────────────
    const draftOrder: SavedWorkOrder = {
      id: `draft-${Date.now()}`,
      orderNum,
      company_id: session.orgId,
      branchId: session.workshopId,
      assignedOperatorId: session.userId,
      status: "draft",
      otType: "NORMAL",
      serviceSource: vehicleSnapshot.serviceSource,
      advisorConsultant: vehicleSnapshot.advisorConsultant,
      vehicleLabel: "Nissan Sentra 2024",
      formulaId: formula.id,
      formulaName: formula.name,
      targetWeight: appliedWeight,
      realPrepared,
      suggestedPrice: 0,
      lines: [],
      createdAt: new Date().toISOString(),
      snapshot: vehicleSnapshot,
      draftWizard: { step: 3, vehicle: { brand: "Nissan", line: "Sentra", year: "2024" } },
    }

    const inventoryItemsDraft = await fetchInventoryForWorkflow(
      admin,
      session.orgId,
      session.workshopId
    )

    orderId = await persistJobOrderAdmin({
      admin,
      orgId: session.orgId,
      workshopId: session.workshopId,
      userId: session.userId,
      order: draftOrder,
      jobOrderColumns,
      inventoryItems: inventoryItemsDraft,
    })
    const draftState = await fetchOrderState(admin, session.orgId, orderId)

    logPhase("Fase 1 — OT en borrador (draft)", {
      orderId,
      status: draftState.order?.status,
      vehicle:
        draftState.order && "brand" in draftState.order
          ? `${draftState.order.brand} ${draftState.order.line} ${draftState.order.year}`
          : vehicleSnapshot.brand + " " + vehicleSnapshot.line + " " + vehicleSnapshot.year,
      jobOrderColumns: [...jobOrderColumns],
      inventory: formatInventory(await fetchInventoryAdmin(admin, session.orgId, session.workshopId)),
    })

    assert(draftState.order?.status === "draft", "La OT no quedó en estado draft.")

    // ── Fase 2 y 3: confirmar (active) + consumo + merma ───────────────────
    const baseWeight = Number(formula.base_weight) > 0 ? Number(formula.base_weight) : 100
    const mixIngredients = components.map((c) => {
      const theoreticalQty = ruleOfThree(Number(c.base_qty), baseWeight, appliedWeight)
      const ratioPrep = appliedWeight > 0 ? divide(realPrepared, appliedWeight) : 1
      const actualQty = multiply(theoreticalQty, ratioPrep)
      const linkedItem = inventoryItemsDraft.find((item) => item.id === c.inventory_item_id)
      return {
        inventoryItemId: c.inventory_item_id,
        productCode: linkedItem?.id || linkedItem?.productCode || c.product_code,
        description: linkedItem?.name || c.description,
        unit: linkedItem?.unit || c.unit,
        costPerUnit: Number(c.cost_per_unit),
        theoreticalQty,
        actualQty,
        cost: proportionalCost(actualQty, Number(c.cost_per_unit)),
      }
    })

    const inventoryLinesOut = mixIngredients.map((i) => ({
      productCode: i.productCode,
      description: i.description,
      quantity: i.actualQty,
      unit: i.unit,
    }))

    const wasteGate = canCloseOrderWithWaste({
      targetWeight: appliedWeight,
      realPrepared,
      criticalWasteApproved: false,
    })

    const criticalWasteApproval =
      wasteGate.requiresApproval
        ? {
            approved: true,
            approvedAt: new Date().toISOString(),
            approvedBy: session.userId,
            wastePct: wasteGate.wastePct,
            note: "Aprobación automática script E2E",
          }
        : undefined

    logPhase("Fase 2/3 — Confirmación y mezcla", {
      statusTarget: "active",
      consumptionLines: inventoryLinesOut,
      wastePct: `${wasteGate.wastePct.toFixed(2)}%`,
      criticalThreshold: `${CRITICAL_WASTE_THRESHOLD_PCT}%`,
      requiresApproval: wasteGate.requiresApproval,
      willLogWaste: prepWaste > 0,
    })

    const activeOrder: SavedWorkOrder = {
      id: orderId,
      orderNum,
      company_id: session.orgId,
      branchId: session.workshopId,
      assignedOperatorId: session.userId,
      status: "active",
      otType: "NORMAL",
      serviceSource: vehicleSnapshot.serviceSource,
      advisorConsultant: vehicleSnapshot.advisorConsultant,
      vehicleLabel: "Nissan Sentra 2024",
      formulaId: formula.id,
      formulaName: formula.name,
      targetWeight: appliedWeight,
      realPrepared,
      suggestedPrice: addCosts(mixIngredients),
      lines: inventoryLinesOut,
      createdAt: new Date().toISOString(),
      mixPersistLines: mixIngredients.map((i) => ({
        productCode: i.productCode,
        description: i.description,
        unit: i.unit,
        costPerUnit: i.costPerUnit,
        theoreticalQty: i.theoreticalQty,
        actualQty: i.actualQty,
        mixingRatio: null,
        supplyType: "SISTEMA_PRINCIPAL" as const,
        lineSubtotal: i.cost,
      })),
      snapshot: {
        ...vehicleSnapshot,
        ...(criticalWasteApproval ? { criticalWasteApproval } : {}),
      },
    }

    const inventoryItemsActive = await fetchInventoryForWorkflow(
      admin,
      session.orgId,
      session.workshopId
    )

    await persistJobOrderAdmin({
      admin,
      orgId: session.orgId,
      workshopId: session.workshopId,
      userId: session.userId,
      order: activeOrder,
      jobOrderColumns,
      inventoryItems: inventoryItemsActive,
      inventoryLinesOut,
      waste:
        prepWaste > 0
          ? { theoretical: appliedWeight, real: realPrepared, waste: prepWaste }
          : undefined,
    })

    const activeState = await fetchOrderState(admin, session.orgId, orderId)
    const inventoryAfterMix = await fetchInventoryAdmin(admin, session.orgId, session.workshopId)

    logPhase("Fase 2/3 — Resultado", {
      status: activeState.order?.status,
      confirmedAt: activeState.order?.confirmed_at,
      targetWeight: Number(activeState.order?.target_weight),
      realPrepared: Number(activeState.order?.real_prepared),
      movements: activeState.movements,
      wasteLogs: activeState.waste,
      inventory: formatInventory(inventoryAfterMix),
    })

    assert(activeState.order?.status === "active", "La OT no transicionó a active.")

    assert(await tableExists(admin, "waste_logs"), "La tabla waste_logs debe existir (migración 00017).")
    assert(
      wasteGate.requiresApproval,
      "El escenario E2E debe superar el umbral de merma crítica (>10%)."
    )
    assert(activeState.waste.length > 0, "Se esperaba registro en waste_logs.")
    const wasteRow = activeState.waste[0] as {
      theoretical?: number
      real_amount?: number
      waste_amount?: number
      reason?: string
    }
    assert(
      Number(wasteRow.theoretical) === appliedWeight,
      `waste_logs.theoretical esperado ${appliedWeight}, recibido ${wasteRow.theoretical}`
    )
    assert(
      Number(wasteRow.real_amount) === realPrepared,
      `waste_logs.real_amount esperado ${realPrepared}, recibido ${wasteRow.real_amount}`
    )
    assert(
      Number(wasteRow.waste_amount) === prepWaste,
      `waste_logs.waste_amount esperado ${prepWaste}, recibido ${wasteRow.waste_amount}`
    )

    assert(
      await tableExists(admin, "inventory_movements"),
      "La tabla inventory_movements debe existir (migración 00017)."
    )
    assert(activeState.movements.length >= 2, "Se esperaban al menos 2 movimientos OUT de inventario.")
    const outMovements = activeState.movements.filter(
      (m) => (m as { direction?: string }).direction === "out"
    )
    assert(outMovements.length >= 2, "Todos los movimientos de mezcla deben ser direction=out.")

    if (jobOrderColumns.has("target_weight")) {
      assert(
        Number(activeState.order?.target_weight) === appliedWeight,
        "job_orders.target_weight no persistió el peso aplicado."
      )
    }
    if (jobOrderColumns.has("real_prepared")) {
      assert(
        Number(activeState.order?.real_prepared) === realPrepared,
        "job_orders.real_prepared no persistió el peso real preparado."
      )
    }
    if (jobOrderColumns.has("confirmed_at")) {
      assert(activeState.order?.confirmed_at, "job_orders.confirmed_at debe estar definido en active.")
    }

    // ── Fase 4: cerrar OT ───────────────────────────────────────────────────
    await completeJobOrderAdmin(
      admin,
      session.orgId,
      orderId,
      session.userId,
      activeOrder.snapshot
    )

    const completedState = await fetchOrderState(admin, session.orgId, orderId)

    logPhase("Fase 4 — OT cerrada (completed)", {
      status: completedState.order?.status,
      order: completedState.order,
      inventory: formatInventory(await fetchInventoryAdmin(admin, session.orgId, session.workshopId)),
    })

    assert(completedState.order?.status === "completed", "La OT no quedó en completed.")

    logPhase("Éxito", "Flujo E2E completado: draft → active (consumo + merma) → completed")
  } finally {
    await cleanup()
    await session.cleanup()
  }
}

function addCosts(lines: Array<{ cost: number }>) {
  return lines.reduce((sum, line) => sum + line.cost, 0)
}

main().catch((err) => {
  console.error("\n[FAIL]", err instanceof Error ? err.message : err)
  process.exit(1)
})
