import { add, proportionalCost, subtract } from "@/lib/precision-math"
import { findInventoryItemForLine, type InventoryItem } from "@/lib/inventory-store"
import {
  fetchFormulaMasterById,
  getPaintCatalogProduct,
  recalculateFormula,
  type PaintCatalogProduct,
  type PaintFormulaMaster,
} from "@/lib/paint-formulas"
import type { SavedWorkOrder } from "@/lib/work-orders-store"

/** Ingrediente activo en el Paso 3 — única fuente de verdad en pantalla. */
export type MixIngredient = {
  id: string
  productCode: string
  description: string
  unit: string
  grams: number
  costPerUnit: number
  inventoryItemId?: string
  stock: number
  minStock: number
}

export const MIX_WEIGHT_TOLERANCE = 0.01

export type MixPersistLine = NonNullable<SavedWorkOrder["mixPersistLines"]>[number]

/** Elimina filas duplicadas por inventory_item_id o product_code (conserva la primera). */
export function dedupeMixIngredients(rows: MixIngredient[]): MixIngredient[] {
  return rows.filter((item, index, self) => {
    const code = item.productCode.trim().toUpperCase()
    const invId = item.inventoryItemId?.trim()
    return (
      index ===
      self.findIndex((candidate) => {
        const candidateCode = candidate.productCode.trim().toUpperCase()
        const candidateInv = candidate.inventoryItemId?.trim()
        if (code && candidateCode === code) return true
        if (invId && candidateInv === invId) return true
        return false
      })
    )
  })
}

/** OT confirmada o cerrada: la mezcla vive solo en job_order_mix_lines, no en draft_wizard. */
export function orderUsesDatabaseMixOnly(status: SavedWorkOrder["status"]): boolean {
  return status === "active" || status === "completed" || status === "cancelled"
}

