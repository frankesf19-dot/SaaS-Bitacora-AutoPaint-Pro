/**
 * Verifica persistencia atómica de sustituciones en job_order_mix_lines.
 *
 * Flujo:
 * 1. Crea una OT draft de prueba
 * 2. Inserta 3 líneas originales
 * 3. Ejecuta replace_job_order_mix_lines por RPC autenticado
 * 4. Verifica que queden exactamente 3 filas y que la original sustituida no exista
 * 5. Verifica que draft_wizard.mixRows haya sido eliminado
 * 6. Limpia la OT de prueba
 *
 * Uso:
 *   npx tsx --env-file=.env.local scripts/test-substitution-persistence.ts
 */

import fs from "node:fs"
import path from "node:path"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

type SessionContext = {
  userId: string
  orgId: string
  workshopId: string
  cleanup: () => Promise<void>
}

type FormulaRow = {
  id: string
  organization_id: string
  workshop_id: string | null
  name: string
  client_code: string
  color: string
  base_weight: number
}

type ComponentRow = {
  id: string
  formula_id: string
  inventory_item_id: string | null
  product_code: string
  description: string
  unit: string
  base_qty: number
  cost_per_unit: number
  sort_order: number
}

type InventoryCandidate = {
  id: string
  name: string
  product_code: string | null
  unit: string
  cost_per_unit: number | null
}

type PersistedMixRow = {
  product_code: string
  description: string
  unit: string
  cost_per_unit: number
  theoretical_qty: number
  actual_qty: number
  mixing_ratio: string | null
  supply_type: string | null
  line_subtotal: number
  sort_order: number
}

const ROOT = path.resolve(import.meta.dirname, "..")
const ENV_PATH = path.join(ROOT, ".env.local")

function loadEnv(filePath: string) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`No se encontro ${filePath}`)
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

function logSection(title: string, payload?: unknown) {
  console.log(`\n${"=".repeat(72)}\n${title}\n${"=".repeat(72)}`)
  if (payload !== undefined) {
    console.log(typeof payload === "string" ? payload : JSON.stringify(payload, null, 2))
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function isMissingColumnError(error: { message?: string } | null | undefined, column: string) {
  const message = error?.message ?? ""
  return message.includes(`'${column}'`) || message.includes(`"${column}"`)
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

  const { data: orgRow, error: orgErr } = await admin
    .from("organizations")
    .select("id")
    .limit(1)
    .maybeSingle()
  if (orgErr || !orgRow?.id) throw new Error("No hay organizaciones disponibles.")

  const { data: workshopRow, error: wsErr } = await admin
    .from("workshops")
    .select("id")
    .eq("organization_id", orgRow.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle()
  if (wsErr || !workshopRow?.id) throw new Error("No hay talleres activos disponibles.")

  return { orgId: orgRow.id as string, workshopId: workshopRow.id as string }
}

async function resolveSession(auth: SupabaseClient, admin: SupabaseClient): Promise<SessionContext> {
  const email = process.env.TEST_USER_EMAIL?.trim()
  const pin = process.env.TEST_USER_PIN?.trim()

  if (email && pin) {
    const { error } = await auth.auth.signInWithPassword({ email, password: pin })
    if (error) throw new Error(`Login fallido: ${error.message}`)

    const { data: profile, error: profileErr } = await auth
      .from("profiles")
      .select("id, organization_id, workshop_id")
      .maybeSingle()

    if (profileErr || !profile?.organization_id || !profile.workshop_id) {
      throw new Error("No se pudo resolver el perfil autenticado.")
    }

    return {
      userId: profile.id as string,
      orgId: profile.organization_id as string,
      workshopId: profile.workshop_id as string,
      cleanup: async () => {
        await auth.auth.signOut()
      },
    }
  }

  const { orgId, workshopId } = await resolveWorkshopContext(admin)
  const testEmail = `substitution-test-${Date.now()}@auto-paint-test.local`
  const testPin = "654321"

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: testEmail,
    password: testPin,
    email_confirm: true,
  })
  if (createErr || !created.user?.id) {
    throw new Error(`No se pudo crear usuario efimero: ${createErr?.message ?? "sin id"}`)
  }

  const userId = created.user.id
  const { error: profileErr } = await admin.from("profiles").insert({
    id: userId,
    organization_id: orgId,
    workshop_id: workshopId,
    role: "BITACORISTA",
    display_name: "Substitution Test",
    email: testEmail,
    is_active: true,
  })
  if (profileErr) {
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`No se pudo crear perfil efimero: ${profileErr.message}`)
  }

  const { error: signInErr } = await auth.auth.signInWithPassword({
    email: testEmail,
    password: testPin,
  })
  if (signInErr) {
    await admin.from("profiles").delete().eq("id", userId)
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`No se pudo iniciar sesion efimera: ${signInErr.message}`)
  }

  return {
    userId,
    orgId,
    workshopId,
    cleanup: async () => {
      await auth.auth.signOut()
      await admin.from("profiles").delete().eq("id", userId)
      await admin.auth.admin.deleteUser(userId)
    },
  }
}

