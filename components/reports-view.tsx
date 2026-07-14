"use client"

import { useCallback, useMemo, useState } from "react"
import {
  BarChart3,
  Car,
  FlaskConical,
  Loader2,
  FileDown,
  Users,
  AlertTriangle,
  ShieldCheck,
  ArrowLeftRight,
  type LucideIcon,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { SinRegistros } from "@/components/sin-registros"
import { useTranslation } from "@/components/language-context"
import { cn } from "@/lib/utils"
import { formatCurrency, formatPercent } from "@/lib/format"
import { formatMoneyDisplay, formatQuantityDisplay } from "@/lib/precision-math"
import { can, type AppPermission } from "@/lib/permissions"
import type { UserRole } from "@/lib/session-types"
import { supabase } from "@/lib/supabase/client"
import { generateReportAction } from "@/app/actions/reports"
import {
  defaultReportRange,
  type InventoryMovementReport,
  type MixedProductsReport,
  type PainterPerformanceReport,
  type ReportDateRange,
  type ReworkQualityReport,
  type VehicleCostReport,
  type WasteAuditReport,
} from "@/lib/reports-analytics"
import { REPORT_KIND_PERMISSION, type ReportKind } from "@/lib/reports-catalog"
import { moneyCell, numCell, openReportPrintWindow } from "@/lib/print-report"

const REPORT_CATALOG: Array<{
  kind: ReportKind
  permission: AppPermission
  icon: LucideIcon
  borderAccent: string
  titleKey: string
  descKey: string
}> = [
  {
    kind: "unit-profitability",
    permission: "reports.cost_vehicle",
    icon: Car,
    borderAccent: "border-l-sky-500",
    titleKey: "reports.gallery.unitProfitability.title",
    descKey: "reports.gallery.unitProfitability.description",
  },
  {
    kind: "staff-efficiency",
    permission: "reports.painter_performance",
    icon: Users,
    borderAccent: "border-l-violet-500",
    titleKey: "reports.gallery.staffEfficiency.title",
    descKey: "reports.gallery.staffEfficiency.description",
  },
  {
    kind: "supply-traceability",
    permission: "reports.mixed_products",
    icon: FlaskConical,
    borderAccent: "border-l-amber-500",
    titleKey: "reports.gallery.supplyTraceability.title",
    descKey: "reports.gallery.supplyTraceability.description",
  },
  {
    kind: "waste-audit",
    permission: "reports.waste_audit",
    icon: AlertTriangle,
    borderAccent: "border-l-orange-500",
    titleKey: "reports.gallery.wasteAudit.title",
    descKey: "reports.gallery.wasteAudit.description",
  },
  {
    kind: "rework-quality",
    permission: "reports.rework_quality",
    icon: ShieldCheck,
    borderAccent: "border-l-red-500",
    titleKey: "reports.gallery.reworkQuality.title",
    descKey: "reports.gallery.reworkQuality.description",
  },
  {
    kind: "inventory-movements",
    permission: "reports.inventory_movements",
    icon: ArrowLeftRight,
    borderAccent: "border-l-emerald-500",
    titleKey: "reports.gallery.inventoryMovements.title",
    descKey: "reports.gallery.inventoryMovements.description",
  },
]

const ALL_KINDS = REPORT_CATALOG.map((r) => r.kind)

function emptyRanges(initial: ReportDateRange): Record<ReportKind, ReportDateRange> {
  return ALL_KINDS.reduce(
    (acc, kind) => {
      acc[kind] = { ...initial }
      return acc
    },
    {} as Record<ReportKind, ReportDateRange>
  )
}

function DateRangeFields({
  range,
  onChange,
  idPrefix,
  fromLabel,
  toLabel,
}: {
  range: ReportDateRange
  onChange: (next: ReportDateRange) => void
  idPrefix: string
  fromLabel: string
  toLabel: string
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-from`} className="text-[11px] text-muted-foreground">
          {fromLabel}
        </Label>
        <Input
          id={`${idPrefix}-from`}
          type="date"
          value={range.from}
          onChange={(e) => onChange({ ...range, from: e.target.value })}
          className="h-9 text-sm bg-background"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-to`} className="text-[11px] text-muted-foreground">
          {toLabel}
        </Label>
        <Input
          id={`${idPrefix}-to`}
          type="date"
          value={range.to}
          onChange={(e) => onChange({ ...range, to: e.target.value })}
          className="h-9 text-sm bg-background"
        />
      </div>
    </div>
  )
}

