"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, BarChart3, Loader2, ShieldAlert } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { formatPercent } from "@/lib/format"
import { formatQuantityDisplay } from "@/lib/precision-math"
import {
  fetchPainterEfficiencyMetrics,
  type PainterEfficiencyReport,
} from "@/lib/efficiency-analytics"

export function LeakEfficiencyCard({
  organizationId,
  workshopIds,
  branchNames,
  scopeLabel,
  showBranchColumn = false,
}: {
  organizationId: string
  workshopIds: string[]
  branchNames?: Record<string, string>
  scopeLabel: string
  showBranchColumn?: boolean
}) {
  const [report, setReport] = useState<PainterEfficiencyReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const workshopKey = useMemo(() => workshopIds.slice().sort().join(","), [workshopIds])
  const branchNamesKey = useMemo(() => JSON.stringify(branchNames ?? {}), [branchNames])

  useEffect(() => {
    if (!organizationId || workshopIds.length === 0) {
      setReport(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchPainterEfficiencyMetrics(organizationId, workshopIds, branchNames ?? {})
      .then((data) => {
        if (!cancelled) setReport(data)
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "No se pudieron cargar métricas.")
          setReport(null)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [organizationId, workshopKey, branchNamesKey])

  const emptyCollecting = !loading && !error && (!report?.hasSufficientData || report.rows.length === 0)

  return (
    <Card className="border shadow-sm border-violet-300/40 bg-gradient-to-br from-violet-50/50 to-card dark:from-violet-950/20">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-violet-600" />
          Detección de Fugas y Eficiencia
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Ranking por merma promedio y uso de procesivos · {scopeLabel}
        </p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            Cargando indicadores…
          </div>
        ) : error ? (
          <div className="py-10 text-center text-sm text-destructive">{error}</div>
        ) : emptyCollecting ? (
          <div className="py-12 text-center space-y-2">
            <BarChart3 className="w-8 h-8 mx-auto text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">Recopilando datos de eficiencia…</p>
            <p className="text-[11px] text-muted-foreground max-w-md mx-auto">
              Se alimenta de registros de merma (<code className="text-xs">waste_logs</code>) y procesivos por OT (
              <code className="text-xs">job_order_processives</code>) conforme se confirman bitácoras.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 text-[11px]">
              <span className="rounded-md border border-border bg-card px-2 py-1">
                Merma red: <strong>{formatPercent(report!.networkAvgWastePct)}</strong>
              </span>
              {report!.networkSandpaperPerPiece !== null && (
                <span className="rounded-md border border-border bg-card px-2 py-1">
                  Lijas/pieza (prom.):{" "}
                  <strong>{formatQuantityDisplay(report!.networkSandpaperPerPiece, 2)}</strong>
                </span>
              )}
              {report!.networkProcessivesPerPiece !== null && (
                <span className="rounded-md border border-border bg-card px-2 py-1">
                  Procesivos/pieza (prom.):{" "}
                  <strong>{formatQuantityDisplay(report!.networkProcessivesPerPiece, 2)}</strong>
                </span>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-secondary/60 border-b border-border">
                  <tr>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground w-10">#</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Pintor</th>
                    {showBranchColumn && (
                      <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Sede</th>
                    )}
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">OT</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Merma prom.</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground w-20">Garantías</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Lijas/pieza</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Proceso</th>
                  </tr>
                </thead>
                <tbody>
                  {report!.rows.map((row, idx) => (
                    <tr
                      key={`${row.branchId}-${row.painterName}-${idx}`}
                      className={cn(
                        "border-b border-border/50",
                        idx % 2 ? "bg-secondary/15" : "bg-card",
                        row.wasteAlert === "critical" && "bg-red-50 border-red-100",
                        row.wasteAlert === "warning" && "bg-amber-50 border-amber-100"
                      )}
                    >
                      <td className="px-3 py-2.5 text-muted-foreground tabular-nums">{idx + 1}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            "font-semibold inline-flex items-center gap-1.5",
                            row.wasteAlert === "critical" && "text-red-700",
                            row.wasteAlert === "warning" && "text-amber-700",
                            row.wasteAlert === "ok" && "text-foreground"
                          )}
                        >
                          {(row.wasteAlert === "critical" || row.wasteAlert === "warning") && (
                            <AlertTriangle
                              className={cn(
                                "w-3.5 h-3.5 shrink-0",
                                row.wasteAlert === "critical" ? "text-red-600" : "text-amber-600"
                              )}
                            />
                          )}
                          {row.painterName}
                        </span>
                      </td>
                      {showBranchColumn && (
                        <td className="px-3 py-2.5 text-muted-foreground text-xs">{row.branchName}</td>
                      )}
                      <td className="px-3 py-2.5 text-right tabular-nums">{row.orderCount}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">
                        {row.wasteSampleCount > 0 ? formatPercent(row.avgWastePct) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {row.warrantyCount > 0 ? (
                          <span className="font-semibold text-red-700">{row.warrantyCount}</span>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                        {row.sandpaperPerPiece !== null
                          ? formatQuantityDisplay(row.sandpaperPerPiece, 2)
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.processDeviation ? (
                          <Badge
                            variant="outline"
                            className="text-[10px] border-amber-200 text-amber-800 bg-amber-50"
                          >
                            Desviación en Proceso
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-[10px] text-muted-foreground">
              Alerta ámbar/roja si la merma supera el promedio de la red. «Garantías» cuenta OT marcadas como
              RETRABAJO. «Desviación en Proceso» cuando el uso de procesivos por pieza excede ~30% el promedio.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