async function resolveFormula(admin: SupabaseClient, orgId: string, workshopId: string) {
  const { data: formulas, error } = await admin
    .from("paint_formulas")
    .select("id, organization_id, workshop_id, name, client_code, color, base_weight")
    .eq("organization_id", orgId)
    .eq("is_active", true)
    .or(`workshop_id.is.null,workshop_id.eq.${workshopId}`)
    .order("created_at", { ascending: false })

  if (error) throw error
  assert(formulas?.length, "No hay formulas activas para la organizacion.")

  for (const formula of formulas as FormulaRow[]) {
    const { data: components, error: compErr } = await admin
      .from("formula_components")
      .select(
        "id, formula_id, inventory_item_id, product_code, description, unit, base_qty, cost_per_unit, sort_order"
      )
      .eq("organization_id", orgId)
      .eq("formula_id", formula.id)
      .order("sort_order")

    if (compErr) throw compErr
    if ((components ?? []).length >= 3) {
      return { formula, components: components as ComponentRow[] }
    }
  }

  throw new Error("No se encontro una formula con al menos 3 componentes.")
}

async function cleanupOrder(admin: SupabaseClient, orgId: string, orderId: string) {
  await admin.from("job_order_mix_lines").delete().eq("job_order_id", orderId)
  await admin.from("job_order_processives").delete().eq("job_order_id", orderId)
  await admin.from("job_order_pieces").delete().eq("job_order_id", orderId)
  await admin.from("job_orders").delete().eq("id", orderId).eq("organization_id", orgId)
}

async function columnExists(admin: SupabaseClient, table: string, column: string) {
  const { error } = await admin.from(table).select(column).limit(1)
  if (!error) return true
  if (/does not exist/i.test(error.message ?? "")) return false
  if (/Could not find the '.*' column/i.test(error.message ?? "")) return false
  throw error
}

async function insertMixLinesWithFallback(
  admin: SupabaseClient,
  orgId: string,
  orderId: string,
  rows: PersistedMixRow[]
) {
  let pending = rows.map((row) => ({
    organization_id: orgId,
    job_order_id: orderId,
    ...row,
  }))

  let result = await admin.from("job_order_mix_lines").insert(pending)
  if (!result.error) return

  const optionalCols = ["sort_order", "supply_type", "mixing_ratio", "line_subtotal"] as const
  for (const col of optionalCols) {
    if (!isMissingColumnError(result.error, col)) break
    pending = pending.map((row) => {
      const next = { ...row }
      delete next[col]
      return next
    })
    result = await admin.from("job_order_mix_lines").insert(pending)
    if (!result.error) return
  }

  throw result.error
}