export function newMixIngredientId(prefix = "mix"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function findInventoryForIngredient(
  productCode: string,
  description: string,
  unit: string,
  inventoryItems: InventoryItem[]
): InventoryItem | undefined {
  return findInventoryItemForLine(
    { productCode, description, quantity: 0, unit },
    inventoryItems
  )
}

function resolveStock(
  productCode: string,
  description: string,
  unit: string,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): number {
  const invItem = findInventoryForIngredient(productCode, description, unit, inventoryItems)
  if (invItem) return Math.max(0, invItem.quantity)
  const cat = getPaintCatalogProduct(catalog, productCode)
  return cat?.stock ?? 0
}

function resolveMinStock(
  productCode: string,
  description: string,
  unit: string,
  inventoryItems: InventoryItem[]
): number {
  const invItem = findInventoryForIngredient(productCode, description, unit, inventoryItems)
  return invItem ? Math.max(0, invItem.minStock) : 0
}

export function attachStockToIngredients(
  rows: Omit<MixIngredient, "stock" | "minStock">[],
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): MixIngredient[] {
  return rows.map((row) => ({
    ...row,
    stock: resolveStock(row.productCode, row.description, row.unit, inventoryItems, catalog),
    minStock: resolveMinStock(row.productCode, row.description, row.unit, inventoryItems),
  }))
}

export function ingredientsFromFormulaMaster(
  formula: PaintFormulaMaster,
  targetWeight: number,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): MixIngredient[] {
  const scaled = recalculateFormula(formula, targetWeight)
  const rows = scaled.map((c) => ({
    id: newMixIngredientId(`f-${formula.id}`),
    productCode: c.productCode,
    description: c.description,
    unit: c.unit,
    grams: Math.max(0, c.recalculatedQty),
    costPerUnit: c.costPerUnit,
    inventoryItemId: c.inventoryItemId,
  }))
  return dedupeMixIngredients(attachStockToIngredients(rows, inventoryItems, catalog))
}

export async function loadIngredientsFromFormulaId(
  organizationId: string,
  formulaId: string,
  targetWeight: number,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[],
  cachedFormula?: PaintFormulaMaster | null
): Promise<MixIngredient[]> {
  const formula = cachedFormula ?? (await fetchFormulaMasterById(organizationId, formulaId))
  if (!formula) return []
  return ingredientsFromFormulaMaster(formula, targetWeight, inventoryItems, catalog)
}

export function ingredientsFromSavedOrder(
  order: SavedWorkOrder,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): MixIngredient[] {
  if (order.mixPersistLines?.length) {
    const rows = order.mixPersistLines.map((l) => ({
      id: newMixIngredientId(`persist-${order.id}`),
      productCode: l.productCode,
      description: l.description,
      unit: l.unit,
      grams: Math.max(0, l.theoreticalQty),
      costPerUnit: l.costPerUnit,
      inventoryItemId: getPaintCatalogProduct(catalog, l.productCode)?.inventoryItemId,
    }))
    return dedupeMixIngredients(attachStockToIngredients(rows, inventoryItems, catalog))
  }

  if (
    !orderUsesDatabaseMixOnly(order.status) &&
    order.draftWizard?.mixRows?.length
  ) {
    const rows = order.draftWizard.mixRows.map((r) => ({
      id: newMixIngredientId(`draft-${order.id}`),
      productCode: r.productCode,
      description: r.description,
      unit: r.unit,
      grams: Math.max(0, r.theoreticalQty),
      costPerUnit: r.costPerUnit,
      inventoryItemId: getPaintCatalogProduct(catalog, r.productCode)?.inventoryItemId,
    }))
    return dedupeMixIngredients(attachStockToIngredients(rows, inventoryItems, catalog))
  }

  if (order.lines?.length) {
    const rows = order.lines.map((l) => ({
      id: newMixIngredientId(`line-${order.id}`),
      productCode: l.productCode,
      description: l.description,
      unit: l.unit,
      grams: Math.max(0, l.quantity),
      costPerUnit: 0,
      inventoryItemId: getPaintCatalogProduct(catalog, l.productCode)?.inventoryItemId,
    }))
    return dedupeMixIngredients(attachStockToIngredients(rows, inventoryItems, catalog))
  }

  return []
}

/**
 * Carga estricta de mezcla persistida — solo job_order_mix_lines (mixPersistLines).
 * En OT activa/completada/cancelada nunca usa draft_wizard.mixRows ni fallbacks JSON.
 */
export function applyPersistedMixRowsFromOrder(
  order: SavedWorkOrder,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): MixIngredient[] {
  const persistLines = order.mixPersistLines ?? []
  if (persistLines.length === 0) {
    return []
  }
  const rows = persistLines.map((l) => ({
    id: newMixIngredientId(`persist-${order.id}`),
    productCode: l.productCode,
    description: l.description,
    unit: l.unit,
    grams: Math.max(0, l.theoreticalQty),
    costPerUnit: l.costPerUnit,
    inventoryItemId: getPaintCatalogProduct(catalog, l.productCode)?.inventoryItemId,
  }))
  return dedupeMixIngredients(attachStockToIngredients(rows, inventoryItems, catalog))
}

export function ingredientsTotalGrams(ingredients: MixIngredient[]): number {
  if (ingredients.length === 0) return 0
  return add(...ingredients.map((i) => i.grams))
}

/** Huella de la mezcla en pantalla para saber si ya fue persistida en Supabase. */
export function buildMixPersistKey(targetWeight: number, ingredients: MixIngredient[]): string {
  const rows = ingredients
    .map((i) => `${i.productCode.trim().toUpperCase()}:${i.grams}`)
    .sort()
    .join("|")
  return `${targetWeight}:${rows}`
}

export function ingredientsWeightMatchesTarget(
  ingredients: MixIngredient[],
  targetWeight: number
): boolean {
  if (targetWeight <= 0) return false
  return Math.abs(subtract(ingredientsTotalGrams(ingredients), targetWeight)) <= MIX_WEIGHT_TOLERANCE
}

export function ingredientsWithStockShortage(ingredients: MixIngredient[]): MixIngredient[] {
  return ingredients.filter((i) => i.grams > i.stock)
}

export function substituteIngredientInList(
  ingredients: MixIngredient[],
  ingredientId: string,
  substitute: PaintCatalogProduct,
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[],
  grams?: number
): MixIngredient[] | null {
  const target = ingredients.find((i) => i.id === ingredientId)
  if (!target) return null
  const normalized = substitute.code.trim().toUpperCase()
  const duplicate = ingredients.some(
    (i) => i.id !== ingredientId && i.productCode.trim().toUpperCase() === normalized
  )
  if (duplicate) return null

  const nextGrams =
    grams !== undefined && Number.isFinite(grams) ? Math.max(0, grams) : target.grams

  return ingredients.map((i) =>
    i.id === ingredientId
      ? {
          id: i.id,
          productCode: substitute.code,
          description: substitute.description,
          unit: substitute.unit,
          grams: nextGrams,
          costPerUnit: substitute.costPerUnit,
          inventoryItemId: substitute.inventoryItemId,
          stock: resolveStock(
            substitute.code,
            substitute.description,
            substitute.unit,
            inventoryItems,
            catalog
          ),
          minStock: resolveMinStock(
            substitute.code,
            substitute.description,
            substitute.unit,
            inventoryItems
          ),
        }
      : i
  )
}

export function updateIngredientGramsInList(
  ingredients: MixIngredient[],
  ingredientId: string,
  grams: number
): MixIngredient[] | null {
  const target = ingredients.find((i) => i.id === ingredientId)
  if (!target || !Number.isFinite(grams)) return null
  const nextGrams = Math.max(0, grams)
  return ingredients.map((i) => (i.id === ingredientId ? { ...i, grams: nextGrams } : i))
}

export function ingredientsToMixPersistLines(ingredients: MixIngredient[]): MixPersistLine[] {
  return ingredients.map((i) => {
    const grams = Math.max(0, i.grams)
    return {
      productCode: i.productCode,
      description: i.description,
      unit: i.unit,
      costPerUnit: i.costPerUnit,
      theoreticalQty: grams,
      actualQty: grams,
      mixingRatio: null,
      supplyType: "SISTEMA_PRINCIPAL" as MixPersistLine["supplyType"],
      lineSubtotal: proportionalCost(grams, i.costPerUnit),
    }
  })
}

export function ingredientsToDraftWizardRows(ingredients: MixIngredient[]) {
  return ingredients.map((i) => ({
    productCode: i.productCode,
    description: i.description,
    unit: i.unit,
    costPerUnit: i.costPerUnit,
    theoreticalQty: i.grams,
  }))
}

export function backupMixLinesFromIngredients(ingredients: MixIngredient[]): MixPersistLine[] {
  return ingredientsToMixPersistLines(ingredients)
}

export function refreshIngredientsStock(
  ingredients: MixIngredient[],
  inventoryItems: InventoryItem[],
  catalog: PaintCatalogProduct[]
): MixIngredient[] {
  return ingredients.map((i) => ({
    ...i,
    stock: resolveStock(i.productCode, i.description, i.unit, inventoryItems, catalog),
    minStock: resolveMinStock(i.productCode, i.description, i.unit, inventoryItems),
  }))
}

export function mixMaterialCostFromIngredients(ingredients: MixIngredient[]): number {
  if (ingredients.length === 0) return 0
  return add(...ingredients.map((i) => proportionalCost(i.grams, i.costPerUnit)))
}

export function movementLinesFromMixPersist(
  lines: MixPersistLine[]
): Array<{ productCode: string; description: string; quantity: number; unit: string }> {
  return lines.map((l) => ({
    productCode: l.productCode,
    description: l.description,
    quantity: l.actualQty,
    unit: l.unit,
  }))
}

export function backupMixLinesFromOrder(order: SavedWorkOrder): MixPersistLine[] | undefined {
  if (order.mixPersistLines?.length) return order.mixPersistLines
  if (!order.lines?.length) return undefined
  return order.lines.map((l) => ({
    productCode: l.productCode,
    description: l.description,
    unit: l.unit,
    costPerUnit: 0,
    theoreticalQty: l.quantity,
    actualQty: l.quantity,
    mixingRatio: null,
    supplyType: "SISTEMA_PRINCIPAL" as MixPersistLine["supplyType"],
    lineSubtotal: 0,
  }))
}
