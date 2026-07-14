"use server"

import type { ReportDateRange } from "@/lib/reports-analytics"
import {
  assertReportPermission,
  assertWorkshopScope,
  resolveReportAuth,
} from "@/lib/report-server-auth"
import {
  fetchInventoryMovementsReport,
  fetchMixedProductsReport,
  fetchPainterPerformanceReport,
  fetchReworkQualityReport,
  fetchVehicleCostReport,
  fetchWasteAuditReport,
  type InventoryMovementReport,
  type MixedProductsReport,
  type PainterPerformanceReport,
  type ReworkQualityReport,
  type VehicleCostReport,
  type WasteAuditReport,
} from "@/lib/reports-analytics-core"
import { REPORT_KIND_PERMISSION, type ReportKind } from "@/lib/reports-catalog"

export type ReportActionResult =
  | {
      ok: true
      kind: ReportKind
      data:
        | VehicleCostReport
        | PainterPerformanceReport
        | MixedProductsReport
        | WasteAuditReport
        | ReworkQualityReport
        | InventoryMovementReport
    }
  | { ok: false; error: string }

export async function generateReportAction(
  accessToken: string,
  kind: ReportKind,
  organizationId: string,
  workshopIds: string[],
  range: ReportDateRange
): Promise<ReportActionResult> {
  if (!range.from || !range.to || range.from > range.to) {
    return { ok: false, error: "Rango de fechas inválido." }
  }

  const permission = REPORT_KIND_PERMISSION[kind]
  const auth = await resolveReportAuth(accessToken, organizationId)
  if (!auth.ok) {
    return { ok: false, error: auth.error }
  }

  const perm = assertReportPermission(auth.ctx.role, permission)
  if (!perm.ok) {
    return { ok: false, error: perm.error }
  }

  const { data: profileRow } = await auth.ctx.client
    .from("profiles")
    .select("workshop_id")
    .eq("id", auth.ctx.userId)
    .maybeSingle()

  const scope = await assertWorkshopScope(
    auth.ctx.client,
    organizationId,
    auth.ctx.role,
    workshopIds,
    profileRow?.workshop_id ?? null
  )
  if (!scope.ok) {
    return { ok: false, error: scope.error }
  }

  const uniqueWorkshopIds = [...new Set(workshopIds.filter(Boolean))]

  try {
    switch (kind) {
      case "unit-profitability":
        return {
          ok: true,
          kind,
          data: await fetchVehicleCostReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      case "staff-efficiency":
        return {
          ok: true,
          kind,
          data: await fetchPainterPerformanceReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      case "supply-traceability":
        return {
          ok: true,
          kind,
          data: await fetchMixedProductsReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      case "waste-audit":
        return {
          ok: true,
          kind,
          data: await fetchWasteAuditReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      case "rework-quality":
        return {
          ok: true,
          kind,
          data: await fetchReworkQualityReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      case "inventory-movements":
        return {
          ok: true,
          kind,
          data: await fetchInventoryMovementsReport(
            auth.ctx.client,
            organizationId,
            uniqueWorkshopIds,
            range
          ),
        }
      default:
        return { ok: false, error: "Tipo de reporte no reconocido." }
    }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo generar el reporte.",
    }
  }
}
