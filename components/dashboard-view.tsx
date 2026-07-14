"use client"

import { useEffect, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { formatPercent } from "@/lib/format"
import { translateMonth } from "@/lib/i18n/display-helpers"
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Layers,
  FlaskConical,
  AlertTriangle,
  Trash2,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { fetchWorkOrders, type SavedWorkOrder } from "@/lib/work-orders-store"
import { computeFormulaTotalCost, fetchFormulaCatalog } from "@/lib/paint-formulas"
import { isRevenueOrder, isReworkOrder } from "@/lib/supply-types"
import {
  divide,
  formatMoneyDisplay,
  formatQuantityDisplay,
  multiply,
  proportionalCost,
} from "@/lib/precision-math"
import { fetchInventoryItems } from "@/lib/inventory-store"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import type { AppSession } from "@/components/session-provider"
import { MasterCorporateDashboard } from "@/components/master-corporate-dashboard"
import {
  ActiveOrdersGrid,
  getUnifiedOrdersForBranch,
  type UnifiedOrder,
} from "@/components/work-orders-active-grid"
import { OperadorFocusDashboard } from "@/components/operador-dashboard"
import { SinRegistros } from "@/components/sin-registros"
import { DashboardPeriodFilters } from "@/components/dashboard-period-filters"
import { LeakEfficiencyCard } from "@/components/leak-efficiency-card"
import {
  filterOrdersInPeriod,
  getMonthWeekOptions,
  groupOrdersByMonth,
  monthIndexFromAbbrev,
  MONTH_ORDER,
  monthAbbrevFromIndex,
  orderMaterialCost,
  orderRevenueAmount,
  type PeriodFilter,
} from "@/lib/dashboard-period"
import { can } from "@/lib/permissions"
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  Legend,
  Cell,
} from "recharts"

const CHART_PRIMARY = "var(--primary)"

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

function ChartTooltipContent({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  const { formatCurrency } = useTranslation()
  if (!active || !payload?.length) return null
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground capitalize">{p.name}:</span>
          <span className="font-bold text-foreground">
            {typeof p.value === "number" && Number.isFinite(p.value) ? formatCurrency(p.value) : "—"}
          </span>
        </div>
      ))}
    </div>
  )
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────

interface KpiCardProps {
  title: string
  value: string
  sub: string
  delta?: number
  icon: React.ElementType
  accent?: boolean
}

function KpiCard({ title, value, sub, delta, icon: Icon, accent, deltaSuffix }: KpiCardProps & { deltaSuffix?: string }) {
  const hasDelta = delta !== undefined
  const deltaFinite = hasDelta && Number.isFinite(delta)
  const isZero = deltaFinite && delta === 0
  const isUp = deltaFinite && delta > 0
  return (
    <Card className={cn("border relative overflow-hidden shadow-sm", accent && "border-primary/40 bg-primary/5")}>
      <CardContent className="pt-5 pb-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{title}</p>
            <p className={cn("text-2xl font-bold mt-1 leading-tight", accent ? "text-primary" : "text-foreground")}>{value}</p>
            <p className="text-xs text-muted-foreground mt-1">{sub}</p>
          </div>
          <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", accent ? "bg-primary/15 border border-primary/25" : "bg-secondary border border-border")}>
            <Icon className={cn("w-5 h-5", accent ? "text-primary" : "text-muted-foreground")} />
          </div>
        </div>
        {hasDelta && (
          <div
            className={cn(
              "flex items-center gap-1 mt-3 text-xs font-semibold",
              isZero ? "text-slate-500" : isUp ? "text-emerald-600" : deltaFinite ? "text-red-500" : "text-slate-500"
            )}
          >
            {isZero ? null : isUp ? <TrendingUp className="w-3.5 h-3.5" /> : deltaFinite ? <TrendingDown className="w-3.5 h-3.5" /> : null}
            <span>
              {!deltaFinite ? "—" : isZero ? "0%" : `${isUp ? "+" : ""}${delta}%`} {deltaSuffix ?? ""}
            </span>
          </div>
        )}
      </CardContent>
      {accent && <div className="absolute inset-x-0 bottom-0 h-0.5 bg-primary/60 rounded-b-lg" />}
    </Card>
  )
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export function DashboardView({
  onOperatorGoBitacora,
  onOperatorGoFormulas,
  onOpenOrderInBitacora,
}: {
  onOperatorGoBitacora?: () => void
  onOperatorGoFormulas?: () => void
  onOpenOrderInBitacora?: (branchId: string, orderId: string) => void
}) {
  const session = useSession()
  if (session.role === "DISTRIBUIDOR") {
    return (
      <MasterCorporateDashboard
        session={session}
        onOpenOrderInBitacora={onOpenOrderInBitacora ?? (() => {})}
      />
    )
  }
  if (session.role === "BITACORISTA")
    return (
      <OperadorFocusDashboard
        session={session}
        onGoBitacora={onOperatorGoBitacora ?? (() => {})}
        onGoFormulas={onOperatorGoFormulas ?? (() => {})}
      />
    )
  const branchIdExec = session.operationalBranchId ?? session.personaHomeBranchId
  if (!branchIdExec) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Selecciona un taller para ver el panel gerente.
      </div>
    )
  }
  return <GerenteExecutiveDashboard branchId={branchIdExec} session={session} />
}

