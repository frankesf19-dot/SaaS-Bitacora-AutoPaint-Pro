"use client"

import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useTranslation } from "@/components/language-context"
import { translateMonth } from "@/lib/i18n/display-helpers"
import type { PeriodFilter, WeekOption } from "@/lib/dashboard-period"

type DashboardPeriodFiltersProps = {
  periodFilter: PeriodFilter
  onPeriodFilterChange: (value: PeriodFilter) => void
  selectedYear: number
  onYearChange: (year: number) => void
  yearOptions: number[]
  selectedMonth: string
  onMonthChange: (month: string) => void
  monthOptions: string[]
  selectedWeekId: string
  onWeekChange: (weekId: string) => void
  weekOptions: WeekOption[]
}

export function DashboardPeriodFilters({
  periodFilter,
  onPeriodFilterChange,
  selectedYear,
  onYearChange,
  yearOptions,
  selectedMonth,
  onMonthChange,
  monthOptions,
  selectedWeekId,
  onWeekChange,
  weekOptions,
}: DashboardPeriodFiltersProps) {
  const { t } = useTranslation()

  const showYear = periodFilter === "year"
  const showMonth = periodFilter === "month" || periodFilter === "year"
  const showWeek = periodFilter === "month" || periodFilter === "year"

  return (
    <>
      <div className="space-y-1">
        <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          {t("filters.period")}
        </Label>
        <Select value={periodFilter} onValueChange={(v) => onPeriodFilterChange(v as PeriodFilter)}>
          <SelectTrigger className="w-full bg-card h-8 border-primary/25">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="month">{t("filters.month")}</SelectItem>
            <SelectItem value="year">{t("filters.year")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {showYear && (
        <div className="space-y-1">
          <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            {t("filters.year")}
          </Label>
          <Select value={String(selectedYear)} onValueChange={(v) => onYearChange(Number(v))}>
            <SelectTrigger className="w-full bg-card h-8 border-primary/25">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {showMonth && (
        <div className="space-y-1">
          <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            {t("filters.month")}
          </Label>
          <Select
            value={monthOptions.includes(selectedMonth) ? selectedMonth : (monthOptions[monthOptions.length - 1] ?? selectedMonth)}
            onValueChange={onMonthChange}
          >
            <SelectTrigger className="w-full bg-card h-8 border-primary/25">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {monthOptions.map((m) => (
                <SelectItem key={m} value={m}>
                  {translateMonth(m, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {showWeek && (
        <div className="space-y-1">
          <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            {t("filters.week")}
          </Label>
          <Select value={selectedWeekId} onValueChange={onWeekChange} disabled={weekOptions.length === 0}>
            <SelectTrigger className="w-full bg-card h-8 border-primary/25">
              <SelectValue placeholder={t("filters.selectWeek")} />
            </SelectTrigger>
            <SelectContent>
              {weekOptions.map((w) => (
                <SelectItem key={w.id} value={w.id}>
                  {w.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  )
}
