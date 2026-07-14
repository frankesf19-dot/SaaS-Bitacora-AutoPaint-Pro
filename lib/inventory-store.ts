import { add, clampNonNegative, subtract } from "@/lib/precision-math"
import { isUuid } from "@/lib/is-uuid"
import type { SupplyType } from "@/lib/supply-types"
import { supabase } from "@/lib/supabase/client"
import { mapInventoryRow, toInventoryUnit } from "@/lib/supabase/mappers"
import type { PostgrestError } from "@supabase/supabase-js"

function inventorySaveError(error: PostgrestError): Error {
  if (error.code === "23505") {
    return new Error("Ya existe un producto con ese nombre y unidad en esta sede.")
  }
  if (error.code === "23503") {
    return new Error("La sede seleccionada no es válida. Elija otra sede en el encabezado.")
  }
  if (error.code === "42P17" || /infinite recursion/i.test(error.message ?? "")) {
    return new Error(
      "Error de permisos en el servidor (RLS). Verifique que las migraciones de Supabase estén aplicadas e intente de nuevo."
    )
  }
  if (error.code === "42501" || /row-level security/i.test(error.message ?? "")) {
    return new Error("No tiene permiso para guardar en esta sede. Verifique la sede activa en el encabezado.")
  }
  return new Error(error.message || "No se pudo guardar el producto.")
}

function assertWorkshopId(workshopId: string): asserts workshopId is string {
  if (!isUuid(workshopId)) {
    throw new Error("Seleccione una sede en el encabezado antes de guardar.")
  }
}

export interface InventoryItem {
  id: string
  name: string
  category: string
  quantity: number
  unit: string
  minStock: number
  costPerUnit: number
  supplier: string
  productCode?: string
  supplyType: SupplyType
  mixingRatio: string
}

export interface InventoryMovementLine {
  productCode: string
  description: string
  quantity: number
  unit: string
}

function normalize(s: string) {
  return s.trim().toLowerCase()
}

export function findInventoryItemForLine(
  line: InventoryMovementLine,
  items: InventoryItem[]
): InventoryItem | undefined {
  const code = line.productCode?.trim()
  if (code) {
    const byCode = items.find(
      (i) => i.productCode && normalize(i.productCode) === normalize(code)
    )
    if (byCode) return byCode
    const byId = items.find((i) => normalize(i.id) === normalize(code))
    if (byId) return byId
  }
  return items.find(
    (i) =>
      normalize(i.name) === normalize(line.description) &&
      normalize(i.unit) === normalize(line.unit)
  )
}

/** Alinea description/unit con el nombre real en inventario (evita fallos de match en mezcla). */
export function alignMovementLinesWithInventory(
  lines: InventoryMovementLine[],
  items: InventoryItem[]
): InventoryMovementLine[] {
  return lines.map((line) => {
    const item = findInventoryItemForLine(line, items)
    if (!item) return line
    return {
      ...line,
      productCode: item.productCode ?? line.productCode,
      description: item.name,
      unit: item.unit,
    }
  })
}

export function applyInventoryMovement(
  items: InventoryItem[],
  lines: InventoryMovementLine[],
  direction: "out" | "in"
): InventoryItem[] {
  const aligned = alignMovementLinesWithInventory(lines, items)
  const next = items.map((item) => ({ ...item }))
  for (const line of aligned) {
    const item = findInventoryItemForLine(line, next)
    if (!item) continue
    const idx = next.findIndex((i) => i.id === item.id)
    if (idx < 0) continue
    const delta = line.quantity
    next[idx].quantity =
      direction === "out"
        ? clampNonNegative(subtract(next[idx].quantity, delta))
        : add(next[idx].quantity, delta)
  }
  return next
}

/** Cantidad en o por debajo del mínimo configurado (necesita reabastecimiento). */
export function isStockCritical(item: InventoryItem): boolean {
  if (item.minStock <= 0) return false
  return item.quantity <= item.minStock
}

export function filterCriticalStockItems(items: InventoryItem[]): InventoryItem[] {
  return items.filter(isStockCritical)
}

export async function fetchInventoryItems(
  organizationId: string,
  workshopId: string
): Promise<InventoryItem[]> {
  const { data, error } = await supabase
    .from("inventory_items")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("workshop_id", workshopId)
    .order("name")

  if (error) throw error
  return (data ?? []).map(mapInventoryRow)
}