function GerenteExecutiveDashboard({ branchId, session }: { branchId: string; session: AppSession }) {
  const { t, tParams, formatCurrency, formatNumber } = useTranslation()
  const canEditOt = can(session.role, "dashboard.edit_ot_modal")
  const branchName = session.branches.find((b) => b.id === branchId)?.name ?? t("app.assignedBranch")
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("month")
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [selectedMonth, setSelectedMonth] = useState<string>(monthAbbrevFromIndex(new Date().getMonth()))
  const [selectedWeekId, setSelectedWeekId] = useState<string>("w1")
  const [isHydrated, setIsHydrated] = useState(false)
  const [clientNow, setClientNow] = useState<{ year: number; month: number; day: number } | null>(null)
  const emptyPeriodMessage = t("dashboard.noDataForPeriod")

  const [editDraft, setEditDraft] = useState<UnifiedOrder | null>(null)
  const [formulaMaterialId, setFormulaMaterialId] = useState("")
  const [formulaMaterialQty, setFormulaMaterialQty] = useState<number>(100)
  const [processiveMaterialId, setProcessiveMaterialId] = useState("")
  const [processiveMaterialQty, setProcessiveMaterialQty] = useState<number>(1)
  const [formulaCatalog, setFormulaCatalog] = useState<Awaited<ReturnType<typeof fetchFormulaCatalog>>>([])
  const [processiveCatalog, setProcessiveCatalog] = useState<Awaited<ReturnType<typeof fetchInventoryItems>>>([])
  const [orders, setOrders] = useState<UnifiedOrder[]>([])
  const [savedOrders, setSavedOrders] = useState<SavedWorkOrder[]>([])

  useEffect(() => {
    if (!session.organizationId || !branchId) return
    fetchFormulaCatalog(session.organizationId, branchId).then(setFormulaCatalog).catch(() => setFormulaCatalog([]))
    fetchInventoryItems(session.organizationId, branchId)
      .then((items) =>
        setProcessiveCatalog(
          items.filter((item) =>
            ["Abrasivos", "Diluyentes", "Adhesivos", "Selladores", "Aditivos"].includes(item.category)
          )
        )
      )
      .catch(() => setProcessiveCatalog([]))
  }, [session.organizationId, branchId])

  useEffect(() => {
    const now = new Date()
    setClientNow({ year: now.getFullYear(), month: now.getMonth(), day: now.getDate() })
    setSelectedYear(now.getFullYear())
    setSelectedMonth(monthAbbrevFromIndex(now.getMonth()))
    setIsHydrated(true)
  }, [])

  const yearOptions = useMemo(() => {
    const current = clientNow?.year ?? new Date().getFullYear()
    return Array.from({ length: 5 }, (_, i) => current - i)
  }, [clientNow])

  const selectedMonthIdx = monthIndexFromAbbrev(selectedMonth)

  const weekOptions = useMemo(() => {
    const monthIdx = periodFilter === "month" ? monthIndexFromAbbrev(selectedMonth) : selectedMonthIdx
    const cutoffDay =
      clientNow && selectedYear === clientNow.year && monthIdx === clientNow.month
        ? clientNow.day
        : undefined
    return getMonthWeekOptions(selectedYear, monthIdx, cutoffDay)
  }, [periodFilter, selectedYear, selectedMonth, selectedMonthIdx, clientNow])

  useEffect(() => {
    if (weekOptions.length === 0) return
    if (!weekOptions.some((w) => w.id === selectedWeekId)) {
      setSelectedWeekId(weekOptions[weekOptions.length - 1]!.id)
    }
  }, [weekOptions, selectedWeekId])

  const selectedWeek = useMemo(
    () => weekOptions.find((w) => w.id === selectedWeekId) ?? weekOptions[weekOptions.length - 1] ?? null,
    [weekOptions, selectedWeekId]
  )

  const periodOrders = useMemo(() => {
    return filterOrdersInPeriod(savedOrders, periodFilter, {
      year: selectedYear,
      monthIdx: monthIndexFromAbbrev(selectedMonth),
      week: selectedWeek,
    })
  }, [savedOrders, periodFilter, selectedYear, selectedMonth, selectedWeek])

  const rentabilityByMonth = useMemo(() => {
    if (periodOrders.length === 0) return []
    if (periodFilter === "year") {
      return groupOrdersByMonth(
        filterOrdersInPeriod(savedOrders, "year", { year: selectedYear }),
        selectedYear
      )
    }
    const ingresos = periodOrders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
    const costo = periodOrders.reduce((acc, o) => acc + orderMaterialCost(o), 0)
    const label = selectedWeek
      ? `Sem ${selectedWeek.label}`
      : translateMonth(selectedMonth, t)
    return [{ month: label, ingresos, costo, utilidad: ingresos - costo }]
  }, [periodOrders, periodFilter, savedOrders, selectedYear, selectedMonth, selectedWeek, t])

  const monthOptions = MONTH_ORDER

  const orderStats = useMemo(() => {
    if (periodOrders.length === 0) return null
    const revenueOrders = periodOrders.filter(
      (o) => o.status !== "draft" && isRevenueOrder(o.snapshot?.otType ?? o.otType)
    )
    if (revenueOrders.length === 0) return null
    const total = revenueOrders.reduce((acc, o) => acc + orderRevenueAmount(o), 0)
    const pieces = revenueOrders.reduce(
      (acc, o) => acc + (o.snapshot?.pieces?.reduce((s, p) => s + p.quantity, 0) ?? 0),
      0
    )
    return {
      avgCost: total / revenueOrders.length,
      avgPieces: pieces / revenueOrders.length,
      avgCostPerPiece: pieces > 0 ? total / pieces : 0,
      failureCost: periodOrders
        .filter((o) => isReworkOrder(o.snapshot?.otType ?? o.otType))
        .reduce((acc, o) => acc + orderRevenueAmount(o), 0),
    }
  }, [periodOrders])

  const profitabilityChartData = useMemo(
    () =>
      periodOrders.map((o) => ({
        order: o.orderNum,
        materialCost: Math.round(orderMaterialCost(o)),
        salePrice: orderRevenueAmount(o),
        excludesFromRevenue: !isRevenueOrder(o.snapshot?.otType ?? o.otType),
      })),
    [periodOrders]
  )

  const trendChartData = useMemo(() => {
    if (periodOrders.length === 0) return []
    if (periodFilter === "year") {
      return groupOrdersByMonth(periodOrders, selectedYear).map((row) => ({
        week: row.month,
        orders: periodOrders.filter((o) => {
          const d = new Date(o.createdAt)
          return d.getMonth() === row.monthIdx
        }).length,
      }))
    }
    return [{ week: selectedWeek ? `Sem ${selectedWeek.label}` : translateMonth(selectedMonth, t), orders: periodOrders.length }]
  }, [periodOrders, periodFilter, selectedYear, selectedMonth, selectedWeek, t])

  const periodLabel =
    periodFilter === "month"
      ? selectedWeek
        ? tParams("filters.periodWeek", { label: selectedWeek.label })
        : tParams("filters.periodMonth", { month: translateMonth(selectedMonth, t), year: selectedYear })
      : selectedWeek
        ? tParams("filters.periodWeek", { label: `${translateMonth(selectedMonth, t)} ${selectedYear} · ${selectedWeek.label}` })
        : tParams("filters.periodYear", { year: selectedYear })

  const filteredRentabilityByMonth = rentabilityByMonth

  useEffect(() => {
    if (!session.organizationId || !branchId) return
    getUnifiedOrdersForBranch(session.organizationId, branchId)
      .then(setOrders)
      .catch(() => setOrders([]))
    fetchWorkOrders(session.organizationId, branchId)
      .then(setSavedOrders)
      .catch(() => setSavedOrders([]))
  }, [session.organizationId, branchId])

  const patchOrder = (id: string, patch: Partial<UnifiedOrder>) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))
  }

  const openQuickEdit = (id: string) => {
    if (!canEditOt) return
    const found = orders.find((o) => o.id === id)
    if (!found || !found.isOpen) return
    setEditDraft({ ...found })
    setFormulaMaterialId("")
    setFormulaMaterialQty(100)
    setProcessiveMaterialId("")
    setProcessiveMaterialQty(1)
  }

  const saveQuickEdit = () => {
    if (!editDraft) return
    setOrders((prev) => prev.map((o) => (o.id === editDraft.id ? { ...editDraft } : o)))
    setEditDraft(null)
    setFormulaMaterialId("")
    setFormulaMaterialQty(100)
    setProcessiveMaterialId("")
    setProcessiveMaterialQty(1)
  }

  const closeOrderFromModal = () => {
    if (!editDraft) return
    patchOrder(editDraft.id, { ...editDraft, isOpen: false })
    setEditDraft(null)
    setFormulaMaterialId("")
    setFormulaMaterialQty(100)
    setProcessiveMaterialId("")
    setProcessiveMaterialQty(1)
  }

  const addFormulaMaterial = () => {
    if (!editDraft) return
    const selected = formulaCatalog.find((f) => f.id === formulaMaterialId)
    const qty = Number(formulaMaterialQty) || 0
    if (!selected || qty <= 0) return
    const baseCost = computeFormulaTotalCost(selected.components)
    const computedCost =
      selected.baseWeight > 0 ? multiply(baseCost, divide(qty, selected.baseWeight)) : 0
    if (computedCost <= 0) return
    const tag = `Fórmula: ${selected.clientCode} ${selected.name} (${formatQuantityDisplay(qty, 3)} g) (${formatMoneyDisplay(computedCost)})`
    setEditDraft((prev) =>
      prev
        ? {
            ...prev,
            supplies: [...prev.supplies, tag],
            publicPrice: prev.publicPrice + computedCost,
          }
        : prev
    )
    setFormulaMaterialId("")
    setFormulaMaterialQty(100)
  }

  const addProcessiveMaterial = () => {
    if (!editDraft) return
    const selected = processiveCatalog.find((i) => i.id === processiveMaterialId)
    const qty = Number(processiveMaterialQty) || 0
    if (!selected || qty <= 0) return
    const computedCost = proportionalCost(qty, selected.costPerUnit)
    const tag = `Procesivo: ${selected.name} (${formatQuantityDisplay(qty, 3)} ${selected.unit}) (${formatMoneyDisplay(computedCost)})`
    setEditDraft((prev) =>
      prev
        ? {
            ...prev,
            supplies: [...prev.supplies, tag],
            publicPrice: prev.publicPrice + computedCost,
          }
        : prev
    )
    setProcessiveMaterialId("")
    setProcessiveMaterialQty(1)
  }

  const extraItemsInDraft = (editDraft?.supplies ?? []).filter(
    (item) => item.startsWith("Fórmula: ") || item.startsWith("Procesivo: ")
  )

  const removeExtraMaterial = (itemLabel: string) => {
    if (!editDraft) return
    const match = itemLabel.match(/\(\$(\d+(?:\.\d+)?)\)$/)
    const amount = match ? Number(match[1]) : 0
    setEditDraft((prev) =>
      prev
        ? {
            ...prev,
            supplies: prev.supplies.filter((s) => s !== itemLabel),
            publicPrice: Math.max(0, prev.publicPrice - amount),
          }
        : prev
    )
  }

  if (!isHydrated) {
    return <div className="p-4 md:p-6 text-sm text-muted-foreground">{t("dashboard.loading")}</div>
  }

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 max-w-[100vw] overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-foreground">{t("dashboard.executiveTitle")}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{periodLabel}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2 items-end w-full">
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("header.selectWorkshop")}</Label>
            <div className="h-8 rounded-md border border-border bg-card px-3 flex items-center text-sm text-foreground">
              {branchName}
            </div>
          </div>
          <DashboardPeriodFilters
            periodFilter={periodFilter}
            onPeriodFilterChange={setPeriodFilter}
            selectedYear={selectedYear}
            onYearChange={setSelectedYear}
            yearOptions={yearOptions}
            selectedMonth={selectedMonth}
            onMonthChange={setSelectedMonth}
            monthOptions={monthOptions}
            selectedWeekId={selectedWeekId}
            onWeekChange={setSelectedWeekId}
            weekOptions={weekOptions}
          />
        </div>
      </div>

      {/* Rentabilidad de la sede asignada */}
      <Card className="border shadow-sm transition-all duration-300">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-foreground">
            {t("kpi.profitability")} · {branchName}
          </CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("filters.managerViewOnly", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="h-64">
          {filteredRentabilityByMonth.length === 0 ? (
            <SinRegistros message={emptyPeriodMessage} />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={filteredRentabilityByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip content={<ChartTooltipContent />} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="ingresos" name={t("metrics.revenue")} fill={CHART_PRIMARY} />
                <Bar dataKey="costo" name={t("metrics.supplyCost")} fill="color-mix(in srgb, var(--primary) 45%, #f4c430)" />
                <Bar dataKey="utilidad" name={t("metrics.profit")} fill="color-mix(in srgb, var(--primary) 35%, #22c55e)" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {can(session.role, "dashboard.leak_efficiency") && (
        <LeakEfficiencyCard
          organizationId={session.organizationId}
          workshopIds={[branchId]}
          branchNames={{ [branchId]: branchName }}
          scopeLabel={`Sede · ${branchName}`}
        />
      )}

      {/* Dashboard de gerente: solo métricas y estadísticas */}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title={t("kpi.monthlyConsumption")}
          value={orderStats ? `${formatNumber(orders.length)} OT` : "—"}
          sub={
            orderStats
              ? `${periodLabel}${orderStats.failureCost > 0 ? ` · Costo de falla: ${formatCurrency(orderStats.failureCost)}` : ""}`
              : "Sin registros"
          }
          icon={FlaskConical}
          accent
        />
        <KpiCard
          title={t("kpi.averageCost")}
          value={orderStats ? formatCurrency(orderStats.avgCost) : "—"}
          sub={orderStats ? `MXN ${t("kpi.avgOtSub")} · ${periodLabel}` : "Sin registros"}
          icon={DollarSign}
        />
        <KpiCard
          title={t("kpi.avgPiecesPerOt")}
          value={orderStats ? orderStats.avgPieces.toFixed(1) : "—"}
          sub={orderStats ? `${t("kpi.piecesPerOtSub")} · ${periodLabel}` : "Sin registros"}
          icon={Layers}
        />
        <KpiCard
          title={t("kpi.avgCostPerPiece")}
          value={orderStats ? formatCurrency(orderStats.avgCostPerPiece) : "—"}
          sub={orderStats ? `${t("kpi.costPerPieceSub")} · ${periodLabel}` : "Sin registros"}
          icon={TrendingUp}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Order Trend */}
        <Card className="border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-foreground">{t("dashboard.orderTrend")}</CardTitle>
            <p className="text-xs text-muted-foreground">{tParams("filters.seriesAdjusted", { period: periodLabel })}</p>
          </CardHeader>
          <CardContent>
            {trendChartData.length === 0 ? (
              <SinRegistros message={emptyPeriodMessage} minHeight="14rem" />
            ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={trendChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="week" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltipContent />} />
                <Line type="monotone" dataKey="orders" name={t("dashboard.ordersChart")} stroke={CHART_PRIMARY} strokeWidth={2.5} dot={{ fill: CHART_PRIMARY, r: 3 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Profitability Chart */}
      <Card className="border shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-sm font-bold text-foreground">{t("kpi.profitabilityByOrder")}</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">{tParams("filters.materialVsSale", { period: periodLabel })}</p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1.5"><span className="w-3 h-1.5 rounded bg-[oklch(0.50_0.14_280)] block" />{t("metrics.materialCost")}</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-1.5 rounded bg-[oklch(0.60_0.17_162)] block" />{t("metrics.salePrice")}</div>
              <div className="flex items-center gap-1.5"><span className="w-3 h-1.5 rounded bg-red-500 block" />Retrabajo (sin ingreso)</div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {profitabilityChartData.length === 0 ? (
            <SinRegistros message={emptyPeriodMessage} minHeight="14rem" />
          ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={profitabilityChartData} margin={{ top: 4, right: 4, left: -10, bottom: 0 }} barGap={3}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
              <XAxis dataKey="order" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltipContent />} cursor={{ fill: "color-mix(in srgb, var(--primary) 10%, transparent)" }} />
              <Bar dataKey="materialCost" name={t("metrics.cost")} fill="color-mix(in srgb, var(--primary) 55%, #6366f1)" radius={[3, 3, 0, 0]}>
                {profitabilityChartData.map((entry, index) => (
                  <Cell
                    key={`mat-${index}`}
                    fill={entry.excludesFromRevenue ? "color-mix(in srgb, var(--primary) 30%, #ef4444)" : "color-mix(in srgb, var(--primary) 55%, #6366f1)"}
                  />
                ))}
              </Bar>
              <Bar dataKey="salePrice" name={t("metrics.sale")} fill={CHART_PRIMARY} radius={[3, 3, 0, 0]}>
                {profitabilityChartData.map((entry, index) => (
                  <Cell
                    key={`sale-${index}`}
                    fill={entry.excludesFromRevenue ? "transparent" : CHART_PRIMARY}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Sin edición rápida OT en dashboard de gerente */}

    </div>
  )
}
