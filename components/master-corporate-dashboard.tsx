"use client"

import { useEffect, useMemo, useState } from "react"
import type { AppSession } from "@/components/session-provider"
import { fetchInventoryItems, type InventoryItem } from "@/lib/inventory-store"
import { fetchWorkOrders, fetchWasteLogs, type SavedWorkOrder } from "@/lib/work-orders-store"
import { useTranslation } from "@/components/language-context"
import { formatPercent } from "@/lib/format"
import { safeNumber, safePercent } from "@/lib/analytics-safe"
import { formatQuantityDisplay } from "@/lib/precision-math"
import { translateMonth } from "@/lib/i18n/display-helpers"
import { AlertTriangle, BarChart3, Building2, Store, TrendingUp } from "lucide-react"
import { SinRegistros } from "@/components/sin-registros"
import { DashboardPeriodFilters } from "@/components/dashboard-period-filters"
import { LeakEfficiencyCard } from "@/components/leak-efficiency-card"
import {
  filterOrdersInPeriod,
  getMonthWeekOptions,
  getPeriodDateRange,
  groupOrdersByMonth,
  monthIndexFromAbbrev,
  MONTH_ORDER,
  monthAbbrevFromIndex,
  orderMaterialCost,
  orderRevenueAmount,
  branchProfitForMonth,
  computeProfitDelta,
  computeProfitDeltaPct,
  deltaVariationClass,
  formatSignedDeltaCurrency,
  formatSignedDeltaPercent,
  previousMonthYear,
  type PeriodFilter,
} from "@/lib/dashboard-period"
import { isRevenueOrder } from "@/lib/supply-types"
import { computeBranchEfficiencyFromPeriodData } from "@/lib/workshop-efficiency"
import { can } from "@/lib/permissions"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Rectangle,
} from "recharts"

function EfficiencyRankingBarShape(props: {
  payload?: { eficiencia: number | null }
  x?: number
  y?: number
  width?: number
  height?: number
  fill?: string
}) {
  if (props.payload?.eficiencia == null || !props.width || props.width <= 0) return null
  return <Rectangle {...props} radius={[0, 4, 4, 0]} />
}

type CorporateMetric = "utilidad" | "ingresos" | "margenPct"

const CHART_PRIMARY = "var(--primary)"
const CHART_SECONDARY = "color-mix(in srgb, var(--primary) 55%, #f4c430)"
const CHART_TERTIARY = "color-mix(in srgb, var(--primary) 40%, #22c55e)"

