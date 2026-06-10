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
  Star,
  AlertTriangle,
  Printer,
  Trash2,
  User,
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
import {
  readWorkOrdersForBranch,
  writeWorkOrdersForBranch,
  type SavedWorkOrder,
} from "@/lib/work-orders-store"
import { computeFormulaTotalCost, readFormulaCatalog } from "@/lib/paint-formulas"
import {
  divide,
  formatMoneyDisplay,
  formatQuantityDisplay,
  multiply,
  proportionalCost,
} from "@/lib/precision-math"
import { readInventoryForBranch } from "@/lib/inventory-store"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import type { DemoSession } from "@/components/session-provider"
import { MasterCorporateDashboard } from "@/components/master-corporate-dashboard"
import {
  ActiveOrdersGrid,
  getUnifiedOrdersForBranch,
  mergeWithSavedOrders,
  printOrderSummary,
  writeDashboardOrders,
  type UnifiedOrder,
} from "@/components/work-orders-active-grid"
import { OperadorFocusDashboard } from "@/components/operador-dashboard"
import { can } from "@/lib/permissions"
import { MOCK_BRANCHES, MOCK_OPERATORS } from "@/lib/multi-site-mock"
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
  AreaChart,
  Area,
} from "recharts"

const MONTHLY_CONSUMPTION = [
  { month: "Ene", paint: 18400, clear: 14200, thinner: 9600 },
  { month: "Feb", paint: 21000, clear: 16800, thinner: 11200 },
  { month: "Mar", paint: 19500, clear: 15400, thinner: 10300 },
  { month: "Abr", paint: 24800, clear: 19600, thinner: 13000 },
  { month: "May", paint: 22100, clear: 17500, thinner: 11700 },
  { month: "Jun", paint: 26400, clear: 20800, thinner: 13900 },
]

const PROFITABILITY_DATA = [
  { order: "OT-041", materialCost: 1240, salePrice: 3800 },
  { order: "OT-042", materialCost: 2180, salePrice: 6200 },
  { order: "OT-043", materialCost: 890, salePrice: 2400 },
  { order: "OT-044", materialCost: 3410, salePrice: 8900 },
  { order: "OT-045", materialCost: 1750, salePrice: 4600 },
  { order: "OT-046", materialCost: 2600, salePrice: 7100 },
  { order: "OT-047", materialCost: 4100, salePrice: 9800 },
]

const PAINTERS = [
  { name: "Carlos Vega", materialsUsed: 48200, rework: 2.1, totalCost: 9240, jobs: 18, rating: 4.8 },
  { name: "Luis Hernández", materialsUsed: 39800, rework: 4.7, totalCost: 7620, jobs: 14, rating: 4.2 },
  { name: "Pedro Torres", materialsUsed: 55100, rework: 1.2, totalCost: 10560, jobs: 22, rating: 4.9 },
  { name: "Andrés Morales", materialsUsed: 31500, rework: 8.3, totalCost: 6040, jobs: 11, rating: 3.6 },
]

const TREND_DATA = [
  { week: "S1", orders: 4, avgCost: 3200 },
  { week: "S2", orders: 7, avgCost: 3800 },
  { week: "S3", orders: 5, avgCost: 3100 },
  { week: "S4", orders: 9, avgCost: 4200 },
  { week: "S5", orders: 8, avgCost: 3900 },
  { week: "S6", orders: 11, avgCost: 4600 },
  { week: "S7", orders: 10, avgCost: 4400 },
  { week: "S8", orders: 13, avgCost: 5100 },
]

type PeriodFilter = "week" | "month" | "year"
type WeekOption = { id: string; label: string; fractionOfMonth: number }
const MONTH_ORDER = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
const BASE_DEMO_YEAR = 2024

function monthIndexFromAbbrev(month: string) {
  const idx = MONTH_ORDER.indexOf(month)
  return idx >= 0 ? idx : 0
}

function yearScaleFactor(year: number) {
  return Math.max(0.5, 1 + (year - BASE_DEMO_YEAR) * 0.06)
}

