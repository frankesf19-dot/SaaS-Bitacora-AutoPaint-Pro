"use client"

import { useState, useMemo, useEffect } from "react"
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
  Printer,
  Lock,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import {
  readInventoryForBranch,
  writeInventoryForBranch,
  type InventoryItem,
} from "@/lib/inventory-store"
import type { UserRole } from "@/lib/session-types"
import { can } from "@/lib/permissions"
import { MOCK_BRANCHES } from "@/lib/multi-site-mock"

// ─── Types ────────────────────────────────────────────────────────────────────

type InventoryPersona = "admin" | "pintor" | "supervisor"
type StockStatus = "ok" | "low" | "critical"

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

/** PIN de ejemplo por rol para autorizar ajustes (demo) */
const MOCK_ROLE_PIN: Partial<Record<InventoryPersona, string>> = {
  admin: "1234",
  supervisor: "5678",
}

const CATEGORIES = ["Todos", "Pintura", "Barniz", "Diluyentes", "Abrasivos", "Adhesivos", "Selladores", "Pigmentos", "Aditivos"]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getStatus(item: InventoryItem): StockStatus {
  const ratio = item.quantity / item.minStock
  if (ratio <= 0.5) return "critical"
  if (ratio <= 1.0) return "low"
  return "ok"
}

const STATUS_CONFIG: Record<StockStatus, { labelKey: string; color: string; bg: string; icon: React.ElementType }> = {
  ok: { labelKey: "status.ok", color: "text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/30", icon: CheckCircle2 },
  low: { labelKey: "status.low", color: "text-amber-400", bg: "bg-amber-500/10 border-amber-500/30", icon: AlertTriangle },
  critical: { labelKey: "status.critical", color: "text-red-400", bg: "bg-red-500/10 border-red-500/30", icon: AlertTriangle },
}