export async function upsertInventoryItem(
  organizationId: string,
  workshopId: string,
  item: Omit<InventoryItem, "id"> & { id?: string }
): Promise<InventoryItem> {
  assertWorkshopId(workshopId)

  const payload = {
    organization_id: organizationId,
    workshop_id: workshopId,
    name: item.name.trim(),
    category: item.category,
    quantity: Number(item.quantity),
    unit: toInventoryUnit(item.unit),
    min_stock: Number(item.minStock),
    cost_per_unit: Number(item.costPerUnit),
    supplier: item.supplier.trim(),
    product_code: item.productCode?.trim() || null,
    supply_type: item.supplyType ?? "SISTEMA_PRINCIPAL",
    mixing_ratio: item.mixingRatio?.trim() || null,
  }

  if (isUuid(item.id)) {
    const { data, error } = await supabase
      .from("inventory_items")
      .update(payload)
      .eq("id", item.id!)
      .eq("organization_id", organizationId)
      .select("*")
      .single()
    if (error) throw inventorySaveError(error)
    return mapInventoryRow(data)
  }

  const { data, error } = await supabase
    .from("inventory_items")
    .insert(payload)
    .select("*")
    .single()
  if (error) throw inventorySaveError(error)
  return mapInventoryRow(data)
}

export async function deleteInventoryItem(
  organizationId: string,
  itemId: string
): Promise<void> {
  const { error } = await supabase
    .from("inventory_items")
    .delete()
    .eq("id", itemId)
    .eq("organization_id", organizationId)
  if (error) throw error
}

export async function persistInventoryMovements(
  organizationId: string,
  workshopId: string,
  items: InventoryItem[],
  lines: InventoryMovementLine[],
  direction: "out" | "in",
  options?: { jobOrderId?: string; reason?: string; userId?: string }
): Promise<InventoryItem[]> {
  const alignedLines = alignMovementLinesWithInventory(lines, items)
  const nextItems = applyInventoryMovement(items, alignedLines, direction)

  for (const line of alignedLines) {
    const item = findInventoryItemForLine(line, nextItems)
    if (!item) continue

    const { error: updateError } = await supabase
      .from("inventory_items")
      .update({ quantity: item.quantity })
      .eq("id", item.id)
      .eq("organization_id", organizationId)
      .eq("workshop_id", workshopId)

    if (updateError) throw updateError

    const { error: movementError } = await supabase.from("inventory_movements").insert({
      organization_id: organizationId,
      workshop_id: workshopId,
      inventory_item_id: item.id,
      job_order_id: options?.jobOrderId ?? null,
      direction,
      quantity: line.quantity,
      unit: toInventoryUnit(line.unit),
      reason: options?.reason ?? null,
      created_by: options?.userId ?? null,
    })

    if (movementError) throw movementError
  }

  return nextItems
}

export async function applyAuditAdjustments(
  organizationId: string,
  workshopId: string,
  items: InventoryItem[],
  adjustments: Array<{ itemId: string; newQuantity: number; reason: string }>,
  userId?: string
): Promise<InventoryItem[]> {
  const nextItems = items.map((item) => {
    const adj = adjustments.find((a) => a.itemId === item.id)
    return adj ? { ...item, quantity: adj.newQuantity } : item
  })

  for (const adj of adjustments) {
    const item = items.find((i) => i.id === adj.itemId)
    if (!item) continue
    const diff = subtract(adj.newQuantity, item.quantity)
    if (diff === 0) continue

    const direction = diff > 0 ? "in" : "out"
    const quantity = Math.abs(diff)

    const { error: updateError } = await supabase
      .from("inventory_items")
      .update({ quantity: adj.newQuantity })
      .eq("id", adj.itemId)
      .eq("organization_id", organizationId)

    if (updateError) throw updateError

    const { error: movementError } = await supabase.from("inventory_movements").insert({
      organization_id: organizationId,
      workshop_id: workshopId,
      inventory_item_id: adj.itemId,
      direction,
      quantity,
      unit: toInventoryUnit(item.unit),
      reason: `Auditoría: ${adj.reason}`,
      created_by: userId ?? null,
    })

    if (movementError) throw movementError
  }

  return nextItems
}
