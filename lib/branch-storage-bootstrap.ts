import { INVENTORY_STORAGE_KEY, inventoryStorageKey, writeInventoryForBranch } from "@/lib/inventory-store"
import {
  WORK_ORDER_STORAGE_KEY,
  workOrdersStorageKey,
  writeWasteLogsForBranch,
  writeWorkOrdersForBranch,
} from "@/lib/work-orders-store"
import {
  MOCK_BRANCHES,
  seedInventoryForBranch,
  seedWasteLogsDemo,
  seedWorkOrdersForBranch,
  BRANCH_GDL,
} from "@/lib/multi-site-mock"

const LEGACY_MIGRATION_FLAG = "autopaint:v2-branch-migrated"

export function migrateLegacyStorageToBranch(legacyBranchId: string = BRANCH_GDL) {
  if (typeof window === "undefined") return
  if (window.localStorage.getItem(LEGACY_MIGRATION_FLAG)) return
  try {
    const invLegacy = window.localStorage.getItem(INVENTORY_STORAGE_KEY)
    const woLegacy = window.localStorage.getItem(WORK_ORDER_STORAGE_KEY)
    const invTarget = window.localStorage.getItem(inventoryStorageKey(legacyBranchId))
    if (invLegacy && invTarget === null) {
      window.localStorage.setItem(inventoryStorageKey(legacyBranchId), invLegacy)
    }
    if (woLegacy && window.localStorage.getItem(workOrdersStorageKey(legacyBranchId)) === null) {
      window.localStorage.setItem(workOrdersStorageKey(legacyBranchId), woLegacy)
    }
    window.localStorage.setItem(LEGACY_MIGRATION_FLAG, "1")
  } catch {
    window.localStorage.setItem(LEGACY_MIGRATION_FLAG, "1")
  }
}

export function ensureBranchStoresSeeded() {
  if (typeof window === "undefined") return
  for (const b of MOCK_BRANCHES) {
    if (window.localStorage.getItem(inventoryStorageKey(b.id)) === null) {
      writeInventoryForBranch(b.id, seedInventoryForBranch(b.id))
    }
    if (window.localStorage.getItem(workOrdersStorageKey(b.id)) === null) {
      writeWorkOrdersForBranch(b.id, seedWorkOrdersForBranch(b.id))
      writeWasteLogsForBranch(b.id, seedWasteLogsDemo(b.id))
    }
  }
}
