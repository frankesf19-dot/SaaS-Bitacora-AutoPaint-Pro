import { add, proportionalCost, ruleOfThree } from "@/lib/precision-math"
import { isUuid } from "@/lib/is-uuid"
import { MX_VEHICLE_BRANDS } from "@/lib/vehicle-suggestions"
import { supabase } from "@/lib/supabase/client"
import { mapFormulaRows, toInventoryUnit } from "@/lib/supabase/mappers"
import type { Database } from "@/lib/supabase/database.types"

type FormulaRow = Database["public"]["Tables"]["paint_formulas"]["Row"]
type ComponentRow = Database["public"]["Tables"]["formula_components"]["Row"]

export interface FormulaComponent {
  id: string
  productCode: string
  description: string
  unit: string
  stock: number
  baseQty: number
  costPerUnit: number
  inventoryItemId?: string
}

export interface PaintFormulaMaster {
  id: string
  name: string
  clientCode: string
  assemblerCode: string
  assembler: string
  automobile: string
  year: string
  color: string
  notes: string
  baseWeight: number
  components: FormulaComponent[]
}

/** Sugerencia ligera para autocompletado de código de color (Paso 1). */
export type FormulaColorSuggestion = {
  id: string
  clientCode: string
  color: string
  name: string
}


export async function searchFormulaColorSuggestions(
  organizationId: string,
  query: string,
  workshopId?: string | null,
  limit = 12
): Promise<FormulaColorSuggestion[]> {
  const trimmed = query.trim()
  if (!trimmed || !organizationId) return []

  const needle = trimmed.toLowerCase()

  let dbQuery = supabase
    .from("paint_formulas")
    .select("id, client_code, color, name")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("client_code")
    .limit(300)

  if (workshopId) {
    dbQuery = dbQuery.or(`workshop_id.is.null,workshop_id.eq.${workshopId}`)
  }

  const { data, error } = await dbQuery
  if (error) throw error

  return (data ?? [])
    .filter((row) => {
      const code = (row.client_code ?? "").toLowerCase()
      const color = (row.color ?? "").toLowerCase()
      const name = (row.name ?? "").toLowerCase()
      return code.includes(needle) || color.includes(needle) || name.includes(needle)
    })
    .slice(0, limit)
    .map((row) => ({
      id: row.id,
      clientCode: row.client_code?.trim() ?? "",
      color: row.color?.trim() ?? "",
      name: row.name?.trim() ?? "",
    }))
}

export const ASSEMBLERS = [...MX_VEHICLE_BRANDS]

export interface PaintCatalogProduct {
  inventoryItemId: string
  code: string
  description: string
  unit: string
  stock: number
  costPerUnit: number
}

export function computeFormulaTotalCost(components: FormulaComponent[]) {
  return add(...components.map((c) => proportionalCost(c.baseQty, c.costPerUnit)))
}

export function recalculateFormula(
  formula: PaintFormulaMaster,
  targetWeight: number
): Array<FormulaComponent & { recalculatedQty: number; proportionalCost: number }> {
  const safeTarget = Number.isFinite(targetWeight) ? Math.max(targetWeight, 0) : 0
  const safeBaseWeight = Number.isFinite(formula.baseWeight) && formula.baseWeight > 0 ? formula.baseWeight : 0
  return formula.components.map((c) => {
    const recalculatedQty = ruleOfThree(c.baseQty, safeBaseWeight, safeTarget)
    const costPerUnit = Number.isFinite(c.costPerUnit) ? Math.max(0, c.costPerUnit) : 0
    return {
      ...c,
      stock: Number.isFinite(c.stock) ? Math.max(0, c.stock) : 0,
      costPerUnit,
      recalculatedQty,
      proportionalCost: proportionalCost(recalculatedQty, costPerUnit),
    }
  })
}

export async function fetchFormulaCatalog(
  organizationId: string,
  workshopId?: string | null
): Promise<PaintFormulaMaster[]> {
  let query = supabase
    .from("paint_formulas")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("name")

  if (workshopId) {
    query = query.or(`workshop_id.is.null,workshop_id.eq.${workshopId}`)
  }

  const { data: formulas, error: fError } = await query
  if (fError) throw fError
  if (!formulas?.length) return []

  const formulaIds = formulas.map((f) => f.id)
  const { data: components, error: cError } = await supabase
    .from("formula_components")
    .select("*")
    .eq("organization_id", organizationId)
    .in("formula_id", formulaIds)
    .order("sort_order")

  if (cError) throw cError

  return formulas.map((f) => mapFormulaRows(f, components ?? []))
}

