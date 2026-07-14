import type { InventoryItem } from "@/lib/inventory-store"
import { findInventoryItemForLine } from "@/lib/inventory-store"
import { add, proportionalCost } from "@/lib/precision-math"
import type { SupplyType } from "@/lib/supply-types"

export interface OrderSummaryLine {
  productCode: string
  description: string
  quantity: number
  unit: string
  mixingRatio: string
  unitCost: number
  subtotal: number
  supplyType: SupplyType
}

export interface OrderSummaryTotals {
  principalTotal: number
  auxiliaryTotal: number
  grandTotal: number
  lines: OrderSummaryLine[]
}

function resolveSupplyMeta(
  productCode: string,
  description: string,
  unit: string,
  inventoryItems: InventoryItem[],
  fallback: SupplyType
): { supplyType: SupplyType; mixingRatio: string } {
  const item = findInventoryItemForLine(
    { productCode, description, quantity: 0, unit },
    inventoryItems
  )
  return {
    supplyType: item?.supplyType ?? fallback,
    mixingRatio: item?.mixingRatio?.trim() || "—",
  }
}

export function buildOrderSummaryLines(input: {
  mixIngredients: Array<{
    productCode: string
    description: string
    unit: string
    actualQty: number
    costPerUnit: number
    cost: number
  }>
  processives: Array<{
    inventoryId?: string
    name: string
    unit: string
    qty: number
    costPerUnit: number
  }>
  inventoryItems: InventoryItem[]
}): OrderSummaryTotals {
  const lines: OrderSummaryLine[] = []

  for (const ing of input.mixIngredients) {
    const meta = resolveSupplyMeta(
      ing.productCode,
      ing.description,
      ing.unit,
      input.inventoryItems,
      "SISTEMA_PRINCIPAL"
    )
    lines.push({
      productCode: ing.productCode,
      description: ing.description,
      quantity: ing.actualQty,
      unit: ing.unit,
      mixingRatio: meta.mixingRatio,
      unitCost: ing.costPerUnit,
      subtotal: ing.cost,
      supplyType: meta.supplyType,
    })
  }

  for (const proc of input.processives) {
    const inv = input.inventoryItems.find((i) => i.id === proc.inventoryId)
    const meta = inv
      ? { supplyType: inv.supplyType ?? ("COMPLEMENTARIOS_ALIADOS" as SupplyType), mixingRatio: inv.mixingRatio?.trim() || "—" }
      : resolveSupplyMeta(proc.name, proc.name, proc.unit, input.inventoryItems, "COMPLEMENTARIOS_ALIADOS")
    const subtotal = proportionalCost(proc.qty, proc.costPerUnit)
    lines.push({
      productCode: inv?.productCode ?? proc.inventoryId ?? proc.name,
      description: proc.name,
      quantity: proc.qty,
      unit: proc.unit,
      mixingRatio: meta.mixingRatio,
      unitCost: proc.costPerUnit,
      subtotal,
      supplyType: meta.supplyType,
    })
  }

  const principalTotal = add(
    ...lines
      .filter((l) => l.supplyType === "SISTEMA_PRINCIPAL")
      .map((l) => l.subtotal)
  )
  const auxiliaryTotal = add(
    ...lines
      .filter((l) => l.supplyType === "COMPLEMENTARIOS_ALIADOS")
      .map((l) => l.subtotal)
  )

  return {
    lines,
    principalTotal,
    auxiliaryTotal,
    grandTotal: add(principalTotal, auxiliaryTotal),
  }
}
