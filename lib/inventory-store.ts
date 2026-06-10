import { add, clampNonNegative, subtract } from "@/lib/precision-math"

export interface InventoryItem {
  id: string
  name: string
  category: string
  quantity: number
  unit: string
  minStock: number
  costPerUnit: number
  supplier: string
}

export interface InventoryMovementLine {
  productCode: string
  description: string
  quantity: number
  unit: string
}

export const INVENTORY_STORAGE_KEY = "autopaint:inventory:v1"

/** Plantilla inicial (multisede clona esto por sucursal) */
export const BASE_INVENTORY_TEMPLATE: InventoryItem[] = [
  { id: "1", name: "Pintura base (Blanco NH-883)", category: "Pintura", quantity: 4500, unit: "ml", minStock: 2000, costPerUnit: 0.18, supplier: "ColorMax Pro" },
  { id: "2", name: "Pintura base (Negro Profundo)", category: "Pintura", quantity: 800, unit: "ml", minStock: 2000, costPerUnit: 0.2, supplier: "ColorMax Pro" },
  { id: "3", name: "Barniz HS Clear 2K", category: "Barniz", quantity: 3200, unit: "ml", minStock: 1500, costPerUnit: 0.15, supplier: "Axalta" },
  { id: "4", name: "Barniz Satinado", category: "Barniz", quantity: 400, unit: "ml", minStock: 800, costPerUnit: 0.17, supplier: "Axalta" },
  { id: "5", name: "Thinner Ultra Fino", category: "Diluyentes", quantity: 12000, unit: "ml", minStock: 5000, costPerUnit: 0.08, supplier: "Solvequim" },
  { id: "6", name: "Lija Seco P400", category: "Abrasivos", quantity: 45, unit: "pzas", minStock: 30, costPerUnit: 12, supplier: "3M México" },
  { id: "7", name: "Lija Seco P800", category: "Abrasivos", quantity: 18, unit: "pzas", minStock: 30, costPerUnit: 14, supplier: "3M México" },
  { id: "8", name: "Lija Húmedo P1500", category: "Abrasivos", quantity: 60, unit: "pzas", minStock: 20, costPerUnit: 16, supplier: "3M México" },
  { id: "9", name: "Masking Tape 1\"", category: "Adhesivos", quantity: 48, unit: "rollos", minStock: 20, costPerUnit: 28, supplier: "Tesa" },
  { id: "10", name: "Masking Tape 2\"", category: "Adhesivos", quantity: 8, unit: "rollos", minStock: 15, costPerUnit: 45, supplier: "Tesa" },
  { id: "11", name: "Sellador epóxico 2K", category: "Selladores", quantity: 2200, unit: "ml", minStock: 1000, costPerUnit: 0.25, supplier: "Sikkens" },
  { id: "12", name: "Imprimación fosfatante", category: "Selladores", quantity: 500, unit: "ml", minStock: 600, costPerUnit: 0.3, supplier: "Sikkens" },
  { id: "fp-1", name: "Monocapa Blanco", category: "Pigmentos", quantity: 1520, unit: "g", minStock: 300, costPerUnit: 0.32, supplier: "ColorLab" },
  { id: "fp-2", name: "Monocapa Negro", category: "Pigmentos", quantity: 0, unit: "g", minStock: 300, costPerUnit: 0.34, supplier: "ColorLab" },
  { id: "fp-3", name: "Aluminio fino", category: "Pigmentos", quantity: 630, unit: "g", minStock: 200, costPerUnit: 0.46, supplier: "ColorLab" },
  { id: "fp-4", name: "Rojo bicapa base", category: "Pigmentos", quantity: 420, unit: "g", minStock: 150, costPerUnit: 0.52, supplier: "ColorLab" },
  { id: "fp-5", name: "Transparente 2K", category: "Aditivos", quantity: 980, unit: "g", minStock: 220, costPerUnit: 0.28, supplier: "ColorLab" },
  { id: "fp-6", name: "Perla concentrada", category: "Aditivos", quantity: 250, unit: "g", minStock: 80, costPerUnit: 0.78, supplier: "ColorLab" },
  { id: "fp-7", name: "Gris humo pigmento", category: "Pigmentos", quantity: 390, unit: "g", minStock: 120, costPerUnit: 0.41, supplier: "ColorLab" },
  { id: "fp-8", name: "Aditivo nivelador", category: "Aditivos", quantity: 700, unit: "g", minStock: 200, costPerUnit: 0.2, supplier: "ColorLab" },
]

function isInventoryItem(v: unknown): v is InventoryItem {
  if (!v || typeof v !== "object") return false
  const x = v as InventoryItem
  return (
    typeof x.id === "string" &&
    typeof x.name === "string" &&
    typeof x.category === "string" &&
    typeof x.quantity === "number" &&
    typeof x.unit === "string" &&
    typeof x.minStock === "number" &&
    typeof x.costPerUnit === "number" &&
    typeof x.supplier === "string"
  )
}

export function inventoryStorageKey(branchId: string) {
  return `autopaint:inventory:v2:${branchId}`
}

export function cloneBaseInventory(): InventoryItem[] {
  return BASE_INVENTORY_TEMPLATE.map((i) => ({ ...i }))
}

/** Lectura por sucursal (preferido en la app multisede) */
export function readInventoryForBranch(branchId: string): InventoryItem[] {
  if (typeof window === "undefined") return cloneBaseInventory()
  try {
    const raw = window.localStorage.getItem(inventoryStorageKey(branchId))
    if (!raw) return cloneBaseInventory()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return cloneBaseInventory()
    const valid = parsed.filter(isInventoryItem)
    return valid.length ? valid : cloneBaseInventory()
  } catch {
    return cloneBaseInventory()
  }
}

export function writeInventoryForBranch(branchId: string, items: InventoryItem[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(inventoryStorageKey(branchId), JSON.stringify(items))
}

/** @deprecated Preferir readInventoryForBranch con branchId */
export function readInventory(): InventoryItem[] {
  if (typeof window === "undefined") return cloneBaseInventory()
  try {
    const raw = window.localStorage.getItem(INVENTORY_STORAGE_KEY)
    if (!raw) return cloneBaseInventory()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return cloneBaseInventory()
    const valid = parsed.filter(isInventoryItem)
    return valid.length ? valid : cloneBaseInventory()
  } catch {
    return cloneBaseInventory()
  }
}

/** @deprecated Preferir writeInventoryForBranch */
export function writeInventory(items: InventoryItem[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(items))
}

function normalize(s: string) {
  return s.trim().toLowerCase()
}

export function applyInventoryMovement(
  items: InventoryItem[],
  lines: InventoryMovementLine[],
  direction: "out" | "in"
): InventoryItem[] {
  return items.map((item) => {
    const matched = lines.find(
      (l) => normalize(l.description) === normalize(item.name) && normalize(l.unit) === normalize(item.unit)
    )
    if (!matched) return item
    const delta = matched.quantity
    const next =
      direction === "out"
        ? subtract(item.quantity, delta)
        : add(item.quantity, delta)
    return { ...item, quantity: clampNonNegative(next) }
  })
}
