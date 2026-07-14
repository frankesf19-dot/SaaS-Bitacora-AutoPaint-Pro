"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import { useTranslation } from "@/components/language-context"
import {
  add,
  auditLineImpact,
  auditStockDifference,
  auditTotalDiscrepancy,
  formatAuditDifferenceDisplay,
  formatMoneyDisplay,
  formatQuantityDisplay,
  formatUnitCostDisplay,
  isAuditDifferenceZero,
  parsePhysicalStockInput,
  proportionalCost,
} from "@/lib/precision-math"
import { translateCategory } from "@/lib/i18n/display-helpers"
import {
  getInventoryStockStatus,
  STOCK_STATUS_BADGE_CONFIG,
  type InventoryStockStatus,
} from "@/lib/inventory-stock-status"
import { cn } from "@/lib/utils"
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Package,
  ArrowUpDown,
  ClipboardCheck,
  X,
  Lock,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import {
  applyAuditAdjustments,
  deleteInventoryItem,
  fetchInventoryItems,
  upsertInventoryItem,
  type InventoryItem,
} from "@/lib/inventory-store"
import type { UserRole } from "@/lib/session-types"
import { ROLE_ADMINISTRADOR, ROLE_DISTRIBUIDOR } from "@/lib/session-types"
import { can } from "@/lib/permissions"
import { PIN_LENGTH } from "@/lib/auth-pin"
import { toast } from "@/hooks/use-toast"
import { useSession } from "@/components/session-provider"
import { isUuid } from "@/lib/is-uuid"
import { SUPPLY_TYPE_OPTIONS } from "@/lib/supply-types"
import type { SupplyType } from "@/lib/supply-types"

// ─── Types ────────────────────────────────────────────────────────────────────

type InventoryPersona = "admin" | "pintor" | "supervisor"
type StockStatus = InventoryStockStatus

type AdjustmentReason = "merma" | "error_registro" | "caducidad" | "otro"

const ADJUSTMENT_REASONS: { value: AdjustmentReason; labelKey: string }[] = [
  { value: "merma", labelKey: "inventory.reasonWaste" },
  { value: "error_registro", labelKey: "inventory.reasonRegisterError" },
  { value: "caducidad", labelKey: "inventory.reasonExpiry" },
  { value: "otro", labelKey: "inventory.reasonOther" },
]

/** @deprecated Usar parsePhysicalStockInput — alias local por compatibilidad en prints. */
function parsePhysicalInput(s: string): number | null {
  return parsePhysicalStockInput(s)
}

function parseDecimalInput(raw: string): number {
  const normalized = raw.trim().replace(",", ".")
  if (!normalized) return 0
  const value = Number(normalized)
  return Number.isFinite(value) ? value : 0
}

function resolveActiveWorkshopId(
  operationalBranchId: string | null,
  personaHomeBranchId: string | null
): string | null {
  const candidate = operationalBranchId ?? personaHomeBranchId
  return candidate && isUuid(candidate) ? candidate : null
}

const CATEGORIES = ["Todos", "Pintura", "Barniz", "Diluyentes", "Abrasivos", "Adhesivos", "Selladores", "Pigmentos", "Aditivos"]

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_CONFIG = STOCK_STATUS_BADGE_CONFIG

// ─── Edit Modal ───────────────────────────────────────────────────────────────

