"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTranslation } from "@/components/language-context"
import { cn } from "@/lib/utils"
import {
  add,
  divide,
  formatMoneyDisplay,
  formatQuantityDisplay,
  multiply,
  parseQuantityInput,
  proportionalCost,
  subtract,
} from "@/lib/precision-math"
import { can } from "@/lib/permissions"
import { parseVehicleStep1Errors, vehicleStep1Schema, type VehicleStep1Data } from "@/lib/vehicle-step1-schema"
import {
  readFormulaCatalog,
  recalculateFormula,
  getPaintCatalogProduct,
  listPaintCatalogProducts,
  isPaintCatalogProductCode,
  type PaintFormulaMaster,
} from "@/lib/paint-formulas"
import {
  applyInventoryMovement,
  readInventoryForBranch,
  writeInventoryForBranch,
  type InventoryMovementLine,
} from "@/lib/inventory-store"
import {
  readWasteLogsForBranch,
  readWorkOrdersForBranch,
  writeWasteLogsForBranch,
  writeWorkOrdersForBranch,
  type SavedWorkOrder,
  type WasteLogEntry,
} from "@/lib/work-orders-store"
import { Camera, Check, ChevronLeft, ChevronRight, FlaskConical, Lock, Printer, Trash2 } from "lucide-react"
import type { UserRole } from "@/lib/session-types"
import { ActiveOrdersGrid, getUnifiedOrdersForBranch } from "@/components/work-orders-active-grid"

type WorkMode = "internal" | "external" | "both" | "fading"
type EvidenceState = { before: boolean; after: boolean }
type LineItemPiece = { id: string; label: string; quantity: number; mode: WorkMode }
type ProcessiveItem = { id: string; inventoryId: string; name: string; unit: string; qty: number; costPerUnit: number }

type MixState = {
  formulaId: string
  targetWeight: number
  appliedWeight: number
  realPrepared: number
}

const CLIENTS = ["Mapfre Seguros", "GNP Seguros", "AXA Seguros", "HDI Seguros", "Particular - Juan Garcia", "Particular - Maria Lopez"]
const PAINTERS = ["Carlos Vega", "Luis Hernandez", "Pedro Torres", "Andres Morales"]
const MODEL_YEAR_START = new Date().getFullYear() + 1
const YEARS = Array.from({ length: 18 }, (_, i) => (MODEL_YEAR_START - i).toString())
const BRANDS = ["Honda", "Toyota", "Nissan", "Mazda", "Volkswagen", "Ford", "Chevrolet", "Kia", "Hyundai", "BMW"]
const LINES = ["Civic", "Accord", "CR-V", "Corolla", "Sentra", "Mazda 3", "Jetta", "Focus", "Rio", "Elantra"]
const COLOR_CODES = ["NH-830M", "NH-883", "R-526", "B-92P", "G-526M", "Y-56", "K-23", "WP", "3R3", "1G3", "2Q"]
const COLOR_NAMES = ["Lunar Silver Metallic", "Blanco Perla", "Rojo Candy", "Negro Azabache", "Gris Grafito", "Azul Marino", "Blanco Alpino"]
const COMMON_PIECES = ["Puerta chofer", "Puerta copiloto", "Salpicadera delantera", "Cofre", "Facia delantera", "Tapa cajuela"]
const PIECES_HISTORY_KEY = "autopaint:common-pieces:v1"
const COLOR_CATALOG = COLOR_CODES.map((code, index) => ({ code, name: COLOR_NAMES[index] ?? `Color ${code}` }))

const STEP_MODE_LABEL: Record<WorkMode, string> = {
  internal: "int",
  external: "ext",
  both: "ambos",
  fading: "esfumado",
}

const WIZARD_STEP_KEYS = [
  "wizard.vehicle",
  "wizard.pieces",
  "wizard.mix",
  "wizard.processives",
  "wizard.evidence",
  "wizard.summary",
] as const

