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
  | "sidebar.profile"
  | "sidebar.reports"
  | "dashboard.corporate"
  | "dashboard.edit_ot_modal"
  | "dashboard.financial_margin"
  | "dashboard.leak_efficiency"
  | "reports.cost_vehicle"
  | "reports.painter_performance"
  | "reports.mixed_products"
  | "reports.waste_audit"
  | "reports.rework_quality"
  | "reports.inventory_movements"
  | "bitacora.capture"
  | "bitacora.audit_readonly"
  | "bitacora.edit_vehicle"
  | "bitacora.edit_pieces"
  | "bitacora.edit_mix"
  | "bitacora.edit_processives"
  | "bitacora.see_assigned"
  | "bitacora.evidence"
  | "bitacora.see_costs"
  | "bitacora.confirm_order"
  | "bitacora.delete_order"
  | "orders.close_order"
  | "orders.approve_critical_waste"
  | "inventory.view"
  | "inventory.edit_stock"
  | "inventory.audit"
  | "inventory.add_product"
  | "inventory.delete_product"
  | "orders.view"
  | "orders.manage"
  | "orders.receive_purchase"
  | "orders.see_sale_prices"
  | "formulas.view"
  | "formulas.manage_catalog"
  | "settings.network"
  | "users.manage_gerentes"
  | "users.manage_local_team"
  | "users.reset_pin"

const ROLE_MATRIX: Record<UserRole, AppPermission[]> = {
  DISTRIBUIDOR: [
    "sidebar.dashboard",
    "sidebar.bitacora",
    "sidebar.formulas",
    "sidebar.inventory",
    "sidebar.orders",
    "sidebar.settings",
    "sidebar.profile",
    "dashboard.corporate",
    "dashboard.financial_margin",
    "dashboard.leak_efficiency",
    "sidebar.reports",
    "reports.cost_vehicle",
    "reports.painter_performance",
    "reports.mixed_products",
    "reports.waste_audit",
    "reports.rework_quality",
    "bitacora.audit_readonly",
    "bitacora.see_costs",
    "inventory.view",
    "inventory.add_product",
    "inventory.edit_stock",
    "inventory.delete_product",
    "orders.view",
    "orders.manage",
    "orders.receive_purchase",
    "orders.see_sale_prices",
    "orders.approve_critical_waste",
    "formulas.view",
    "formulas.manage_catalog",
    "settings.network",
    "users.manage_gerentes",
    "users.reset_pin",
  ],
  GERENTE: [
    "sidebar.dashboard",
    "sidebar.bitacora",
    "sidebar.formulas",
    "sidebar.settings",
    "sidebar.profile",
    "users.manage_local_team",
    "users.reset_pin",
    "dashboard.edit_ot_modal",
    "dashboard.financial_margin",
    "dashboard.leak_efficiency",
    "sidebar.reports",
    "reports.cost_vehicle",
    "reports.painter_performance",
    "reports.mixed_products",
    "reports.waste_audit",
    "reports.rework_quality",
    "bitacora.audit_readonly",
    "bitacora.see_costs",
    "sidebar.orders",
    "orders.view",
    "orders.receive_purchase",
    "orders.close_order",
    "orders.approve_critical_waste",
    "formulas.view",
  ],
  ADMINISTRADOR: [
    "sidebar.profile",
    "sidebar.reports",
    "sidebar.inventory",
    "sidebar.orders",
    "reports.inventory_movements",
    "inventory.view",
    "inventory.edit_stock",
    "inventory.audit",
    "inventory.add_product",
    "inventory.delete_product",
    "orders.view",
    "orders.manage",
    "orders.receive_purchase",
  ],
  BITACORISTA: [
    "sidebar.profile",
    "sidebar.bitacora",
    "sidebar.new_bitacora",
    "sidebar.formulas",
    "bitacora.capture",
    "bitacora.edit_vehicle",
    "bitacora.edit_pieces",
    "bitacora.edit_mix",
    "bitacora.edit_processives",
    "bitacora.evidence",
    "bitacora.confirm_order",
    "formulas.view",
    "formulas.manage_catalog",
  ],
  PINTOR: [
    "sidebar.profile",
    "sidebar.bitacora",
    "sidebar.formulas",
    "bitacora.see_assigned",
    "bitacora.edit_mix",
    "bitacora.edit_processives",
    "bitacora.evidence",
    "bitacora.see_costs",
    "formulas.view",
  ],
  VISOR: [
    "sidebar.profile",
    "sidebar.bitacora",
    "sidebar.reports",
    "bitacora.audit_readonly",
    "bitacora.see_costs",
    "reports.cost_vehicle",
    "reports.painter_performance",
    "reports.mixed_products",
    "reports.waste_audit",
    "reports.rework_quality",
  ],
}

export function can(role: UserRole, permission: AppPermission): boolean {
  return ROLE_MATRIX[role]?.includes(permission) ?? false
}

/** Texto para pantalla de acceso denegado (rol o roles que operan el módulo). */
export function accessRestrictedRolesLabel(view: ActiveView): string {
  const map: Record<ActiveView, string> = {
    settings: "Distribuidor o Gerente (equipo local)",
    dashboard: "Distribuidor o Gerente",
    "new-bitacora": "Bitacorista (captura)",
    inventory: "Administrador (edición) o Distribuidor (consulta)",
    orders: "Administrador, Gerente o Distribuidor",
    formulas: "Distribuidor, Gerente, Bitacorista o Pintor (no Almacén)",
    bitacora:
      "Distribuidor/Gerente/Visor (consulta), Bitacorista (captura) o Pintor (asignadas)",
    profile: "Todos los usuarios autenticados",
    reportes: "Distribuidor, Gerente, Visor o Administrador (según reporte)",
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
    profile: "sidebar.profile",
    reportes: "sidebar.reports",
  }
  return m[view]
}