function toMixPayload(rows: PersistedMixRow[]) {
  return rows.map((row) => ({
    product_code: row.product_code,
    description: row.description,
    unit: row.unit,
    cost_per_unit: row.cost_per_unit,
    theoretical_qty: row.theoretical_qty,
    actual_qty: row.actual_qty,
    mixing_ratio: row.mixing_ratio,
    supply_type: row.supply_type ?? "SISTEMA_PRINCIPAL",
    line_subtotal: row.line_subtotal,
    sort_order: row.sort_order,
  }))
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

  const session = await resolveSession(auth, admin)
  let orderId = ""

  try {
    logSection("Contexto de prueba", {
      userId: session.userId,
      orgId: session.orgId,
      workshopId: session.workshopId,
    })

    const { formula, components } = await resolveFormula(admin, session.orgId, session.workshopId)
    const hasSortOrder = await columnExists(admin, "job_order_mix_lines", "sort_order")
    const hasMixingRatio = await columnExists(admin, "job_order_mix_lines", "mixing_ratio")
    const hasSupplyType = await columnExists(admin, "job_order_mix_lines", "supply_type")
    const hasLineSubtotal = await columnExists(admin, "job_order_mix_lines", "line_subtotal")

    logSection("Prevalidacion de esquema", {
      "job_order_mix_lines.sort_order": hasSortOrder,
      "job_order_mix_lines.mixing_ratio": hasMixingRatio,
      "job_order_mix_lines.supply_type": hasSupplyType,
      "job_order_mix_lines.line_subtotal": hasLineSubtotal,
    })

    assert(
      hasSortOrder,
      "Schema invalido: falta job_order_mix_lines.sort_order. El RPC replace_job_order_mix_lines no puede ejecutarse hasta alinear la base."
    )

    const original = components.slice(0, 3)
    const originalCodes = new Set(original.map((c) => c.product_code))
    const componentSubstitute = components.find((c) => !originalCodes.has(c.product_code))

    let substituteSource:
      | { product_code: string; description: string; cost_per_unit: number }
      | undefined

    if (componentSubstitute) {
      substituteSource = {
        product_code: componentSubstitute.product_code,
        description: componentSubstitute.description,
        cost_per_unit: Number(componentSubstitute.cost_per_unit),
      }
    } else {
      const { data: inventoryCandidates, error: inventoryErr } = await admin
        .from("inventory_items")
        .select("id, name, product_code, unit, cost_per_unit")
        .eq("organization_id", session.orgId)
        .eq("workshop_id", session.workshopId)
        .order("name")

      if (inventoryErr) throw inventoryErr

      const fallback = (inventoryCandidates as InventoryCandidate[] | null)?.find((item) => {
        const code = item.product_code?.trim()
        return Boolean(code) && !originalCodes.has(code!)
      })

      assert(
        fallback?.product_code,
        "No se encontro un insumo alternativo en inventario para usar como sustituto."
      )

      substituteSource = {
        product_code: fallback.product_code,
        description: fallback.name,
        cost_per_unit: Number(fallback.cost_per_unit ?? 0),
      }
    }

    const orderNum = `TEST-SUB-${Date.now()}`
    const targetWeight = 200

    const draftWizard = {
      step: 3,
      mixRows: original.map((c, idx) => ({
        productCode: c.product_code,
        description: c.description,
        unit: c.unit,
        costPerUnit: Number(c.cost_per_unit),
        theoreticalQty: idx === 0 ? 190 : 5,
      })),
    }

    logSection("1. Crear OT de prueba", {
      orderNum,
      formula: {
        id: formula.id,
        name: formula.name,
        color: formula.color,
      },
    })

    const { data: insertedOrder, error: orderErr } = await admin
      .from("job_orders")
      .insert({
        organization_id: session.orgId,
        workshop_id: session.workshopId,
        order_num: orderNum,
        status: "draft",
        assigned_to: session.userId,
        client: "Cliente prueba sustitucion",
        piramide: "A-15",
        ot_type: "NORMAL",
        service_source: "Cliente prueba sustitucion",
        advisor_consultant: "Script automatizado",
        brand: "Nissan",
        line: "Sentra",
        year: "2026",
        plates: "SUB-TEST",
        color_code: formula.client_code,
        color_name: formula.color,
        painter: "Prueba Automatizada",
        vehicle_size: "Compacto",
        vehicle_label: "Nissan Sentra 2026",
        formula_id: formula.id,
        formula_name: formula.name,
        formula_code: formula.client_code,
        target_weight: targetWeight,
        real_prepared: targetWeight,
        suggested_price: 0,
        draft_wizard: draftWizard,
        created_by: session.userId,
      })
      .select("id")
      .single()

    if (orderErr || !insertedOrder?.id) throw orderErr ?? new Error("No se pudo crear la OT de prueba.")
    orderId = insertedOrder.id as string

    const originalRows: PersistedMixRow[] = original.map((c, idx) => ({
      product_code: c.product_code,
      description: c.description,
      unit: c.unit,
      cost_per_unit: Number(c.cost_per_unit),
      theoretical_qty: idx === 0 ? 190 : 5,
      actual_qty: idx === 0 ? 190 : 5,
      mixing_ratio: null,
      supply_type: "SISTEMA_PRINCIPAL",
      line_subtotal: Number(c.cost_per_unit) * (idx === 0 ? 190 : 5),
      sort_order: idx,
    }))

    logSection("2. Guardar mezcla original", originalRows)

    await insertMixLinesWithFallback(admin, session.orgId, orderId, originalRows)

    const replacedRow = originalRows[2]
    const rpcPayload = toMixPayload([
      originalRows[0],
      originalRows[1],
      {
        ...replacedRow,
        product_code: substituteSource.product_code,
        description: substituteSource.description,
        cost_per_unit: Number(substituteSource.cost_per_unit),
        line_subtotal: Number(substituteSource.cost_per_unit) * replacedRow.theoretical_qty,
      },
    ])

    logSection("3. Simular sustitucion atomica por RPC", {
      removed: {
        product_code: replacedRow.product_code,
        description: replacedRow.description,
        grams: replacedRow.theoretical_qty,
      },
      inserted: {
        product_code: substituteSource.product_code,
        description: substituteSource.description,
        grams: replacedRow.theoretical_qty,
      },
      rpcPayload,
    })

    const { error: rpcErr } = await auth.rpc("replace_job_order_mix_lines", {
      p_order_id: orderId,
      p_lines: rpcPayload,
      p_strip_draft_mix_rows: true,
    })
    if (rpcErr) throw rpcErr

    const { data: persisted, error: persistedErr } = await admin
      .from("job_order_mix_lines")
      .select(
        "product_code, description, unit, cost_per_unit, theoretical_qty, actual_qty, mixing_ratio, supply_type, line_subtotal, sort_order"
      )
      .eq("job_order_id", orderId)
      .order("sort_order")

    if (persistedErr) throw persistedErr

    logSection("4. Verificacion de no duplicidad", persisted)

    assert((persisted ?? []).length === 3, `Se esperaban exactamente 3 registros y se obtuvieron ${(persisted ?? []).length}.`)
    assert(
      !(persisted ?? []).some((row) => row.product_code === replacedRow.product_code),
      `El ingrediente sustituido (${replacedRow.product_code}) sigue presente en job_order_mix_lines.`
    )

    const { data: orderAfterRpc, error: orderAfterErr } = await admin
      .from("job_orders")
      .select("draft_wizard")
      .eq("id", orderId)
      .eq("organization_id", session.orgId)
      .maybeSingle()

    if (orderAfterErr) throw orderAfterErr

    const draftAfter = (orderAfterRpc?.draft_wizard ?? null) as Record<string, unknown> | null

    logSection("5. Verificacion de limpieza de JSON", draftAfter)

    assert(draftAfter !== null, "draft_wizard no deberia ser null para esta prueba.")
    assert(!("mixRows" in draftAfter), "La propiedad draft_wizard.mixRows no fue eliminada.")

    logSection("Resultado final", {
      success: true,
      orderId,
      keptRows: persisted,
      removedProductCode: replacedRow.product_code,
      insertedProductCode: substituteSource.product_code,
    })
  } finally {
    if (orderId) {
      logSection("6. Limpieza final", { orderId })
      await cleanupOrder(admin, session.orgId, orderId)
    }
    await session.cleanup()
  }
}

main().catch((error) => {
  console.error("\n[FAIL]")
  console.error(error instanceof Error ? error.stack ?? error.message : error)
  process.exit(1)
})