function getMonthWeekOptions(year: number, monthIdx: number, cutoffDay?: number): WeekOption[] {
  const first = new Date(year, monthIdx, 1)
  const last = new Date(year, monthIdx + 1, 0)
  const effectiveLast = typeof cutoffDay === "number" ? new Date(year, monthIdx, Math.min(cutoffDay, last.getDate())) : last
  if (effectiveLast < first) return []
  const totalDaysInMonth = last.getDate()
  const out: WeekOption[] = []
  let cursor = new Date(first)
  let idx = 1
  while (cursor <= effectiveLast) {
    const end = new Date(cursor)
    end.setDate(Math.min(cursor.getDate() + 6, effectiveLast.getDate()))
    const days = end.getDate() - cursor.getDate() + 1
    out.push({
      id: `w${idx}`,
      label: `${cursor.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit" })} - ${end.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit" })}`,
      fractionOfMonth: days / totalDaysInMonth,
    })
    cursor = new Date(end)
    cursor.setDate(end.getDate() + 1)
    idx += 1
  }
  return out
}

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

function ChartTooltipContent({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  const { formatNumber } = useTranslation()
  if (!active || !payload?.length) return null
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="font-semibold text-foreground mb-1">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground capitalize">{p.name}:</span>
          <span className="font-bold text-foreground">
            {typeof p.value === "number" && p.value > 999 ? formatNumber(p.value) : p.value}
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
  const up = delta !== undefined && delta >= 0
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
        {delta !== undefined && (
          <div className={cn("flex items-center gap-1 mt-3 text-xs font-semibold", up ? "text-emerald-600" : "text-red-500")}>
            {up ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            <span>{up ? "+" : ""}{delta}% {deltaSuffix ?? ""}</span>
          </div>
        )}
      </CardContent>
      {accent && <div className="absolute inset-x-0 bottom-0 h-0.5 bg-primary/60 rounded-b-lg" />}
    </Card>
  )
}

// ─── Painter Table ────────────────────────────────────────────────────────────

function PainterTable({ branchId, periodFactor }: { branchId: string; periodFactor: number }) {
  const { t, formatNumber, formatCurrency } = useTranslation()
  const localized = MOCK_OPERATORS.filter((o) => o.branchId === branchId)
  const rows =
    localized.length > 0
      ? localized
          .map((o, i) => ({
            key: o.id,
            name: o.displayName,
            jobs: Math.max(1, Math.round((o.materialsUsedDemo / 4000) * periodFactor)),
            materialsUsed: Math.round(o.materialsUsedDemo * periodFactor),
            rework: o.wastePctDemo,
            totalCost: Math.round(o.materialsUsedDemo * 0.18 * periodFactor),
            rating: Number((5 - Math.min(o.wastePctDemo, 4.5) * 0.5).toFixed(1)),
            top: i === 0,
          }))
          .sort((a, b) => b.rating - a.rating)
      : PAINTERS.sort((a, b) => b.rating - a.rating).map((p, i) => ({
          key: p.name,
          name: p.name,
          jobs: p.jobs,
          materialsUsed: p.materialsUsed,
          rework: p.rework,
          totalCost: p.totalCost,
          rating: p.rating,
          top: i === 0,
        }))

  return (
    <Card className="border shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
          <Star className="w-4 h-4 text-primary" />
          {t("dashboard.painterSupervision")} · {MOCK_BRANCHES.find((b) => b.id === branchId)?.name ?? t("app.yourShop")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("dashboard.painterSupervisionSub")}</p>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.painter")}</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.ordersCol")}</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.materialsMl")}</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.wastePct")}</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.totalCost")}</th>
                <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("dashboard.rating")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => {
                const reworkHigh = p.rework > 5
                return (
                  <tr key={p.key} className={cn("border-b border-border/50 hover:bg-muted/30 transition-colors", i % 2 === 0 ? "bg-card" : "bg-muted/20")}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-bold text-primary">
                          {p.name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                        </div>
                        <span className="font-medium text-foreground">{p.name}</span>
                        {p.top && <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-[10px] px-1.5 h-4">{t("dashboard.top")}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-foreground">{p.jobs}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{formatNumber(p.materialsUsed)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className={cn("font-semibold", reworkHigh ? "text-red-500" : "text-emerald-600")}>
                        {reworkHigh && <AlertTriangle className="w-3 h-3 inline mr-1" />}
                        {formatPercent(p.rework)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{formatCurrency(p.totalCost)}</td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                        <span className="font-semibold text-foreground text-xs">{p.rating}</span>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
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
  return <GerenteExecutiveDashboard branchId={branchIdExec} session={session} />
}

function GerenteExecutiveDashboard({ branchId, session }: { branchId: string; session: DemoSession }) {
  const { t, tParams, formatCurrency, formatNumber, locale } = useTranslation()
  const canEditOt = can(session.role, "dashboard.edit_ot_modal")
  const branchName = MOCK_BRANCHES.find((b) => b.id === branchId)?.name ?? t("app.assignedBranch")
  const rentabilityByMonthMap: Record<string, Array<{ month: string; ingresos: number; costo: number; utilidad: number }>> = {
    "branch-gdl-matriz": [
      { month: "Ene", ingresos: 2800, costo: 1700, utilidad: 1100 },
      { month: "Feb", ingresos: 3100, costo: 1880, utilidad: 1220 },
      { month: "Mar", ingresos: 3250, costo: 1990, utilidad: 1260 },
      { month: "Abr", ingresos: 3050, costo: 1860, utilidad: 1190 },
      { month: "May", ingresos: 3420, costo: 2070, utilidad: 1350 },
      { month: "Jun", ingresos: 3320, costo: 2100, utilidad: 1220 },
    ],
    "branch-mt-centro": [
      { month: "Ene", ingresos: 2400, costo: 1500, utilidad: 900 },
      { month: "Feb", ingresos: 2610, costo: 1630, utilidad: 980 },
      { month: "Mar", ingresos: 2700, costo: 1710, utilidad: 990 },
      { month: "Abr", ingresos: 2550, costo: 1620, utilidad: 930 },
      { month: "May", ingresos: 2890, costo: 1770, utilidad: 1120 },
      { month: "Jun", ingresos: 2950, costo: 1850, utilidad: 1100 },
    ],
  }
  const rentabilityByMonth = rentabilityByMonthMap[branchId] ?? [
    { month: "Ene", ingresos: 2000, costo: 1300, utilidad: 700 },
    { month: "Feb", ingresos: 2150, costo: 1400, utilidad: 750 },
    { month: "Mar", ingresos: 2300, costo: 1500, utilidad: 800 },
    { month: "Abr", ingresos: 2250, costo: 1460, utilidad: 790 },
    { month: "May", ingresos: 2410, costo: 1560, utilidad: 850 },
    { month: "Jun", ingresos: 2480, costo: 1610, utilidad: 870 },
  ]
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("month")
  const [selectedYear, setSelectedYear] = useState<number>(BASE_DEMO_YEAR)
  const [selectedMonth, setSelectedMonth] = useState<string>("Jun")
  const [selectedWeekId, setSelectedWeekId] = useState<string>("w1")
  const [isHydrated, setIsHydrated] = useState(false)
  const [clientNow, setClientNow] = useState<{ year: number; month: number; day: number } | null>(null)

  const [editDraft, setEditDraft] = useState<UnifiedOrder | null>(null)
  const [formulaMaterialId, setFormulaMaterialId] = useState("")
  const [formulaMaterialQty, setFormulaMaterialQty] = useState<number>(100)
  const [processiveMaterialId, setProcessiveMaterialId] = useState("")
  const [processiveMaterialQty, setProcessiveMaterialQty] = useState<number>(1)
  const formulaCatalog = readFormulaCatalog()
  const processiveCatalog = readInventoryForBranch(branchId).filter((item) =>
    ["Abrasivos", "Diluyentes", "Adhesivos", "Selladores", "Aditivos"].includes(item.category)
  )
  const [orders, setOrders] = useState<UnifiedOrder[]>([])

  useEffect(() => {
    const now = new Date()
    setClientNow({ year: now.getFullYear(), month: now.getMonth(), day: now.getDate() })
    setSelectedYear(now.getFullYear())
    setIsHydrated(true)
  }, [])

  const yearOptions = useMemo(() => {
    const current = clientNow?.year ?? BASE_DEMO_YEAR
    return Array.from({ length: 5 }, (_, i) => current - i)
  }, [clientNow])

  const monthOptions = useMemo(() => rentabilityByMonth.map((r) => r.month), [rentabilityByMonth])
  const selectedMonthIdx = monthIndexFromAbbrev(selectedMonth)
  const weekOptions = useMemo(() => {
    const cutoffDay =
      clientNow && selectedYear === clientNow.year && selectedMonthIdx === clientNow.month ? clientNow.day : undefined
    return getMonthWeekOptions(selectedYear, selectedMonthIdx, cutoffDay)
  }, [selectedYear, selectedMonthIdx, clientNow])

  useEffect(() => {
    if (weekOptions.length === 0) return
    if (!weekOptions.some((w) => w.id === selectedWeekId)) {
      setSelectedWeekId(weekOptions[weekOptions.length - 1]!.id)
    }
  }, [weekOptions, selectedWeekId])

  const selectedWeek = useMemo(
    () => weekOptions.find((w) => w.id === selectedWeekId) ?? weekOptions[weekOptions.length - 1],
    [weekOptions, selectedWeekId]
  )

  const periodFactor = useMemo(() => {
    const y = yearScaleFactor(selectedYear)
    if (periodFilter === "year") return 12 * y
    const isCurrentMonthInCurrentYear = !!clientNow && selectedYear === clientNow.year && selectedMonthIdx === clientNow.month
    if (periodFilter === "month") {
      if (!isCurrentMonthInCurrentYear) return 1 * y
      return ((clientNow?.day ?? 1) / new Date(selectedYear, selectedMonthIdx + 1, 0).getDate()) * y
    }
    return (selectedWeek?.fractionOfMonth ?? 0.25) * y
  }, [periodFilter, selectedYear, selectedMonthIdx, selectedWeek, clientNow])

  const periodLabel =
    periodFilter === "week"
      ? tParams("filters.periodWeek", { label: selectedWeek?.label ?? translateMonth(selectedMonth, t) })
      : periodFilter === "month"
        ? tParams("filters.periodMonth", { month: translateMonth(selectedMonth, t), year: selectedYear })
        : tParams("filters.periodYear", { year: selectedYear })

  const consumptionChartData = useMemo(() => {
    const scaled = MONTHLY_CONSUMPTION.map((r) => ({
      ...r,
      paint: Math.round(r.paint * periodFactor),
      clear: Math.round(r.clear * periodFactor),
      thinner: Math.round(r.thinner * periodFactor),
    }))
    if (periodFilter !== "month") return scaled
    const idx = scaled.findIndex((r) => r.month === selectedMonth)
    const row = scaled[idx >= 0 ? idx : scaled.length - 1]
    return row ? [row] : []
  }, [periodFactor, periodFilter, selectedMonth])

  const filteredRentabilityByMonth = useMemo(() => {
    const yFactor = yearScaleFactor(selectedYear)
    const rows = rentabilityByMonth.map((r) => ({
      month: r.month,
      ingresos: r.ingresos * yFactor,
      costo: r.costo * yFactor,
      utilidad: r.utilidad * yFactor,
    }))
    const idx = rows.findIndex((r) => r.month === selectedMonth)
    const selected = rows[idx >= 0 ? idx : rows.length - 1] ?? rows[rows.length - 1]
    const monthFraction =
      clientNow && selectedYear === clientNow.year && selectedMonthIdx === clientNow.month
        ? clientNow.day / new Date(selectedYear, selectedMonthIdx + 1, 0).getDate()
        : 1
    if (periodFilter === "year") return rows
    if (periodFilter === "month")
      return [{ ...selected, ingresos: selected.ingresos * monthFraction, costo: selected.costo * monthFraction, utilidad: selected.utilidad * monthFraction }]
    return [
      {
        month: `Sem ${selectedWeek?.label ?? selected.month}`,
        ingresos: selected.ingresos * (selectedWeek?.fractionOfMonth ?? 0.25),
        costo: selected.costo * (selectedWeek?.fractionOfMonth ?? 0.25),
        utilidad: selected.utilidad * (selectedWeek?.fractionOfMonth ?? 0.25),
      },
    ]
  }, [rentabilityByMonth, selectedYear, selectedMonth, selectedMonthIdx, periodFilter, selectedWeek, clientNow])

  const printBranchInvestorReport = () => {
    const w = window.open("", "_blank")
    if (!w) return
    const dateLabel = new Date().toLocaleString(locale, { dateStyle: "long", timeStyle: "short" })
    const title = `${t("reports.branchTitle")} - ${branchName}`
    const rentabilityRows = filteredRentabilityByMonth
      .map(
        (r) => `<tr>
          <td>${translateMonth(r.month, t)}</td>
          <td class="num">${formatCurrency(r.ingresos)}</td>
          <td class="num">${formatCurrency(r.costo)}</td>
          <td class="num">${formatCurrency(r.utilidad)}</td>
        </tr>`
      )
      .join("")
    const activeRows = orders
      .slice(0, 12)
      .map(
        (o) => `<tr>
          <td>${o.orderNum}</td>
          <td>${o.vehicle}</td>
          <td>${o.painter}</td>
          <td class="num">${formatCurrency(o.publicPrice)}</td>
          <td>${o.isOpen ? t("status.open") : t("status.closed")}</td>
        </tr>`
      )
      .join("")

    w.document.open()
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${title}</title>
      <style>
      body{font-family:Inter,Arial,sans-serif;padding:20px;color:#18181b}
      h1{font-size:20px;margin:0 0 4px 0} h2{font-size:14px;margin:18px 0 6px}
      .meta{font-size:11px;color:#52525b;margin-bottom:12px}
      table{width:100%;border-collapse:collapse;margin-top:6px}
      th,td{border:1px solid #e4e4e7;padding:6px 8px;font-size:11px}
      th{background:#f4f4f5;text-align:left} .num{text-align:right;font-variant-numeric:tabular-nums}
      </style></head><body>
      <h1>${title}</h1>
      <p class="meta">Auto Paint Pro · ${t("reports.generated")} ${dateLabel} · ${t("reports.period")} ${periodLabel}</p>
      <h2>${t("reports.monthlyProfitability")}</h2>
      <table><thead><tr><th>${t("corporate.monthCol")}</th><th>${t("metrics.revenue")}</th><th>${t("metrics.cost")}</th><th>${t("metrics.profit")}</th></tr></thead><tbody>${rentabilityRows}</tbody></table>
      <h2>${t("reports.workOrders")}</h2>
      <table><thead><tr><th>${t("reports.otCol")}</th><th>${t("reports.vehicleCol")}</th><th>${t("reports.painterCol")}</th><th>${t("metrics.cost")}</th><th>${t("reports.stateCol")}</th></tr></thead><tbody>${activeRows}</tbody></table>
      </body></html>`)
    w.document.close()
    w.focus()
    setTimeout(() => {
      w.print()
    }, 180)
  }

  useEffect(() => {
    setOrders(getUnifiedOrdersForBranch(branchId))
  }, [branchId])

  useEffect(() => {
    const sync = () => {
      const saved = readWorkOrdersForBranch(branchId)
      setOrders((prev) => mergeWithSavedOrders(prev, saved))
    }
    window.addEventListener("focus", sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener("focus", sync)
      window.removeEventListener("storage", sync)
    }
  }, [branchId])

  useEffect(() => {
    if (orders.length === 0) return
    writeDashboardOrders(branchId, orders)
  }, [orders, branchId])

  const patchOrder = (id: string, patch: Partial<UnifiedOrder>) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))
    if (typeof patch.isOpen === "boolean") {
      const saved = readWorkOrdersForBranch(branchId)
      const hasMatch = saved.some((o) => o.orderNum === id || o.id === id)
      if (hasMatch) {
        const nextStatus: SavedWorkOrder["status"] = patch.isOpen ? "active" : "cancelled"
        const next = saved.map((o) => {
          if (o.orderNum !== id && o.id !== id) return o
          return { ...o, status: nextStatus }
        })
        writeWorkOrdersForBranch(branchId, next)
      }
    }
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
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("app.branch")}</Label>
            <div className="h-8 rounded-md border border-border bg-card px-3 flex items-center text-sm text-foreground">
              {branchName}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("filters.period")}</Label>
            <Select value={periodFilter} onValueChange={(v) => setPeriodFilter(v as PeriodFilter)}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="week">{t("filters.week")}</SelectItem>
                <SelectItem value="month">{t("filters.month")}</SelectItem>
                <SelectItem value="year">{t("filters.year")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("filters.year")}</Label>
            <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(Number(v))}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("filters.month")}</Label>
            <Select value={monthOptions.includes(selectedMonth) ? selectedMonth : (monthOptions[monthOptions.length - 1] ?? "Jun")} onValueChange={setSelectedMonth}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                {monthOptions.map((m) => (
                  <SelectItem key={m} value={m}>{translateMonth(m, t)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("filters.week")}</Label>
            <Select value={selectedWeekId} onValueChange={setSelectedWeekId} disabled={periodFilter !== "week"}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue placeholder={t("filters.week")} /></SelectTrigger>
              <SelectContent>
                {weekOptions.map((w) => (
                  <SelectItem key={w.id} value={w.id}>{w.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <button
            className="text-xs font-semibold px-3 py-1.5 rounded-md bg-secondary border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors inline-flex items-center justify-center gap-1.5 h-8 w-full"
            onClick={printBranchInvestorReport}
          >
            <Printer className="w-3.5 h-3.5" />
            {t("corporate.printReport")}
          </button>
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
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={filteredRentabilityByMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.9 0.01 250)" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltipContent />} />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Bar dataKey="ingresos" name={t("metrics.revenue")} fill="oklch(0.58 0.16 250)" />
              <Bar dataKey="costo" name={t("metrics.supplyCost")} fill="oklch(0.78 0.18 85)" />
              <Bar dataKey="utilidad" name={t("metrics.profit")} fill="oklch(0.7 0.2 145)" />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {can(session.role, "dashboard.efficiency_team") && (
        <Card className="border shadow-sm border-sky-200/60 bg-sky-50/40 dark:bg-sky-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <User className="w-4 h-4 text-sky-600" />
              {t("dashboard.efficiencyTeam")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">{t("dashboard.efficiencyTeamSub")}</p>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead className="bg-secondary/60 border-b border-border">
                <tr>
                  <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("dashboard.painter")}</th>
                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("dashboard.otPerMonth")}</th>
                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("dashboard.mixWasteG")}</th>
                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("dashboard.reworks")}</th>
                  <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("dashboard.risk")}</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { name: "Carlos Vega", ot: Math.max(1, Math.round(18 * periodFactor)), waste: Math.round(420 * periodFactor), rework: Math.max(0, Math.round(2 * periodFactor)), riskKey: "status.riskMedium" as const },
                  { name: "Luis Hernández", ot: Math.max(1, Math.round(14 * periodFactor)), waste: Math.round(190 * periodFactor), rework: Math.max(0, Math.round(0 * periodFactor)), riskKey: "status.riskLow" as const },
                  { name: "Pedro Torres", ot: Math.max(1, Math.round(11 * periodFactor)), waste: Math.round(610 * periodFactor), rework: Math.max(0, Math.round(4 * periodFactor)), riskKey: "status.riskHigh" as const },
                ].map((row, i) => (
                  <tr key={row.name} className={cn("border-b border-border/60", i % 2 ? "bg-secondary/20" : "bg-card")}>
                    <td className="px-3 py-2 font-medium">{row.name}</td>
                    <td className="px-3 py-2 text-right">{row.ot}</td>
                    <td className="px-3 py-2 text-right text-amber-700 dark:text-amber-300">{row.waste}</td>
                    <td className="px-3 py-2 text-right">{row.rework}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className="text-[10px]">
                        {t(row.riskKey)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Dashboard de gerente: solo métricas y estadísticas */}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title={t("kpi.monthlyConsumption")}
          value={`${formatNumber(Math.round(26400 * periodFactor))} ml`}
          sub={`${t("kpi.basePaintSub")} · ${periodLabel}`}
          delta={12.3}
          deltaSuffix={t("kpi.vsPreviousMonth")}
          icon={FlaskConical}
          accent
        />
        <KpiCard
          title={t("kpi.averageCost")}
          value={formatCurrency(3847 * periodFactor)}
          sub={`MXN ${t("kpi.avgOtSub")} · ${periodLabel}`}
          delta={-4.1}
          deltaSuffix={t("kpi.vsPreviousMonth")}
          icon={DollarSign}
        />
        <KpiCard
          title={t("kpi.avgPiecesPerOt")}
          value={(6.2 * Math.max(0.6, periodFactor / (periodFilter === "year" ? 12 : 1))).toFixed(1)}
          sub={`${t("kpi.piecesPerOtSub")} · ${periodLabel}`}
          delta={8.5}
          deltaSuffix={t("kpi.vsPreviousMonth")}
          icon={Layers}
        />
        <KpiCard
          title={t("kpi.avgCostPerPiece")}
          value={formatCurrency(621 * Math.max(0.6, periodFactor / (periodFilter === "year" ? 12 : 1)))}
          sub={`${t("kpi.costPerPieceSub")} · ${periodLabel}`}
          delta={-2.8}
          deltaSuffix={t("kpi.vsPreviousMonth")}
          icon={TrendingUp}
        />
      </div>

      {/* Painter Performance under KPIs */}
      <PainterTable branchId={branchId} periodFactor={periodFactor} />

      {/* Charts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Consumption Chart — 2 cols */}
        <Card className="border shadow-sm lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-foreground">{t("kpi.monthlyMaterials")}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {periodFilter === "month"
                ? tParams("filters.monthSelected", { month: translateMonth(selectedMonth, t), year: selectedYear })
                : tParams("filters.consumptionFiltered", { period: periodLabel })}
            </p>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={consumptionChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradPaint" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="oklch(0.55 0.18 230)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="oklch(0.55 0.18 230)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradClear" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="oklch(0.60 0.17 162)" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="oklch(0.60 0.17 162)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.90 0.005 240)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltipContent />} />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
                <Area type="monotone" dataKey="paint" name={t("inventory.catPaint")} stroke="oklch(0.55 0.18 230)" strokeWidth={2} fill="url(#gradPaint)" />
                <Area type="monotone" dataKey="clear" name={t("inventory.catVarnish")} stroke="oklch(0.60 0.17 162)" strokeWidth={2} fill="url(#gradClear)" />
                <Area type="monotone" dataKey="thinner" name={t("dashboard.thinner")} stroke="oklch(0.70 0.16 85)" strokeWidth={2} fill="none" strokeDasharray="4 2" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Order Trend — 1 col */}
        <Card className="border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-foreground">{t("dashboard.orderTrend")}</CardTitle>
            <p className="text-xs text-muted-foreground">{tParams("filters.seriesAdjusted", { period: periodLabel })}</p>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={TREND_DATA.map((r) => ({ ...r, orders: Math.max(1, Math.round(r.orders * periodFactor)) }))} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.90 0.005 240)" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltipContent />} />
                <Line type="monotone" dataKey="orders" name={t("dashboard.ordersChart")} stroke="oklch(0.55 0.18 230)" strokeWidth={2.5} dot={{ fill: "oklch(0.55 0.18 230)", r: 3 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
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
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={PROFITABILITY_DATA.map((r) => ({ ...r, materialCost: Math.round(r.materialCost * periodFactor), salePrice: Math.round(r.salePrice * periodFactor) }))} margin={{ top: 4, right: 4, left: -10, bottom: 0 }} barGap={3}>
              <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.90 0.005 240)" vertical={false} />
              <XAxis dataKey="order" tick={{ fontSize: 11, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "oklch(0.50 0.015 240)" }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltipContent />} cursor={{ fill: "oklch(0.90 0.005 240 / 0.5)" }} />
              <Bar dataKey="materialCost" name={t("metrics.cost")} fill="oklch(0.50 0.14 280)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="salePrice" name={t("metrics.sale")} fill="oklch(0.60 0.17 162)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Sin edición rápida OT en dashboard de gerente */}

    </div>
  )
}