function branchAbbrev(name: string | null | undefined) {
  const clean = (name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0]!.slice(0, 2)}${parts[1]!.slice(0, 1)}`
  return clean.slice(0, 3)
}

function workshopChartLabel(name: string) {
  const trimmed = name.trim()
  return trimmed || "—"
}

export function MasterCorporateDashboard({
  session,
  onOpenOrderInBitacora: _onOpenOrderInBitacora,
}: {
  session: AppSession
  onOpenOrderInBitacora: (branchId: string, orderId: string) => void
}) {
  const { t, tParams, formatCurrency, formatNumber } = useTranslation()
  const filter = session.corporateBranchFilter
  const isGlobal = session.role === "DISTRIBUIDOR" && filter === "global"
  const branches = session.branches
  const [metric, setMetric] = useState<CorporateMetric>("utilidad")
  const [topN, setTopN] = useState<string>("8")
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("month")
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [selectedMonth, setSelectedMonth] = useState<string>(monthAbbrevFromIndex(new Date().getMonth()))
  const [selectedWeekId, setSelectedWeekId] = useState<string>("w1")
  const [clientNow, setClientNow] = useState<{ year: number; month: number; day: number } | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)
  const [ordersByBranch, setOrdersByBranch] = useState<Record<string, SavedWorkOrder[]>>({})
  const [inventoryByBranch, setInventoryByBranch] = useState<Record<string, InventoryItem[]>>({})
  const [wasteLogsByBranch, setWasteLogsByBranch] = useState<
    Record<string, Array<{ job_order_id: string; theoretical: number; real_amount: number; created_at: string }>>
  >({})
  const selectedMonthIdx = monthIndexFromAbbrev(selectedMonth)

  useEffect(() => {
    if (!session.organizationId || branches.length === 0) return
    let cancelled = false
    ;(async () => {
      const ordersEntries = await Promise.all(
        branches.map(async (b) => [b.id, await fetchWorkOrders(session.organizationId, b.id)] as const)
      )
      const invEntries = await Promise.all(
        branches.map(async (b) => [b.id, await fetchInventoryItems(session.organizationId, b.id)] as const)
      )
      const wasteEntries = await Promise.all(
        branches.map(async (b) => {
          const logs = await fetchWasteLogs(session.organizationId, b.id)
          return [
            b.id,
            logs.map((log) => ({
              job_order_id: log.orderId,
              theoretical: log.theoretical,
              real_amount: log.real,
              created_at: log.createdAt,
            })),
          ] as const
        })
      )
      if (!cancelled) {
        setOrdersByBranch(Object.fromEntries(ordersEntries))
        setInventoryByBranch(Object.fromEntries(invEntries))
        setWasteLogsByBranch(Object.fromEntries(wasteEntries))
      }
    })().catch(() => {
      if (!cancelled) {
        setOrdersByBranch({})
        setInventoryByBranch({})
        setWasteLogsByBranch({})
      }
    })
    return () => {
      cancelled = true
    }
  }, [session.organizationId, branches])

  /** Talleres incluidos en gráficas y KPI: solo la sede elegida, o todas en vista global. */
  const branchScope = useMemo(
    () => (isGlobal ? branches : branches.filter((b) => b.id === filter)),
    [branches, filter, isGlobal]
  )

  const branchNamesMap = useMemo(
    () => Object.fromEntries(branches.map((b) => [b.id, b.name])),
    [branches]
  )

  const efficiencyWorkshopIds = useMemo(() => branchScope.map((b) => b.id), [branchScope])

  useEffect(() => {
    const now = new Date()
    setClientNow({ year: now.getFullYear(), month: now.getMonth(), day: now.getDate() })
    setSelectedYear(now.getFullYear())
    setSelectedMonth(monthAbbrevFromIndex(now.getMonth()))
    setIsHydrated(true)
  }, [])

  const emptyPeriodMessage = t("dashboard.noDataForPeriod")

  const weekOptions = useMemo(() => {
    const monthIdx =
      periodFilter === "month" ? monthIndexFromAbbrev(selectedMonth) : selectedMonthIdx
    const cutoffDay =
      clientNow && selectedYear === clientNow.year && monthIdx === clientNow.month
        ? clientNow.day
        : undefined
    return getMonthWeekOptions(selectedYear, monthIdx, cutoffDay)
  }, [periodFilter, selectedYear, selectedMonth, selectedMonthIdx, clientNow])

  const selectedWeek = useMemo(
    () => weekOptions.find((w) => w.id === selectedWeekId) ?? weekOptions[weekOptions.length - 1] ?? null,
    [weekOptions, selectedWeekId]
  )

  useEffect(() => {
    if (weekOptions.length === 0) return
    if (!weekOptions.some((w) => w.id === selectedWeekId)) {
      setSelectedWeekId(weekOptions[weekOptions.length - 1]!.id)
    }
  }, [weekOptions, selectedWeekId])

  const periodOrdersByBranch = useMemo(() => {
    const out: Record<string, SavedWorkOrder[]> = {}
    const monthIdx = monthIndexFromAbbrev(selectedMonth)
    for (const b of branchScope) {
      const all = ordersByBranch[b.id] ?? []
      out[b.id] = filterOrdersInPeriod(all, periodFilter, {
        year: selectedYear,
        monthIdx,
        week: selectedWeek,
      })
    }
    return out
  }, [branchScope, ordersByBranch, periodFilter, selectedYear, selectedMonth, selectedWeek])

  const periodDateRange = useMemo(
    () =>
      getPeriodDateRange(periodFilter, {
        year: selectedYear,
        monthIdx: monthIndexFromAbbrev(selectedMonth),
        week: selectedWeek,
      }),
    [periodFilter, selectedYear, selectedMonth, selectedWeek]
  )

  const aggregates = useMemo(() => {
    let revenue = 0
    const criticalNationwide: Array<{ branch: string; item: string; qty: number; min: number; unit: string }> = []
    const efficiencySeries: Array<{ name: string; eficiencia: number | null; ingresos: number }> = []

    for (const b of branchScope) {
      const orders = periodOrdersByBranch[b.id] ?? []
      const sub = orders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
      revenue += sub
      const eficiencia = computeBranchEfficiencyFromPeriodData(
        orders,
        wasteLogsByBranch[b.id] ?? [],
        periodDateRange
      )
      efficiencySeries.push({
        name: workshopChartLabel(b.name),
        eficiencia,
        ingresos: Math.round(sub),
      })
      const inv = inventoryByBranch[b.id] ?? []
      inv.forEach((it) => {
        const ratio = it.minStock <= 0 ? 1 : it.quantity / it.minStock
        if (ratio <= 1) {
          criticalNationwide.push({
            branch: b.name,
            item: it.name,
            qty: it.quantity,
            min: it.minStock,
            unit: it.unit,
          })
        }
      })
    }

    return { revenue, criticalNationwide, efficiencySeries }
  }, [branchScope, periodOrdersByBranch, inventoryByBranch, wasteLogsByBranch, periodDateRange])

  const branchOperationalStats = useMemo(() => {
    return branchScope.map((b) => {
      const orders = periodOrdersByBranch[b.id] ?? []
      const active = orders.filter((o) => o.status === "active").length
      const drafts = orders.filter((o) => o.status === "draft").length
      const revenue = orders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
      const revenueOrderCount = orders.filter(
        (o) => o.status !== "draft" && isRevenueOrder(o.snapshot?.otType ?? o.otType)
      ).length
      const avgTicket = revenueOrderCount > 0 ? revenue / revenueOrderCount : 0
      const inventory = inventoryByBranch[b.id] ?? []
      const criticalItems = inventory.filter((it) => it.minStock > 0 && it.quantity / it.minStock <= 1).length
      const materialsUsed = orders.reduce((acc, o) => acc + safeNumber(o.realPrepared), 0)
      return {
        branchId: b.id,
        branchName: b.name,
        branchShort: branchAbbrev(b.name),
        active,
        drafts,
        avgTicket,
        criticalItems,
        materialsUsed,
        periodActive: active,
        periodDrafts: drafts,
        periodTicket: avgTicket,
      }
    })
  }, [branchScope, periodOrdersByBranch, inventoryByBranch])

  const availableMonths = MONTH_ORDER

  const yearOptions = useMemo(() => {
    const current = clientNow?.year ?? new Date().getFullYear()
    return Array.from({ length: 5 }, (_, i) => current - i)
  }, [clientNow])

  const monthlyRowsWithMargin = useMemo(() => {
    return branchScope.map((b) => {
      const orders = periodOrdersByBranch[b.id] ?? []
      if (orders.length === 0) {
        return {
          branchId: b.id,
          branchName: b.name,
          branchShort: branchAbbrev(b.name),
          rows: [] as Array<{ month: string; ingresos: number; costo: number; utilidad: number; margenPct: number }>,
        }
      }

      let rows: Array<{ month: string; ingresos: number; costo: number; utilidad: number; margenPct: number }> = []

      if (periodFilter === "year") {
        const yearOrders = filterOrdersInPeriod(orders, "year", { year: selectedYear })
        rows = groupOrdersByMonth(yearOrders, selectedYear).map((r) => ({
          ...r,
          margenPct: safePercent(r.utilidad, r.ingresos),
        }))
      } else {
        const ingresos = orders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
        const costo = orders.reduce((acc, o) => acc + orderMaterialCost(o), 0)
        const utilidad = ingresos - costo
        const label = selectedWeek
          ? `Sem ${selectedWeek.label}`
          : translateMonth(selectedMonth, t)
        rows = [
          {
            month: label,
            ingresos,
            costo,
            utilidad,
            margenPct: safePercent(utilidad, ingresos),
          },
        ]
      }

      return {
        branchId: b.id,
        branchName: b.name,
        branchShort: branchAbbrev(b.name),
        rows,
      }
    })
  }, [branchScope, periodOrdersByBranch, periodFilter, selectedYear, selectedMonth, selectedWeek, t])

  const selectedBranchesForChart = useMemo(() => {
    const withData = monthlyRowsWithMargin.filter((b) => b.rows.length > 0)
    const limit = Math.max(1, Number(topN) || 8)
    if (withData.length <= limit) return withData
    const ranked = withData
      .slice()
      .sort((a, b) => {
        const aSum = a.rows.reduce((acc, r) => acc + r.utilidad, 0)
        const bSum = b.rows.reduce((acc, r) => acc + r.utilidad, 0)
        return bSum - aSum
      })
    const top = ranked.slice(0, limit)
    const rest = ranked.slice(limit)
    if (rest.length === 0) return top
    const template = top[0]?.rows ?? []
    const othersRows = template.map((_, idx) => {
      const agg = rest.reduce(
        (acc, branch) => {
          const row = branch.rows[idx]
          if (!row) return acc
          acc.ingresos += row.ingresos
          acc.costo += row.costo
          acc.utilidad += row.utilidad
          return acc
        },
        { month: template[idx]?.month ?? "", ingresos: 0, costo: 0, utilidad: 0 }
      )
      return {
        ...agg,
        margenPct: safePercent(agg.utilidad, agg.ingresos),
      }
    })
    return [...top, { branchId: "others", branchName: t("corporate.otherShops"), branchShort: "OTR", rows: othersRows }]
  }, [monthlyRowsWithMargin, topN, t])

  const monthlyByBranchChart = useMemo(() => {
    const monthSet = selectedBranchesForChart[0]?.rows.map((r) => r.month) ?? []
    return monthSet.map((month, idx) => {
      const row: Record<string, string | number> = { mes: month }
      selectedBranchesForChart.forEach((b) => {
        const item = b.rows[idx]
        if (!item) {
          row[b.branchShort] = 0
          return
        }
        row[b.branchShort] =
          metric === "utilidad"
            ? item.utilidad
            : metric === "ingresos"
              ? item.ingresos
              : Number.isFinite(item.margenPct)
                ? Number(item.margenPct.toFixed(2))
                : 0
      })
      return row
    })
  }, [selectedBranchesForChart, metric])

  const monthlyComparisonRows = useMemo(() => {
    const monthIdx = monthIndexFromAbbrev(selectedMonth)
    const priorMonth = previousMonthYear(selectedYear, monthIdx)

    return selectedBranchesForChart.map((branch) => {
      const allOrders = ordersByBranch[branch.branchId] ?? []
      const last = branch.rows[branch.rows.length - 1]
      const prevRow = branch.rows[branch.rows.length - 2]

      let currentUtilidad = 0
      let previousUtilidad = 0

      if (periodFilter === "year") {
        if (last && prevRow) {
          currentUtilidad = last.utilidad
          previousUtilidad = prevRow.utilidad
        } else if (last) {
          currentUtilidad = last.utilidad
          const lastMonthIdx =
            typeof (last as { monthIdx?: number }).monthIdx === "number"
              ? (last as { monthIdx: number }).monthIdx
              : monthIdx
          const prior = previousMonthYear(selectedYear, lastMonthIdx)
          previousUtilidad = branchProfitForMonth(allOrders, prior.year, prior.monthIdx)
        }
      } else {
        currentUtilidad =
          branch.rows[0]?.utilidad ?? branchProfitForMonth(allOrders, selectedYear, monthIdx)
        previousUtilidad = branchProfitForMonth(allOrders, priorMonth.year, priorMonth.monthIdx)
      }

      const delta = computeProfitDelta(currentUtilidad, previousUtilidad)
      const deltaPct = computeProfitDeltaPct(currentUtilidad, previousUtilidad)
      const totalIngresos = branch.rows.reduce((acc, r) => acc + r.ingresos, 0)
      const totalCosto = branch.rows.reduce((acc, r) => acc + r.costo, 0)
      const totalUtilidad = branch.rows.reduce((acc, r) => acc + r.utilidad, 0)
      const marginPct = safePercent(totalUtilidad, totalIngresos)
      return {
        branchId: branch.branchId,
        branchName: branch.branchName,
        branchShort: branch.branchShort,
        totalIngresos,
        totalCosto,
        totalUtilidad,
        marginPct,
        delta,
        deltaPct,
      }
    })
  }, [selectedBranchesForChart, ordersByBranch, periodFilter, selectedYear, selectedMonth])

  const periodLabel =
    periodFilter === "month"
      ? selectedWeek
        ? tParams("filters.periodWeek", { label: selectedWeek.label })
        : tParams("filters.periodMonth", { month: translateMonth(selectedMonth, t), year: selectedYear })
      : selectedWeek
        ? tParams("filters.periodWeek", { label: `${translateMonth(selectedMonth, t)} ${selectedYear} · ${selectedWeek.label}` })
        : tParams("filters.periodYear", { year: selectedYear })

  if (!isHydrated) {
    return <div className="p-4 md:p-6 text-sm text-muted-foreground">{t("corporate.loading")}</div>
  }

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 max-w-[100vw] overflow-x-hidden">
      <div className="space-y-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-foreground">{t("corporate.view")}</h2>
            <Badge className={session.roleBadge.className}>{session.roleBadge.label}</Badge>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("header.selectWorkshop")}</Label>
            <Select
              value={filter === "global" ? "global" : filter}
              onValueChange={(v) => session.setCorporateBranchFilter(v === "global" ? "global" : v)}
            >
              <SelectTrigger className="w-full bg-card h-8 border-primary/35">
                <SelectValue placeholder={t("filters.filter")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="global">{t("corporate.globalTotal")}</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DashboardPeriodFilters
            periodFilter={periodFilter}
            onPeriodFilterChange={setPeriodFilter}
            selectedYear={selectedYear}
            onYearChange={setSelectedYear}
            yearOptions={yearOptions}
            selectedMonth={selectedMonth}
            onMonthChange={setSelectedMonth}
            monthOptions={availableMonths}
            selectedWeekId={selectedWeekId}
            onWeekChange={setSelectedWeekId}
            weekOptions={weekOptions}
          />
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("corporate.metric")}</Label>
            <Select value={metric} onValueChange={(v) => setMetric(v as CorporateMetric)}>
              <SelectTrigger className="w-full bg-card h-8 border-primary/25">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="utilidad">{t("metrics.profit")}</SelectItem>
                <SelectItem value="ingresos">{t("metrics.revenue")}</SelectItem>
                <SelectItem value="margenPct">{t("metrics.marginPct")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {isGlobal && (
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("corporate.topBranches")}</Label>
              <Select value={topN} onValueChange={setTopN}>
                <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="4">Top 4</SelectItem>
                  <SelectItem value="8">Top 8</SelectItem>
                  <SelectItem value="12">Top 12</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Store className="w-4 h-4 text-primary" />
              {t("corporate.activeWorkshops")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">{t("corporate.activeWorkshopsSub")}</p>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-primary">{formatNumber(branches.length)}</p>
            <p className="text-[11px] text-muted-foreground mt-2">{t("corporate.activeWorkshopsFoot")}</p>
          </CardContent>
        </Card>

        <Card className="border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-primary" />
              {t("corporate.networkRevenue")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {isGlobal ? tParams("corporate.revenueGlobalSub", { period: periodLabel }) : tParams("corporate.revenueBranchSub", { period: periodLabel })}
            </p>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-primary">{formatCurrency(aggregates.revenue)}</p>
            <p className="text-[11px] text-muted-foreground mt-2">{t("corporate.revenueSource")}</p>
          </CardContent>
        </Card>

        <Card className="border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Building2 className="w-4 h-4 text-primary" />
              {t("corporate.efficiencyRanking")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {isGlobal ? tParams("corporate.efficiencyGlobalSub", { period: periodLabel }) : tParams("corporate.efficiencyBranchSub", { period: periodLabel })}
            </p>
          </CardHeader>
          <CardContent className="h-[180px]">
            {aggregates.efficiencySeries.length === 0 ? (
              <SinRegistros message={emptyPeriodMessage} minHeight="10rem" />
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={aggregates.efficiencySeries} layout="vertical" margin={{ left: 4, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="name" width={112} tick={{ fontSize: 9 }} />
                <Tooltip
                  formatter={(val: number | null) => [
                    val == null ? "—" : `${val}`,
                    t("metrics.index"),
                  ]}
                  labelFormatter={(label) => String(label)}
                  cursor={{ fill: "color-mix(in srgb, var(--primary) 12%, transparent)" }}
                />
                <Bar
                  dataKey="eficiencia"
                  fill={CHART_PRIMARY}
                  radius={[0, 4, 4, 0]}
                  name={t("metrics.index")}
                  shape={EfficiencyRankingBarShape}
                />
              </BarChart>
            </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="border shadow-sm border-amber-400/40 bg-amber-50/60 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              {t("corporate.nationalAlerts")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {isGlobal ? t("corporate.alertsGlobalSub") : t("corporate.alertsBranchSub")}
            </p>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 max-h-[200px] overflow-y-auto text-xs">
              {aggregates.criticalNationwide.slice(0, 12).map((c, i) => (
                <li key={`${c.branch}-${c.item}-${i}`} className="flex gap-2 border-b border-border/40 pb-1.5 last:border-0">
                  <span className="font-semibold shrink-0 w-24 truncate">{c.branch}</span>
                  <span className="text-muted-foreground flex-1 min-w-0 truncate">{c.item}</span>
                  <span className="tabular-nums text-foreground shrink-0">
                    {formatQuantityDisplay(c.qty, 3)}/{formatQuantityDisplay(c.min, 3)} {c.unit}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {can(session.role, "dashboard.leak_efficiency") && (
        <LeakEfficiencyCard
          organizationId={session.organizationId}
          workshopIds={efficiencyWorkshopIds}
          branchNames={branchNamesMap}
          scopeLabel={isGlobal ? "Vista global · Total red" : `Sede · ${branches.find((b) => b.id === filter)?.name ?? ""}`}
          showBranchColumn={isGlobal || branchScope.length > 1}
        />
      )}

      <Card className="border shadow-sm transition-all duration-300">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-foreground">
            {t("corporate.monthlyCompare")} ({metric === "utilidad" ? t("metrics.profit") : metric === "ingresos" ? t("metrics.revenue") : t("metrics.marginPct")})
          </CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("corporate.filteredBy", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="h-[360px] overflow-x-auto">
          {monthlyByBranchChart.length === 0 ? (
            <SinRegistros message={emptyPeriodMessage} minHeight="16rem" />
          ) : (
          <div className="min-w-[880px] h-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyByBranchChart} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip
                  formatter={(val: number, name: string) => [
                    metric === "margenPct" ? formatPercent(val) : formatCurrency(val),
                    name,
                  ]}
                  labelFormatter={(label) => String(label)}
                  cursor={{ fill: "color-mix(in srgb, var(--primary) 12%, transparent)" }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {selectedBranchesForChart.map((b, idx) => (
                  <Bar
                    key={b.branchId}
                    dataKey={b.branchShort}
                    name={b.branchShort}
                    fill={idx === 0 ? CHART_PRIMARY : `color-mix(in srgb, var(--primary) ${Math.max(25, 88 - idx * 12)}%, white)`}
                    radius={[3, 3, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </CardContent>
      </Card>

      <Card className="border shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-primary" />
            {t("corporate.profitRanking")}
          </CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("corporate.activePeriod", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm min-w-[780px]">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase text-muted-foreground">
                <th className="py-2 pr-2">{t("corporate.branchCol")}</th>
                <th className="py-2 pr-2 text-right">{t("metrics.revenue")}</th>
                <th className="py-2 pr-2 text-right">{t("metrics.cost")}</th>
                <th className="py-2 pr-2 text-right">{t("metrics.profit")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.marginCol")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.profitDelta")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.profitDeltaPct")}</th>
              </tr>
            </thead>
            <tbody>
              {monthlyComparisonRows
                .slice()
                .sort((a, b) => b.totalUtilidad - a.totalUtilidad)
                .map((r) => (
                  <tr key={r.branchId} className="border-b border-border/40">
                    <td className="py-2 pr-2 font-medium">{r.branchName}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{formatCurrency(r.totalIngresos)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{formatCurrency(r.totalCosto)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{formatCurrency(r.totalUtilidad)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{formatPercent(r.marginPct)}</td>
                    <td className={`py-2 pr-2 text-right tabular-nums ${deltaVariationClass(r.delta)}`}>
                      {formatSignedDeltaCurrency(r.delta, formatCurrency)}
                    </td>
                    <td className={`py-2 pr-2 text-right tabular-nums ${deltaVariationClass(r.deltaPct)}`}>
                      {formatSignedDeltaPercent(r.deltaPct)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="border shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-foreground">{t("corporate.opsByBranch")}</CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("corporate.activePeriod", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase text-muted-foreground">
                <th className="py-2 pr-2">{t("corporate.branchCol")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.activeOt")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.drafts")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.avgTicket")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.inventoryAlerts")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.materialMl")}</th>
              </tr>
            </thead>
            <tbody>
              {branchOperationalStats.map((r) => (
                <tr key={r.branchId} className="border-b border-border/40">
                  <td className="py-2 pr-2 font-medium">{r.branchName}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{r.periodActive}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{r.periodDrafts}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatCurrency(r.periodTicket)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{r.criticalItems}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{r.materialsUsed.toLocaleString("es-MX")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Edición se realiza en wizard completo de Bitácora */}
    </div>
  )
}
