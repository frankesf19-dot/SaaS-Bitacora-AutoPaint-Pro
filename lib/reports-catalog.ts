import type { AppPermission } from "@/lib/permissions"

export type ReportKind =
  | "unit-profitability"
  | "staff-efficiency"
  | "supply-traceability"
  | "waste-audit"
  | "rework-quality"
  | "inventory-movements"

export const REPORT_KIND_PERMISSION: Record<ReportKind, AppPermission> = {
  "unit-profitability": "reports.cost_vehicle",
  "staff-efficiency": "reports.painter_performance",
  "supply-traceability": "reports.mixed_products",
  "waste-audit": "reports.waste_audit",
  "rework-quality": "reports.rework_quality",
  "inventory-movements": "reports.inventory_movements",
}

export const FINANCIAL_REPORT_KINDS: ReportKind[] = [
  "unit-profitability",
  "staff-efficiency",
  "supply-traceability",
  "waste-audit",
  "rework-quality",
]
