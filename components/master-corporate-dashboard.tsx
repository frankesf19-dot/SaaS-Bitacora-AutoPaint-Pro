"use client"

import { useEffect, useMemo, useState } from "react"
import type { DemoSession } from "@/components/session-provider"
import {
  BRANCH_CANCUN,
  BRANCH_GDL,
  BRANCH_MONTERREY,
  MOCK_OPERATORS,
} from "@/lib/multi-site-mock"
import { readInventoryForBranch } from "@/lib/inventory-store"
import { readWorkOrdersForBranch } from "@/lib/work-orders-store"
import { useTranslation } from "@/components/language-context"
import { formatPercent } from "@/lib/format"
import { formatQuantityDisplay } from "@/lib/precision-math"
import { translateMonth } from "@/lib/i18n/display-helpers"
import { AlertTriangle, BarChart3, Building2, Printer, TrendingUp } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
} from "recharts"

type RentabilityMonthRow = { month: string; ingresos: number; costo: number; utilidad: number }

/** Serie mensual demo por sucursal (alineada con dashboard gerente donde aplica). */
const RENTABILITY_MONTHLY_DEMO: Record<string, RentabilityMonthRow[]> = {
  [BRANCH_GDL]: [
    { month: "Ene", ingresos: 2800, costo: 1700, utilidad: 1100 },
    { month: "Feb", ingresos: 3100, costo: 1880, utilidad: 1220 },
    { month: "Mar", ingresos: 3250, costo: 1990, utilidad: 1260 },
    { month: "Abr", ingresos: 3050, costo: 1860, utilidad: 1190 },
    { month: "May", ingresos: 3420, costo: 2070, utilidad: 1350 },
    { month: "Jun", ingresos: 3320, costo: 2100, utilidad: 1220 },
  ],
  [BRANCH_MONTERREY]: [
    { month: "Ene", ingresos: 2400, costo: 1500, utilidad: 900 },
    { month: "Feb", ingresos: 2610, costo: 1630, utilidad: 980 },
    { month: "Mar", ingresos: 2700, costo: 1710, utilidad: 990 },
    { month: "Abr", ingresos: 2550, costo: 1620, utilidad: 930 },
    { month: "May", ingresos: 2890, costo: 1770, utilidad: 1120 },
    { month: "Jun", ingresos: 2950, costo: 1850, utilidad: 1100 },
  ],
  [BRANCH_CANCUN]: [
    { month: "Ene", ingresos: 2680, costo: 1662, utilidad: 1018 },
    { month: "Feb", ingresos: 2850, costo: 1767, utilidad: 1083 },
    { month: "Mar", ingresos: 3010, costo: 1866, utilidad: 1144 },
    { month: "Abr", ingresos: 3120, costo: 1934, utilidad: 1186 },
    { month: "May", ingresos: 3280, costo: 2034, utilidad: 1246 },
    { month: "Jun", ingresos: 3320, costo: 2058, utilidad: 1262 },
  ],
}

const RENTABILITY_MONTHLY_FALLBACK: RentabilityMonthRow[] = [
  { month: "Ene", ingresos: 2000, costo: 1300, utilidad: 700 },
  { month: "Feb", ingresos: 2150, costo: 1400, utilidad: 750 },
  { month: "Mar", ingresos: 2300, costo: 1500, utilidad: 800 },
  { month: "Abr", ingresos: 2250, costo: 1460, utilidad: 790 },
  { month: "May", ingresos: 2410, costo: 1560, utilidad: 850 },
  { month: "Jun", ingresos: 2480, costo: 1610, utilidad: 870 },
]

function aggregateMonthlyAcrossBranches(branchIds: string[]) {
  if (branchIds.length === 0) return []
  const template = RENTABILITY_MONTHLY_DEMO[branchIds[0]] ?? RENTABILITY_MONTHLY_FALLBACK
  return template.map((_, idx) => {
    let ingresos = 0
    let costo = 0
    let utilidad = 0
    let mes = ""
    for (const bid of branchIds) {
      const series = RENTABILITY_MONTHLY_DEMO[bid] ?? RENTABILITY_MONTHLY_FALLBACK
      const row = series[idx]
      if (row) {
        mes = row.month
        ingresos += row.ingresos
        costo += row.costo
        utilidad += row.utilidad
      }
    }
    return { mes, ingresos, costo, utilidad }
  })
}