function WizardStepNav({
  steps,
  currentStep,
  onStepClick,
}: {
  steps: string[]
  currentStep: number
  onStepClick?: (step: number) => void
}) {
  return (
    <nav className="overflow-x-auto overscroll-x-contain -mx-1 px-1 pb-1 touch-pan-x" aria-label="Progreso del wizard">
      <ol className="flex gap-2 min-w-max">
        {steps.map((label, i) => {
          const n = i + 1
          const active = n === currentStep
          const done = n < currentStep
          const chipClass = cn(
            "flex items-center gap-2 shrink-0 rounded-full border px-2.5 sm:px-3 py-2 min-h-11 text-left transition-colors",
            active && "border-primary bg-primary/10 text-primary",
            !active && done && "border-border bg-secondary/50 text-foreground",
            !active && !done && "border-border bg-card text-muted-foreground",
            onStepClick && "hover:bg-secondary cursor-pointer"
          )
          const inner = (
            <>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
                  active ? "bg-primary text-primary-foreground" : "bg-secondary border border-border"
                )}
              >
                {n}
              </span>
              <span className="hidden sm:inline text-xs font-medium max-w-[7.5rem] truncate">{label}</span>
            </>
          )
          return onStepClick ? (
            <li key={WIZARD_STEP_KEYS[i]}>
              <button type="button" className={chipClass} onClick={() => onStepClick(n)}>
                {inner}
              </button>
            </li>
          ) : (
            <li key={WIZARD_STEP_KEYS[i]} className={chipClass}>
              {inner}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

const INITIAL_VEHICLE: VehicleStep1Data = {
  orderNum: "",
  client: "",
  piramide: "",
  brand: "",
  line: "",
  year: "",
  vin: "",
  plates: "",
  colorCode: "",
  colorName: "",
  painter: "",
  vehicleSize: "Compacto",
}

type VehicleWithTone = VehicleStep1Data & { toneVariant?: string }

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function readPieceHistory() {
  if (typeof window === "undefined") return COMMON_PIECES
  try {
    const raw = window.localStorage.getItem(PIECES_HISTORY_KEY)
    if (!raw) return COMMON_PIECES
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return COMMON_PIECES
    const valid = parsed.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    return valid.length ? valid : COMMON_PIECES
  } catch {
    return COMMON_PIECES
  }
}

function writePieceHistory(items: string[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(PIECES_HISTORY_KEY, JSON.stringify(items))
}

function BitacoraAuditPanel({
  branchLabel,
  orders,
  showCosts,
}: {
  branchLabel: string
  orders: SavedWorkOrder[]
  showCosts: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="p-4 md:p-6 space-y-4 font-inter">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">{t("wizard.auditTitle")}</h2>
          <p className="text-sm text-muted-foreground max-w-2xl">{t("wizard.auditReadOnly")}</p>
        </div>
        <Badge variant="outline" className="text-[10px] shrink-0">
          {branchLabel}
        </Badge>
      </div>
      <Card className="border-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{t("wizard.ordersInBranch")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead className="bg-secondary/60 border-b border-border">
              <tr>
                <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.otCol")}</th>
                <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.vehicle")}</th>
                <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.formula")}</th>
                <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.statusCol")}</th>
                {showCosts && (
                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.materialCol")}</th>
                )}
                <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.registeredAt")}</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={showCosts ? 6 : 5} className="px-3 py-8 text-center text-muted-foreground">
                    {t("wizard.noOrders")}
                  </td>
                </tr>
              ) : (
                orders.map((o, idx) => (
                  <tr key={o.id} className={cn("border-b border-border/60", idx % 2 ? "bg-secondary/20" : "bg-card")}>
                    <td className="px-3 py-2 font-mono text-xs">{o.orderNum}</td>
                    <td className="px-3 py-2">{o.vehicleLabel}</td>
                    <td className="px-3 py-2 text-muted-foreground">{o.formulaName}</td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={o.status === "active" ? "default" : "secondary"}
                        className={cn("text-[10px]", o.status === "draft" && "bg-amber-50 text-amber-700 border-amber-200")}
                      >
                        {o.status === "active" ? t("wizard.activeOt") : o.status === "draft" ? t("wizard.draftOt") : t("wizard.cancelledOt")}
                      </Badge>
                    </td>
                    {showCosts && (
                      <td className="px-3 py-2 text-right font-medium">{formatMoneyDisplay(o.suggestedPrice)}</td>
                    )}
                    <td className="px-3 py-2 text-right text-xs text-muted-foreground">
                      {new Date(o.createdAt).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}

function mergeMovementLines(lines: InventoryMovementLine[]): InventoryMovementLine[] {
  const map = new Map<string, InventoryMovementLine>()
  for (const line of lines) {
    const key = `${line.productCode}__${line.description.toLowerCase()}__${line.unit.toLowerCase()}`
    const existing = map.get(key)
    if (existing) {
      existing.quantity = add(existing.quantity, line.quantity)
      continue
    }
    map.set(key, { ...line })
  }
  return Array.from(map.values()).filter((l) => l.quantity > 0)
}

/** Líneas de mezcla editables en la OT (cambios locales; no alteran la fórmula maestra). */
type MixEditableRow = {
  rowId: string
  productCode: string
  description: string
  unit: string
  costPerUnit: number
  theoreticalQty: number
}

type MixIngredientLine = {
  key: string
  rowId: string
  productCode: string
  description: string
  unit: string
  stock: number
  theoreticalQty: number
  actualQty: number
  cost: number
}

function mixRowsFromMasterFormula(formula: PaintFormulaMaster, appliedWeight: number): MixEditableRow[] {
  return recalculateFormula(formula, appliedWeight).map((c) => ({
    rowId: c.id,
    productCode: c.productCode,
    description: c.description,
    unit: c.unit,
    costPerUnit: c.costPerUnit,
    theoreticalQty: c.recalculatedQty,
  }))
}

function mixRowsFromSavedOrder(order: SavedWorkOrder, formula: PaintFormulaMaster | null): MixEditableRow[] {
  const paintLines = order.lines.filter((l) => isPaintCatalogProductCode(l.productCode))
  const prepRatio = order.targetWeight > 0 ? divide(order.realPrepared, order.targetWeight) : 1
  if (paintLines.length === 0 && formula) {
    return mixRowsFromMasterFormula(formula, order.targetWeight)
  }
  return paintLines.map((l, idx) => {
    const meta = getPaintCatalogProduct(l.productCode)
    const theoreticalQty = prepRatio > 0 ? divide(l.quantity, prepRatio) : l.quantity
    return {
      rowId: `persist-${order.id}-${idx}-${l.productCode}`,
      productCode: l.productCode,
      description: meta?.description ?? l.description,
      unit: meta?.unit ?? l.unit ?? "g",
      costPerUnit: meta?.costPerUnit ?? 0,
      theoreticalQty: Math.max(0, theoreticalQty),
    }
  })
}

function Combobox({
  label,
  value,
  onChange,
  options,
  placeholder,
  error,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
  error?: string
}) {
  const [open, setOpen] = useState(false)
  const [dropUp, setDropUp] = useState(false)
  const [input, setInput] = useState(value)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => setInput(value), [value])
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [])
  const filtered = useMemo(() => {
    const q = input.toLowerCase().trim()
    if (!q) return options.slice(0, 20)
    return options.filter((o) => o.toLowerCase().includes(q)).slice(0, 20)
  }, [options, input])
  const openList = () => {
    setOpen(true)
    const el = ref.current
    if (el) {
      const rect = el.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      setDropUp(spaceBelow < 220)
      requestAnimationFrame(() => {
        el.scrollIntoView({ block: "center", behavior: "smooth" })
      })
    }
  }
  return (
    <div className="space-y-1.5 relative z-0 focus-within:z-30" ref={ref}>
      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</Label>
      <Input
        value={input}
        placeholder={placeholder}
        onFocus={openList}
        onChange={(e) => {
          setInput(e.target.value)
          onChange(e.target.value)
          openList()
        }}
        className={cn(error && "border-destructive")}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {open && filtered.length > 0 && (
        <div
          className={cn(
            "absolute z-[60] left-0 right-0 rounded-lg border border-border bg-card shadow-lg overflow-y-auto overscroll-contain",
            "max-h-[min(12rem,40dvh)]",
            dropUp ? "bottom-full mb-1" : "top-full mt-1"
          )}
        >
          {filtered.map((o) => (
            <button
              key={o}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(o)
                setInput(o)
                setOpen(false)
              }}
              className="w-full text-left px-3 py-3 min-h-11 text-sm hover:bg-secondary active:bg-secondary/80"
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Step1Vehicle({
  data,
  onChange,
  showErrors,
  painterLocked,
}: {
  data: VehicleWithTone
  onChange: (next: VehicleWithTone) => void
  showErrors: boolean
  painterLocked?: boolean
}) {
  const { t } = useTranslation()
  const errors = useMemo(() => parseVehicleStep1Errors(data), [data])
  const set = (k: keyof VehicleStep1Data, v: string) => onChange({ ...data, [k]: v })
  const err = (k: keyof VehicleStep1Data) => (showErrors ? errors[k] : undefined)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.orderNum")}</Label>
        <Input value={data.orderNum} onChange={(e) => set("orderNum", e.target.value)} className={cn(err("orderNum") && "border-destructive")} />
        {err("orderNum") && <p className="text-xs text-destructive">{err("orderNum")}</p>}
      </div>
      <Combobox label={t("wizard.client")} value={data.client} onChange={(v) => set("client", v)} options={CLIENTS} error={err("client")} />
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.pyramid")}</Label>
        <Input value={data.piramide} onChange={(e) => set("piramide", e.target.value)} className={cn(err("piramide") && "border-destructive")} />
        {err("piramide") && <p className="text-xs text-destructive">{err("piramide")}</p>}
      </div>
      <Combobox label={t("wizard.brand")} value={data.brand} onChange={(v) => set("brand", v)} options={BRANDS} error={err("brand")} />
      <Combobox label={t("wizard.line")} value={data.line} onChange={(v) => set("line", v)} options={LINES} error={err("line")} />
      <Combobox label={t("wizard.year")} value={data.year} onChange={(v) => set("year", v)} options={YEARS} error={err("year")} />
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.vinOptional")}</Label>
        <Input value={data.vin ?? ""} onChange={(e) => set("vin", e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.plates")}</Label>
        <Input value={data.plates} onChange={(e) => set("plates", e.target.value)} className={cn(err("plates") && "border-destructive")} />
        {err("plates") && <p className="text-xs text-destructive">{err("plates")}</p>}
      </div>
      <Combobox label={t("wizard.colorCode")} value={data.colorCode} onChange={(v) => set("colorCode", v)} options={COLOR_CODES} error={err("colorCode")} />
      <Combobox label={t("wizard.colorName")} value={data.colorName} onChange={(v) => set("colorName", v)} options={COLOR_NAMES} error={err("colorName")} />
      {painterLocked ? (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            {t("wizard.assignedPainter")}
            <Lock className="w-3.5 h-3.5 text-muted-foreground" />
          </Label>
          <Input readOnly value={data.painter} className="bg-muted/50 cursor-not-allowed" />
          <p className="text-[11px] text-muted-foreground">{t("wizard.painterLocked")}</p>
        </div>
      ) : (
        <Combobox label={t("wizard.assignedPainter")} value={data.painter} onChange={(v) => set("painter", v)} options={PAINTERS} error={err("painter")} />
      )}
      <div className="space-y-1.5 md:col-span-2 xl:col-span-3">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.toneVariant")}</Label>
        <Input placeholder={t("wizard.tonePlaceholder")} value={data.toneVariant ?? ""} onChange={(e) => onChange({ ...data, toneVariant: e.target.value })} />
      </div>
    </div>
  )
}

export function BitacoraAdvancedView({
  branchId,
  role,
  hideFinancials = false,
  showOrdersPanel = true,
  showCreateForm = true,
  operatorId,
  operatorDisplayName,
  initialOrderId,
  initialStep = 1,
  onOrderConfirmed,
}: {
  branchId: string
  role?: UserRole
  hideFinancials?: boolean
  showOrdersPanel?: boolean
  showCreateForm?: boolean
  operatorId?: string
  operatorDisplayName?: string
  initialOrderId?: string
  initialStep?: number
  onOrderConfirmed?: () => void
}) {
  const { t, tParams } = useTranslation()
  const wizardSteps = useMemo(
    () => WIZARD_STEP_KEYS.map((key) => t(key)),
    [t]
  )
  const [step, setStep] = useState(Math.min(6, Math.max(1, initialStep)))
  const [wizardVisible, setWizardVisible] = useState(showCreateForm)
  const [vehicle, setVehicle] = useState<VehicleWithTone>(INITIAL_VEHICLE)
  const [showStep1Errors, setShowStep1Errors] = useState(false)
  const [formulas, setFormulas] = useState<PaintFormulaMaster[]>(() => readFormulaCatalog())
  const [mix, setMix] = useState<MixState>({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
  const [pieces, setPieces] = useState<LineItemPiece[]>([])
  const [pieceHistory, setPieceHistory] = useState<string[]>(() => readPieceHistory())
  const [draftPiece, setDraftPiece] = useState("")
  const [draftPieceQty, setDraftPieceQty] = useState(1)
  const [draftMode, setDraftMode] = useState<WorkMode | "">("")
  const [inventoryItems, setInventoryItems] = useState(() => readInventoryForBranch(branchId))
  const [processives, setProcessives] = useState<ProcessiveItem[]>([])
  const [draftProcessiveId, setDraftProcessiveId] = useState("")
  const [draftProcessiveQty, setDraftProcessiveQty] = useState(1)
  const [processiveError, setProcessiveError] = useState("")
  const [mixStockWarning, setMixStockWarning] = useState("")
  const [mixIngredientDuplicateWarning, setMixIngredientDuplicateWarning] = useState("")
  const [mixRows, setMixRows] = useState<MixEditableRow[]>([])
  const [mixEditingRowId, setMixEditingRowId] = useState<string | null>(null)
  const [mixEditQuery, setMixEditQuery] = useState("")
  const [mixEditingQtyRowId, setMixEditingQtyRowId] = useState<string | null>(null)
  const [mixEditQty, setMixEditQty] = useState("")
  const skipSyncMixRowsFromMasterRef = useRef(false)
  const [evidence, setEvidence] = useState<Record<string, EvidenceState>>({})
  const [savedOrders, setSavedOrders] = useState<SavedWorkOrder[]>(() => readWorkOrdersForBranch(branchId))
  /** OT en edición: se sacó del listado y se devolvió stock hasta confirmar de nuevo. */
  const [editingBackup, setEditingBackup] = useState<SavedWorkOrder | null>(null)
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null)
  const reservedLinesRef = useRef<InventoryMovementLine[]>([])
  const lastMixSyncKeyRef = useRef<string>("")

  const releaseWizardReservationsToStock = useCallback(() => {
    if (reservedLinesRef.current.length === 0) return
    let inv = readInventoryForBranch(branchId)
    inv = applyInventoryMovement(inv, reservedLinesRef.current, "in")
    writeInventoryForBranch(branchId, inv)
    setInventoryItems(inv)
    reservedLinesRef.current = []
  }, [branchId])

  useEffect(() => {
    setWizardVisible(showCreateForm)
  }, [showCreateForm, branchId])

  const hydrateSavedOrderIntoState = useCallback(
    (order: SavedWorkOrder) => {
      const snap = order.snapshot
      const invItems = readInventoryForBranch(branchId)
      if (snap) {
        setVehicle({
          orderNum: snap.orderNum,
          client: snap.client,
          piramide: snap.piramide,
          brand: snap.brand,
          line: snap.line,
          year: snap.year,
          vin: snap.vin ?? "",
          plates: snap.plates,
          colorCode: snap.colorCode,
          colorName: snap.colorName,
          painter: snap.painter,
          vehicleSize: "Compacto",
          toneVariant: snap.toneVariant ?? "",
        })
        setPieces(
          snap.pieces.map((p, i) => ({
            id: `reload-${order.id}-${i}`,
            label: p.label,
            quantity: p.quantity,
            mode: p.mode,
          }))
        )
        setProcessives(
          snap.processives.map((p, i) => {
            const inv =
              invItems.find((it) => it.name === p.name && it.unit === p.unit) ??
              invItems.find((it) => it.name.toLowerCase().includes(p.name.toLowerCase().slice(0, 12)))
            return {
              id: `reload-p-${order.id}-${i}`,
              inventoryId: inv?.id ?? "",
              name: p.name,
              unit: p.unit,
              qty: p.qty,
              costPerUnit: p.costPerUnit,
            }
          })
        )
      } else {
        setVehicle({
          ...INITIAL_VEHICLE,
          orderNum: order.orderNum,
          painter: INITIAL_VEHICLE.painter,
          vehicleSize: "Compacto",
        })
        setPieces([])
        setProcessives([])
      }
      setMix({
        formulaId: order.formulaId,
        targetWeight: order.targetWeight,
        appliedWeight: order.targetWeight,
        realPrepared: order.realPrepared,
      })
      const catalog = readFormulaCatalog()
      const activeF = catalog.find((f) => f.id === order.formulaId) ?? null
      setMixRows(mixRowsFromSavedOrder(order, activeF))
      lastMixSyncKeyRef.current = `${order.formulaId}:${order.targetWeight}`
      skipSyncMixRowsFromMasterRef.current = true
    },
    [branchId]
  )

  const beginBitacoraEdit = useCallback(
    (order: SavedWorkOrder) => {
      if (order.status !== "active") return
      releaseWizardReservationsToStock()
      let inv = readInventoryForBranch(branchId)
      const lines = order.lines ?? []
      if (lines.length > 0) {
        inv = applyInventoryMovement(inv, lines, "in")
        writeInventoryForBranch(branchId, inv)
      }
      setInventoryItems(inv)
      const remaining = readWorkOrdersForBranch(branchId).filter((o) => o.id !== order.id)
      writeWorkOrdersForBranch(branchId, remaining)
      setSavedOrders(remaining)
      hydrateSavedOrderIntoState(order)
      setEditingBackup(order)
      setCurrentDraftId(null)
      setShowStep1Errors(false)
      setMixStockWarning("")
      setProcessiveError("")
      setEvidence({})
      setDraftPiece("")
      setDraftPieceQty(1)
      setDraftMode("")
      setDraftProcessiveId("")
      setDraftProcessiveQty(1)
      setStep(1)
      setWizardVisible(true)
    },
    [role, branchId, hydrateSavedOrderIntoState, releaseWizardReservationsToStock]
  )

  const cancelBitacoraEdit = useCallback(() => {
    if (!editingBackup) return
    releaseWizardReservationsToStock()
    let inv = readInventoryForBranch(branchId)
    const lines = editingBackup.lines ?? []
    if (lines.length > 0) {
      inv = applyInventoryMovement(inv, lines, "out")
      writeInventoryForBranch(branchId, inv)
    }
    setInventoryItems(inv)
    const next = [editingBackup, ...readWorkOrdersForBranch(branchId)]
    writeWorkOrdersForBranch(branchId, next)
    setSavedOrders(next)
    setEditingBackup(null)
    setCurrentDraftId(null)
    setVehicle({
      ...INITIAL_VEHICLE,
      ...(role === "BITACORISTA" && operatorDisplayName ? { painter: operatorDisplayName } : {}),
    })
    setPieces([])
    setProcessives([])
    setEvidence({})
    setShowStep1Errors(false)
    setMixStockWarning("")
    setProcessiveError("")
    setWizardVisible(showCreateForm)
    setStep(1)
    const first = formulas[0]
    if (first) {
      setMix({
        formulaId: first.id,
        targetWeight: first.baseWeight,
        appliedWeight: first.baseWeight,
        realPrepared: first.baseWeight,
      })
      setMixRows(mixRowsFromMasterFormula(first, first.baseWeight))
      lastMixSyncKeyRef.current = `${first.id}:${first.baseWeight}`
      skipSyncMixRowsFromMasterRef.current = true
    } else {
      setMix({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
      setMixRows([])
      lastMixSyncKeyRef.current = ""
    }
  }, [editingBackup, branchId, role, operatorDisplayName, releaseWizardReservationsToStock, formulas, showCreateForm])

  useEffect(() => {
    setInventoryItems(readInventoryForBranch(branchId))
    setSavedOrders(readWorkOrdersForBranch(branchId))
    setCurrentDraftId(null)
  }, [branchId])

  useEffect(() => {
    const sync = () => {
      setFormulas(readFormulaCatalog())
      setInventoryItems(readInventoryForBranch(branchId))
      setPieceHistory(readPieceHistory())
      setSavedOrders(readWorkOrdersForBranch(branchId))
    }
    window.addEventListener("focus", sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener("focus", sync)
      window.removeEventListener("storage", sync)
    }
  }, [branchId])

  const savedOrdersFiltered = useMemo(() => {
    if (role !== "BITACORISTA" || !operatorId) return savedOrders
    return savedOrders.filter(
      (o) =>
        o.assignedOperatorId === operatorId ||
        (operatorDisplayName && o.snapshot?.painter?.toLowerCase() === operatorDisplayName.toLowerCase())
    )
  }, [savedOrders, role, operatorId, operatorDisplayName])

  const bitacoristaUnifiedOrders = useMemo(() => {
    if (role !== "BITACORISTA") return []
    const all = getUnifiedOrdersForBranch(branchId)
    const fromSaved = new Set(savedOrdersFiltered.map((s) => s.orderNum))
    return all.filter(
      (o) =>
        fromSaved.has(o.orderNum) ||
        fromSaved.has(o.id) ||
        (!!operatorDisplayName && o.painter?.toLowerCase() === operatorDisplayName.toLowerCase())
    )
  }, [branchId, role, savedOrdersFiltered, operatorDisplayName])

  useEffect(() => {
    if (!mix.formulaId && formulas[0]) {
      setMix((m) => ({ ...m, formulaId: formulas[0].id, targetWeight: formulas[0].baseWeight, appliedWeight: formulas[0].baseWeight, realPrepared: formulas[0].baseWeight }))
    }
  }, [formulas, mix.formulaId])

  useEffect(() => {
    writePieceHistory(pieceHistory)
  }, [pieceHistory])

  useEffect(() => {
    if (skipSyncMixRowsFromMasterRef.current) {
      skipSyncMixRowsFromMasterRef.current = false
      return
    }
    const active = formulas.find((f) => f.id === mix.formulaId)
    if (!active || !mix.formulaId) {
      setMixRows([])
      lastMixSyncKeyRef.current = ""
      return
    }
    const key = `${mix.formulaId}:${mix.appliedWeight}`
    if (lastMixSyncKeyRef.current === key) return
    lastMixSyncKeyRef.current = key
    setMixRows(mixRowsFromMasterFormula(active, mix.appliedWeight))
    setMixIngredientDuplicateWarning("")
  }, [mix.formulaId, mix.appliedWeight, formulas])

  const mixResult = useMemo(() => {
    const active = formulas.find((f) => f.id === mix.formulaId) ?? null
    if (!active) return { active, ingredients: [] as Array<MixIngredientLine>, mixMaterialCost: 0 }
    const ratioPrep = mix.appliedWeight > 0 ? divide(mix.realPrepared, mix.appliedWeight) : 1
    const baseRows: MixEditableRow[] =
      mixRows.length > 0
        ? mixRows
        : recalculateFormula(active, mix.appliedWeight).map((c) => ({
            rowId: c.id,
            productCode: c.productCode,
            description: c.description,
            unit: c.unit,
            costPerUnit: c.costPerUnit,
            theoreticalQty: c.recalculatedQty,
          }))
    const ingredients: MixIngredientLine[] = baseRows.map((row, idx) => {
      const cat = getPaintCatalogProduct(row.productCode)
      const stockDisplay = cat?.stock ?? 0
      const theoreticalQty = Math.max(0, row.theoreticalQty)
      const actualQty = multiply(theoreticalQty, ratioPrep)
      const cost = proportionalCost(actualQty, row.costPerUnit)
      return {
        key: `${row.productCode}-${row.rowId}-${idx}`,
        rowId: row.rowId,
        productCode: row.productCode,
        description: row.description,
        unit: row.unit,
        stock: stockDisplay,
        theoreticalQty,
        actualQty,
        cost,
      }
    })
    const mixMaterialCost = add(...ingredients.map((i) => i.cost))
    return { active, ingredients, mixMaterialCost }
  }, [formulas, mix, mixRows])
  const colorOptions = useMemo(() => {
    const base = [...COLOR_CATALOG]
    if (vehicle.colorCode && vehicle.colorName) {
      const exists = base.some(
        (item) =>
          item.code.toLowerCase() === vehicle.colorCode.toLowerCase() &&
          item.name.toLowerCase() === vehicle.colorName.toLowerCase()
      )
      if (!exists) base.unshift({ code: vehicle.colorCode, name: vehicle.colorName })
    }
    return base
  }, [vehicle.colorCode, vehicle.colorName])

  const processiveCost = useMemo(
    () => add(...processives.map((item) => proportionalCost(item.qty, item.costPerUnit))),
    [processives]
  )
  const totalMaterialCost = add(mixResult.mixMaterialCost, processiveCost)
  const mixShortages = useMemo(
    () => mixResult.ingredients.filter((i) => i.actualQty > i.stock),
    [mixResult.ingredients]
  )

  const canStep1 = vehicleStep1Schema.safeParse(vehicle).success
  const canStep2 = pieces.length > 0
  const canStep3 = !!mix.formulaId && mix.appliedWeight > 0 && mixShortages.length === 0

  const paintCatalogProducts = useMemo(() => listPaintCatalogProducts(), [])

  const substituteMixIngredient = useCallback(
    (rowId: string, newCode: string) => {
      const active = formulas.find((f) => f.id === mix.formulaId)
      if (!active) return
      const base = mixRows.length > 0 ? mixRows : mixRowsFromMasterFormula(active, mix.appliedWeight)
      const normalized = newCode.trim().toUpperCase()
      const otherHas = base.some((r) => r.rowId !== rowId && r.productCode.trim().toUpperCase() === normalized)
      if (otherHas) {
        setMixIngredientDuplicateWarning(
          "Ese color o insumo ya está en la mezcla. Elige otro código distinto."
        )
        return
      }
      const meta = getPaintCatalogProduct(newCode)
      if (!meta) return
      setMixIngredientDuplicateWarning("")
      setMixRows(
        base.map((r) =>
          r.rowId === rowId
            ? {
                ...r,
                productCode: meta.code,
                description: meta.description,
                unit: meta.unit,
                costPerUnit: meta.costPerUnit,
              }
            : r
        )
      )
    },
    [formulas, mix.formulaId, mix.appliedWeight, mixRows]
  )

  const startMixInlineEdit = useCallback((row: MixIngredientLine) => {
    setMixIngredientDuplicateWarning("")
    setMixEditingRowId(row.rowId)
    setMixEditQuery("")
  }, [])

  const applyMixInlineEdit = useCallback(
    (rowId: string, currentQty?: number) => {
      const query = mixEditQuery.trim()
      if (!query) return
      const codeCandidate = query.split("·")[0]?.trim().toUpperCase() ?? ""
      const byCode = getPaintCatalogProduct(codeCandidate)
      const byDesc = !byCode
        ? paintCatalogProducts.find((p) => p.description.toLowerCase() === query.toLowerCase())
        : null
      const resolved = byCode ?? byDesc ?? null
      if (!resolved) return
      substituteMixIngredient(rowId, resolved.code)
      setMixEditingRowId(null)
      setMixEditQuery("")
      if (typeof currentQty === "number") {
        setMixEditingQtyRowId(rowId)
        setMixEditQty(formatQuantityDisplay(currentQty, 3))
      }
    },
    [mixEditQuery, paintCatalogProducts, substituteMixIngredient]
  )

  const startMixQtyEdit = useCallback((row: MixIngredientLine) => {
    setMixIngredientDuplicateWarning("")
    setMixEditingQtyRowId(row.rowId)
    setMixEditQty(formatQuantityDisplay(row.theoreticalQty, 3))
  }, [])

  const applyMixQtyEdit = useCallback(
    (rowId: string) => {
      const qty = parseQuantityInput(mixEditQty)
      if (!mixEditQty.trim()) return
      setMixRows((prev) => {
        const active = formulas.find((f) => f.id === mix.formulaId)
        if (!active) return prev
        const base = prev.length > 0 ? prev : mixRowsFromMasterFormula(active, mix.appliedWeight)
        return base.map((r) => (r.rowId === rowId ? { ...r, theoreticalQty: qty } : r))
      })
      setMixEditingQtyRowId(null)
      setMixEditQty("")
    },
    [mixEditQty, formulas, mix.formulaId, mix.appliedWeight]
  )

  const addPiece = () => {
    if (!draftPiece.trim() || !draftMode) return
    const cleanPiece = draftPiece.trim()
    setPieces((prev) => [...prev, { id: newId("piece"), label: cleanPiece, quantity: Math.max(1, draftPieceQty || 1), mode: draftMode }])
    if (!pieceHistory.some((item) => item.toLowerCase() === cleanPiece.toLowerCase())) {
      setPieceHistory((prev) => [cleanPiece, ...prev].slice(0, 50))
    }
    setDraftPiece("")
    setDraftPieceQty(1)
    setDraftMode("")
  }

  const addProcessive = () => {
    const item = inventoryItems.find((inv) => inv.id === draftProcessiveId)
    if (!item || draftProcessiveQty <= 0) return
    const alreadyUsed = processives
      .filter((p) => p.inventoryId === item.id)
      .reduce((sum, p) => sum + p.qty, 0)
    const available = Math.max(0, item.quantity - alreadyUsed)
    if (draftProcessiveQty > available) {
      setProcessiveError(`Stock insuficiente para ${item.name}. Disponible: ${formatQuantityDisplay(available, 3)} ${item.unit}.`)
      return
    }
    setProcessives((prev) => [
      ...prev,
      {
        id: newId("proc"),
        inventoryId: item.id,
        name: item.name,
        unit: item.unit,
        qty: draftProcessiveQty,
        costPerUnit: item.costPerUnit,
      },
    ])
    setProcessiveError("")
    setDraftProcessiveQty(1)
    setDraftProcessiveId("")
  }

  useEffect(() => {
    const shouldReserve = step >= 3
    const mixLines: InventoryMovementLine[] = shouldReserve
      ? mixResult.ingredients.map((i) => ({
          productCode: i.productCode,
          description: i.description,
          quantity: i.actualQty,
          unit: i.unit,
        }))
      : []
    const processiveLines: InventoryMovementLine[] = shouldReserve
      ? processives
          .filter((item) => item.inventoryId)
          .map((item) => ({
            productCode: item.inventoryId,
            description: item.name,
            quantity: item.qty,
            unit: item.unit,
          }))
      : []
    const nextReserved = mergeMovementLines([...mixLines, ...processiveLines])
    const prevReserved = reservedLinesRef.current

    const prevMap = new Map(prevReserved.map((l) => [`${l.productCode}__${l.description.toLowerCase()}__${l.unit.toLowerCase()}`, l]))
    const nextMap = new Map(nextReserved.map((l) => [`${l.productCode}__${l.description.toLowerCase()}__${l.unit.toLowerCase()}`, l]))

    const toOut: InventoryMovementLine[] = []
    const toIn: InventoryMovementLine[] = []

    for (const [key, nextLine] of nextMap) {
      const prevLine = prevMap.get(key)
      const delta = subtract(nextLine.quantity, prevLine?.quantity ?? 0)
      if (delta > 0) toOut.push({ ...nextLine, quantity: delta })
    }
    for (const [key, prevLine] of prevMap) {
      const nextLine = nextMap.get(key)
      const delta = subtract(prevLine.quantity, nextLine?.quantity ?? 0)
      if (delta > 0) toIn.push({ ...prevLine, quantity: delta })
    }

    if (toOut.length === 0 && toIn.length === 0) return

    let nextInventory = readInventoryForBranch(branchId)
    if (toIn.length > 0) nextInventory = applyInventoryMovement(nextInventory, toIn, "in")
    if (toOut.length > 0) nextInventory = applyInventoryMovement(nextInventory, toOut, "out")
    writeInventoryForBranch(branchId, nextInventory)
    setInventoryItems(nextInventory)
    reservedLinesRef.current = nextReserved
  }, [step, mixResult.ingredients, processives, branchId])

  useEffect(() => {
    return () => {
      if (reservedLinesRef.current.length === 0) return
      const restored = applyInventoryMovement(readInventoryForBranch(branchId), reservedLinesRef.current, "in")
      writeInventoryForBranch(branchId, restored)
      reservedLinesRef.current = []
    }
  }, [branchId])

  const goNext = () => {
    if (step === 1 && !canStep1) {
      setShowStep1Errors(true)
      return
    }
    if (step === 2 && !canStep2) return
    if (step === 3 && !canStep3) return
    setStep((s) => Math.min(6, s + 1))
  }

  const confirmOrder = () => {
    if (!allowConfirm) return
    if (!mixResult.active) return
    const isEditingOrder = editingBackup !== null
    const priorOrder = editingBackup
    const resolvedOrderNum = vehicle.orderNum || `OT-${Date.now().toString().slice(-5)}`
    const lines = mergeMovementLines([
      ...mixResult.ingredients.map((i) => ({
        productCode: i.productCode,
        description: i.description,
        quantity: i.actualQty,
        unit: i.unit,
      })),
      ...processives
        .filter((item) => item.inventoryId)
        .map((item) => ({
          productCode: item.inventoryId,
          description: item.name,
          quantity: item.qty,
          unit: item.unit,
        })),
    ])
    // Garantiza descuento final al confirmar (si ya estaba reservado, el delta será 0).
    const reserved = reservedLinesRef.current
    const reservedMap = new Map(reserved.map((l) => [`${l.productCode}__${l.description.toLowerCase()}__${l.unit.toLowerCase()}`, l]))
    const finalMap = new Map(lines.map((l) => [`${l.productCode}__${l.description.toLowerCase()}__${l.unit.toLowerCase()}`, l]))
    const confirmOut: InventoryMovementLine[] = []
    const confirmIn: InventoryMovementLine[] = []
    for (const [key, finalLine] of finalMap) {
      const prev = reservedMap.get(key)
      const delta = subtract(finalLine.quantity, prev?.quantity ?? 0)
      if (delta > 0) confirmOut.push({ ...finalLine, quantity: delta })
    }
    for (const [key, prev] of reservedMap) {
      const finalLine = finalMap.get(key)
      const delta = subtract(prev.quantity, finalLine?.quantity ?? 0)
      if (delta > 0) confirmIn.push({ ...prev, quantity: delta })
    }
    if (confirmIn.length > 0 || confirmOut.length > 0) {
      let inv = readInventoryForBranch(branchId)
      if (confirmIn.length > 0) inv = applyInventoryMovement(inv, confirmIn, "in")
      if (confirmOut.length > 0) inv = applyInventoryMovement(inv, confirmOut, "out")
      writeInventoryForBranch(branchId, inv)
      setInventoryItems(inv)
    }
    const order: SavedWorkOrder = {
      id: isEditingOrder && priorOrder ? priorOrder.id : currentDraftId ?? newId("wo"),
      orderNum: resolvedOrderNum,
      company_id: branchId,
      branchId,
      assignedOperatorId: isEditingOrder && priorOrder ? priorOrder.assignedOperatorId ?? operatorId : operatorId,
      status: "active",
      vehicleLabel: `${vehicle.brand} ${vehicle.line} ${vehicle.year}`.trim(),
      formulaId: mixResult.active.id,
      formulaName: mixResult.active.name,
      targetWeight: mix.appliedWeight,
      realPrepared: mix.realPrepared,
      suggestedPrice: totalMaterialCost,
      lines,
      createdAt: isEditingOrder && priorOrder ? priorOrder.createdAt : new Date().toISOString(),
      snapshot: {
        orderNum: resolvedOrderNum,
        client: vehicle.client,
        piramide: vehicle.piramide,
        brand: vehicle.brand,
        line: vehicle.line,
        year: vehicle.year,
        vin: vehicle.vin,
        plates: vehicle.plates,
        colorCode: vehicle.colorCode,
        colorName: vehicle.colorName,
        painter: vehicle.painter,
        toneVariant: vehicle.toneVariant,
        pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, costPerUnit: p.costPerUnit })),
        formulaCode: mixResult.active.clientCode,
      },
    }
    const withoutDraft = readWorkOrdersForBranch(branchId).filter(
      (o) => o.id !== currentDraftId && !(o.status === "draft" && o.orderNum === resolvedOrderNum)
    )
    const nextOrders = [order, ...withoutDraft]
    writeWorkOrdersForBranch(branchId, nextOrders)
    setSavedOrders(nextOrders)
    let wasteLogs = readWasteLogsForBranch(branchId)
    if (isEditingOrder && priorOrder) {
      wasteLogs = wasteLogs.filter((l) => l.orderId !== priorOrder.id)
    }
    const prepWaste = subtract(mix.realPrepared, mix.appliedWeight)
    if (prepWaste > 0) {
      const waste: WasteLogEntry = {
        id: newId("waste"),
        company_id: branchId,
        orderId: order.id,
        orderNum: order.orderNum,
        formulaId: order.formulaId,
        theoretical: mix.appliedWeight,
        real: mix.realPrepared,
        waste: prepWaste,
        reason: "Merma por Preparación",
        createdAt: new Date().toISOString(),
      }
      wasteLogs = [waste, ...wasteLogs]
    }
    writeWasteLogsForBranch(branchId, wasteLogs)
    reservedLinesRef.current = []
    setPieces([])
    setProcessives([])
    setEvidence({})
    setDraftPiece("")
    setDraftPieceQty(1)
    setDraftMode("")
    setDraftProcessiveId("")
    setDraftProcessiveQty(1)
    setMixStockWarning("")
    setMixIngredientDuplicateWarning("")
    setProcessiveError("")
    setStep(1)
    setEditingBackup(null)
    setCurrentDraftId(null)
    setWizardVisible(showCreateForm)
    setVehicle({
      ...INITIAL_VEHICLE,
      ...(role === "BITACORISTA" && operatorDisplayName ? { painter: operatorDisplayName } : {}),
    })
    const firstFormula = formulas[0]
    if (firstFormula) {
      setMix({
        formulaId: firstFormula.id,
        targetWeight: firstFormula.baseWeight,
        appliedWeight: firstFormula.baseWeight,
        realPrepared: firstFormula.baseWeight,
      })
      setMixRows(mixRowsFromMasterFormula(firstFormula, firstFormula.baseWeight))
      lastMixSyncKeyRef.current = `${firstFormula.id}:${firstFormula.baseWeight}`
      skipSyncMixRowsFromMasterRef.current = true
    } else {
      setMix({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
      setMixRows([])
      lastMixSyncKeyRef.current = ""
    }
    onOrderConfirmed?.()
  }

  const pieceOptions = Array.from(new Set([...pieceHistory, ...pieces.map((p) => p.label)]))

  const hideFinancialsUi = role ? !can(role, "bitacora.see_costs") : !!hideFinancials
  const readOnlyAudit = !!role && can(role, "bitacora.audit_readonly") && !can(role, "bitacora.capture")
  const allowConfirm = !role || can(role, "bitacora.confirm_order")
  const canReturnToGrid = showOrdersPanel && !showCreateForm

  const saveDraft = () => {
    const draftId = currentDraftId ?? newId("draft")
    const draftOrderNum = vehicle.orderNum?.trim() || `BORR-${Date.now().toString().slice(-5)}`
    const draft: SavedWorkOrder = {
      id: draftId,
      orderNum: draftOrderNum,
      company_id: branchId,
      branchId,
      assignedOperatorId: operatorId,
      status: "draft",
      vehicleLabel: `${vehicle.brand} ${vehicle.line} ${vehicle.year}`.trim() || "OT borrador",
      formulaId: mix.formulaId || "",
      formulaName: mixResult.active?.name || "Borrador",
      targetWeight: mix.appliedWeight,
      realPrepared: mix.realPrepared,
      suggestedPrice: totalMaterialCost,
      lines: [],
      createdAt: new Date().toISOString(),
      snapshot: {
        orderNum: draftOrderNum,
        client: vehicle.client,
        piramide: vehicle.piramide,
        brand: vehicle.brand,
        line: vehicle.line,
        year: vehicle.year,
        vin: vehicle.vin,
        plates: vehicle.plates,
        colorCode: vehicle.colorCode,
        colorName: vehicle.colorName,
        painter: vehicle.painter,
        toneVariant: vehicle.toneVariant,
        pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, costPerUnit: p.costPerUnit })),
        formulaCode: mixResult.active?.clientCode || "",
      },
      draftWizard: {
        step,
        vehicle: { ...vehicle },
        mix: { ...mix },
        pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, costPerUnit: p.costPerUnit, inventoryId: p.inventoryId })),
        mixRows: mixRows.map((r) => ({
          productCode: r.productCode,
          description: r.description,
          unit: r.unit,
          costPerUnit: r.costPerUnit,
          theoreticalQty: r.theoreticalQty,
        })),
        evidence,
      },
    }
    const next = [draft, ...readWorkOrdersForBranch(branchId).filter((o) => o.id !== draftId)]
    writeWorkOrdersForBranch(branchId, next)
    setSavedOrders(next)
    setCurrentDraftId(draftId)
  }

  const resumeDraft = (order: SavedWorkOrder) => {
    if (order.status !== "draft") return
    releaseWizardReservationsToStock()
    const draft = order.draftWizard
    if (draft?.vehicle) {
      setVehicle({
        ...INITIAL_VEHICLE,
        ...draft.vehicle,
        painter: draft.vehicle.painter ?? INITIAL_VEHICLE.painter,
      })
    }
    if (draft?.mix) {
      setMix({
        formulaId: draft.mix.formulaId ?? "",
        targetWeight: draft.mix.targetWeight ?? 100,
        appliedWeight: draft.mix.appliedWeight ?? 100,
        realPrepared: draft.mix.realPrepared ?? 100,
      })
    }
    setPieces(
      (draft?.pieces ?? []).map((p, i) => ({
        id: `draft-piece-${order.id}-${i}`,
        label: p.label,
        quantity: p.quantity,
        mode: p.mode,
      }))
    )
    setProcessives(
      (draft?.processives ?? []).map((p, i) => ({
        id: `draft-proc-${order.id}-${i}`,
        inventoryId: p.inventoryId ?? "",
        name: p.name,
        unit: p.unit,
        qty: p.qty,
        costPerUnit: p.costPerUnit,
      }))
    )
    setMixRows(
      (draft?.mixRows ?? []).map((r, i) => ({
        rowId: `draft-mix-${order.id}-${i}`,
        productCode: r.productCode,
        description: r.description,
        unit: r.unit,
        costPerUnit: r.costPerUnit,
        theoreticalQty: r.theoreticalQty,
      }))
    )
    setEvidence(draft?.evidence ?? {})
    setStep(Math.min(6, Math.max(1, draft?.step ?? 1)))
    setCurrentDraftId(order.id)
    setEditingBackup(null)
    setShowStep1Errors(false)
    setMixStockWarning("")
    setMixIngredientDuplicateWarning("")
    setProcessiveError("")
    setWizardVisible(true)
  }

  const openUnifiedOrder = useCallback(
    (orderId: string) => {
      const unified = getUnifiedOrdersForBranch(branchId).find((o) => o.id === orderId || o.orderNum === orderId)
      if (!unified) return false
      const formulaFromUnified =
        formulas.find((f) => f.clientCode.toLowerCase() === (unified.formulaCode || "").toLowerCase()) ||
        formulas.find((f) => f.name.toLowerCase() === (unified.formulaName || "").toLowerCase()) ||
        formulas.find((f) => f.color.toLowerCase() === (unified.colorName || "").toLowerCase()) ||
        formulas[0] ||
        null
      setVehicle({
        orderNum: unified.orderNum || unified.id,
        client: unified.client || "",
        piramide: unified.piramide || "",
        brand: unified.brand || "",
        line: unified.line || "",
        year: unified.year || "",
        vin: unified.vin || "",
        plates: unified.plates || "",
        colorCode: unified.colorCode || "",
        colorName: unified.colorName || "",
        painter: unified.painter || "",
        vehicleSize: "Compacto",
        toneVariant: unified.toneVariant || "",
      })
      setMix({
        formulaId: formulaFromUnified?.id ?? "",
        targetWeight: formulaFromUnified?.baseWeight ?? 100,
        appliedWeight: formulaFromUnified?.baseWeight ?? 100,
        realPrepared: formulaFromUnified?.baseWeight ?? 100,
      })
      if (formulaFromUnified) {
        setMixRows(mixRowsFromMasterFormula(formulaFromUnified, formulaFromUnified.baseWeight))
        lastMixSyncKeyRef.current = `${formulaFromUnified.id}:${formulaFromUnified.baseWeight}`
        skipSyncMixRowsFromMasterRef.current = true
      } else {
        setMixRows([])
        lastMixSyncKeyRef.current = ""
      }
      setPieces([])
      setProcessives([])
      setEvidence({})
      setStep(1)
      setEditingBackup(null)
      setCurrentDraftId(null)
      setShowStep1Errors(false)
      setMixStockWarning("")
      setMixIngredientDuplicateWarning("")
      setProcessiveError("")
      setWizardVisible(true)
      return true
    },
    [branchId, formulas]
  )

  const onUnifiedGridEdit = (id: string) => {
    const so = savedOrders.find((s) => s.orderNum === id || s.id === id)
    if (!so) {
      openUnifiedOrder(id)
      return
    }
    if (so.status === "active") beginBitacoraEdit(so)
    if (so.status === "draft") resumeDraft(so)
  }

  const autoOpenedOrderRef = useRef<string>("")
  useEffect(() => {
    if (!initialOrderId) return
    if (autoOpenedOrderRef.current === initialOrderId) return
    const saved = savedOrders.find((o) => o.id === initialOrderId || o.orderNum === initialOrderId)
    if (saved) {
      autoOpenedOrderRef.current = initialOrderId
      if (saved.status === "draft") {
        resumeDraft(saved)
        return
      }
      if (saved.status === "active") {
        beginBitacoraEdit(saved)
        return
      }
    }

    // Fallback: OT del dashboard unificado.
    if (openUnifiedOrder(initialOrderId)) {
      autoOpenedOrderRef.current = initialOrderId
    }
  }, [initialOrderId, savedOrders, beginBitacoraEdit, resumeDraft, openUnifiedOrder])

  const wasteGrams = Math.max(0, subtract(mix.realPrepared, mix.appliedWeight))
  const cards = useMemo(() => {
    if (hideFinancialsUi)
      return [
        { label: "Mezcla objetivo", value: `${formatQuantityDisplay(mix.appliedWeight, 3)} g` },
        { label: "Real preparado", value: `${formatQuantityDisplay(mix.realPrepared, 3)} g` },
        { label: "Merma", value: `${formatQuantityDisplay(wasteGrams, 3)} g` },
      ]
    return [
      { label: "Costo mezcla", value: formatMoneyDisplay(mixResult.mixMaterialCost) },
      { label: "Costo procesivos", value: formatMoneyDisplay(processiveCost) },
      { label: "Costo material", value: formatMoneyDisplay(totalMaterialCost) },
      { label: "Merma", value: `${formatQuantityDisplay(wasteGrams, 3)} g` },
    ]
  }, [
    hideFinancialsUi,
    mix.appliedWeight,
    mix.realPrepared,
    mixResult.mixMaterialCost,
    processiveCost,
    totalMaterialCost,
    wasteGrams,
  ])

  const printSummary = () => {
    const w = window.open("", "_blank")
    if (!w) return
    w.document.open()
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Resumen ${vehicle.orderNum || "OT"}</title>
    <style>
      body{font-family:Inter,Arial,sans-serif;padding:20px;color:#18181b}
      .logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px}
      .dot{width:12px;height:12px;border-radius:999px;background:#0284c7}
      .card{margin-top:16px;border:1px solid #d4d4d8;border-radius:10px;padding:14px}
      p{margin:6px 0;font-size:13px}
    </style></head><body>
      <div class="logo"><span class="dot"></span>Auto Paint Pro</div>
      <div class="card">
        <p><strong>Orden:</strong> ${vehicle.orderNum || "-"}</p>
        <p><strong>Vehículo:</strong> ${vehicle.brand} ${vehicle.line} ${vehicle.year}</p>
        <p><strong>Fórmula:</strong> ${mixResult.active?.clientCode || "-"} · ${mixResult.active?.name || "-"} · ${mixResult.active?.color || "-"}</p>
        ${hideFinancialsUi ? "" : `<p><strong>Costo total material:</strong> ${formatMoneyDisplay(totalMaterialCost)}</p>`}
      </div>
    </body></html>`)
    w.document.close()
    w.focus()
    setTimeout(() => {
      w.print()
    }, 200)
  }

  if (readOnlyAudit && role) {
    return (
      <div className="p-4 md:p-6 space-y-4 font-inter">
        <div>
          <h2 className="text-xl font-bold text-foreground">Bitácora · Auditoría</h2>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Vista de solo lectura para supervisión. No se crean ni confirman OT desde este perfil; el inventario físico lo concilia el Administrador de almacén.
          </p>
        </div>
        <ActiveOrdersGrid
          title="Órdenes en sucursal"
          branchSubtitle={branchId.replace("branch-", "").replace(/-/g, " ")}
          orders={getUnifiedOrdersForBranch(branchId)}
          onEdit={() => {}}
          canEditOt={false}
          hideCost={!can(role, "bitacora.see_costs")}
        />
      </div>
    )
  }

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 font-inter max-w-[100vw] overflow-x-hidden">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-bold text-foreground">
            {editingBackup ? t("wizard.editWorkOrder") : t("wizard.newWorkOrder")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {editingBackup ? t("wizard.editSubtitle") : t("wizard.flowSubtitle")}
          </p>
        </div>
        <Badge variant="outline" className="text-[10px] font-normal truncate max-w-[180px]">
          {tParams("wizard.branchBadge", { name: branchId.replace("branch-", "").replace(/-/g, " ") })}
        </Badge>
      </div>

      {showOrdersPanel && (role === "BITACORISTA" || role === "DISTRIBUIDOR") && !wizardVisible && (
        <ActiveOrdersGrid
          title={role === "DISTRIBUIDOR" ? t("wizard.gridDistTitle") : t("wizard.gridMineTitle")}
          branchSubtitle={t("wizard.gridSubtitle")}
          orders={role === "DISTRIBUIDOR" ? getUnifiedOrdersForBranch(branchId) : bitacoristaUnifiedOrders}
          onEdit={onUnifiedGridEdit}
          canEditOt={true}
          hideCost={hideFinancialsUi}
        />
      )}

      {wizardVisible && canReturnToGrid && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              cancelBitacoraEdit()
              setWizardVisible(false)
            }}
          >
            {t("buttons.backToGrid")}
          </Button>
        </div>
      )}

      {wizardVisible && editingBackup && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-sky-500/40 bg-sky-50/90 dark:bg-sky-950/30 px-4 py-3 text-sm">
          <p className="text-sky-950 dark:text-sky-100">
            <strong>{t("wizard.editActive")}</strong>{" "}
            <span className="font-mono">{editingBackup.orderNum}</span>. {t("wizard.editActiveBody")}
          </p>
          <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={cancelBitacoraEdit}>
            {t("buttons.cancelEdit")}
          </Button>
        </div>
      )}

      {wizardVisible && <WizardStepNav steps={wizardSteps} currentStep={step} />}

      {wizardVisible ? <div className="flex flex-col xl:flex-row gap-4 xl:gap-6 items-stretch xl:items-start">
        <div className="flex-1 min-w-0">
          <Card className="border-border">
            <CardContent className="pt-6 space-y-4">
              {step === 1 && (
                <Step1Vehicle
                  data={vehicle}
                  onChange={setVehicle}
                  showErrors={showStep1Errors}
                  painterLocked={false}
                />
              )}

              {step === 2 && (
                <div className="mx-auto w-full max-w-3xl space-y-4">
                  <p className="text-sm text-muted-foreground text-center">{t("wizard.piecesHint")}</p>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 md:items-end">
                    <div className="md:col-span-6">
                      <Combobox label={t("wizard.piece")} value={draftPiece} onChange={setDraftPiece} options={pieceOptions} placeholder={t("wizard.piecePlaceholder")} />
                    </div>
                    <div className="md:col-span-2 space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.quantity")}</Label>
                      <Input type="number" min={1} value={draftPieceQty} onChange={(e) => setDraftPieceQty(Math.max(1, Number(e.target.value) || 1))} />
                    </div>
                    <div className="md:col-span-3 space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.mode")}</Label>
                      <select value={draftMode} onChange={(e) => setDraftMode((e.target.value || "") as WorkMode | "")} className="w-full min-h-11 rounded-lg border border-border bg-card px-3 text-sm">
                        <option value="">{t("wizard.selectOption")}</option>
                        <option value="internal">int</option>
                        <option value="external">ext</option>
                        <option value="both">ambos</option>
                        <option value="fading">esfumado</option>
                      </select>
                    </div>
                    <div className="md:col-span-1">
                      <Button onClick={addPiece} className="w-full">+</Button>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border divide-y divide-border bg-secondary/20">
                    {pieces.map((p) => (
                      <div key={p.id} className="px-3 py-2.5 flex items-center justify-between">
                        <span className="text-sm font-medium">{p.label} - {p.quantity}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{STEP_MODE_LABEL[p.mode]}</Badge>
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => setPieces((prev) => prev.filter((x) => x.id !== p.id))}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.formula")}</Label>
                      <select
                        value={`${vehicle.colorCode || ""}||${vehicle.colorName || ""}`}
                        onChange={(e) => {
                          const [code, name] = e.target.value.split("||")
                          setVehicle((prev) => ({ ...prev, colorCode: code || prev.colorCode, colorName: name || prev.colorName }))
                          const match = formulas.find((f) => f.color.toLowerCase() === (name || "").toLowerCase())
                          if (match) {
                            setMixStockWarning("")
                            setMixIngredientDuplicateWarning("")
                            setMix({ formulaId: match.id, targetWeight: match.baseWeight, appliedWeight: match.baseWeight, realPrepared: match.baseWeight })
                          }
                        }}
                        className="w-full min-h-11 rounded-lg border border-border bg-card px-3 text-sm"
                      >
                        {colorOptions.map((item) => (
                          <option key={`${item.code}-${item.name}`} value={`${item.code}||${item.name}`}>
                            {item.code} · {item.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.targetWeight")}</Label>
                      <Input type="number" inputMode="decimal" value={mix.targetWeight} onChange={(e) => setMix((m) => ({ ...m, targetWeight: Number(e.target.value) || 0 }))} />
                    </div>
                    <div className="flex items-end">
                      <Button
                        type="button"
                        className="w-full"
                        onClick={() => {
                          const active = formulas.find((f) => f.id === mix.formulaId)
                          if (!active) return
                          const nextApplied = Math.max(0, mix.targetWeight || 0)
                          const nextRows = recalculateFormula(active, nextApplied)
                          const shortages = nextRows.filter((row) => row.recalculatedQty > row.stock)
                          if (shortages.length > 0) {
                            const top = shortages.slice(0, 2).map((s) => `${s.description} (${formatQuantityDisplay(s.recalculatedQty, 3)}>${formatQuantityDisplay(s.stock, 3)} ${s.unit})`).join(", ")
                            const alternatives = formulas
                              .filter((f) => f.id !== active.id)
                              .filter((f) => recalculateFormula(f, nextApplied).every((r) => r.recalculatedQty <= r.stock))
                              .slice(0, 3)
                              .map((f) => `${f.clientCode} · ${f.name}`)
                            setMixStockWarning(
                              alternatives.length > 0
                                ? `No hay stock suficiente para recalcular (${top}). Sugerencia: elige otra fórmula: ${alternatives.join(" | ")}`
                                : `No hay stock suficiente para recalcular (${top}). No se encontraron fórmulas alternas con stock para este gramaje.`
                            )
                            return
                          }
                          setMixStockWarning("")
                          setMix((m) => ({ ...m, appliedWeight: nextApplied, realPrepared: nextApplied }))
                          const fromMaster = mixRowsFromMasterFormula(active, nextApplied)
                          setMixRows(fromMaster)
                          lastMixSyncKeyRef.current = `${active.id}:${nextApplied}`
                          skipSyncMixRowsFromMasterRef.current = true
                        }}
                      >
                        Recalcular
                      </Button>
                    </div>
                  </div>
                  {mixStockWarning && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                      {mixStockWarning}
                    </div>
                  )}
                  {mixIngredientDuplicateWarning && (
                    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{mixIngredientDuplicateWarning}</div>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <datalist id="mix-product-suggestions">
                      {paintCatalogProducts.map((p) => (
                        <option key={`${p.code}-${p.description}`} value={`${p.code} · ${p.description}`} />
                      ))}
                    </datalist>
                    <table className="w-full text-sm min-w-[980px]">
                      <thead className="bg-secondary/60">
                        <tr className="border-b border-border">
                          <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.code")}</th>
                          <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.description")}</th>
                          <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Stock</th>
                          <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Cantidad</th>
                          {!hideFinancialsUi && (
                            <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Costo</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {mixResult.ingredients.map((i, idx) => (
                          <tr key={i.key} className={cn(idx % 2 ? "bg-secondary/20" : "bg-card", "border-b border-border/50")}>
                            <td className="px-3 py-2 font-mono text-xs">{i.productCode}</td>
                            <td className="px-3 py-2 text-muted-foreground max-w-[260px]">
                              {mixEditingRowId === i.rowId ? (
                                <div className="flex items-center gap-1">
                                  <Input
                                    autoFocus
                                    list="mix-product-suggestions"
                                    value={mixEditQuery}
                                    onChange={(e) => setMixEditQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault()
                                        applyMixInlineEdit(i.rowId, i.theoreticalQty)
                                      }
                                      if (e.key === "Escape") {
                                        e.preventDefault()
                                        setMixEditingRowId(null)
                                        setMixEditQuery("")
                                      }
                                    }}
                                    placeholder={t("wizard.searchColor")}
                                    className="h-8 w-full text-xs"
                                  />
                                  <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={() => applyMixInlineEdit(i.rowId, i.theoreticalQty)}>
                                    OK
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2"
                                    onClick={() => {
                                      setMixEditingRowId(null)
                                      setMixEditQuery("")
                                    }}
                                  >
                                    {t("buttons.cancel")}
                                  </Button>
                                </div>
                              ) : (
                                <span className="block w-full">{i.description}</span>
                              )}
                            </td>
                            <td className={cn("px-3 py-2 text-right font-semibold whitespace-nowrap", i.stock <= 0 ? "text-red-600" : "text-foreground")}>
                              {formatQuantityDisplay(i.stock, 3)} {i.unit}
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-primary">
                              {mixEditingQtyRowId === i.rowId ? (
                                <div className="flex items-center gap-1 justify-end">
                                  <Input
                                    autoFocus
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    min={0}
                                    value={mixEditQty}
                                    onChange={(e) => setMixEditQty(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault()
                                        applyMixQtyEdit(i.rowId)
                                      }
                                      if (e.key === "Escape") {
                                        e.preventDefault()
                                        setMixEditingQtyRowId(null)
                                        setMixEditQty("")
                                      }
                                    }}
                                    className="h-8 w-24 text-xs text-right"
                                  />
                                  <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={() => applyMixQtyEdit(i.rowId)}>
                                    OK
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2"
                                    onClick={() => {
                                      setMixEditingQtyRowId(null)
                                      setMixEditQty("")
                                    }}
                                  >
                                    {t("buttons.cancel")}
                                  </Button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startMixQtyEdit(i)}
                                  className="inline-flex items-center gap-1 text-primary hover:text-primary/90"
                                  title="Editar gramos de este componente"
                                >
                                  <span>{formatQuantityDisplay(i.actualQty, 3)} {i.unit}</span>
                                </button>
                              )}
                            </td>
                            {!hideFinancialsUi && (
                              <td className="px-3 py-2 text-right tabular-nums">
                                <div className="flex items-center justify-end gap-1">
                                  <span>{formatMoneyDisplay(i.cost)}</span>
                                  <button
                                    type="button"
                                    onClick={() => startMixInlineEdit(i)}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                                    title="Editar color o insumo"
                                  >
                                    ✎
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {cards.map((c) => (
                      <div key={c.label} className="rounded-lg border border-border bg-card p-3">
                        <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{c.label}</p>
                        <p className="text-lg font-semibold mt-1">{c.value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.realPrepared")}</Label>
                      <Input type="number" inputMode="decimal" value={mix.realPrepared} onChange={(e) => setMix((m) => ({ ...m, realPrepared: Number(e.target.value) || 0 }))} />
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Selecciona procesivos (lijas, thinner, esponjas, etc.){hideFinancialsUi ? " e indica solo cantidades." : " para sumarlos al costo material."}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 md:items-end">
                    <div className="md:col-span-8 space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.inventoryInput")}</Label>
                      <select value={draftProcessiveId} onChange={(e) => setDraftProcessiveId(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-card px-3 text-sm">
                        <option value="">{t("wizard.selectInput")}</option>
                        {inventoryItems.map((item) => (
                          <option key={item.id} value={item.id}>{item.name} ({item.category}) · stock: {item.quantity} {item.unit}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2 space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.quantity")}</Label>
                      <Input type="number" min={0.1} step={0.1} value={draftProcessiveQty} onChange={(e) => setDraftProcessiveQty(Math.max(0.1, Number(e.target.value) || 0.1))} />
                    </div>
                    <div className="md:col-span-2">
                      <Button onClick={addProcessive} className="w-full">{t("buttons.add")}</Button>
                    </div>
                  </div>
                  {processiveError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">{processiveError}</div>
                  )}
                  <div className="rounded-xl border border-border divide-y divide-border bg-secondary/20">
                    {processives.map((item) => (
                      <div key={item.id} className="px-3 py-2.5 flex items-center justify-between">
                        <span className="text-sm font-medium">{item.name} - {item.qty} {item.unit}</span>
                        <div className="flex items-center gap-2">
                          {!hideFinancialsUi && <Badge variant="outline">{formatMoneyDisplay(proportionalCost(item.qty, item.costPerUnit))}</Badge>}
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => setProcessives((prev) => prev.filter((x) => x.id !== item.id))}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-4">
                  <div
                    className={cn(
                      "rounded-2xl border-2 p-5 text-center space-y-2",
                      role === "BITACORISTA"
                        ? "border-sky-500 bg-gradient-to-br from-sky-50 to-background shadow-lg shadow-sky-500/15"
                        : "border-blue-200 bg-blue-50"
                    )}
                  >
                    <p className="text-lg md:text-xl font-bold text-foreground">Cargar fotos de evidencia</p>
                    <p className="text-sm text-muted-foreground max-w-xl mx-auto">
                      Opcional pero recomendado como evidencia administrativa
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {pieces.map((p) => {
                      const st = evidence[p.id] || { before: false, after: false }
                      return (
                        <div key={p.id} className="rounded-lg border border-border p-3 bg-card">
                          <p className="text-sm font-semibold">{p.label}</p>
                          <div className="grid grid-cols-2 gap-2 mt-2">
                            {(["before", "after"] as const).map((k) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setEvidence((prev) => ({ ...prev, [p.id]: { ...st, [k]: !st[k] } }))}
                                className={cn(
                                  "rounded-xl border-2 border-dashed p-4 md:p-5 text-sm font-semibold transition-all",
                                  st[k] ? "border-emerald-400 bg-emerald-50 scale-[1.02]" : "border-border bg-secondary/20 hover:border-primary/40"
                                )}
                              >
                                <Camera className={cn("mx-auto mb-2", role === "BITACORISTA" ? "w-8 h-8" : "w-4 h-4")} />
                                {k === "before" ? "Foto antes" : "Foto después"} {st[k] ? "✓" : ""}
                              </button>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {step === 6 && (
                <div className="space-y-4">
                  <Card className="border-border">
                    <CardContent className="pt-4 space-y-2">
                      <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Resumen</p>
                      <p className="text-sm"><strong>Orden:</strong> {vehicle.orderNum} · {vehicle.brand} {vehicle.line} {vehicle.year}</p>
                      <p className="text-sm"><strong>Fórmula:</strong> {mixResult.active?.name ?? "N/A"} · Objetivo {formatQuantityDisplay(mix.appliedWeight, 3)} g · Real {formatQuantityDisplay(mix.realPrepared, 3)} g</p>
                      {!hideFinancialsUi && (
                        <p className="text-sm"><strong>Costo material total:</strong> {formatMoneyDisplay(totalMaterialCost)}</p>
                      )}
                      <p className="text-sm"><strong>Variante:</strong> {vehicle.toneVariant || "Sin ajuste"}</p>
                      <div className="pt-2">
                        <Button variant="outline" onClick={printSummary}><Printer className="w-4 h-4 mr-1" />{t("buttons.print")}</Button>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </CardContent>
            <div className="px-6 pb-6 pt-4 border-t border-border mt-6 flex items-center justify-between gap-3 flex-wrap">
              <Button variant="ghost" disabled={step === 1} onClick={() => setStep((s) => Math.max(1, s - 1))}><ChevronLeft className="w-4 h-4 mr-1" />{t("buttons.previous")}</Button>
              <span className="text-xs text-muted-foreground">{tParams("wizard.stepOf", { current: step, total: 6 })}</span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={saveDraft}>
                  {t("buttons.saveDraft")}
                </Button>
                {step < 6 ? (
                  <Button onClick={goNext}>{t("buttons.next")} <ChevronRight className="w-4 h-4 ml-1" /></Button>
                ) : (
                  <Button
                    onClick={confirmOrder}
                    disabled={!allowConfirm}
                    title={!allowConfirm ? t("wizard.confirmNoPermission") : undefined}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                  >
                    <Check className="w-4 h-4 mr-1" />{t("buttons.confirm")}
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
        {(step === 3 || step === 4) && !hideFinancialsUi && (
          <div className="w-full lg:basis-2/5 lg:max-w-xs shrink-0 mt-2">
            <Card className="border-border">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><FlaskConical className="w-4 h-4 text-primary" />{t("wizard.materialCalculator")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-xs text-muted-foreground">{t("wizard.mixCost")}</p>
                <p className="text-lg font-bold text-foreground">{formatMoneyDisplay(mixResult.mixMaterialCost)}</p>
                <p className="text-xs text-muted-foreground">Costo procesivos</p>
                <p className="text-lg font-semibold text-foreground">{formatMoneyDisplay(processiveCost)}</p>
                <p className="text-xs text-muted-foreground">Costo material total</p>
                <p className="text-2xl font-bold text-primary">{formatMoneyDisplay(totalMaterialCost)}</p>
                <p className="text-[11px] text-muted-foreground">Suma mezcla + procesivos.</p>
              </CardContent>
            </Card>
          </div>
        )}
      </div> : (
        <Card className="border-dashed border-border">
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">{t("wizard.selectOtHint")}</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
