import type { InventoryMovementLine } from "@/lib/inventory-store"

export interface SavedWorkOrder {
  id: string
  orderNum: string
  company_id: string
  /** Sucursal propietaria (multisede demo) */
  branchId?: string
  /** Operador asignado (demo) */
  assignedOperatorId?: string
  status: "active" | "cancelled" | "draft"
  vehicleLabel: string
  formulaId: string
  formulaName: string
  targetWeight: number
  realPrepared: number
  suggestedPrice: number
  lines: InventoryMovementLine[]
  createdAt: string
  snapshot?: {
    orderNum: string
    client: string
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
    processives: Array<{ name: string; qty: number; unit: string; costPerUnit: number }>
    formulaCode?: string
  }
  /** Estado opcional para retomado de wizard en OT borrador */
  draftWizard?: {
    step: number
    vehicle?: {
      orderNum?: string
      client?: string
      piramide?: string
      brand?: string
      line?: string
      year?: string
      vin?: string
      plates?: string
      colorCode?: string
      colorName?: string
      painter?: string
      toneVariant?: string
      vehicleSize?: string
    }
    mix?: {
      formulaId?: string
      targetWeight?: number
      appliedWeight?: number
      realPrepared?: number
    }
    pieces?: Array<{ label: string; quantity: number; mode: "internal" | "external" | "both" | "fading" }>
    processives?: Array<{ name: string; qty: number; unit: string; costPerUnit: number; inventoryId?: string }>
    mixRows?: Array<{ productCode: string; description: string; unit: string; costPerUnit: number; theoreticalQty: number }>
    evidence?: Record<string, { before: boolean; after: boolean }>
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

export const WORK_ORDER_STORAGE_KEY = "autopaint:work-orders:v1"
export const WASTE_LOG_STORAGE_KEY = "autopaint:waste-logs:v1"

export function workOrdersStorageKey(branchId: string) {
  return `${WORK_ORDER_STORAGE_KEY}:${branchId}`
}

export function wasteLogsStorageKey(branchId: string) {
  return `${WASTE_LOG_STORAGE_KEY}:${branchId}`
}

export function readWorkOrdersForBranch(branchId: string): SavedWorkOrder[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(workOrdersStorageKey(branchId))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedWorkOrder[]) : []
  } catch {
    return []
  }
}

export function writeWorkOrdersForBranch(branchId: string, items: SavedWorkOrder[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(workOrdersStorageKey(branchId), JSON.stringify(items))
}

export function readWasteLogsForBranch(branchId: string): WasteLogEntry[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(wasteLogsStorageKey(branchId))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as WasteLogEntry[]) : []
  } catch {
    return []
  }
}

export function writeWasteLogsForBranch(branchId: string, items: WasteLogEntry[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(wasteLogsStorageKey(branchId), JSON.stringify(items))
}

/** @deprecated Usar readWorkOrdersForBranch */
export function readWorkOrders(): SavedWorkOrder[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(WORK_ORDER_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedWorkOrder[]) : []
  } catch {
    return []
  }
}

/** @deprecated Usar writeWorkOrdersForBranch */
export function writeWorkOrders(items: SavedWorkOrder[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(WORK_ORDER_STORAGE_KEY, JSON.stringify(items))
}

/** @deprecated Usar readWasteLogsForBranch */
export function readWasteLogs(): WasteLogEntry[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(WASTE_LOG_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as WasteLogEntry[]) : []
  } catch {
    return []
  }
}

/** @deprecated Usar writeWasteLogsForBranch */
export function writeWasteLogs(items: WasteLogEntry[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(WASTE_LOG_STORAGE_KEY, JSON.stringify(items))
}