type CorporateMetric = "utilidad" | "ingresos" | "margenPct"
type PeriodFilter = "week" | "month" | "year"
type WeekOption = { id: string; label: string; start: Date; end: Date; fractionOfMonth: number }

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
      start: new Date(cursor),
      end: new Date(end),
      fractionOfMonth: days / totalDaysInMonth,
    })
    cursor = new Date(end)
    cursor.setDate(end.getDate() + 1)
    idx += 1
  }
  return out
}

function branchAbbrev(name: string) {
  const byName: Record<string, string> = {
    "Monterrey Centro": "MTY",
    "Guadalajara Matriz": "GDL",
    "Cancún Caribe": "CUN",
  }
  if (byName[name]) return byName[name]
  const clean = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0]!.slice(0, 2)}${parts[1]!.slice(0, 1)}`
  return clean.slice(0, 3)
}

const BRANCH_CHART_COLORS = [
  "oklch(0.55 0.18 230)", // azul fuerte
  "oklch(0.78 0.18 85)", // amarillo
  "oklch(0.64 0.16 160)", // verde previo
  "oklch(0.62 0.17 22)", // naranja
  "oklch(0.58 0.2 330)", // magenta
  "oklch(0.62 0.16 200)", // cian
  "oklch(0.55 0.1 260)", // índigo suave
  "oklch(0.7 0.08 40)", // ámbar suave
]

export function MasterCorporateDashboard({
  session,
  onOpenOrderInBitacora: _onOpenOrderInBitacora,
}: {
  session: DemoSession
  onOpenOrderInBitacora: (branchId: string, orderId: string) => void
}) {
  const { t, tParams, formatCurrency, formatNumber, locale } = useTranslation()
  const filter = session.corporateBranchFilter
  const isGlobal = session.role === "DISTRIBUIDOR" && filter === "global"
  const branches = session.branches
  const [metric, setMetric] = useState<CorporateMetric>("utilidad")
  const [topN, setTopN] = useState<string>("8")
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("month")
  const [selectedYear, setSelectedYear] = useState<number>(BASE_DEMO_YEAR)
  const [selectedMonth, setSelectedMonth] = useState<string>("Jun")
  const [selectedWeekId, setSelectedWeekId] = useState<string>("w1")
  const [clientNow, setClientNow] = useState<{ year: number; month: number; day: number } | null>(null)
  const [isHydrated, setIsHydrated] = useState(false)
  const selectedMonthIdx = monthIndexFromAbbrev(selectedMonth)

  /** Talleres incluidos en gráficas y KPI: solo la sede elegida, o todas en vista global. */
  const branchScope = useMemo(
    () => (isGlobal ? branches : branches.filter((b) => b.id === filter)),
    [branches, filter, isGlobal]
  )

  useEffect(() => {
    const now = new Date()
    setClientNow({ year: now.getFullYear(), month: now.getMonth(), day: now.getDate() })
    setSelectedYear(now.getFullYear())
    setIsHydrated(true)
  }, [])

  const derivedPeriodVolumeFactor = useMemo(() => {
    const yFactor = yearScaleFactor(selectedYear)
    if (periodFilter === "year") return 12 * yFactor
    const isCurrentMonthInCurrentYear = !!clientNow && selectedYear === clientNow.year && selectedMonthIdx === clientNow.month
    if (periodFilter === "month") {
      if (!isCurrentMonthInCurrentYear) return 1 * yFactor
      const elapsedDays = clientNow?.day ?? 1
      const totalDays = new Date(selectedYear, selectedMonthIdx + 1, 0).getDate()
      return (elapsedDays / totalDays) * yFactor
    }
    const weeks = getMonthWeekOptions(selectedYear, selectedMonthIdx, isCurrentMonthInCurrentYear ? clientNow?.day : undefined)
    const selected = weeks.find((w) => w.id === selectedWeekId) ?? weeks[weeks.length - 1]
    return (selected?.fractionOfMonth ?? 0.25) * yFactor
  }, [periodFilter, selectedYear, selectedMonthIdx, selectedWeekId, clientNow])

  const aggregates = useMemo(() => {
    let revenue = 0
    const criticalNationwide: Array<{ branch: string; item: string; qty: number; min: number; unit: string }> = []

    const efficiencySeries = branchScope.map((b) => {
      const orders = readWorkOrdersForBranch(b.id)
      const sub = orders.reduce((acc, o) => acc + (o.suggestedPrice || 0), 0) * derivedPeriodVolumeFactor
      revenue += sub
      const inv = readInventoryForBranch(b.id)
      inv.forEach((it) => {
        const ratio = it.minStock <= 0 ? 1 : it.quantity / it.minStock
        if (ratio <= 1)
          criticalNationwide.push({
            branch: b.name,
            item: it.name,
            qty: it.quantity,
            min: it.minStock,
            unit: it.unit,
          })
      })
      return {
        name: b.cityLabel.split("·")[0]?.trim() ?? b.name,
        eficiencia: Math.max(0, Math.min(100, Math.round(b.efficiencyScore - (periodFilter === "week" ? 2 : periodFilter === "year" ? -2 : 0)))),
        ingresos: Math.round(sub),
      }
    })

    return { revenue, criticalNationwide, efficiencySeries }
  }, [branchScope, periodFilter, derivedPeriodVolumeFactor])

  const rentabilityChartSeries = useMemo(() => {
    if (branchScope.length === 0) return []
    if (isGlobal) {
      return aggregateMonthlyAcrossBranches(branchScope.map((b) => b.id))
    }
    const id = branchScope[0]!.id
    const rows = RENTABILITY_MONTHLY_DEMO[id] ?? RENTABILITY_MONTHLY_FALLBACK
    return rows.map((r) => ({ mes: r.month, ingresos: r.ingresos, costo: r.costo, utilidad: r.utilidad }))
  }, [branchScope, isGlobal])

  const painterRanking = useMemo(() => {
    const scoped = MOCK_OPERATORS.slice()
      .filter((o) => (isGlobal ? true : o.branchId === filter))
      .map((o) => {
        const efficiencyScore = Math.max(0, Math.min(100, Math.round(100 - o.wastePctDemo * 9)))
        return { ...o, efficiencyScore }
      })
      .sort((a, b) => b.efficiencyScore - a.efficiencyScore)
    const top = scoped[0]?.efficiencyScore ?? 1
    return scoped.map((o, i) => ({
      ...o,
      rank: i + 1,
      relativeScore: Math.max(8, Math.round((o.efficiencyScore / top) * 100)),
    }))
  }, [filter, isGlobal])

  const branchOperationalStats = useMemo(() => {
    return branchScope.map((b) => {
      const orders = readWorkOrdersForBranch(b.id)
      const active = orders.filter((o) => o.status === "active").length
      const drafts = orders.filter((o) => o.status === "draft").length
      const avgTicket = orders.length > 0 ? orders.reduce((acc, o) => acc + (o.suggestedPrice || 0), 0) / orders.length : 0
      const inventory = readInventoryForBranch(b.id)
      const criticalItems = inventory.filter((it) => it.minStock > 0 && it.quantity / it.minStock <= 1).length
      const materialsUsed = MOCK_OPERATORS
        .filter((o) => o.branchId === b.id)
        .reduce((acc, o) => acc + o.materialsUsedDemo * derivedPeriodVolumeFactor, 0)
      const avgWastePct =
        MOCK_OPERATORS.filter((o) => o.branchId === b.id).reduce((acc, o, _, arr) => acc + o.wastePctDemo / arr.length, 0) || 0
      return {
        branchId: b.id,
        branchName: b.name,
        branchShort: branchAbbrev(b.name),
        active,
        drafts,
        avgTicket,
        criticalItems,
        materialsUsed,
        avgWastePct,
        periodActive: Math.max(0, Math.round(active * derivedPeriodVolumeFactor)),
        periodDrafts: Math.max(0, Math.round(drafts * derivedPeriodVolumeFactor)),
        periodTicket: avgTicket * derivedPeriodVolumeFactor,
      }
    })
  }, [branchScope, derivedPeriodVolumeFactor])

  const availableMonths = useMemo(() => {
    const firstBranch = branchScope[0]?.id
    const rows = firstBranch ? RENTABILITY_MONTHLY_DEMO[firstBranch] ?? RENTABILITY_MONTHLY_FALLBACK : RENTABILITY_MONTHLY_FALLBACK
    return rows.map((r) => r.month)
  }, [branchScope])

  const yearOptions = useMemo(() => {
    const current = clientNow?.year ?? BASE_DEMO_YEAR
    return Array.from({ length: 5 }, (_, i) => current - i)
  }, [clientNow])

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

  const monthlyRowsWithMargin = useMemo(() => {
    return branchScope.map((b) => {
      const yFactor = yearScaleFactor(selectedYear)
      const allRows = (RENTABILITY_MONTHLY_DEMO[b.id] ?? RENTABILITY_MONTHLY_FALLBACK).map((r) => ({
        month: r.month,
        ingresos: r.ingresos * yFactor,
        costo: r.costo * yFactor,
        utilidad: r.utilidad * yFactor,
        margenPct: r.ingresos > 0 ? (r.utilidad / r.ingresos) * 100 : 0,
      }))
      const selectedIdx = allRows.findIndex((r) => r.month === selectedMonth) >= 0 ? allRows.findIndex((r) => r.month === selectedMonth) : allRows.length - 1
      const selectedRow = allRows[selectedIdx] ?? allRows[allRows.length - 1]
      const monthFraction =
        clientNow && selectedYear === clientNow.year && selectedMonthIdx === clientNow.month
          ? clientNow.day / new Date(selectedYear, selectedMonthIdx + 1, 0).getDate()
          : 1
      const rows =
        periodFilter === "week"
          ? [selectedRow].map((r) => ({
              month: `Sem ${selectedWeek?.label ?? r.month}`,
              ingresos: r.ingresos * (selectedWeek?.fractionOfMonth ?? 0.25),
              costo: r.costo * (selectedWeek?.fractionOfMonth ?? 0.25),
              utilidad: r.utilidad * (selectedWeek?.fractionOfMonth ?? 0.25),
              margenPct: r.margenPct,
            }))
          : periodFilter === "month"
            ? [selectedRow].map((r) => ({
                month: r.month,
                ingresos: r.ingresos * monthFraction,
                costo: r.costo * monthFraction,
                utilidad: r.utilidad * monthFraction,
                margenPct: r.margenPct,
              }))
            : allRows
      return {
        branchId: b.id,
        branchName: b.name,
        branchShort: branchAbbrev(b.name),
        rows,
      }
    })
  }, [branchScope, periodFilter, selectedMonth, selectedYear, selectedMonthIdx, selectedWeek, clientNow])

  const selectedBranchesForChart = useMemo(() => {
    const limit = Math.max(1, Number(topN) || 8)
    if (monthlyRowsWithMargin.length <= limit) return monthlyRowsWithMargin
    const ranked = monthlyRowsWithMargin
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
        margenPct: agg.ingresos > 0 ? (agg.utilidad / agg.ingresos) * 100 : 0,
      }
    })
    return [...top, { branchId: "others", branchName: t("corporate.otherShops"), branchShort: "OTR", rows: othersRows }]
  }, [monthlyRowsWithMargin, topN])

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
          metric === "utilidad" ? item.utilidad : metric === "ingresos" ? item.ingresos : Number(item.margenPct.toFixed(2))
      })
      return row
    })
  }, [selectedBranchesForChart, metric])

  const monthlyComparisonRows = useMemo(() => {
    return selectedBranchesForChart.map((branch) => {
      const last = branch.rows[branch.rows.length - 1]
      const prev = branch.rows[branch.rows.length - 2]
      const delta = last && prev ? last.utilidad - prev.utilidad : 0
      const deltaPct = prev && prev.utilidad > 0 ? (delta / prev.utilidad) * 100 : 0
      const totalIngresos = branch.rows.reduce((acc, r) => acc + r.ingresos, 0)
      const totalCosto = branch.rows.reduce((acc, r) => acc + r.costo, 0)
      const totalUtilidad = branch.rows.reduce((acc, r) => acc + r.utilidad, 0)
      const marginPct = totalIngresos > 0 ? (totalUtilidad / totalIngresos) * 100 : 0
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
  }, [selectedBranchesForChart])

  const periodLabel =
    periodFilter === "week"
      ? tParams("filters.periodWeek", { label: selectedWeek?.label ?? translateMonth(selectedMonth, t) })
      : periodFilter === "month"
        ? tParams("filters.periodMonth", { month: translateMonth(selectedMonth, t), year: selectedYear })
        : tParams("filters.periodYear", { year: selectedYear })

  const printDetailedReport = () => {
    const w = window.open("", "_blank")
    if (!w) return
    const branchTitle =
      isGlobal ? t("reports.fullNetwork") : branches.find((b) => b.id === filter)?.name ?? t("reports.branchFallback")
    const title = `${t("reports.corporateTitle")} - ${branchTitle}`
    const dateLabel = new Date().toLocaleString(locale, { dateStyle: "long", timeStyle: "short" })

    const rentabilityRows = rentabilityChartSeries
      .map(
        (r) => `<tr>
          <td>${translateMonth(r.mes, t)}</td>
          <td class="num">${formatCurrency(r.ingresos)}</td>
          <td class="num">${formatCurrency(r.costo)}</td>
          <td class="num">${formatCurrency(r.utilidad)}</td>
        </tr>`
      )
      .join("")

    const rentabilityByBranchRows = monthlyComparisonRows
      .map(
        (r) => `<tr>
          <td>${r.branchName}</td>
          <td class="num">${formatCurrency(r.totalIngresos)}</td>
          <td class="num">${formatCurrency(r.totalCosto)}</td>
          <td class="num">${formatCurrency(r.totalUtilidad)}</td>
          <td class="num">${r.marginPct.toFixed(1)}%</td>
          <td class="num">${r.delta >= 0 ? "+" : ""}${formatNumber(r.delta)}</td>
          <td class="num">${r.deltaPct >= 0 ? "+" : ""}${r.deltaPct.toFixed(1)}%</td>
        </tr>`
      )
      .join("")

    const efficiencyRows = aggregates.efficiencySeries
      .map(
        (r) => `<tr>
          <td>${r.name}</td>
          <td class="num">${r.eficiencia}</td>
          <td class="num">${formatCurrency(r.ingresos)}</td>
        </tr>`
      )
      .join("")

    const alertRows = aggregates.criticalNationwide
      .slice(0, 8)
      .map(
        (a) => `<tr>
          <td>${a.branch}</td>
          <td>${a.item}</td>
          <td class="num">${formatQuantityDisplay(a.qty, 3)}/${formatQuantityDisplay(a.min, 3)} ${a.unit}</td>
        </tr>`
      )
      .join("")

    const painterRows = painterRanking
      .map(
        (p) => `<tr>
          <td class="num">${p.rank}</td>
          <td>${p.displayName}</td>
          <td>${branches.find((b) => b.id === p.branchId)?.name ?? "-"}</td>
          <td class="num">${formatNumber(p.materialsUsedDemo)}</td>
          <td class="num">${formatPercent(p.wastePctDemo)}</td>
          <td class="num">${p.efficiencyScore}</td>
        </tr>`
      )
      .join("")

    const branchOpsRows = branchOperationalStats
      .map(
        (r) => `<tr>
          <td>${r.branchName}</td>
          <td class="num">${r.periodActive}</td>
          <td class="num">${r.periodDrafts}</td>
          <td class="num">${formatCurrency(r.periodTicket)}</td>
          <td class="num">${r.criticalItems}</td>
          <td class="num">${formatNumber(r.materialsUsed)}</td>
          <td class="num">${r.avgWastePct.toFixed(1)}%</td>
        </tr>`
      )
      .join("")

    w.document.open()
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${title}</title>
      <style>
      body{font-family:Inter,Arial,sans-serif;padding:20px;color:#18181b}
      h1{font-size:20px;margin:0 0 4px 0} h2{font-size:14px;margin:18px 0 6px}
      .meta{font-size:11px;color:#52525b;margin-bottom:12px}
      .kpi{display:flex;gap:12px;margin:10px 0 14px}
      .box{border:1px solid #d4d4d8;border-radius:8px;padding:8px 10px;min-width:180px}
      .box b{display:block;font-size:18px;margin-top:2px}
      table{width:100%;border-collapse:collapse;margin-top:6px}
      th,td{border:1px solid #e4e4e7;padding:6px 8px;font-size:11px}
      th{background:#f4f4f5;text-align:left} .num{text-align:right;font-variant-numeric:tabular-nums}
      </style>
      </head><body>
      <h1>${title}</h1>
      <p class="meta">Auto Paint Pro · ${t("reports.generated")} ${dateLabel} · ${t("reports.period")} ${periodLabel}</p>
      <div class="kpi">
        <div class="box">${t("reports.networkRevenueKpi")}<b>${formatCurrency(aggregates.revenue)}</b></div>
        <div class="box">${t("reports.shopsInFilter")}<b>${branchScope.length}</b></div>
        <div class="box">${t("reports.criticalAlertsKpi")}<b>${Math.min(aggregates.criticalNationwide.length, 8)}</b></div>
      </div>

      <h2>${t("reports.profitabilityEvolution")}</h2>
      <table><thead><tr><th>${t("corporate.monthCol")}</th><th>${t("metrics.revenue")}</th><th>${t("metrics.cost")}</th><th>${t("metrics.profit")}</th></tr></thead><tbody>${rentabilityRows}</tbody></table>

      <h2>${t("reports.compareByShop")}</h2>
      <table><thead><tr><th>${t("corporate.branchCol")}</th><th>${t("metrics.revenue")}</th><th>${t("metrics.cost")}</th><th>${t("metrics.profit")}</th><th>${t("corporate.marginCol")}</th><th>${t("corporate.profitDelta")}</th><th>${t("corporate.profitDeltaPct")}</th></tr></thead><tbody>${rentabilityByBranchRows}</tbody></table>

      <h2>${t("corporate.opsByBranch")}</h2>
      <table><thead><tr><th>${t("corporate.branchCol")}</th><th>${t("corporate.activeOt")}</th><th>${t("corporate.drafts")}</th><th>${t("corporate.avgTicket")}</th><th>${t("corporate.inventoryAlerts")}</th><th>${t("corporate.materialMl")}</th><th>${t("corporate.avgWaste")}</th></tr></thead><tbody>${branchOpsRows}</tbody></table>

      <h2>${t("corporate.efficiencyRanking")}</h2>
      <table><thead><tr><th>${t("corporate.branchCol")}</th><th>${t("reports.efficiencyIndex")}</th><th>${t("metrics.revenue")}</th></tr></thead><tbody>${efficiencyRows}</tbody></table>

      <h2>${t("corporate.nationalAlerts")}</h2>
      <table><thead><tr><th>${t("corporate.siteCol")}</th><th>${t("inventory.product")}</th><th>${t("reports.stockMin")}</th></tr></thead><tbody>${alertRows}</tbody></table>

      <h2>${t("corporate.operatorRanking")}</h2>
      <table><thead><tr><th>${t("corporate.rank")}</th><th>${t("wizard.painter")}</th><th>${t("corporate.siteCol")}</th><th>${t("corporate.materialMl")}</th><th>${t("reports.wastePct")}</th><th>${t("corporate.performance")}</th></tr></thead><tbody>${painterRows}</tbody></table>
      </body></html>`)
    w.document.close()
    w.focus()
    setTimeout(() => {
      w.print()
    }, 180)
  }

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
          <p className="text-sm text-muted-foreground mt-1">{tParams("corporate.multisite", { count: branches.length })}</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("app.branch")}</Label>
            <Select
              value={filter === "global" ? "global" : filter}
              onValueChange={(v) => session.setCorporateBranchFilter(v === "global" ? "global" : v)}
            >
              <SelectTrigger className="w-full bg-card h-8"><SelectValue placeholder={t("filters.filter")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="global">{t("corporate.globalTotal")}</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <Select
              value={availableMonths.includes(selectedMonth) ? selectedMonth : (availableMonths[availableMonths.length - 1] ?? "Jun")}
              onValueChange={setSelectedMonth}
            >
              <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
              <SelectContent>
                {availableMonths.map((m) => (
                  <SelectItem key={m} value={m}>{translateMonth(m, t)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("filters.week")}</Label>
            <Select value={selectedWeekId} onValueChange={setSelectedWeekId} disabled={periodFilter !== "week"}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue placeholder={t("filters.selectWeek")} /></SelectTrigger>
              <SelectContent>
                {weekOptions.map((w) => (
                  <SelectItem key={w.id} value={w.id}>{w.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("corporate.metric")}</Label>
            <Select value={metric} onValueChange={(v) => setMetric(v as CorporateMetric)}>
              <SelectTrigger className="w-full bg-card h-8"><SelectValue /></SelectTrigger>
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
          <div className="sm:col-span-2 lg:col-span-1 xl:col-span-1 flex items-end">
            <Button variant="outline" size="sm" className="h-8 w-full" onClick={printDetailedReport}>
              <Printer className="w-3.5 h-3.5 mr-1.5" />
              {t("corporate.printReport")}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={aggregates.efficiencySeries} layout="vertical" margin={{ left: -8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="name" width={68} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(val: number) => [`${val}`, t("metrics.index")]} cursor={{ fill: "oklch(0.90 0.005 240 / 0.25)" }} />
                <Bar dataKey="eficiencia" fill="oklch(0.55 0.18 230)" radius={[0, 4, 4, 0]} name={t("metrics.index")} />
              </BarChart>
            </ResponsiveContainer>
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

      <Card className="border shadow-sm transition-all duration-300">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold text-foreground">
            {t("corporate.monthlyCompare")} ({metric === "utilidad" ? t("metrics.profit") : metric === "ingresos" ? t("metrics.revenue") : t("metrics.marginPct")})
          </CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("corporate.filteredBy", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="h-[360px] overflow-x-auto">
          <div className="min-w-[880px] h-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyByBranchChart} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.9 0.01 250)" />
                <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip cursor={{ fill: "oklch(0.90 0.005 240 / 0.25)" }} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {selectedBranchesForChart.map((b, idx) => (
                  <Bar
                    key={b.branchId}
                    dataKey={b.branchShort}
                    name={b.branchShort}
                    fill={BRANCH_CHART_COLORS[idx % BRANCH_CHART_COLORS.length]}
                    radius={[3, 3, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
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
                    <td className="py-2 pr-2 text-right tabular-nums">{r.marginPct.toFixed(1)}%</td>
                    <td className={`py-2 pr-2 text-right tabular-nums ${r.delta >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {r.delta >= 0 ? "+" : ""}{formatCurrency(r.delta)}
                    </td>
                    <td className={`py-2 pr-2 text-right tabular-nums ${r.deltaPct >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {r.deltaPct >= 0 ? "+" : ""}{r.deltaPct.toFixed(1)}%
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
                <th className="py-2 pr-2 text-right">{t("corporate.avgWaste")}</th>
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
                  <td className="py-2 pr-2 text-right tabular-nums">{r.avgWastePct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t("corporate.operatorBenchmark")}</CardTitle>
          <p className="text-xs text-muted-foreground">{tParams("corporate.activePeriod", { period: periodLabel })}</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm min-w-[500px]">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase text-muted-foreground">
                <th className="py-2 pr-2">{t("corporate.rank")}</th>
                <th className="py-2 pr-2">{t("dashboard.painter")}</th>
                <th className="py-2 pr-2">{t("corporate.siteCol")}</th>
                <th className="py-2 pr-2 text-right">{t("corporate.materialMl")}</th>
                <th className="py-2 pr-8 text-right">{t("dashboard.wastePct")}</th>
                <th className="py-2 pl-6 pr-2">{t("corporate.performance")}</th>
              </tr>
            </thead>
            <tbody>
              {painterRanking
                .map((o) => (
                  <tr key={o.id} className="border-b border-border/40">
                    <td className="py-2 pr-2">
                      <span className="inline-flex w-6 h-6 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold text-xs">
                        {o.rank}
                      </span>
                    </td>
                    <td className="py-2 pr-2 font-medium">{o.displayName}</td>
                    <td className="py-2 pr-2 text-muted-foreground">
                      {branches.find((b) => b.id === o.branchId)?.name}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {Math.round(
                        o.materialsUsedDemo *
                          derivedPeriodVolumeFactor
                      ).toLocaleString("es-MX")}
                    </td>
                    <td className="py-2 pr-8 text-right">{formatPercent(o.wastePctDemo)}</td>
                    <td className="py-2 pl-6 pr-2 min-w-[220px]">
                      <div className="flex items-center gap-2">
                        <div className="h-2.5 w-36 rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-500"
                            style={{ width: `${o.relativeScore}%` }}
                          />
                        </div>
                        <span className="text-xs font-semibold tabular-nums">{o.efficiencyScore}</span>
                      </div>
                    </td>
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