function PreviewShell({
  title,
  periodLabel,
  scopeLabel,
  previewLabel,
  exportLabel,
  loading,
  error,
  onExport,
  exportDisabled,
  children,
}: {
  title: string
  periodLabel: string
  scopeLabel: string
  previewLabel: string
  exportLabel: string
  loading: boolean
  error: string | null
  onExport: () => void
  exportDisabled?: boolean
  children: React.ReactNode
}) {
  return (
    <Card className="border shadow-sm bg-card">
      <CardHeader className="pb-3 border-b border-border/60">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold">{title}</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              {previewLabel} · {scopeLabel} · {periodLabel}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onExport}
            disabled={loading || exportDisabled || !!error}
            className="gap-1.5"
          >
            <FileDown className="w-4 h-4" />
            {exportLabel}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            {previewLabel}…
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-destructive">{error}</p>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  )
}

export function ReportsView({
  organizationId,
  workshopIds,
  scopeLabel,
  role,
  organizationLogoUrl,
  organizationName,
}: {
  organizationId: string
  workshopIds: string[]
  scopeLabel: string
  role: UserRole
  organizationLogoUrl?: string | null
  organizationName: string
}) {
  const { t, language } = useTranslation()
  const initialRange = useMemo(() => defaultReportRange(), [])
  const brandLine = t("reports.gallery.brandLine")

  const [ranges, setRanges] = useState<Record<ReportKind, ReportDateRange>>(() =>
    emptyRanges(initialRange)
  )
  const [activePreview, setActivePreview] = useState<ReportKind | null>(null)
  const [loadingKind, setLoadingKind] = useState<ReportKind | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [vehicleReport, setVehicleReport] = useState<VehicleCostReport | null>(null)
  const [painterReport, setPainterReport] = useState<PainterPerformanceReport | null>(null)
  const [mixedReport, setMixedReport] = useState<MixedProductsReport | null>(null)
  const [wasteReport, setWasteReport] = useState<WasteAuditReport | null>(null)
  const [reworkReport, setReworkReport] = useState<ReworkQualityReport | null>(null)
  const [inventoryReport, setInventoryReport] = useState<InventoryMovementReport | null>(null)

  const visibleReports = useMemo(
    () => REPORT_CATALOG.filter((entry) => can(role, entry.permission)),
    [role]
  )

  const metaFor = (kind: ReportKind) => REPORT_CATALOG.find((r) => r.kind === kind)!

  const printReport = useCallback(
    (
      input: Omit<Parameters<typeof openReportPrintWindow>[0], "logoUrl" | "organizationName" | "lang">
    ) => {
      openReportPrintWindow({
        ...input,
        logoUrl: organizationLogoUrl,
        organizationName,
        lang: language,
      })
    },
    [organizationLogoUrl, organizationName, language]
  )

  const mc = useCallback((value: number) => moneyCell(value, language), [language])
  const nc = useCallback((value: number, decimals = 2) => numCell(value, decimals, language), [language])

  const generateReport = useCallback(
    async (kind: ReportKind) => {
      const permission = REPORT_KIND_PERMISSION[kind]
      if (!can(role, permission)) {
        setError(t("reports.gallery.loadError"))
        return
      }

      if (workshopIds.length === 0) {
        setError(t("reports.gallery.branchRequired"))
        setActivePreview(kind)
        return
      }

      const range = ranges[kind]
      if (range.from > range.to) {
        setError(t("reports.gallery.dateRangeError"))
        setActivePreview(kind)
        return
      }

      setActivePreview(kind)
      setLoadingKind(kind)
      setError(null)

      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        if (!accessToken) {
          setError(t("reports.gallery.loadError"))
          return
        }

        const result = await generateReportAction(
          accessToken,
          kind,
          organizationId,
          workshopIds,
          range
        )

        if (!result.ok) {
          setError(result.error)
          return
        }

        switch (result.kind) {
          case "unit-profitability":
            setVehicleReport(result.data as VehicleCostReport)
            break
          case "staff-efficiency":
            setPainterReport(result.data as PainterPerformanceReport)
            break
          case "supply-traceability":
            setMixedReport(result.data as MixedProductsReport)
            break
          case "waste-audit":
            setWasteReport(result.data as WasteAuditReport)
            break
          case "rework-quality":
            setReworkReport(result.data as ReworkQualityReport)
            break
          case "inventory-movements":
            setInventoryReport(result.data as InventoryMovementReport)
            break
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : t("reports.gallery.loadError"))
      } finally {
        setLoadingKind(null)
      }
    },
    [organizationId, ranges, role, t, workshopIds]
  )

  const periodFor = (kind: ReportKind, reportPeriod?: string) =>
    reportPeriod ?? `${ranges[kind].from} — ${ranges[kind].to}`

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <div className="rounded-2xl border border-border bg-gradient-to-br from-primary/5 via-card to-card p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold text-foreground tracking-tight">
              {t("reports.gallery.centerTitle")}
            </h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              {t("reports.gallery.centerIntro")}{" "}
              <strong className="text-foreground">{scopeLabel}</strong>
            </p>
          </div>
          <Badge variant="outline" className="text-[10px] shrink-0">
            {workshopIds.length} sede{workshopIds.length === 1 ? "" : "s"}
          </Badge>
        </div>
      </div>

      {workshopIds.length === 0 ? (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="py-8 text-center text-sm text-amber-900">
            {t("reports.gallery.branchRequired")}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibleReports.map((entry) => {
          const Icon = entry.icon
          const isActive = activePreview === entry.kind
          return (
            <Card
              key={entry.kind}
              className={cn(
                "border shadow-sm bg-card border-l-4 transition-all h-full flex flex-col",
                entry.borderAccent,
                isActive && "ring-2 ring-primary/25 shadow-md"
              )}
            >
              <CardHeader className="pb-2 flex-1">
                <CardTitle className="text-sm font-bold flex items-start gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary/80 border border-border">
                    <Icon className="w-4 h-4 text-primary" />
                  </span>
                  <span className="leading-snug pt-0.5">{t(entry.titleKey)}</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground leading-relaxed pl-10">
                  {t(entry.descKey)}
                </p>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <DateRangeFields
                  idPrefix={entry.kind}
                  range={ranges[entry.kind]}
                  onChange={(next) => setRanges((prev) => ({ ...prev, [entry.kind]: next }))}
                  fromLabel={t("reports.gallery.from")}
                  toLabel={t("reports.gallery.to")}
                />
                <Button
                  type="button"
                  className="w-full"
                  disabled={loadingKind === entry.kind || workshopIds.length === 0}
                  onClick={() => void generateReport(entry.kind)}
                >
                  {loadingKind === entry.kind ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {t("reports.gallery.generating")}
                    </>
                  ) : (
                    <>
                      <BarChart3 className="w-4 h-4 mr-2" />
                      {t("reports.gallery.generate")}
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {activePreview === "unit-profitability" && can(role, "reports.cost_vehicle") && (
        <PreviewShell
          title={t(metaFor("unit-profitability").titleKey)}
          periodLabel={periodFor("unit-profitability", vehicleReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "unit-profitability"}
          error={error}
          onExport={() => {
            if (!vehicleReport) return
            printReport({
              title: t(metaFor("unit-profitability").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: vehicleReport.periodLabel,
              summaryHtml: `
                <div class="kpi"><div class="kpi-label">OT cerradas</div><div class="kpi-value">${vehicleReport.rows.length}</div></div>
                <div class="kpi"><div class="kpi-label">Costo promedio por OT</div><div class="kpi-value">${mc(vehicleReport.avgCostPerOrder)}</div></div>
              `,
              tableHeadHtml: `<th>OT #</th><th>Placas</th><th>Modelo</th><th>Pintor</th><th class="num">Costo Pintura</th><th class="num">Complementarios</th><th class="num">Total</th>`,
              tableBodyHtml: vehicleReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.orderNum}</td><td>${r.plates}</td><td>${r.model}</td><td>${r.painter}</td><td class="num">${mc(r.paintCost)}</td><td class="num">${mc(r.auxiliaryCost)}</td><td class="num">${mc(r.totalCost)}</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!vehicleReport || vehicleReport.rows.length === 0}
        >
          {vehicleReport && vehicleReport.rows.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2 text-sm">
                  OT cerradas: <strong>{vehicleReport.rows.length}</strong>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                  Costo promedio por OT:{" "}
                  <strong>{formatCurrency(vehicleReport.avgCostPerOrder)}</strong>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm min-w-[760px]">
                  <thead className="bg-secondary/60 border-b border-border">
                    <tr>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">OT #</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Placas</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Modelo</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Pintor</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Costo Pintura</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Complementarios</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicleReport.rows.map((row, idx) => (
                      <tr key={`${row.orderNum}-${idx}`} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                        <td className="px-3 py-2.5 font-medium">{row.orderNum}</td>
                        <td className="px-3 py-2.5">{row.plates}</td>
                        <td className="px-3 py-2.5">{row.model}</td>
                        <td className="px-3 py-2.5">{row.painter}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatMoneyDisplay(row.paintCost)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatMoneyDisplay(row.auxiliaryCost)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{formatMoneyDisplay(row.totalCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}

      {activePreview === "staff-efficiency" && can(role, "reports.painter_performance") && (
        <PreviewShell
          title={t(metaFor("staff-efficiency").titleKey)}
          periodLabel={periodFor("staff-efficiency", painterReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "staff-efficiency"}
          error={error}
          onExport={() => {
            if (!painterReport) return
            printReport({
              title: t(metaFor("staff-efficiency").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: painterReport.periodLabel,
              tableHeadHtml: `<th>Pintor</th><th class="num">Autos</th><th class="num">Gasto Pintura</th><th class="num">Gasto Compl.</th><th class="num">Merma prom.</th><th class="num">Retrabajos</th><th class="num">Índice %</th>`,
              tableBodyHtml: painterReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.painterName}</td><td class="num">${r.vehiclesWorked}</td><td class="num">${mc(r.paintSpend)}</td><td class="num">${mc(r.auxiliarySpend)}</td><td class="num">${nc(r.avgWastePct, 1)}%</td><td class="num">${r.reworkCount}</td><td class="num">${nc(r.reworkIndexPct, 1)}%</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!painterReport || painterReport.rows.length === 0}
        >
          {painterReport && painterReport.rows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm min-w-[880px]">
                <thead className="bg-secondary/60 border-b border-border">
                  <tr>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Pintor</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Autos</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Gasto Pintura</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Gasto Compl.</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Merma prom.</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Retrabajos</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Índice %</th>
                  </tr>
                </thead>
                <tbody>
                  {painterReport.rows.map((row, idx) => (
                    <tr key={row.painterName} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                      <td className="px-3 py-2.5 font-medium">{row.painterName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{row.vehiclesWorked}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatMoneyDisplay(row.paintSpend)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatMoneyDisplay(row.auxiliarySpend)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatPercent(row.avgWastePct)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {row.reworkCount > 0 ? <span className="font-semibold text-red-700">{row.reworkCount}</span> : "0"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatPercent(row.reworkIndexPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}

      {activePreview === "supply-traceability" && can(role, "reports.mixed_products") && (
        <PreviewShell
          title={t(metaFor("supply-traceability").titleKey)}
          periodLabel={periodFor("supply-traceability", mixedReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "supply-traceability"}
          error={error}
          onExport={() => {
            if (!mixedReport) return
            printReport({
              title: t(metaFor("supply-traceability").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: mixedReport.periodLabel,
              tableHeadHtml: `<th>Fecha</th><th>OT</th><th>Fórmula</th><th>Código</th><th>Descripción</th><th>Ratio</th><th class="num">Cantidad</th><th class="num">Costo</th>`,
              tableBodyHtml: mixedReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.date}</td><td>${r.orderNum}</td><td>${r.formulaName}</td><td>${r.productCode}</td><td>${r.description}</td><td>${r.mixingRatio}</td><td class="num">${nc(r.actualQty, 3)} ${r.unit}</td><td class="num">${mc(r.cost)}</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!mixedReport || mixedReport.rows.length === 0}
        >
          {mixedReport && mixedReport.rows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm min-w-[980px]">
                <thead className="bg-secondary/60 border-b border-border">
                  <tr>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Fecha</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">OT</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Fórmula</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Código</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Descripción</th>
                    <th className="text-center px-3 py-2 text-[11px] uppercase text-muted-foreground">Ratio</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Cantidad real</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Costo</th>
                  </tr>
                </thead>
                <tbody>
                  {mixedReport.rows.map((row, idx) => (
                    <tr key={`${row.orderNum}-${row.productCode}-${idx}`} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                      <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{row.date}</td>
                      <td className="px-3 py-2.5 font-medium">{row.orderNum}</td>
                      <td className="px-3 py-2.5">{row.formulaName}</td>
                      <td className="px-3 py-2.5 font-mono text-xs">{row.productCode}</td>
                      <td className="px-3 py-2.5">{row.description}</td>
                      <td className="px-3 py-2.5 text-center text-xs">{row.mixingRatio}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatQuantityDisplay(row.actualQty, 3)} {row.unit}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">{formatMoneyDisplay(row.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}

      {activePreview === "waste-audit" && can(role, "reports.waste_audit") && (
        <PreviewShell
          title={t(metaFor("waste-audit").titleKey)}
          periodLabel={periodFor("waste-audit", wasteReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "waste-audit"}
          error={error}
          onExport={() => {
            if (!wasteReport) return
            printReport({
              title: t(metaFor("waste-audit").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: wasteReport.periodLabel,
              summaryHtml: `<div class="kpi"><div class="kpi-label">Pérdida total estimada</div><div class="kpi-value">${mc(wasteReport.totalMoneyLost)}</div></div>`,
              tableHeadHtml: `<th>Fecha</th><th>OT</th><th>Pintor</th><th>Fórmula</th><th class="num">Teórico</th><th class="num">Real</th><th class="num">Merma</th><th class="num">Merma %</th><th class="num">Dinero perdido</th>`,
              tableBodyHtml: wasteReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.date}</td><td>${r.orderNum}</td><td>${r.painter}</td><td>${r.formulaName}</td><td class="num">${nc(r.theoretical, 1)}</td><td class="num">${nc(r.realPrepared, 1)}</td><td class="num">${nc(r.wasteAmount, 1)}</td><td class="num">${nc(r.wastePct, 1)}%</td><td class="num">${mc(r.moneyLost)}</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!wasteReport || wasteReport.rows.length === 0}
        >
          {wasteReport && wasteReport.rows.length > 0 ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 inline-block">
                Pérdida total estimada: <strong>{formatCurrency(wasteReport.totalMoneyLost)}</strong>
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm min-w-[920px]">
                  <thead className="bg-secondary/60 border-b border-border">
                    <tr>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Fecha</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">OT</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Pintor</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Merma %</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Dinero perdido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wasteReport.rows.map((row, idx) => (
                      <tr key={`${row.orderNum}-${idx}`} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                        <td className="px-3 py-2.5">{row.date}</td>
                        <td className="px-3 py-2.5 font-medium">{row.orderNum}</td>
                        <td className="px-3 py-2.5">{row.painter}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatPercent(row.wastePct)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-orange-800">{formatMoneyDisplay(row.moneyLost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}

      {activePreview === "rework-quality" && can(role, "reports.rework_quality") && (
        <PreviewShell
          title={t(metaFor("rework-quality").titleKey)}
          periodLabel={periodFor("rework-quality", reworkReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "rework-quality"}
          error={error}
          onExport={() => {
            if (!reworkReport) return
            printReport({
              title: t(metaFor("rework-quality").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: reworkReport.periodLabel,
              summaryHtml: `
                <div class="kpi"><div class="kpi-label">Garantías (RETRABAJO)</div><div class="kpi-value">${reworkReport.reworkCount}</div></div>
                <div class="kpi"><div class="kpi-label">Costo extra total</div><div class="kpi-value">${mc(reworkReport.totalExtraCost)}</div></div>
              `,
              tableHeadHtml: `<th>Fecha</th><th>OT</th><th>Placas</th><th>Modelo</th><th>Pintor</th><th class="num">Costo total</th>`,
              tableBodyHtml: reworkReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.date}</td><td>${r.orderNum}</td><td>${r.plates}</td><td>${r.model}</td><td>${r.painter}</td><td class="num">${mc(r.totalCost)}</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!reworkReport || reworkReport.rows.length === 0}
        >
          {reworkReport && reworkReport.rows.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
                  Garantías: <strong>{reworkReport.reworkCount}</strong>
                </div>
                <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2 text-sm">
                  Costo extra: <strong>{formatCurrency(reworkReport.totalExtraCost)}</strong>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm min-w-[760px]">
                  <thead className="bg-secondary/60 border-b border-border">
                    <tr>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Fecha</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">OT</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Placas</th>
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Pintor</th>
                      <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Costo total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reworkReport.rows.map((row, idx) => (
                      <tr key={`${row.orderNum}-${idx}`} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                        <td className="px-3 py-2.5">{row.date}</td>
                        <td className="px-3 py-2.5 font-medium">{row.orderNum}</td>
                        <td className="px-3 py-2.5">{row.plates}</td>
                        <td className="px-3 py-2.5">{row.painter}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-red-800">{formatMoneyDisplay(row.totalCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}

      {activePreview === "inventory-movements" && can(role, "reports.inventory_movements") && (
        <PreviewShell
          title={t(metaFor("inventory-movements").titleKey)}
          periodLabel={periodFor("inventory-movements", inventoryReport?.periodLabel)}
          scopeLabel={scopeLabel}
          previewLabel={t("reports.gallery.previewLabel")}
          exportLabel={t("reports.gallery.exportPdf")}
          loading={loadingKind === "inventory-movements"}
          error={error}
          onExport={() => {
            if (!inventoryReport) return
            printReport({
              title: t(metaFor("inventory-movements").titleKey),
              subtitle: brandLine,
              scopeLabel,
              periodLabel: inventoryReport.periodLabel,
              tableHeadHtml: `<th>Fecha</th><th>Hora</th><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th>Motivo</th><th>Usuario</th>`,
              tableBodyHtml: inventoryReport.rows
                .map(
                  (r) =>
                    `<tr><td>${r.date}</td><td>${r.time}</td><td>${r.productName}</td><td>${r.direction === "in" ? "Entrada" : "Salida"}</td><td class="num">${nc(r.quantity, 3)} ${r.unit}</td><td>${r.reason}</td><td>${r.userName}</td></tr>`
                )
                .join(""),
            })
          }}
          exportDisabled={!inventoryReport || inventoryReport.rows.length === 0}
        >
          {inventoryReport && inventoryReport.rows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm min-w-[900px]">
                <thead className="bg-secondary/60 border-b border-border">
                  <tr>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Fecha</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Hora</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Producto</th>
                    <th className="text-center px-3 py-2 text-[11px] uppercase text-muted-foreground">Tipo</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Cantidad</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Motivo</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Usuario</th>
                  </tr>
                </thead>
                <tbody>
                  {inventoryReport.rows.map((row, idx) => (
                    <tr key={`${row.date}-${row.productCode}-${idx}`} className={cn("border-b border-border/50", idx % 2 ? "bg-secondary/15" : "bg-card")}>
                      <td className="px-3 py-2.5 tabular-nums">{row.date}</td>
                      <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{row.time}</td>
                      <td className="px-3 py-2.5">{row.productName}</td>
                      <td className="px-3 py-2.5 text-center">
                        <Badge variant="outline" className={cn("text-[10px]", row.direction === "in" ? "border-emerald-300 text-emerald-800 bg-emerald-50" : "border-red-300 text-red-800 bg-red-50")}>
                          {row.direction === "in" ? "Entrada" : "Salida"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatQuantityDisplay(row.quantity, 3)} {row.unit}</td>
                      <td className="px-3 py-2.5 text-sm">{row.reason}</td>
                      <td className="px-3 py-2.5 font-medium">{row.userName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !loadingKind && !error && <SinRegistros className="py-10" />
          )}
        </PreviewShell>
      )}
    </div>
  )
}
