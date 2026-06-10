import type { ActiveView } from "@/components/app-sidebar"
import type { UserRole } from "@/lib/session-types"

export type AppPermission =
  | "sidebar.dashboard"
  | "sidebar.bitacora"
  | "sidebar.new_bitacora"
  | "sidebar.formulas"
  | "sidebar.inventory"
  | "sidebar.orders"
  | "sidebar.settings"
  | "dashboard.corporate"
  | "dashboard.edit_ot_modal"
  | "dashboard.financial_margin"
  | "dashboard.efficiency_team"
  | "bitacora.capture"
  | "bitacora.audit_readonly"
  | "bitacora.see_costs"
  | "bitacora.confirm_order"
  | "bitacora.delete_order"
  | "inventory.view"
  | "inventory.edit_stock"
  | "inventory.audit"
  | "inventory.add_product"
  | "inventory.delete_product"
  | "orders.view"
  | "orders.manage"
  | "orders.see_sale_prices"
  | "formulas.view"
  | "formulas.manage_catalog"
  | "settings.network"
  | "users.manage_gerentes"

const ROLE_MATRIX: Record<UserRole, AppPermission[]> = {
  DISTRIBUIDOR: [
    "sidebar.dashboard",
    "sidebar.bitacora",
    "sidebar.new_bitacora",
    "sidebar.formulas",
    "sidebar.inventory",
    "sidebar.orders",
    "sidebar.settings",
    "dashboard.corporate",
    "dashboard.edit_ot_modal",
    "dashboard.financial_margin",
    "dashboard.efficiency_team",
    "bitacora.capture",
    "bitacora.see_costs",
    "bitacora.confirm_order",
    "bitacora.delete_order",
    "inventory.view",
    "inventory.edit_stock",
    "inventory.audit",
    "inventory.add_product",
    "inventory.delete_product",
    "orders.view",
    "orders.manage",
    "orders.see_sale_prices",
    "formulas.view",
    "formulas.manage_catalog",
    "settings.network",
    "users.manage_gerentes",
  ],
  GERENTE: [
    "sidebar.dashboard",
    "sidebar.bitacora",
    "sidebar.formulas",
    "dashboard.edit_ot_modal",
    "dashboard.financial_margin",
    "dashboard.efficiency_team",
    "bitacora.audit_readonly",
    "bitacora.see_costs",
    "formulas.view",
  ],
  ADMINISTRADOR: [
    "sidebar.inventory",
    "sidebar.orders",
    "inventory.view",
    "inventory.edit_stock",
    "inventory.audit",
    "inventory.add_product",
    "inventory.delete_product",
    "orders.view",
    "orders.manage",
  ],
  BITACORISTA: [
    "sidebar.bitacora",
    "sidebar.new_bitacora",
    "sidebar.formulas",
    "bitacora.capture",
    "bitacora.confirm_order",
    "formulas.view",
    "formulas.manage_catalog",
  ],
}

export function can(role: UserRole, permission: AppPermission): boolean {
  return ROLE_MATRIX[role].includes(permission)
}

/** Texto para pantalla de acceso denegado (rol o roles que operan el módulo). */
export function accessRestrictedRolesLabel(view: ActiveView): string {
  const map: Record<ActiveView, string> = {
    settings: "Distribuidor",
    dashboard: "Distribuidor o Gerente",
    bitacora: "Distribuidor (captura), Gerente (auditoría) o Bitacorista (captura)",
    "new-bitacora": "Distribuidor o Bitacorista (captura)",
    inventory: "Administrador o Distribuidor",
    orders: "Administrador o Distribuidor",
    formulas: "Distribuidor, Gerente o Bitacorista",
  }
  return map[view]
}

export function sidebarPermissionForView(view: ActiveView): AppPermission {
  const m: Record<ActiveView, AppPermission> = {
    dashboard: "sidebar.dashboard",
    bitacora: "sidebar.bitacora",
    "new-bitacora": "sidebar.new_bitacora",
    inventory: "sidebar.inventory",
    orders: "sidebar.orders",
    formulas: "sidebar.formulas",
    settings: "sidebar.settings",
  }
  return m[view]
}
