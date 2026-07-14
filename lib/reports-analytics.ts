export interface ReportDateRange {
  from: string
  to: string
}

export function defaultReportRange(): ReportDateRange {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  return { from, to }
}

export function formatReportPeriod(range: ReportDateRange): string {
  return `${range.from} — ${range.to}`
}

export type {
  VehicleCostReport,
  VehicleCostReportRow,
  PainterPerformanceReport,
  PainterPerformanceRow,
  MixedProductsReport,
  MixedProductRow,
  WasteAuditReport,
  WasteAuditRow,
  ReworkQualityReport,
  ReworkQualityRow,
  InventoryMovementReport,
  InventoryMovementReportRow,
} from "@/lib/reports-analytics-core"