function EditModal({
  item,
  onSave,
  onClose,
}: {
  item: InventoryItem
  onSave: (updated: InventoryItem) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState(item)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof InventoryItem) => (v: string | number) => setForm(f => ({ ...f, [k]: v }))

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    try {
      await onSave(form)
      onClose()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error al guardar",
        description: error instanceof Error ? error.message : "No se pudo actualizar el producto.",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-[95vw] max-w-md max-h-[92dvh] overflow-y-auto bg-card border border-border rounded-xl shadow-2xl">
        <div className="px-6 py-5 border-b border-border">
          <h3 className="text-base font-bold text-foreground">{t("inventory.editProduct")}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t("inventory.editProductSub")}</p>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.productCode")}</Label>
              <Input
                value={form.productCode ?? ""}
                onChange={e => set("productCode")(e.target.value)}
                placeholder={t("inventory.productCodePlaceholder")}
                className="bg-secondary border-border focus-visible:ring-primary font-mono text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.name")}</Label>
              <Input value={form.name} onChange={e => set("name")(e.target.value)} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.supplier")}</Label>
            <Input
              value={form.supplier}
              onChange={e => set("supplier")(e.target.value)}
              placeholder={t("inventory.supplierPlaceholder")}
              className="bg-secondary border-border focus-visible:ring-primary"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.quantity")}</Label>
              <Input type="number" step="any" min="0" value={form.quantity} onChange={e => set("quantity")(parseDecimalInput(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.unit")}</Label>
              <Input value={form.unit} onChange={e => set("unit")(e.target.value)} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.minStock")}</Label>
              <Input type="number" step="any" min="0" value={form.minStock} onChange={e => set("minStock")(parseDecimalInput(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.costPerUnit")}</Label>
              <Input type="number" step="any" min="0" inputMode="decimal" value={form.costPerUnit} onChange={e => set("costPerUnit")(parseDecimalInput(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tipo de insumo</Label>
              <select
                value={form.supplyType ?? "SISTEMA_PRINCIPAL"}
                onChange={(e) => setForm((f) => ({ ...f, supplyType: e.target.value as SupplyType }))}
                className="w-full h-9 rounded-md border border-border bg-secondary text-sm px-2"
              >
                {SUPPLY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Relación de mezcla</Label>
              <Input
                value={form.mixingRatio ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, mixingRatio: e.target.value }))}
                placeholder="Ej. 2:1"
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
        </div>
        <div className="px-6 pb-5 flex gap-3 justify-end">
          <Button variant="ghost" onClick={onClose} disabled={saving} className="text-muted-foreground hover:text-foreground">{t("buttons.cancel")}</Button>
          <Button onClick={handleSave} disabled={saving} className="bg-primary text-primary-foreground hover:bg-primary/90">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            {saving ? "Cargando…" : t("buttons.saveChanges")}
          </Button>
        </div>
      </div>
    </div>
  )
}

function NewProductModal({
  workshopId,
  workshopLabel,
  onCreate,
  onClose,
}: {
  workshopId: string
  workshopLabel: string
  onCreate: (item: Omit<InventoryItem, "id">, workshopId: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<Omit<InventoryItem, "id">>({
    name: "",
    productCode: "",
    category: "Pintura",
    quantity: 0,
    unit: "ml",
    minStock: 0,
    costPerUnit: 0,
    supplier: "",
    supplyType: "SISTEMA_PRINCIPAL",
    mixingRatio: "",
  })
  const set = (k: keyof Omit<InventoryItem, "id">) => (v: string | number) => setForm(f => ({ ...f, [k]: v }))

  const handleSave = async () => {
    if (!form.name.trim() || saving) return
    setSaving(true)
    try {
      await onCreate(form, workshopId)
      onClose()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error al guardar",
        description: error instanceof Error ? error.message : "No se pudo crear el producto.",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-[95vw] max-w-md max-h-[92dvh] overflow-y-auto bg-card border border-border rounded-xl shadow-2xl">
        <div className="px-6 py-5 border-b border-border">
          <h3 className="text-base font-bold text-foreground">{t("inventory.newProduct")}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t("inventory.newProductSub")}</p>
          <p className="text-xs text-primary font-medium mt-2">
            Sede: {workshopLabel}
          </p>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.productCode")}</Label>
              <Input
                value={form.productCode ?? ""}
                onChange={e => set("productCode")(e.target.value)}
                placeholder={t("inventory.productCodePlaceholder")}
                className="bg-secondary border-border focus-visible:ring-primary font-mono text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.name")}</Label>
              <Input
                value={form.name}
                onChange={e => set("name")(e.target.value)}
                placeholder={t("inventory.namePlaceholder")}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.category")}</Label>
              <select
                value={form.category}
                onChange={e => set("category")(e.target.value)}
                className="w-full h-9 rounded-md border border-border bg-secondary text-sm px-2 focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                {CATEGORIES.filter(c => c !== "Todos").map(c => (
                  <option key={c} value={c}>
                    {translateCategory(c, t)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.supplier")}</Label>
              <Input
                value={form.supplier}
                onChange={e => set("supplier")(e.target.value)}
                placeholder={t("inventory.supplierPlaceholder")}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tipo de insumo</Label>
              <select
                value={form.supplyType}
                onChange={(e) => set("supplyType")(e.target.value as SupplyType)}
                className="w-full h-9 rounded-md border border-border bg-secondary text-sm px-2"
              >
                {SUPPLY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Relación de mezcla</Label>
              <Input
                value={form.mixingRatio}
                onChange={(e) => set("mixingRatio")(e.target.value)}
                placeholder="Ej. 2:1 o 4:1 + 10%"
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.initialQty")}</Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={form.quantity}
                onChange={e => set("quantity")(parseDecimalInput(e.target.value))}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.unit")}</Label>
              <Input
                value={form.unit}
                onChange={e => set("unit")(e.target.value)}
                placeholder={t("inventory.unitPlaceholder")}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.minStock")}</Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={form.minStock}
                onChange={e => set("minStock")(parseDecimalInput(e.target.value))}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.costPerUnit")}</Label>
              <Input
                type="number"
                step="any"
                min="0"
                inputMode="decimal"
                value={form.costPerUnit}
                onChange={e => set("costPerUnit")(parseDecimalInput(e.target.value))}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
        </div>
        <div className="px-6 pb-5 flex gap-3 justify-end">
          <Button variant="ghost" onClick={onClose} disabled={saving} className="text-muted-foreground hover:text-foreground">
            {t("buttons.cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving || !form.name.trim()} className="bg-primary text-primary-foreground hover:bg-primary/90">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            {saving ? "Cargando…" : t("inventory.saveProduct")}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ─── Auditoría física (pantalla completa) ─────────────────────────────────────

type AuditRowState = Record<string, { physical: string; reason: AdjustmentReason }>

function PhysicalAuditModal({
  items,
  open,
  onClose,
  onComplete,
  userRole,
}: {
  items: InventoryItem[]
  open: boolean
  onClose: () => void
  onComplete: (args: { nextItems: InventoryItem[]; adjustedCount: number }) => void
  userRole: InventoryPersona
}) {
  const { t, tParams, formatNumber } = useTranslation()
  const [rows, setRows] = useState<AuditRowState>({})
  const [showPinConfirm, setShowPinConfirm] = useState(false)
  const [pin, setPin] = useState("")
  const [pinError, setPinError] = useState(false)

  useEffect(() => {
    if (!open) return
    setRows(
      Object.fromEntries(
        items.map((i) => [i.id, { physical: "", reason: "merma" as AdjustmentReason }])
      )
    )
    setShowPinConfirm(false)
    setPin("")
    setPinError(false)
  }, [open, items])

  const { auditedCount, discrepancyValue } = useMemo(() => {
    let audited = 0
    const impacts: number[] = []
    for (const item of items) {
      const phys = parsePhysicalStockInput(rows[item.id]?.physical ?? "")
      if (phys === null) continue
      audited++
      const diff = auditStockDifference(phys, item.quantity)
      impacts.push(auditLineImpact(diff, item.costPerUnit))
    }
    return { auditedCount: audited, discrepancyValue: auditTotalDiscrepancy(impacts) }
  }, [items, rows])

  const updateRow = (id: string, patch: Partial<{ physical: string; reason: AdjustmentReason }>) => {
    setRows((prev) => ({
      ...prev,
      [id]: { physical: prev[id]?.physical ?? "", reason: prev[id]?.reason ?? "merma", ...patch },
    }))
  }

  const buildAdjustment = () => {
    let adjustedCount = 0
    const nextItems = items.map((item) => {
      const phys = parsePhysicalStockInput(rows[item.id]?.physical ?? "")
      if (phys === null) return item
      adjustedCount++
      return { ...item, quantity: phys }
    })
    return { nextItems, adjustedCount }
  }

  const handleClickFinalize = () => {
    const { adjustedCount } = buildAdjustment()
    if (adjustedCount === 0) return
    setPin("")
    setPinError(false)
    setShowPinConfirm(true)
  }

  const handleConfirmWithPin = () => {
    if (pin.length !== PIN_LENGTH) {
      setPinError(true)
      return
    }
    const { nextItems, adjustedCount } = buildAdjustment()
    if (adjustedCount === 0) return
    onComplete({ nextItems, adjustedCount })
    onClose()
  }

  const roleLabel =
    userRole === "admin" ? "administrador" : userRole === "supervisor" ? "supervisor" : userRole

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-background font-inter">
      <header className="shrink-0 border-b border-border bg-card px-4 py-4 md:px-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h2 className="text-lg md:text-xl font-semibold text-foreground tracking-tight">{t("inventory.auditTitle")}</h2>
            <p className="text-sm text-muted-foreground mt-0.5">{t("inventory.auditSubtitle")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0 md:justify-end">
          <Button type="button" variant="outline" className="border-border" onClick={onClose}>
            <X className="w-4 h-4 mr-2" />
            {t("buttons.close")}
          </Button>
        </div>
      </header>

      <div className="shrink-0 p-4 md:p-6 pb-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4 max-w-5xl">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:col-span-1 lg:row-span-1">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.itemsCounted")}</p>
            <p className="text-3xl font-bold text-foreground mt-1 tabular-nums">{auditedCount}</p>
            <p className="text-xs text-muted-foreground mt-1">{t("inventory.rowsWithPhysical")}</p>
          </div>
          <div className="rounded-2xl border border-border bg-gradient-to-br from-primary/5 to-card p-4 shadow-sm sm:col-span-1 lg:col-span-2">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.discrepancyValue")}</p>
            <p className="text-3xl font-bold text-primary mt-1 tabular-nums">
              {formatMoneyDisplay(discrepancyValue, 4, 2)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{t("inventory.discrepancyFormula")}</p>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 md:px-6 pb-28">
        <div className="rounded-xl border border-border overflow-hidden bg-card max-w-[1600px] mx-auto overflow-x-auto overscroll-x-contain">
          <table className="w-full text-sm min-w-[900px]">
            <thead>
              <tr className="border-b border-border bg-secondary/70">
                <th className="text-left px-3 py-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  {t("inventory.product")}
                </th>
                <th className="text-right px-3 py-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-28">
                  {t("inventory.theoreticalStock")}
                </th>
                <th className="text-right px-3 py-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[140px]">
                  {t("inventory.physicalStock")}
                </th>
                <th className="text-right px-3 py-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-32">
                  {t("inventory.difference")}
                </th>
                <th className="text-left px-3 py-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[180px]">
                  {t("inventory.adjustReason")}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => {
                const theoretical = item.quantity
                const phys = parsePhysicalStockInput(rows[item.id]?.physical ?? "")
                const diff = phys === null ? null : auditStockDifference(phys, theoretical)
                return (
                  <tr
                    key={item.id}
                    className={cn(
                      "border-b border-border/60",
                      i % 2 === 0 ? "bg-card" : "bg-secondary/15"
                    )}
                  >
                    <td className="px-3 py-2.5 align-middle">
                      <p className="font-medium text-foreground leading-snug">{item.name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{item.category}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right align-middle tabular-nums text-muted-foreground">
                      {formatQuantityDisplay(theoretical, 3)}{" "}
                      <span className="text-[11px]">{item.unit}</span>
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder="—"
                        value={rows[item.id]?.physical ?? ""}
                        onChange={(e) => updateRow(item.id, { physical: e.target.value })}
                        className="min-h-12 text-lg text-right tabular-nums font-medium bg-amber-50/80 border-amber-200/80 focus-visible:ring-amber-400/40 focus-visible:border-amber-400"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right align-middle font-semibold tabular-nums text-base">
                      {diff === null ? (
                        <span className="text-muted-foreground text-sm">—</span>
                      ) : isAuditDifferenceZero(diff) ? (
                        <span className="text-muted-foreground">0</span>
                      ) : diff < 0 ? (
                        <span className="text-red-600">{formatAuditDifferenceDisplay(diff, 3)}</span>
                      ) : (
                        <span className="text-emerald-600">{formatAuditDifferenceDisplay(diff, 3)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <select
                        value={rows[item.id]?.reason ?? "merma"}
                        onChange={(e) =>
                          updateRow(item.id, { reason: e.target.value as AdjustmentReason })
                        }
                        className="w-full min-h-11 rounded-lg border border-border bg-card text-sm px-2 py-2 focus:outline-none focus:ring-2 focus:ring-primary/25"
                      >
                        {ADJUSTMENT_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {t(r.labelKey)}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <footer className="shrink-0 border-t border-border bg-card px-4 py-4 md:px-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose} className="text-muted-foreground">
          {t("buttons.cancel")}
        </Button>
        <Button
          type="button"
          className="bg-primary text-primary-foreground hover:bg-primary/90 min-h-12 text-base px-8"
          onClick={handleClickFinalize}
          disabled={auditedCount === 0}
        >
          {t("inventory.finalizeAdjust")}
        </Button>
      </footer>

      {showPinConfirm && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 font-inter">
          <div
            className="w-full max-w-md rounded-2xl border border-amber-200/80 bg-card shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-confirm-title"
          >
            <div className="bg-amber-50 border-b border-amber-200/60 px-5 py-4 flex gap-3">
              <div className="shrink-0 w-10 h-10 rounded-full bg-amber-100 border border-amber-200 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-amber-700" />
              </div>
              <div>
                <h3 id="audit-confirm-title" className="text-base font-semibold text-foreground">
                  {t("inventory.confirmAdjustTitle")}
                </h3>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{t("inventory.confirmAdjustBody")}</p>
              </div>
            </div>
            <div className="px-5 py-4 space-y-4">
              <p className="text-sm text-foreground">
                {t("inventory.pinPrompt")}{" "}
                <span className="text-muted-foreground">({roleLabel})</span>.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="audit-pin" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {t("inventory.pinLabel")}
                </Label>
                <Input
                  id="audit-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/\D/g, "").slice(0, 8))
                    setPinError(false)
                  }}
                  className={cn(
                    "min-h-14 text-center text-2xl tracking-[0.4em] font-semibold tabular-nums",
                    pinError && "border-destructive focus-visible:ring-destructive/30"
                  )}
                />
                {pinError && (
                  <p className="text-xs text-destructive">{t("inventory.pinError")}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row gap-2 px-5 pb-5 justify-end border-t border-border bg-secondary/30 pt-4">
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground"
                onClick={() => {
                  setShowPinConfirm(false)
                  setPin("")
                  setPinError(false)
                }}
              >
                {t("buttons.back")}
              </Button>
              <Button
                type="button"
                className="bg-primary text-primary-foreground hover:bg-primary/90 min-h-11"
                onClick={handleConfirmWithPin}
                disabled={pin.length !== PIN_LENGTH}
              >
                {t("inventory.confirmApplyAdjust")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── KPI Strip ────────────────────────────────────────────────────────────────

function InventoryKPIs({ items }: { items: InventoryItem[] }) {
  const { t, tParams, formatCurrency } = useTranslation()
  const low = items.filter((i) => getInventoryStockStatus(i.quantity, i.minStock) !== "ok").length
  const critical = items.filter((i) => getInventoryStockStatus(i.quantity, i.minStock) === "critical").length
  const totalValue = add(...items.map((i) => proportionalCost(i.quantity, i.costPerUnit)))

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {[
        { label: t("inventory.totalProducts"), value: items.length.toString(), sub: t("inventory.inCatalog") },
        { label: t("inventory.lowStock"), value: low.toString(), sub: tParams("inventory.criticalCount", { count: critical }), alert: low > 0 },
        { label: t("inventory.totalValue"), value: formatCurrency(totalValue), sub: t("inventory.mxnInInventory") },
        { label: t("inventory.categories"), value: CATEGORIES.length - 1 + "", sub: t("inventory.productFamilies") },
      ].map(kpi => (
        <Card key={kpi.label} className={cn("bg-card border-border", kpi.alert && "border-amber-500/30 bg-amber-500/5")}>
          <CardContent className="pt-4 pb-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{kpi.label}</p>
            <p className={cn("text-2xl font-bold mt-1", kpi.alert ? "text-amber-400" : "text-foreground")}>{kpi.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{kpi.sub}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

// ─── Main View ────────────────────────────────────────────────────────────────

export function InventoryView({
  organizationId,
  userId,
  workshopLabel,
  userRole,
}: {
  organizationId: string
  userId: string
  workshopLabel: string
  userRole: UserRole
}) {
  const session = useSession()
  const { t, tParams, formatCurrency, formatNumber } = useTranslation()
  const activeWorkshopId = resolveActiveWorkshopId(
    session.operationalBranchId,
    session.personaHomeBranchId
  )
  const activeWorkshopLabel = session.displayBranchName || workshopLabel
  const auditPersona: InventoryPersona = userRole === "DISTRIBUIDOR" ? "admin" : "supervisor"
  const canEditStock = can(userRole, "inventory.edit_stock")
  const canAudit = can(userRole, "inventory.audit")
  const canAddProduct =
    userRole === ROLE_ADMINISTRADOR ||
    userRole === ROLE_DISTRIBUIDOR ||
    can(userRole, "inventory.add_product")
  const canDeleteProduct = can(userRole, "inventory.delete_product")
  const readOnlyConsulta =
    can(userRole, "inventory.view") && !canEditStock && !canAddProduct && !canAudit

  const [items, setItems] = useState<InventoryItem[]>([])
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("Todos")
  const [editItem, setEditItem] = useState<InventoryItem | null>(null)
  const [newModalOpen, setNewModalOpen] = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)
  const [auditLog, setAuditLog] = useState<string[]>([])
  const [inventoryToast, setInventoryToast] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<keyof InventoryItem>("name")
  const [sortAsc, setSortAsc] = useState(true)

  const ensureActiveWorkshop = useCallback(() => {
    const liveId = resolveActiveWorkshopId(
      session.operationalBranchId,
      session.personaHomeBranchId
    )
    if (!liveId) {
      toast({
        variant: "destructive",
        title: "Seleccione una sede",
        description:
          userRole === ROLE_DISTRIBUIDOR
            ? "Elija una sede en el encabezado (no «Total red») antes de agregar productos."
            : "Su perfil no tiene una sede asignada. Contacte al administrador.",
      })
      return null
    }
    return liveId
  }, [session.operationalBranchId, session.personaHomeBranchId, userRole])

  const openNewProductModal = useCallback(() => {
    if (!ensureActiveWorkshop()) return
    setNewModalOpen(true)
  }, [ensureActiveWorkshop])

  useEffect(() => {
    if (!activeWorkshopId) {
      setItems([])
      return
    }
    let cancelled = false
    fetchInventoryItems(organizationId, activeWorkshopId)
      .then((data) => {
        if (!cancelled) setItems(data)
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
    return () => {
      cancelled = true
    }
  }, [organizationId, activeWorkshopId])

  const createProduct = async (item: Omit<InventoryItem, "id">, workshopId: string) => {
    const liveWorkshopId = ensureActiveWorkshop() ?? workshopId
    if (!isUuid(liveWorkshopId)) {
      throw new Error("Seleccione una sede en el encabezado antes de guardar.")
    }
    const saved = await upsertInventoryItem(organizationId, liveWorkshopId, item)
    setItems((prev) => [...prev, saved])
    toast({
      title: "¡Registro guardado!",
      description: `${saved.name} se agregó al inventario de ${activeWorkshopLabel}.`,
      className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
    })
  }

  const toggleSort = (key: keyof InventoryItem) => {
    if (sortKey === key) setSortAsc(a => !a)
    else { setSortKey(key); setSortAsc(true) }
  }

  const filtered = items
    .filter(i => {
      const q = search.toLowerCase()
      return (
        (category === "Todos" || i.category === category) &&
        (i.name.toLowerCase().includes(q) || i.supplier.toLowerCase().includes(q))
      )
    })
    .sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey]
      if (typeof av === "string" && typeof bv === "string")
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av)
      if (typeof av === "number" && typeof bv === "number")
        return sortAsc ? av - bv : bv - av
      return 0
    })

  const saveEdit = async (updated: InventoryItem) => {
    const workshopId = ensureActiveWorkshop()
    if (!workshopId) return
    const saved = await upsertInventoryItem(organizationId, workshopId, updated)
    setItems((prev) => prev.map((i) => (i.id === saved.id ? saved : i)))
    setEditItem(null)
    toast({
      title: "¡Registro guardado!",
      description: `${saved.name} se actualizó correctamente.`,
      className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
    })
  }

  const deleteItem = async (id: string) => {
    await deleteInventoryItem(organizationId, id)
    setItems((prev) => prev.filter((i) => i.id !== id))
  }

  useEffect(() => {
    if (!inventoryToast) return
    const t = window.setTimeout(() => setInventoryToast(null), 5200)
    return () => window.clearTimeout(t)
  }, [inventoryToast])

  const handleAuditComplete = async ({
    nextItems,
    adjustedCount,
  }: {
    nextItems: InventoryItem[]
    adjustedCount: number
  }) => {
    const adjustments = nextItems
      .map((item) => {
        const prev = items.find((i) => i.id === item.id)
        if (!prev || prev.quantity === item.quantity) return null
        return { itemId: item.id, newQuantity: item.quantity, reason: "auditoría física" }
      })
      .filter((x): x is { itemId: string; newQuantity: number; reason: string } => x !== null)

    const workshopId = ensureActiveWorkshop()
    if (!workshopId) return

    const persisted = await applyAuditAdjustments(
      organizationId,
      workshopId,
      items,
      adjustments,
      userId
    )
    setItems(persisted)
    const fecha = new Date().toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })
    const entry = `Ajuste por Auditoría Física - ${fecha}`
    setAuditLog((prev) => [entry, ...prev].slice(0, 30))
    setInventoryToast(tParams("inventory.reconciledToast", { count: adjustedCount }))
  }

  const SortIcon = ({ k }: { k: keyof InventoryItem }) => (
    <ArrowUpDown className={cn("w-3 h-3 ml-1 inline-block", sortKey === k ? "text-primary" : "text-muted-foreground/40")} />
  )

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 max-w-[100vw] overflow-x-hidden">
      {/* Header */}
      <div className="space-y-3">
        {readOnlyConsulta && (
          <div className="rounded-lg border border-sky-500/30 bg-sky-50/80 dark:bg-sky-950/25 px-4 py-3 text-sm text-sky-950 dark:text-sky-100">
            <strong>Modo consulta.</strong> Puede revisar el inventario de la sede; los ajustes de stock y altas de producto las realiza el equipo operativo del taller.
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-foreground">{t("inventory.title")}</h2>
            <p className="text-sm text-muted-foreground mt-0.5">{t("inventory.subtitle")}</p>
          </div>
          {(canAudit || canAddProduct) && (
            <div className="flex flex-col sm:flex-row gap-2 self-start sm:self-auto w-full sm:w-auto">
              {canAudit && (
                <Button
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => setAuditOpen(true)}
                >
                  <ClipboardCheck className="w-4 h-4 mr-2 shrink-0" />
                  {t("inventory.physicalAudit")}
                </Button>
              )}
              {canAddProduct && (
                <Button
                  variant="outline"
                  className="border-border"
                  disabled={!activeWorkshopId}
                  onClick={openNewProductModal}
                >
                  <Plus className="w-4 h-4 mr-2 shrink-0" />
                  {t("inventory.newProduct")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <InventoryKPIs items={items} />

      {auditLog.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">{t("inventory.adjustHistory")}</p>
          <ul className="space-y-1.5">
            {auditLog.slice(0, 5).map((line, idx) => (
              <li key={idx} className="text-sm text-foreground flex items-start gap-2">
                <span className="text-primary mt-1.5 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={t("inventory.searchPlaceholder")}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9 bg-secondary border-border focus-visible:ring-primary"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {CATEGORIES.map(c => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-semibold border transition-all",
                category === c ? "bg-primary/10 border-primary/40 text-primary" : "bg-secondary border-border text-muted-foreground hover:text-foreground"
              )}
            >
              {translateCategory(c, t)}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border overflow-hidden overflow-x-auto overscroll-x-contain">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead>
              <tr className="border-b border-border bg-secondary/60">
                <th className="text-left px-4 py-3">
                  <button onClick={() => toggleSort("name")} className="flex items-center text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground">
                    {t("inventory.product")} <SortIcon k="name" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button onClick={() => toggleSort("category")} className="flex items-center text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground">
                    {t("inventory.category")} <SortIcon k="category" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">
                  <button onClick={() => toggleSort("quantity")} className="flex items-center justify-end text-xs font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground w-full">
                    {t("inventory.stock")} <SortIcon k="quantity" />
                  </button>
                </th>
                <th className="text-center px-4 py-3">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.state")}</span>
                </th>
                <th className="text-right px-4 py-3">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.costPerUnit")}</span>
                </th>
                <th className="text-left px-4 py-3">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.supplier")}</span>
                </th>
                {canEditStock && (
                  <th className="text-center px-4 py-3">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.actions")}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((item, i) => {
                const status = getInventoryStockStatus(item.quantity, item.minStock)
                const cfg = STATUS_CONFIG[status]
                const StatusIcon = cfg.icon
                return (
                  <tr
                    key={item.id}
                    className={cn(
                      "border-b border-border/50 transition-colors hover:bg-secondary/40",
                      i % 2 === 0 ? "bg-card" : "bg-secondary/20",
                      status === "critical" && "bg-red-500/5"
                    )}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                          <Package className="w-3.5 h-3.5 text-primary" />
                        </div>
                        <span className="font-medium text-foreground">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="text-xs border-border text-muted-foreground bg-secondary/60">{item.category}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-baseline justify-end gap-1">
                        <span className="font-bold text-foreground">{formatQuantityDisplay(item.quantity, 3)}</span>
                        <span className="text-xs text-muted-foreground">{item.unit}</span>
                      </div>
                      {/* Progress bar */}
                      <div className="w-20 h-1 bg-border rounded-full mt-1 ml-auto overflow-hidden">
                        <div
                          className={cn("h-full rounded-full transition-all", status === "ok" ? "bg-emerald-500" : status === "low" ? "bg-amber-500" : "bg-red-500")}
                          style={{ width: `${Math.min(100, (item.quantity / (item.minStock * 2)) * 100)}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={cn("inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border", cfg.bg, cfg.color)}>
                        <StatusIcon className="w-3 h-3" />
                        {t(cfg.labelKey)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-muted-foreground">
                      ${formatUnitCostDisplay(item.costPerUnit)}
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">{item.supplier}</td>
                    {canEditStock && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="w-7 h-7 text-muted-foreground hover:text-primary hover:bg-primary/10"
                            onClick={() => setEditItem(item)}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          {canDeleteProduct ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="w-7 h-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              onClick={() => deleteItem(item.id)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="w-7 h-7 text-muted-foreground/50 cursor-not-allowed"
                              disabled
                              title="Solo el dueño de red puede eliminar productos"
                            >
                              <Lock className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="py-16 text-center">
            <Package className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No se encontraron productos</p>
          </div>
        )}
      </div>

      {/* Role indicator */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
        <div className="w-2 h-2 rounded-full bg-primary" />
        <span>
          Sesión: <strong className="text-foreground">{activeWorkshopLabel}</strong> · Rol <strong className="text-foreground capitalize">{userRole.replace("_", " ").toLowerCase()}</strong>
        </span>
        {!canDeleteProduct && (
          <span className="text-muted-foreground">— eliminar productos requiere dueño de red (candado en fila).</span>
        )}
      </div>

      {editItem && <EditModal item={editItem} onSave={saveEdit} onClose={() => setEditItem(null)} />}
      {newModalOpen && activeWorkshopId && (
        <NewProductModal
          workshopId={activeWorkshopId}
          workshopLabel={activeWorkshopLabel}
          onCreate={createProduct}
          onClose={() => setNewModalOpen(false)}
        />
      )}

      <PhysicalAuditModal
        items={items}
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        onComplete={handleAuditComplete}
        userRole={auditPersona}
      />

      {inventoryToast && (
        <div
          className="fixed bottom-6 left-1/2 z-[110] flex max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border border-emerald-200 bg-card px-4 py-3 shadow-lg font-inter"
          role="status"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          <p className="text-sm font-medium text-foreground">{inventoryToast}</p>
        </div>
      )}
    </div>
  )
}