function workshopNameFor(branchId: string) {
  return MOCK_BRANCHES.find((b) => b.id === branchId)?.name ?? "Taller Auto Paint Pro"
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function openInventoryPrintWindow(title: string, bodyInnerHtml: string, landscape = false) {
  const w = window.open("", "_blank")
  if (!w) return
  const pageSize = landscape ? "A4 landscape" : "A4 portrait"
  w.document.open()
  w.document.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" />
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, ui-sans-serif, system-ui, sans-serif; padding: 16px 20px; color: #18181b; font-size: 11px; line-height: 1.4; }
    h1 { font-size: 16px; font-weight: 700; margin: 0 0 4px 0; letter-spacing: -0.02em; }
    .meta { color: #71717a; font-size: 10px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #d4d4d8; padding: 6px 8px; vertical-align: top; }
    th { background: #f4f4f5; font-weight: 600; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; color: #52525b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .blank { min-height: 28px; background: #fafafa; }
    .note { font-size: 9px; color: #71717a; margin-top: 12px; padding-top: 8px; border-top: 1px solid #e4e4e7; }
    .screen-only { margin-top: 14px; padding: 10px 12px; background: #f4f4f5; border-radius: 8px; font-size: 10px; color: #52525b; }
    @page { size: ${pageSize}; margin: 10mm; }
    @media print {
      body { padding: 0; }
      .screen-only { display: none !important; }
    }
  </style>
</head>
<body>
${bodyInnerHtml}
<p class="screen-only">Tras imprimir o cancelar el diálogo, esta vista permanece abierta. Cierre la pestaña cuando ya no la necesite.</p>
</body>
</html>`)
  w.document.close()
  w.focus()
  window.setTimeout(() => {
    w.print()
  }, 200)
}

/** Reporte completo: stock teórico, costos y proveedor (solo lectura). */
function printInventoryReport(items: InventoryItem[], workshopLabel: string) {
  const fecha = new Date().toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" })
  const rows = items
    .map((item, idx) => {
      const lineValue = proportionalCost(item.quantity, item.costPerUnit)
      const status = getStatus(item)
      const st = STATUS_CONFIG[status]
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.category)}</td>
        <td class="num">${formatQuantityDisplay(item.quantity, 3)}</td>
        <td>${escapeHtml(item.unit)}</td>
        <td class="num">${formatQuantityDisplay(item.minStock, 3)}</td>
        <td class="num">$${formatUnitCostDisplay(item.costPerUnit)}</td>
        <td class="num">${formatMoneyDisplay(lineValue, 4, 2)}</td>
        <td>${escapeHtml(item.supplier)}</td>
        <td>${escapeHtml(st.label)}</td>
      </tr>`
    })
    .join("")
  const html = `
    <h1>Reporte de inventario teórico</h1>
    <p class="meta">${escapeHtml(workshopLabel)} · Generado: ${escapeHtml(fecha)} · ${items.length} producto(s)</p>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Producto</th>
          <th>Categoría</th>
          <th class="num">Stock teórico</th>
          <th>Unidad</th>
          <th class="num">Stock mín.</th>
          <th class="num">Costo / u</th>
          <th class="num">Valor línea</th>
          <th>Proveedor</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="note">Documento informativo según el sistema. No modifica inventario.</p>
  `
  openInventoryPrintWindow("Reporte de inventario", html, false)
}

/** Hoja para conteo en almacén: stock del sistema + celdas vacías para conteo físico manual. */
function printPhysicalCountSheet(items: InventoryItem[], workshopLabel: string) {
  const fecha = new Date().toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" })
  const rows = items
    .map((item, idx) => {
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.category)}</td>
        <td class="num">${formatQuantityDisplay(item.quantity, 3)}</td>
        <td>${escapeHtml(item.unit)}</td>
        <td class="num blank">&nbsp;</td>
        <td class="num blank">&nbsp;</td>
        <td class="blank">&nbsp;</td>
      </tr>`
    })
    .join("")
  const html = `
    <h1>Hoja de conteo físico (inventario teórico)</h1>
    <p class="meta">${escapeHtml(workshopLabel)} · ${escapeHtml(fecha)} · Complete el conteo en almacén y transcriba al sistema cuando tenga acceso.</p>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Producto</th>
          <th>Categoría</th>
          <th class="num">Stock teórico (sistema)</th>
          <th>Unidad</th>
          <th class="num">Conteo físico</th>
          <th class="num">Diferencia</th>
          <th>Motivo / notas</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="note">Utilice esta hoja cuando trabaje desde un equipo sin acceso al sistema. Las columnas vacías son para anotar el conteo real en estante.</p>
  `
  openInventoryPrintWindow("Hoja de conteo físico", html, true)
}

// ─── Edit Modal ───────────────────────────────────────────────────────────────

function EditModal({
  item,
  onSave,
  onClose,
}: {
  item: InventoryItem
  onSave: (updated: InventoryItem) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState(item)
  const set = (k: keyof InventoryItem) => (v: string | number) => setForm(f => ({ ...f, [k]: v }))

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-[95vw] max-w-md max-h-[92dvh] overflow-y-auto bg-card border border-border rounded-xl shadow-2xl">
        <div className="px-6 py-5 border-b border-border">
          <h3 className="text-base font-bold text-foreground">{t("inventory.editProduct")}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t("inventory.editProductSub")}</p>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.name")}</Label>
            <Input value={form.name} onChange={e => set("name")(e.target.value)} className="bg-secondary border-border focus-visible:ring-primary" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.quantity")}</Label>
              <Input type="number" step="0.01" value={form.quantity} onChange={e => set("quantity")(parseFloat(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.unit")}</Label>
              <Input value={form.unit} onChange={e => set("unit")(e.target.value)} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.minStock")}</Label>
              <Input type="number" step="0.01" value={form.minStock} onChange={e => set("minStock")(parseFloat(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.costPerUnit")}</Label>
              <Input type="number" step="0.01" value={form.costPerUnit} onChange={e => set("costPerUnit")(parseFloat(e.target.value))} className="bg-secondary border-border focus-visible:ring-primary" />
            </div>
          </div>
        </div>
        <div className="px-6 pb-5 flex gap-3 justify-end">
          <Button variant="ghost" onClick={onClose} className="text-muted-foreground hover:text-foreground">{t("buttons.cancel")}</Button>
          <Button onClick={() => onSave(form)} className="bg-primary text-primary-foreground hover:bg-primary/90">{t("buttons.saveChanges")}</Button>
        </div>
      </div>
    </div>
  )
}

function NewProductModal({
  onCreate,
  onClose,
}: {
  onCreate: (item: InventoryItem) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState<InventoryItem>({
    id: "",
    name: "",
    category: "Pintura",
    quantity: 0,
    unit: "ml",
    minStock: 0,
    costPerUnit: 0,
    supplier: "",
  })
  const set = (k: keyof InventoryItem) => (v: string | number) => setForm(f => ({ ...f, [k]: v }))

  const handleSave = () => {
    if (!form.name) return
    const next: InventoryItem = {
      ...form,
      id: `new-${Date.now()}`,
    }
    onCreate(next)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-[95vw] max-w-md max-h-[92dvh] overflow-y-auto bg-card border border-border rounded-xl shadow-2xl">
        <div className="px-6 py-5 border-b border-border">
          <h3 className="text-base font-bold text-foreground">{t("inventory.newProduct")}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t("inventory.newProductSub")}</p>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.name")}</Label>
            <Input
              value={form.name}
              onChange={e => set("name")(e.target.value)}
              placeholder={t("inventory.namePlaceholder")}
              className="bg-secondary border-border focus-visible:ring-primary"
            />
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
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.initialQty")}</Label>
              <Input
                type="number"
                step="0.01"
                value={form.quantity}
                onChange={e => set("quantity")(parseFloat(e.target.value) || 0)}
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
                step="0.01"
                value={form.minStock}
                onChange={e => set("minStock")(parseFloat(e.target.value) || 0)}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.costPerUnit")}</Label>
              <Input
                type="number"
                step="0.01"
                value={form.costPerUnit}
                onChange={e => set("costPerUnit")(parseFloat(e.target.value) || 0)}
                className="bg-secondary border-border focus-visible:ring-primary"
              />
            </div>
          </div>
        </div>
        <div className="px-6 pb-5 flex gap-3 justify-end">
          <Button variant="ghost" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            {t("buttons.cancel")}
          </Button>
          <Button onClick={handleSave} className="bg-primary text-primary-foreground hover:bg-primary/90">
            {t("inventory.saveProduct")}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ─── Auditoría física (pantalla completa) ─────────────────────────────────────

type AuditRowState = Record<string, { physical: string; reason: AdjustmentReason }>

/** Borrador de la sesión de auditoría abierta en pantalla (para archivo o revisión). */
function printAuditDraft(items: InventoryItem[], rows: AuditRowState, workshopLabel: string) {
  const fecha = new Date().toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" })
  const body = items
    .map((item, idx) => {
      const phys = parsePhysicalInput(rows[item.id]?.physical ?? "")
      const theoretical = item.quantity
      const diff = phys === null ? null : auditStockDifference(phys, theoretical)
      const physStr = phys === null ? "—" : formatQuantityDisplay(phys, 3)
      const diffStr = diff === null ? "—" : formatAuditDifferenceDisplay(diff, 3)
      const reasonLabel =
        ADJUSTMENT_REASONS.find((r) => r.value === rows[item.id]?.reason)?.label ?? "—"
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.category)}</td>
        <td class="num">${formatQuantityDisplay(theoretical, 3)}</td>
        <td>${escapeHtml(item.unit)}</td>
        <td class="num">${physStr}</td>
        <td class="num">${diffStr}</td>
        <td>${escapeHtml(reasonLabel)}</td>
      </tr>`
    })
    .join("")
  const html = `
    <h1>Borrador — Auditoría física</h1>
    <p class="meta">${escapeHtml(workshopLabel)} · ${escapeHtml(fecha)} · No aplicado aún al sistema</p>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Producto</th>
          <th>Categoría</th>
          <th class="num">Stock teórico</th>
          <th>Unidad</th>
          <th class="num">Stock físico (capturado)</th>
          <th class="num">Diferencia</th>
          <th>Motivo de ajuste</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>
    <p class="note">Borrador de trabajo. El inventario del sistema no cambia hasta usar &quot;Finalizar y ajustar inventario&quot;.</p>
  `
  openInventoryPrintWindow("Borrador de auditoría", html, true)
}

function PhysicalAuditModal({
  items,
  open,
  onClose,
  onComplete,
  userRole,
  workshopLabel,
}: {
  items: InventoryItem[]
  open: boolean
  onClose: () => void
  onComplete: (args: { nextItems: InventoryItem[]; adjustedCount: number }) => void
  userRole: InventoryPersona
  workshopLabel: string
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
    const expected = MOCK_ROLE_PIN[userRole]
    if (!expected) {
      setPinError(true)
      return
    }
    if (pin !== expected) {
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
          <Button
            type="button"
            variant="outline"
            className="border-border"
            onClick={() => printAuditDraft(items, rows, workshopLabel)}
          >
            <Printer className="w-4 h-4 mr-2 shrink-0" />
            {t("inventory.printDraft")}
          </Button>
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
                disabled={pin.length < 4}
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
  const low = items.filter(i => getStatus(i) !== "ok").length
  const critical = items.filter(i => getStatus(i) === "critical").length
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

export function InventoryView({ branchId, userRole }: { branchId: string; userRole: UserRole }) {
  const { t, tParams, formatCurrency, formatNumber } = useTranslation()
  const workshopLabel = workshopNameFor(branchId)
  const auditPersona: InventoryPersona = userRole === "DISTRIBUIDOR" ? "admin" : "supervisor"
  const canEditStock = can(userRole, "inventory.edit_stock")
  const canAudit = can(userRole, "inventory.audit")
  const canAddProduct = can(userRole, "inventory.add_product")
  const canDeleteProduct = can(userRole, "inventory.delete_product")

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

  useEffect(() => {
    setItems(readInventoryForBranch(branchId))
  }, [branchId])

  useEffect(() => {
    if (items.length === 0) return
    writeInventoryForBranch(branchId, items)
  }, [items, branchId])

  useEffect(() => {
    const sync = () => setItems(readInventoryForBranch(branchId))
    window.addEventListener("focus", sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener("focus", sync)
      window.removeEventListener("storage", sync)
    }
  }, [branchId])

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

  const saveEdit = (updated: InventoryItem) => {
    setItems(prev => prev.map(i => (i.id === updated.id ? updated : i)))
    setEditItem(null)
  }

  const deleteItem = (id: string) => {
    setItems(prev => prev.filter(i => i.id !== id))
  }

  useEffect(() => {
    if (!inventoryToast) return
    const t = window.setTimeout(() => setInventoryToast(null), 5200)
    return () => window.clearTimeout(t)
  }, [inventoryToast])

  const handleAuditComplete = ({
    nextItems,
    adjustedCount,
  }: {
    nextItems: InventoryItem[]
    adjustedCount: number
  }) => {
    setItems(nextItems)
    const fecha = new Date().toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })
    const entry = `Ajuste por Auditoría Física - ${fecha} - Responsable: José Ramírez`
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
                <Button variant="outline" className="border-border" onClick={() => setNewModalOpen(true)}>
                  <Plus className="w-4 h-4 mr-2 shrink-0" />
                  {t("inventory.newProduct")}
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border"
            disabled={filtered.length === 0}
            onClick={() => printInventoryReport(filtered, workshopLabel)}
          >
            <Printer className="w-4 h-4 mr-2 shrink-0" />
            {t("inventory.printReport")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border"
            disabled={filtered.length === 0}
            onClick={() => printPhysicalCountSheet(filtered, workshopLabel)}
          >
            <Printer className="w-4 h-4 mr-2 shrink-0" />
            {t("inventory.printCountSheet")}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground max-w-3xl">
          <strong className="font-medium text-foreground">{t("inventory.reportLabel")}</strong> {t("inventory.reportHint")}
          {" "}
          <strong className="font-medium text-foreground">{t("inventory.countLabel")}</strong> {t("inventory.countHint")}
        </p>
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
                const status = getStatus(item)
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
          Sesión: <strong className="text-foreground">{workshopLabel}</strong> · Rol <strong className="text-foreground capitalize">{userRole.replace("_", " ").toLowerCase()}</strong>
        </span>
        {!canDeleteProduct && (
          <span className="text-muted-foreground">— eliminar productos requiere dueño de red (candado en fila).</span>
        )}
      </div>

      {editItem && <EditModal item={editItem} onSave={saveEdit} onClose={() => setEditItem(null)} />}
      {newModalOpen && (
        <NewProductModal
          onCreate={item => setItems(prev => [...prev, item])}
          onClose={() => setNewModalOpen(false)}
        />
      )}

      <PhysicalAuditModal
        items={items}
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        onComplete={handleAuditComplete}
        userRole={auditPersona}
        workshopLabel={workshopLabel}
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