export async function fetchFormulaMasterById(
  organizationId: string,
  formulaId: string
): Promise<PaintFormulaMaster | null> {
  if (!isUuid(formulaId)) return null

  const { data: formula, error: fError } = await supabase
    .from("paint_formulas")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", formulaId)
    .maybeSingle()

  if (fError) throw fError
  if (!formula) return null

  const { data: components, error: cError } = await supabase
    .from("formula_components")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("formula_id", formulaId)
    .order("sort_order")

  if (cError) throw cError

  return mapFormulaRows(formula, components ?? [])
}

function formulaSaveError(message: string, code?: string): Error {
  if (code === "42883" || /save_formula_master/i.test(message)) {
    return new Error(
      "Falta la función save_formula_master en Supabase. Ejecute la migración 00015_save_formula_master_rpc.sql."
    )
  }
  return new Error(message || "No se pudo guardar la fórmula.")
}

export async function saveFormulaMaster(
  organizationId: string,
  formula: PaintFormulaMaster,
  workshopId?: string | null
): Promise<PaintFormulaMaster> {
  const payload = {
    id: isUuid(formula.id) ? formula.id : null,
    workshop_id: workshopId ?? null,
    name: formula.name.trim(),
    client_code: formula.clientCode.trim(),
    assembler_code: formula.assemblerCode.trim(),
    assembler: formula.assembler.trim(),
    automobile: formula.automobile.trim(),
    year: formula.year.trim(),
    color: formula.color.trim(),
    notes: formula.notes.trim(),
    base_weight: formula.baseWeight,
    components: formula.components.map((c) => ({
      inventory_item_id:
        c.inventoryItemId && isUuid(c.inventoryItemId) ? c.inventoryItemId : null,
      product_code: c.productCode.trim(),
      description: c.description.trim(),
      unit: toInventoryUnit(c.unit),
      base_qty: c.baseQty,
      cost_per_unit: c.costPerUnit,
    })),
  }

  const { data, error } = await supabase.rpc("save_formula_master", {
    p_payload: payload,
  })

  if (error) {
    throw formulaSaveError(error.message, error.code)
  }

  if (!data || typeof data !== "object") {
    throw new Error("Respuesta inválida al guardar la fórmula.")
  }

  const envelope = data as { formula?: Record<string, unknown>; components?: Record<string, unknown>[] }
  const formulaRow = envelope.formula
  if (!formulaRow || String(formulaRow.organization_id ?? "") !== organizationId) {
    throw new Error("No se pudo verificar la fórmula guardada.")
  }

  const componentRows = Array.isArray(envelope.components) ? envelope.components : []
  return mapFormulaRows(formulaRow as FormulaRow, componentRows as ComponentRow[])
}

export async function deleteFormulaMaster(
  organizationId: string,
  formulaId: string
): Promise<void> {
  const { error } = await supabase
    .from("paint_formulas")
    .update({ is_active: false })
    .eq("id", formulaId)
    .eq("organization_id", organizationId)
  if (error) throw error
}

function assertOrganizationId(organizationId: string): asserts organizationId is string {
  if (!isUuid(organizationId)) {
    throw new Error("Organización de sesión inválida.")
  }
}

export const FORMULA_COMPOSITION_CATEGORIES = ["Pintura", "Pigmentos"] as const

export async function fetchPaintCatalogProducts(
  organizationId: string,
  workshopId?: string | null,
  options?: { categories?: readonly string[] }
): Promise<PaintCatalogProduct[]> {
  assertOrganizationId(organizationId)
  if (workshopId != null && workshopId !== "" && !isUuid(workshopId)) {
    throw new Error("Sede inválida para consultar el catálogo.")
  }

  let query = supabase
    .from("inventory_items")
    .select("*")
    .eq("organization_id", organizationId)
    .order("name")

  if (workshopId) {
    query = query.eq("workshop_id", workshopId)
  }

  if (options?.categories?.length) {
    query = query.in("category", [...options.categories])
  }

  const { data, error } = await query

  if (error) throw error

  return (data ?? [])
    .filter((row) => row.organization_id === organizationId)
    .filter((row) => !workshopId || row.workshop_id === workshopId)
    .map((row) => ({
      inventoryItemId: row.id,
      code: row.product_code?.trim() || row.id,
      description: row.name,
      unit: row.unit,
      stock: Number(row.quantity),
      costPerUnit: Number(row.cost_per_unit),
    }))
}

export function getPaintCatalogProduct(
  products: PaintCatalogProduct[],
  code: string
): PaintCatalogProduct | null {
  const n = code.trim().toUpperCase()
  return (
    products.find(
      (p) => p.code.toUpperCase() === n || p.description.trim().toUpperCase() === n
    ) ?? null
  )
}

export function isPaintCatalogProductCode(products: PaintCatalogProduct[], code: string) {
  return getPaintCatalogProduct(products, code) !== null
}
