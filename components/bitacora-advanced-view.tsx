"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTranslation } from "@/components/language-context"
import { toast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import {
  add,
  divide,
  formatMoneyDisplay,
  formatQuantityDisplay,
  multiply,
  numberToDecimalInput,
  parsePositiveIntInput,
  parseQuantityInput,
  proportionalCost,
  sanitizeDecimalTyping,
  sanitizeIntegerTyping,
  subtract,
} from "@/lib/precision-math"
import {
  formatSupabaseError,
  isProfileUuid,
  optionalTextToNull,
  resolveJobOrderAssignedTo,
  resolveJobOrderPainterName,
} from "@/lib/job-order-payload"
import { can } from "@/lib/permissions"
import { parseVehicleStep1Errors, vehicleStep1Schema, type VehicleStep1Data } from "@/lib/vehicle-step1-schema"
import { buildOrderSummaryLines } from "@/lib/order-summary"
import { JOB_ORDER_TYPE_OPTIONS } from "@/lib/supply-types"
import {
  fetchFormulaCatalog,
  fetchFormulaMasterById,
  fetchPaintCatalogProducts,
  FORMULA_COMPOSITION_CATEGORIES,
  getPaintCatalogProduct,
  isPaintCatalogProductCode,
  searchFormulaColorSuggestions,
  type FormulaColorSuggestion,
  type PaintCatalogProduct,
  type PaintFormulaMaster,
} from "@/lib/paint-formulas"
import {
  applyInventoryMovement,
  fetchInventoryItems,
  persistInventoryMovements,
  type InventoryMovementLine,
} from "@/lib/inventory-store"
import {
  fetchWorkOrders,
  persistJobOrder,
  replaceJobOrderMixLines,
  updateJobOrderMixMetadata,
  approveCriticalWaste,
  type SavedWorkOrder,
  type CriticalWasteApproval,
} from "@/lib/work-orders-store"
import { fetchPainterProfiles, type OrgTeamMember } from "@/lib/workshops-store"
import { Check, ChevronLeft, ChevronRight, Edit2, FlaskConical, Lock, Loader2, Search, Trash2, AlertTriangle } from "lucide-react"
import type { UserRole } from "@/lib/session-types"
import {
  ActiveOrdersGrid,
  filterUnifiedOrdersByQuery,
  savedOrdersToUnified,
  type UnifiedOrder,
} from "@/components/work-orders-active-grid"
import { EvidencePhotoUpload } from "@/components/evidence-photo-upload"
import { MixIngredientStockCell } from "@/components/mix-ingredient-stock-cell"
import { OrderCloseGovernancePanel } from "@/components/order-close-governance"
import { ManagerPinApprovalDialog } from "@/components/manager-pin-approval-dialog"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { isUuid } from "@/lib/is-uuid"
import {
  CRITICAL_WASTE_THRESHOLD_PCT,
  canCloseOrderWithWaste,
} from "@/lib/waste-governance"
import {
  buildEvidenceStoragePath,
  hydrateEvidencePreviewUrls,
  loadJobOrderEvidenceState,
  mergeEvidenceForPieces,
  remapDraftEvidenceToPieces,
  removeEvidenceFile,
  resolveEvidenceOrganizationId,
  syncJobOrderEvidence,
  uploadEvidenceImage,
} from "@/lib/evidence-storage"
import { ACTION_PRESS_CLASS } from "@/lib/ui/action-button"
import { MX_VEHICLE_BRANDS, MX_VEHICLE_YEARS } from "@/lib/vehicle-suggestions"
import {
  createEmptyEvidenceSlot,
  deserializeEvidenceState,
  normalizePieceEvidence,
  serializeEvidenceState,
  type EvidenceSlotType,
  type EvidenceStateMap,
} from "@/lib/evidence-types"

type WorkMode = "internal" | "external" | "both" | "fading"
type LineItemPiece = { id: string; label: string; quantity: number; mode: WorkMode }
type ProcessiveItem = { id: string; inventoryId: string; name: string; unit: string; qty: number; costPerUnit: number }

type MixState = {
  formulaId: string
  targetWeight: number
  appliedWeight: number
  realPrepared: number
}

const CLIENTS = ["Mapfre Seguros", "GNP Seguros", "AXA Seguros", "HDI Seguros", "Particular - Juan Garcia", "Particular - Maria Lopez"]
const BRANDS = [...MX_VEHICLE_BRANDS]
const YEARS = [...MX_VEHICLE_YEARS]
const LINES = ["Civic", "Accord", "CR-V", "Corolla", "Sentra", "Mazda 3", "Jetta", "Focus", "Rio", "Elantra"]
const COMMON_PIECES = ["Puerta chofer", "Puerta copiloto", "Salpicadera delantera", "Cofre", "Facia delantera", "Tapa cajuela"]
const PIECES_HISTORY_KEY = "autopaint:common-pieces:v1"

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
            !active && done && "border-primary/25 bg-primary/5 text-primary",
            !active && !done && "border-border bg-card text-muted-foreground hover:text-primary hover:border-primary/30",
            onStepClick && "hover:bg-secondary cursor-pointer"
          )
          const inner = (
            <>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
                  active ? "bg-primary text-primary-foreground" : done ? "bg-primary/15 text-primary border border-primary/25" : "bg-secondary border border-border",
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
  otType: "NORMAL",
  client: "",
  serviceSource: "",
  advisorConsultant: "",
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

type VehicleWithTone = VehicleStep1Data & {
  toneVariant?: string
  /** Perfil del pintor seleccionado (job_orders.assigned_to). */
  assignedPainterId?: string
}

function buildOrderAssignee(
  vehicle: VehicleWithTone,
  painterProfiles: OrgTeamMember[],
  options?: { userId?: string; operatorId?: string; priorAssignedId?: string }
): { assignedTo: string | null; painterName: string } {
  const assignedTo = resolveJobOrderAssignedTo({
    assignedPainterId: vehicle.assignedPainterId,
    painterName: vehicle.painter,
    painterProfiles,
    userId: options?.userId,
    operatorId: options?.operatorId ?? options?.priorAssignedId,
  })
  const painterName = resolveJobOrderPainterName(assignedTo, vehicle.painter, painterProfiles)
  return { assignedTo, painterName }
}

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function resolveWizardOrderId(
  editingBackup: SavedWorkOrder | null,
  currentDraftId: string | null
): string {
  if (editingBackup?.id && isProfileUuid(editingBackup.id)) return editingBackup.id
  if (currentDraftId && isProfileUuid(currentDraftId)) return currentDraftId
  return newId("draft")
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

import {
  applyPersistedMixRowsFromOrder,
  buildMixPersistKey,
  dedupeMixIngredients,
  orderUsesDatabaseMixOnly,
  backupMixLinesFromOrder,
  backupMixLinesFromIngredients,
  ingredientsFromSavedOrder,
  ingredientsToDraftWizardRows,
  ingredientsToMixPersistLines,
  ingredientsTotalGrams,
  ingredientsWeightMatchesTarget,
  ingredientsWithStockShortage,
  loadIngredientsFromFormulaId,
  mixMaterialCostFromIngredients,
  movementLinesFromMixPersist,
  MIX_WEIGHT_TOLERANCE,
  refreshIngredientsStock,
  substituteIngredientInList,
  updateIngredientGramsInList,
  type MixIngredient,
  type MixPersistLine,
} from "@/lib/bitacora-mix-step"

function withAsyncTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`${label} tardó demasiado. Intente de nuevo.`)), ms)
    }),
  ])
}

function orderHasPersistedMixLines(order: SavedWorkOrder): boolean {
  if ((order.mixPersistLines?.length ?? 0) > 0 || (order.lines ?? []).length > 0) {
    return true
  }
  if (orderUsesDatabaseMixOnly(order.status)) return false
  return (order.draftWizard?.mixRows?.length ?? 0) > 0
}

type DraftWizardPayload = NonNullable<SavedWorkOrder["draftWizard"]>

function buildDraftWizardPayload(
  status: SavedWorkOrder["status"],
  payload: Omit<DraftWizardPayload, "mixRows"> & {
    mixRows?: DraftWizardPayload["mixRows"]
  }
): DraftWizardPayload {
  if (orderUsesDatabaseMixOnly(status)) {
    const { mixRows: _ignored, ...rest } = payload
    return rest
  }
  return payload
}

function Combobox({
  label,
  value,
  onChange,
  options,
  placeholder,
  error,
  disabled,
  allowCustom,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
  error?: string
  disabled?: boolean
  /** Permite confirmar texto libre aunque no esté en la lista (p. ej. piezas nuevas). */
  allowCustom?: boolean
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
  const customValue = input.trim()
  const showCustomOption =
    allowCustom &&
    customValue.length > 0 &&
    !options.some((o) => o.toLowerCase() === customValue.toLowerCase())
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
        readOnly={disabled}
        disabled={disabled}
        onFocus={disabled ? undefined : openList}
        onChange={(e) => {
          if (disabled) return
          setInput(e.target.value)
          onChange(e.target.value)
          openList()
        }}
        className={cn(error && "border-destructive", disabled && "bg-muted/50 cursor-not-allowed")}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {open && !disabled && (filtered.length > 0 || showCustomOption) && (
        <div
          className={cn(
            "absolute z-[60] left-0 right-0 rounded-lg border border-border bg-card shadow-lg overflow-y-auto overscroll-contain",
            "max-h-[min(12rem,40dvh)]",
            dropUp ? "bottom-full mb-1" : "top-full mt-1"
          )}
        >
          {showCustomOption && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(customValue)
                setInput(customValue)
                setOpen(false)
              }}
              className="w-full text-left px-3 py-3 min-h-11 text-sm hover:bg-secondary active:bg-secondary/80 border-b border-border font-medium"
            >
              Usar &quot;{customValue}&quot;
            </button>
          )}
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

function formulaColorDisplayName(s: FormulaColorSuggestion): string {
  return s.color || s.name || s.clientCode
}

function formulaMasterDisplayName(f: PaintFormulaMaster): string {
  return f.color?.trim() || f.name?.trim() || f.clientCode?.trim() || ""
}

/** Resuelve la fórmula maestra a partir del código y nombre mostrados en el selector del Paso 3. */
function resolveFormulaFromColorSelection(
  formulas: PaintFormulaMaster[],
  code: string,
  name: string
): PaintFormulaMaster | undefined {
  const codeKey = code.trim().toLowerCase()
  const nameKey = name.trim().toLowerCase()
  if (!codeKey && !nameKey) return undefined

  const nameMatches = (f: PaintFormulaMaster) =>
    formulaMasterDisplayName(f).toLowerCase() === nameKey

  if (codeKey && nameKey) {
    const exact = formulas.find(
      (f) => f.clientCode.trim().toLowerCase() === codeKey && nameMatches(f)
    )
    if (exact) return exact
  }

  if (codeKey) {
    const byCode = formulas.find((f) => f.clientCode.trim().toLowerCase() === codeKey)
    if (byCode) return byCode
  }

  if (nameKey) {
    return (
      formulas.find((f) => f.color.trim().toLowerCase() === nameKey) ||
      formulas.find((f) => f.name.trim().toLowerCase() === nameKey) ||
      formulas.find(nameMatches)
    )
  }

  return undefined
}

function FormulaColorAutocomplete({
  label,
  value,
  onChange,
  onPickSuggestion,
  organizationId,
  branchId,
  error,
  disabled,
  field = "code",
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  onPickSuggestion: (suggestion: FormulaColorSuggestion) => void
  organizationId: string
  branchId: string
  error?: string
  disabled?: boolean
  /** Campo que edita: código o nombre comercial del color. */
  field?: "code" | "name"
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [dropUp, setDropUp] = useState(false)
  const [input, setInput] = useState(value)
  const [debouncedQuery, setDebouncedQuery] = useState(value.trim())
  const [suggestions, setSuggestions] = useState<FormulaColorSuggestion[]>([])
  const [searching, setSearching] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => setInput(value), [value])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(input.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [input])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [])

  useEffect(() => {
    if (!organizationId || debouncedQuery.length < 1) {
      setSuggestions([])
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    void searchFormulaColorSuggestions(organizationId, debouncedQuery, branchId)
      .then((rows) => {
        if (!cancelled) setSuggestions(rows)
      })
      .catch(() => {
        if (!cancelled) setSuggestions([])
      })
      .finally(() => {
        if (!cancelled) setSearching(false)
      })
    return () => {
      cancelled = true
    }
  }, [organizationId, branchId, debouncedQuery])

  const customValue = input.trim()
  const showCustomOption =
    customValue.length > 0 &&
    !suggestions.some((s) => {
      if (field === "code") {
        return s.clientCode.toLowerCase() === customValue.toLowerCase()
      }
      return formulaColorDisplayName(s).toLowerCase() === customValue.toLowerCase()
    })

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
        placeholder={placeholder ?? (field === "name" ? "Escriba nombre de color…" : "Escriba código o nombre de color…")}
        readOnly={disabled}
        disabled={disabled}
        onFocus={disabled ? undefined : openList}
        onChange={(e) => {
          if (disabled) return
          setInput(e.target.value)
          onChange(e.target.value)
          openList()
        }}
        className={cn(error && "border-destructive", disabled && "bg-muted/50 cursor-not-allowed")}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {open && !disabled && (searching || suggestions.length > 0 || showCustomOption) && (
        <div
          className={cn(
            "absolute z-[60] left-0 right-0 rounded-lg border border-border bg-card shadow-lg overflow-y-auto overscroll-contain",
            "max-h-[min(14rem,45dvh)]",
            dropUp ? "bottom-full mb-1" : "top-full mt-1"
          )}
        >
          {searching && (
            <p className="px-3 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              Buscando en catálogo…
            </p>
          )}
          {showCustomOption && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(customValue)
                setInput(customValue)
                setOpen(false)
              }}
              className="w-full text-left px-3 py-3 min-h-11 text-sm hover:bg-secondary active:bg-secondary/80 border-b border-border font-medium"
            >
              Usar {field === "name" ? "nombre" : "código"} libre: &quot;{customValue}&quot;
            </button>
          )}
          {!searching &&
            suggestions.map((s) => (
              <button
                key={s.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const picked = field === "code" ? s.clientCode : formulaColorDisplayName(s)
                  onChange(picked)
                  setInput(picked)
                  onPickSuggestion(s)
                  setOpen(false)
                }}
                className="w-full text-left px-3 py-2.5 min-h-11 text-sm hover:bg-secondary active:bg-secondary/80 border-b border-border/50 last:border-0"
              >
                <span className="font-mono text-xs text-muted-foreground">{s.clientCode}</span>
                {" · "}
                <span className="text-foreground">{s.color || s.name}</span>
                {s.name && s.color && s.name.toLowerCase() !== s.color.toLowerCase() && (
                  <span className="block text-[11px] text-muted-foreground truncate">{s.name}</span>
                )}
              </button>
            ))}
          {!searching && debouncedQuery.length > 0 && suggestions.length === 0 && !showCustomOption && (
            <p className="px-3 py-3 text-sm text-muted-foreground">Sin coincidencias en el catálogo.</p>
          )}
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
  painterProfiles,
  readOnly,
  organizationId,
  branchId,
}: {
  data: VehicleWithTone
  onChange: (next: VehicleWithTone) => void
  showErrors: boolean
  painterLocked?: boolean
  painterProfiles: OrgTeamMember[]
  readOnly?: boolean
  organizationId: string
  branchId: string
}) {
  const { t } = useTranslation()
  const errors = useMemo(() => parseVehicleStep1Errors(data), [data])
  const set = (k: keyof VehicleStep1Data, v: string) => {
    if (readOnly) return
    if (k === "client") {
      onChange({ ...data, client: v, serviceSource: v })
      return
    }
    onChange({ ...data, [k]: v })
  }
  const err = (k: keyof VehicleStep1Data) => (showErrors ? errors[k] : undefined)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
      {readOnly && (
        <p className="sm:col-span-2 xl:col-span-3 text-xs text-muted-foreground rounded-lg border border-border bg-muted/30 px-3 py-2">
          Datos del vehículo en solo lectura. Solo el Bitacorista puede modificar placas, VIN, cliente y demás identificación.
        </p>
      )}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.orderNum")}</Label>
        <Input readOnly={readOnly} value={data.orderNum} onChange={(e) => set("orderNum", e.target.value)} className={cn(err("orderNum") && "border-destructive", readOnly && "bg-muted/50")} />
        {err("orderNum") && <p className="text-xs text-destructive">{err("orderNum")}</p>}
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tipo de OT</Label>
        <select
          value={data.otType}
          disabled={readOnly}
          onChange={(e) => set("otType", e.target.value)}
          className={cn(
            "w-full min-h-10 rounded-lg border border-border bg-card px-3 text-sm",
            err("otType") && "border-destructive",
            readOnly && "bg-muted/50 cursor-not-allowed"
          )}
        >
          {JOB_ORDER_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {data.otType === "RETRABAJO" && (
          <p className="text-[11px] text-amber-700">Esta OT se registrará como costo de falla, no como ingreso.</p>
        )}
        {data.otType === "CORTESIA" && (
          <p className="text-[11px] text-blue-700 dark:text-blue-300">
            Esta OT se registrará como cortesía, no generará ingresos.
          </p>
        )}
      </div>
      <Combobox label={t("wizard.client")} value={data.client} onChange={(v) => set("client", v)} options={CLIENTS} error={err("client")} disabled={readOnly} />
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Fuente de servicio</Label>
        <Input readOnly value={data.serviceSource} className="bg-muted/40" />
        {err("serviceSource") && <p className="text-xs text-destructive">{err("serviceSource")}</p>}
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Consultor / Asesor</Label>
        <Input
          value={data.advisorConsultant}
          readOnly={readOnly}
          onChange={(e) => set("advisorConsultant", e.target.value)}
          placeholder="Nombre de quien recibió el vehículo"
          className={cn(err("advisorConsultant") && "border-destructive", readOnly && "bg-muted/50")}
        />
        {err("advisorConsultant") && <p className="text-xs text-destructive">{err("advisorConsultant")}</p>}
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.pyramid")}</Label>
        <Input readOnly={readOnly} value={data.piramide} onChange={(e) => set("piramide", e.target.value)} className={cn(err("piramide") && "border-destructive", readOnly && "bg-muted/50")} />
        {err("piramide") && <p className="text-xs text-destructive">{err("piramide")}</p>}
      </div>
      <Combobox label={t("wizard.brand")} value={data.brand} onChange={(v) => set("brand", v)} options={BRANDS} error={err("brand")} disabled={readOnly} />
      <Combobox label={t("wizard.line")} value={data.line} onChange={(v) => set("line", v)} options={LINES} error={err("line")} disabled={readOnly} />
      <Combobox label={t("wizard.year")} value={data.year} onChange={(v) => set("year", v)} options={YEARS} error={err("year")} disabled={readOnly} />
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.vinOptional")}</Label>
        <Input readOnly={readOnly} value={data.vin ?? ""} onChange={(e) => set("vin", e.target.value)} className={readOnly ? "bg-muted/50" : undefined} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.plates")}</Label>
        <Input readOnly={readOnly} value={data.plates} onChange={(e) => set("plates", e.target.value)} className={cn(err("plates") && "border-destructive", readOnly && "bg-muted/50")} />
        {err("plates") && <p className="text-xs text-destructive">{err("plates")}</p>}
      </div>
      <FormulaColorAutocomplete
        label={t("wizard.colorCode")}
        value={data.colorCode}
        onChange={(v) => set("colorCode", v)}
        onPickSuggestion={(s) =>
          onChange({
            ...data,
            colorCode: s.clientCode,
            colorName: formulaColorDisplayName(s) || data.colorName,
          })
        }
        organizationId={organizationId}
        branchId={branchId}
        error={err("colorCode")}
        disabled={readOnly}
        field="code"
      />
      <FormulaColorAutocomplete
        label={t("wizard.colorName")}
        value={data.colorName}
        onChange={(v) => set("colorName", v)}
        onPickSuggestion={(s) =>
          onChange({
            ...data,
            colorCode: s.clientCode || data.colorCode,
            colorName: formulaColorDisplayName(s),
          })
        }
        organizationId={organizationId}
        branchId={branchId}
        error={err("colorName")}
        disabled={readOnly}
        field="name"
      />
      {painterLocked || readOnly ? (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            {t("wizard.assignedPainter")}
            <Lock className="w-3.5 h-3.5 text-muted-foreground" />
          </Label>
          <Input readOnly value={data.painter} className="bg-muted/50 cursor-not-allowed" />
          <p className="text-[11px] text-muted-foreground">{t("wizard.painterLocked")}</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("wizard.assignedPainter")}
          </Label>
          <select
            value={data.assignedPainterId ?? ""}
            onChange={(e) => {
              const profile = painterProfiles.find((p) => p.id === e.target.value)
              onChange({
                ...data,
                assignedPainterId: profile?.id,
                painter: profile?.name ?? "",
              })
            }}
            className={cn(
              "w-full min-h-10 rounded-lg border border-border bg-card px-3 text-sm",
              err("painter") && "border-destructive"
            )}
          >
            <option value="">{t("wizard.painterSelectEmpty")}</option>
            {painterProfiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
          {err("painter") && <p className="text-xs text-destructive">{err("painter")}</p>}
          {painterProfiles.length === 0 && (
            <p className="text-[11px] text-muted-foreground">{t("wizard.painterSelectNoOptions")}</p>
          )}
        </div>
      )}
      <div className="space-y-1.5 md:col-span-2 xl:col-span-3">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.toneVariant")}</Label>
        <Input placeholder={t("wizard.tonePlaceholder")} readOnly={readOnly} value={data.toneVariant ?? ""} onChange={(e) => onChange({ ...data, toneVariant: e.target.value })} className={readOnly ? "bg-muted/50" : undefined} />
      </div>
    </div>
  )
}

export function BitacoraAdvancedView({
  organizationId,
  userId,
  branchId,
  role,
  hideFinancials = false,
  showOrdersPanel = true,
  showCreateForm = true,
  operatorId,
  operatorDisplayName,
  initialOrderId,
  initialStep = 1,
  initialSearchQuery,
  onOrderConfirmed,
}: {
  organizationId: string
  userId: string
  branchId: string
  role?: UserRole
  hideFinancials?: boolean
  showOrdersPanel?: boolean
  showCreateForm?: boolean
  operatorId?: string
  operatorDisplayName?: string
  initialOrderId?: string
  initialStep?: number
  initialSearchQuery?: string
  onOrderConfirmed?: (orderId?: string) => void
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
  const [formulas, setFormulas] = useState<PaintFormulaMaster[]>([])
  const [paintCatalogProducts, setPaintCatalogProducts] = useState<PaintCatalogProduct[]>([])
  const [unifiedOrders, setUnifiedOrders] = useState<UnifiedOrder[]>([])
  const [mix, setMix] = useState<MixState>({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
  const [pieces, setPieces] = useState<LineItemPiece[]>([])
  const [pieceHistory, setPieceHistory] = useState<string[]>(() => readPieceHistory())
  const [draftPiece, setDraftPiece] = useState("")
  const [draftPieceQtyInput, setDraftPieceQtyInput] = useState("")
  const [draftMode, setDraftMode] = useState<WorkMode | "">("")
  const [inventoryItems, setInventoryItems] = useState<import("@/lib/inventory-store").InventoryItem[]>([])
  const [processives, setProcessives] = useState<ProcessiveItem[]>([])
  const [draftProcessiveId, setDraftProcessiveId] = useState("")
  const [draftProcessiveQtyInput, setDraftProcessiveQtyInput] = useState("")
  const [draftObjectiveQtyInput, setDraftObjectiveQtyInput] = useState(() => numberToDecimalInput(100))
  const [realPreparedInput, setRealPreparedInput] = useState(() => numberToDecimalInput(100))
  const [processiveError, setProcessiveError] = useState("")
  const [mixStockWarning, setMixStockWarning] = useState("")
  const [mixIngredientDuplicateWarning, setMixIngredientDuplicateWarning] = useState("")
  const [ingredients, setIngredientsState] = useState<MixIngredient[]>([])
  const setIngredients = useCallback(
    (value: MixIngredient[] | ((prev: MixIngredient[]) => MixIngredient[])) => {
      setIngredientsState((prev) => {
        const next = typeof value === "function" ? value(prev) : value
        return dedupeMixIngredients(next)
      })
    },
    []
  )
  const [substituteIngredientId, setSubstituteIngredientId] = useState<string | null>(null)
  const [substituteSearch, setSubstituteSearch] = useState("")
  const [substituteSelection, setSubstituteSelection] = useState<PaintCatalogProduct | null>(null)
  const [substituteGramsInput, setSubstituteGramsInput] = useState("")
  const [isMixDirty, setIsMixDirty] = useState(false)
  /** Huella formulaId:peso tras auto-cálculo desde fórmula maestra (mezcla intacta, sin guardar). */
  const [mixMasterSyncKey, setMixMasterSyncKey] = useState<string | null>(null)
  const [recalculatingMix, setRecalculatingMix] = useState(false)
  const [evidence, setEvidence] = useState<EvidenceStateMap>({})
  /** Clave temporal para rutas de evidencia antes de que exista job_orders en BD (no es UUID). */
  const [evidenceStagingId] = useState(() => newId("evidence"))
  const [savedOrders, setSavedOrders] = useState<SavedWorkOrder[]>([])
  const [listSearchQuery, setListSearchQuery] = useState(initialSearchQuery?.trim() ?? "")
  const [painterProfiles, setPainterProfiles] = useState<OrgTeamMember[]>([])
  const [draftSaveNotice, setDraftSaveNotice] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [cancelingEdit, setCancelingEdit] = useState(false)
  const [gridEditLoadingId, setGridEditLoadingId] = useState<string | null>(null)
  const gridEditInFlightRef = useRef(false)
  const [draftSaving, setDraftSaving] = useState(false)
  const [mixSaving, setMixSaving] = useState(false)
  const [mixPersistedKey, setMixPersistedKey] = useState<string | null>(null)
  const [stepAdvancing, setStepAdvancing] = useState(false)
  const [evidenceLoading, setEvidenceLoading] = useState(false)
  const [criticalWasteApproved, setCriticalWasteApproved] = useState(false)
  const [wasteApprovalNote, setWasteApprovalNote] = useState("")
  const [managerWasteApproval, setManagerWasteApproval] = useState<CriticalWasteApproval | null>(null)
  const [managerPinModalOpen, setManagerPinModalOpen] = useState(false)
  const [approvingWaste, setApprovingWaste] = useState(false)
  /** OT en edición: se sacó del listado y se devolvió stock hasta confirmar de nuevo. */
  const [editingBackup, setEditingBackup] = useState<SavedWorkOrder | null>(null)
  const [painterLimitedSession, setPainterLimitedSession] = useState(false)
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null)
  const isEditingExistingOrder = editingBackup !== null || currentDraftId !== null
  /** Bloquea por completo la sincronización con paint_formulas (estado React, no solo refs). */
  const [editMixAuthorityLocked, setEditMixAuthorityLocked] = useState(false)
  const evidenceLoadedKeyRef = useRef<string | null>(null)
  const editingOrderMixLockRef = useRef<string | null>(null)
  const editingMixSnapshotRef = useRef<MixPersistLine[] | null>(null)
  /** Evita recargas duplicadas de mezcla persistida en la misma sesión de edición. */
  const mixPersistLoadedKeyRef = useRef<string>("")
  /** Última mezcla auto-calculada desde fórmula maestra (formulaId:peso). */
  const lastAutoMixSyncKeyRef = useRef("")

  const applyMixState = useCallback((next: MixState) => {
    setMix(next)
    setDraftObjectiveQtyInput(numberToDecimalInput(next.targetWeight))
    setRealPreparedInput(numberToDecimalInput(next.realPrepared))
  }, [])

  const commitTargetWeightInput = useCallback(() => {
    const parsed = parseQuantityInput(draftObjectiveQtyInput)
    if (parsed <= 0) {
      setDraftObjectiveQtyInput(numberToDecimalInput(mix.appliedWeight))
      return
    }
    setMix((m) => ({ ...m, targetWeight: parsed, appliedWeight: parsed, realPrepared: parsed }))
    setDraftObjectiveQtyInput(numberToDecimalInput(parsed))
    setRealPreparedInput(numberToDecimalInput(parsed))
  }, [draftObjectiveQtyInput, mix.appliedWeight])

  const commitRealPreparedInput = useCallback(() => {
    const parsed = parseQuantityInput(realPreparedInput)
    setMix((m) => ({ ...m, realPrepared: parsed }))
    setRealPreparedInput(numberToDecimalInput(parsed))
  }, [realPreparedInput])

  const commitDraftPieceQtyInput = useCallback(() => {
    const trimmed = draftPieceQtyInput.trim()
    if (!trimmed) {
      setDraftPieceQtyInput("")
      return
    }
    const parsed = parsePositiveIntInput(trimmed, 1, 1)
    setDraftPieceQtyInput(String(parsed))
  }, [draftPieceQtyInput])

  const commitDraftProcessiveQtyInput = useCallback(() => {
    const trimmed = draftProcessiveQtyInput.trim()
    if (!trimmed) {
      setDraftProcessiveQtyInput("")
      return
    }
    const parsed = parseQuantityInput(trimmed)
    if (parsed <= 0) {
      setDraftProcessiveQtyInput("")
      return
    }
    setDraftProcessiveQtyInput(numberToDecimalInput(parsed))
  }, [draftProcessiveQtyInput])

  const flushWeightInputsToMix = useCallback(() => {
    const targetWeight = parseQuantityInput(draftObjectiveQtyInput)
    const realPrepared = parseQuantityInput(realPreparedInput)
    setMix((m) => ({ ...m, targetWeight, realPrepared }))
    setDraftObjectiveQtyInput(numberToDecimalInput(targetWeight))
    setRealPreparedInput(numberToDecimalInput(realPrepared))
    return { targetWeight, realPrepared }
  }, [draftObjectiveQtyInput, realPreparedInput])

  useEffect(() => {
    const approved = editingBackup?.snapshot?.criticalWasteApproval?.approved === true
    setCriticalWasteApproved(approved)
    setManagerWasteApproval(approved ? editingBackup?.snapshot?.criticalWasteApproval ?? null : null)
    setWasteApprovalNote(editingBackup?.snapshot?.criticalWasteApproval?.note ?? "")
  }, [editingBackup?.id, editingBackup?.snapshot?.criticalWasteApproval])

  const isMixLockedToPersistedSource =
    editingBackup !== null || currentDraftId !== null || editMixAuthorityLocked

  const loadPersistedIngredients = useCallback(
    (order: SavedWorkOrder, options?: { force?: boolean; databaseOnly?: boolean }) => {
      if (!options?.force && mixPersistLoadedKeyRef.current === order.id) return []
      const databaseOnly = options?.databaseOnly ?? orderUsesDatabaseMixOnly(order.status)
      const loaded = databaseOnly
        ? applyPersistedMixRowsFromOrder(order, inventoryItems, paintCatalogProducts)
        : ingredientsFromSavedOrder(order, inventoryItems, paintCatalogProducts)
      setIngredients(loaded)
      setMixPersistedKey(null)
      setIsMixDirty(false)
      setMixMasterSyncKey(null)
      editingMixSnapshotRef.current =
        backupMixLinesFromOrder(order) ?? backupMixLinesFromIngredients(loaded)
      mixPersistLoadedKeyRef.current = order.id
      return loaded
    },
    [inventoryItems, paintCatalogProducts]
  )

  const releaseEditMixAuthority = useCallback(() => {
    setEditMixAuthorityLocked(false)
    editingOrderMixLockRef.current = null
    editingMixSnapshotRef.current = null
    mixPersistLoadedKeyRef.current = ""
    lastAutoMixSyncKeyRef.current = ""
    setMixPersistedKey(null)
    setIsMixDirty(false)
    setMixMasterSyncKey(null)
  }, [])

  const reloadBranchData = useCallback(async () => {
    const [inv, orders, catalog, products, painters] = await Promise.all([
      fetchInventoryItems(organizationId, branchId),
      fetchWorkOrders(organizationId, branchId, userId ? { userId } : undefined),
      fetchFormulaCatalog(organizationId, branchId),
      fetchPaintCatalogProducts(organizationId, branchId, {
        categories: FORMULA_COMPOSITION_CATEGORIES,
      }),
      fetchPainterProfiles(organizationId, branchId),
    ])
    setInventoryItems(inv)
    setSavedOrders(orders)
    setFormulas(catalog)
    setPaintCatalogProducts(products)
    setPainterProfiles(painters)
    setUnifiedOrders(savedOrdersToUnified(orders))
  }, [organizationId, branchId, userId])

  useEffect(() => {
    setWizardVisible(showCreateForm)
    if (showCreateForm) {
      setEditMixAuthorityLocked(false)
      editingOrderMixLockRef.current = null
      mixPersistLoadedKeyRef.current = ""
      lastAutoMixSyncKeyRef.current = ""
      setMixMasterSyncKey(null)
    }
  }, [showCreateForm, branchId])

  useEffect(() => {
    if (step !== 3 || editingBackup) return
    setDraftObjectiveQtyInput((prev) => {
      const parsed = parseQuantityInput(prev)
      if (parsed > 0) return prev
      return numberToDecimalInput(mix.appliedWeight)
    })
  }, [step, mix.appliedWeight, editingBackup])

  const hydrateSavedOrderIntoState = useCallback(
    (
      order: SavedWorkOrder,
      invItems: import("@/lib/inventory-store").InventoryItem[]
    ) => {
      const snap = order.snapshot
      if (snap) {
        setVehicle({
          orderNum: snap.orderNum,
          otType: snap.otType ?? "NORMAL",
          client: snap.client,
          serviceSource: snap.serviceSource ?? snap.client,
          advisorConsultant: snap.advisorConsultant ?? "",
          piramide: snap.piramide,
          brand: snap.brand,
          line: snap.line,
          year: snap.year,
          vin: snap.vin ?? "",
          plates: snap.plates,
          colorCode: snap.colorCode,
          colorName: snap.colorName,
          painter: snap.painter,
          assignedPainterId: isProfileUuid(order.assignedOperatorId)
            ? order.assignedOperatorId
            : undefined,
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
      setDraftObjectiveQtyInput(numberToDecimalInput(order.targetWeight))
      setRealPreparedInput(numberToDecimalInput(order.realPrepared))
      if (
        orderUsesDatabaseMixOnly(order.status) ||
        orderHasPersistedMixLines(order) ||
        isMixLockedToPersistedSource
      ) {
        loadPersistedIngredients(order, {
          databaseOnly: orderUsesDatabaseMixOnly(order.status),
        })
      }
    },
    [formulas, paintCatalogProducts, loadPersistedIngredients, isMixLockedToPersistedSource]
  )

  const beginBitacoraEdit = useCallback(
    async (order: SavedWorkOrder) => {
      if (order.status !== "active") return
      setEditMixAuthorityLocked(true)
      editingOrderMixLockRef.current = order.id
      editingMixSnapshotRef.current = backupMixLinesFromOrder(order) ?? null

      const freshOrders = await withAsyncTimeout(
        fetchWorkOrders(organizationId, branchId, userId ? { userId } : undefined),
        25_000,
        "Cargar la orden"
      )
      const freshOrder = freshOrders.find((o) => o.id === order.id) ?? order
      editingOrderMixLockRef.current = freshOrder.id
      editingMixSnapshotRef.current = backupMixLinesFromOrder(freshOrder) ?? null

      setEditingBackup(freshOrder)
      setSavedOrders((prev) => prev.filter((o) => o.id !== freshOrder.id))
      hydrateSavedOrderIntoState(freshOrder, inventoryItems)
      setCurrentDraftId(null)
      evidenceLoadedKeyRef.current = null
      setShowStep1Errors(false)
      setMixStockWarning("")
      setProcessiveError("")
      setDraftPiece("")
      setDraftPieceQtyInput("")
      setDraftMode("")
      setDraftProcessiveId("")
      setDraftProcessiveQtyInput("")
      setStep(1)
      setWizardVisible(true)

      const lines = movementLinesFromMixPersist(
        editingMixSnapshotRef.current ?? backupMixLinesFromOrder(freshOrder) ?? []
      )
      if (lines.length === 0) return

      const inv = await withAsyncTimeout(
        persistInventoryMovements(organizationId, branchId, inventoryItems, lines, "in", {
          jobOrderId: freshOrder.id,
          reason: "Edición OT — devolución",
          userId,
        }),
        25_000,
        "Devolver inventario"
      )
      setInventoryItems(inv)
    },
    [organizationId, branchId, userId, inventoryItems, hydrateSavedOrderIntoState, paintCatalogProducts]
  )

  const openPainterWorkSession = useCallback(
    (order: SavedWorkOrder) => {
      if (order.status !== "active") return
      const hasPersisted = orderHasPersistedMixLines(order)
      if (hasPersisted) setEditMixAuthorityLocked(true)
      editingOrderMixLockRef.current = order.id
      editingMixSnapshotRef.current = backupMixLinesFromOrder(order) ?? null
      hydrateSavedOrderIntoState(order, inventoryItems)
      setEditingBackup(order)
      setPainterLimitedSession(true)
      setCurrentDraftId(order.id)
      setShowStep1Errors(false)
      setMixStockWarning("")
      setProcessiveError("")
      setStep(3)
      setWizardVisible(true)
    },
    [hydrateSavedOrderIntoState, inventoryItems]
  )

  const cancelBitacoraEdit = useCallback(async () => {
    if (cancelingEdit) return
    setCancelingEdit(true)
    try {
      if (painterLimitedSession) {
        releaseEditMixAuthority()
        setEditingBackup(null)
        setPainterLimitedSession(false)
        setCurrentDraftId(null)
        setWizardVisible(false)
        setStep(1)
        return
      }
      if (!editingBackup) return
      releaseEditMixAuthority()
      let inv = inventoryItems
      const lines = editingBackup.lines ?? []
      if (lines.length > 0) {
        inv = await persistInventoryMovements(
          organizationId,
          branchId,
          inv,
          lines,
          "out",
          { jobOrderId: editingBackup.id, reason: "Cancelar edición OT", userId }
        )
      }
      setInventoryItems(inv)
      const next = [editingBackup, ...savedOrders]
      setSavedOrders(next)
      setEditingBackup(null)
      setCurrentDraftId(null)
      evidenceLoadedKeyRef.current = null
      setVehicle({
        ...INITIAL_VEHICLE,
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
        applyMixState({
          formulaId: first.id,
          targetWeight: first.baseWeight,
          appliedWeight: first.baseWeight,
          realPrepared: first.baseWeight,
        })
      } else {
        applyMixState({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
      }
      setIngredients([])
    } finally {
      setCancelingEdit(false)
    }
  }, [cancelingEdit, editingBackup, organizationId, branchId, userId, inventoryItems, savedOrders, formulas, showCreateForm, painterLimitedSession, applyMixState, releaseEditMixAuthority])

  useEffect(() => {
    reloadBranchData().catch(() => {
      setInventoryItems([])
      setSavedOrders([])
      setFormulas([])
      setUnifiedOrders([])
      setPainterProfiles([])
    })
  }, [branchId, reloadBranchData])

  useEffect(() => {
    if (painterProfiles.length === 0) return
    setVehicle((prev) => {
      if (isProfileUuid(prev.assignedPainterId)) {
        const profile = painterProfiles.find((p) => p.id === prev.assignedPainterId)
        if (profile) {
          if (prev.painter === profile.name) return prev
          return { ...prev, painter: profile.name }
        }
      }
      if (prev.assignedPainterId && !isProfileUuid(prev.assignedPainterId)) {
        const byName = resolveJobOrderAssignedTo({
          assignedPainterId: undefined,
          painterName: prev.painter,
          painterProfiles,
        })
        if (byName) {
          const profile = painterProfiles.find((p) => p.id === byName)
          if (profile) {
            return { ...prev, assignedPainterId: byName, painter: profile.name }
          }
        }
        return { ...prev, assignedPainterId: undefined, painter: "" }
      }
      return prev
    })
  }, [painterProfiles])

  useEffect(() => {
    const sync = () => {
      reloadBranchData().catch(() => undefined)
      setPieceHistory(readPieceHistory())
    }
    window.addEventListener("focus", sync)
    return () => window.removeEventListener("focus", sync)
  }, [reloadBranchData])

  const isAssignedOperator = role === "BITACORISTA" || role === "PINTOR"
  const evidenceOrderId = currentDraftId ?? editingBackup?.id ?? evidenceStagingId
  const canUploadEvidence = !role || can(role, "bitacora.evidence") || can(role, "bitacora.capture")

  const handleEvidenceUpload = useCallback(
    async (pieceId: string, slot: EvidenceSlotType, file: File) => {
      const storageOrgId = await resolveEvidenceOrganizationId(
        userId,
        organizationId,
        editingBackup?.company_id
      )
      const storagePath = buildEvidenceStoragePath({
        organizationId: storageOrgId,
        workshopId: branchId,
        jobOrderId: evidenceOrderId,
        pieceId,
        slot,
      })

      setEvidence((prev) => {
        const piece = normalizePieceEvidence(prev[pieceId])
        return {
          ...prev,
          [pieceId]: {
            ...piece,
            [slot]: {
              storagePath: null,
              previewUrl: piece[slot].previewUrl,
              uploading: true,
              error: null,
            },
          },
        }
      })

      try {
        const uploaded = await uploadEvidenceImage(file, storagePath)
        setEvidence((prev) => {
          const piece = normalizePieceEvidence(prev[pieceId])
          return {
            ...prev,
            [pieceId]: {
              ...piece,
              [slot]: {
                storagePath: uploaded.storagePath,
                previewUrl: uploaded.previewUrl,
                uploading: false,
                error: null,
              },
            },
          }
        })
      } catch (e) {
        const message = e instanceof Error ? e.message : "No se pudo subir la foto."
        setEvidence((prev) => {
          const piece = normalizePieceEvidence(prev[pieceId])
          return {
            ...prev,
            [pieceId]: {
              ...piece,
              [slot]: {
                storagePath: null,
                previewUrl: null,
                uploading: false,
                error: message,
              },
            },
          }
        })
      }
    },
    [branchId, currentDraftId, editingBackup, evidenceOrderId, evidenceStagingId, organizationId, userId]
  )

  const handleEvidenceDelete = useCallback(
    async (pieceId: string, slot: EvidenceSlotType) => {
      const current = normalizePieceEvidence(evidence[pieceId])
      const storagePath = current[slot].storagePath
      if (storagePath) {
        try {
          await removeEvidenceFile(storagePath)
        } catch {
          /* si falla el storage, igual limpiamos el estado local */
        }
      }
      setEvidence((prev) => {
        const piece = normalizePieceEvidence(prev[pieceId])
        return {
          ...prev,
          [pieceId]: {
            ...piece,
            [slot]: createEmptyEvidenceSlot(),
          },
        }
      })
    },
    [evidence]
  )

  const loadOrderEvidenceFromServer = useCallback(
    async (jobOrderId: string, pieceList: LineItemPiece[], orderHint?: SavedWorkOrder | null) => {
      if (!organizationId || !branchId || pieceList.length === 0) return false
      setEvidenceLoading(true)
      try {
        const orderRef = orderHint ?? editingBackup
        const draftPieces =
          orderRef?.draftWizard?.pieces ??
          orderRef?.snapshot?.pieces?.map((p) => ({ label: p.label })) ??
          []
        const rawDraft = orderRef?.draftWizard?.evidence
        const draftEvidence = rawDraft
          ? remapDraftEvidenceToPieces(
              deserializeEvidenceState(rawDraft),
              pieceList,
              draftPieces
            )
          : undefined

        const fromServer = await loadJobOrderEvidenceState({
          organizationId: orderRef?.company_id ?? organizationId,
          orderOrgId: orderRef?.company_id ?? organizationId,
          workshopId: branchId,
          jobOrderId,
          pieces: pieceList,
          userId,
          draftEvidence,
        })

        setEvidence((prev) => mergeEvidenceForPieces(prev, fromServer, pieceList))
        return Object.values(fromServer).some((piece) => {
          const normalized = normalizePieceEvidence(piece)
          return Boolean(normalized.before.storagePath || normalized.after.storagePath)
        })
      } catch (error) {
        setDraftSaveNotice(
          error instanceof Error ? error.message : "No se pudieron cargar las evidencias guardadas."
        )
        return false
      } finally {
        setEvidenceLoading(false)
      }
    },
    [organizationId, branchId, userId, editingBackup]
  )

  useEffect(() => {
    const jobOrderId = editingBackup?.id ?? currentDraftId
    if (step !== 5 || !jobOrderId || pieces.length === 0) return
    const key = `${jobOrderId}:${pieces.map((p) => `${p.id}:${p.label}`).join("|")}`
    if (evidenceLoadedKeyRef.current === key) return

    void loadOrderEvidenceFromServer(jobOrderId, pieces).then((loaded) => {
      if (loaded) evidenceLoadedKeyRef.current = key
    })
  }, [step, editingBackup?.id, currentDraftId, pieces, loadOrderEvidenceFromServer])

  useEffect(() => {
    evidenceLoadedKeyRef.current = null
  }, [editingBackup?.id, currentDraftId])

  const savedOrdersFiltered = useMemo(() => {
    if (!isAssignedOperator || !operatorId) return savedOrders
    return savedOrders.filter(
      (o) =>
        o.assignedOperatorId === operatorId ||
        (operatorDisplayName && o.snapshot?.painter?.toLowerCase() === operatorDisplayName.toLowerCase())
    )
  }, [savedOrders, isAssignedOperator, operatorId, operatorDisplayName])

  useEffect(() => {
    if (initialSearchQuery?.trim()) {
      setListSearchQuery(initialSearchQuery.trim())
    }
  }, [initialSearchQuery])

  const bitacoristaUnifiedOrders = useMemo(() => {
    if (!isAssignedOperator) return []
    const fromSaved = new Set(savedOrdersFiltered.map((s) => s.orderNum))
    return unifiedOrders.filter(
      (o) =>
        fromSaved.has(o.orderNum) ||
        fromSaved.has(o.id) ||
        (!!operatorDisplayName && o.painter?.toLowerCase() === operatorDisplayName.toLowerCase())
    )
  }, [unifiedOrders, isAssignedOperator, savedOrdersFiltered, operatorDisplayName])

  const branchGridOrders = useMemo(
    () => filterUnifiedOrdersByQuery(unifiedOrders, listSearchQuery),
    [unifiedOrders, listSearchQuery]
  )

  const painterAssignedGridOrders = useMemo(
    () => filterUnifiedOrdersByQuery(bitacoristaUnifiedOrders, listSearchQuery),
    [bitacoristaUnifiedOrders, listSearchQuery]
  )

  /** PINTOR: solo OT asignadas. BITACORISTA y demás roles de sede: todas las OT del taller. */
  const listGridOrders = role === "PINTOR" ? painterAssignedGridOrders : branchGridOrders

  useEffect(() => {
    if (
      isEditingExistingOrder ||
      editMixAuthorityLocked ||
      editingOrderMixLockRef.current
    ) {
      return
    }
    if (!mix.formulaId && formulas[0]) {
      const match =
        resolveFormulaFromColorSelection(formulas, vehicle.colorCode, vehicle.colorName) ??
        formulas[0]
      applyMixState({
        formulaId: match.id,
        targetWeight: match.baseWeight,
        appliedWeight: match.baseWeight,
        realPrepared: match.baseWeight,
      })
    }
  }, [
    formulas,
    mix.formulaId,
    vehicle.colorCode,
    vehicle.colorName,
    applyMixState,
    isEditingExistingOrder,
    editMixAuthorityLocked,
  ])

  /** Mantiene mix.formulaId alineado con el color elegido en Paso 1 (autocomplete). */
  useEffect(() => {
    if (editingBackup || editMixAuthorityLocked || editingOrderMixLockRef.current) {
      return
    }
    if (!vehicle.colorCode && !vehicle.colorName) return
    const match = resolveFormulaFromColorSelection(formulas, vehicle.colorCode, vehicle.colorName)
    if (!match || match.id === mix.formulaId) return
    lastAutoMixSyncKeyRef.current = ""
    setMixMasterSyncKey(null)
    setMixPersistedKey(null)
    setIsMixDirty(false)
    setIngredients([])
    const weight = mix.appliedWeight > 0 ? mix.appliedWeight : match.baseWeight
    applyMixState({
      formulaId: match.id,
      targetWeight: weight,
      appliedWeight: weight,
      realPrepared: weight,
    })
  }, [
    vehicle.colorCode,
    vehicle.colorName,
    formulas,
    mix.formulaId,
    mix.appliedWeight,
    editMixAuthorityLocked,
    editingBackup,
    applyMixState,
  ])

  useEffect(() => {
    writePieceHistory(pieceHistory)
  }, [pieceHistory])

  useEffect(() => {
    if (editMixAuthorityLocked) return
    if (!mix.formulaId || !isUuid(mix.formulaId)) return
    let cancelled = false
    void fetchFormulaMasterById(organizationId, mix.formulaId)
      .then((fresh) => {
        if (cancelled || !fresh) return
        setFormulas((prev) => {
          const index = prev.findIndex((f) => f.id === fresh.id)
          if (index < 0) return [...prev, fresh]
          const next = [...prev]
          next[index] = fresh
          return next
        })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [mix.formulaId, organizationId, editMixAuthorityLocked])

  useEffect(() => {
    setIngredients((prev) =>
      prev.length > 0 ? refreshIngredientsStock(prev, inventoryItems, paintCatalogProducts) : prev
    )
  }, [inventoryItems, paintCatalogProducts])

  const activeFormula = useMemo(
    () => formulas.find((f) => f.id === mix.formulaId) ?? null,
    [formulas, mix.formulaId]
  )
  const mixMaterialCost = useMemo(() => mixMaterialCostFromIngredients(ingredients), [ingredients])
  const colorOptions = useMemo(() => {
    const seen = new Set<string>()
    const base: Array<{ code: string; name: string }> = []
    for (const f of formulas) {
      const code = f.clientCode?.trim()
      const name = formulaMasterDisplayName(f)
      if (!code) continue
      const key = `${code.toLowerCase()}__${(name ?? "").toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      base.push({ code, name: name || code })
    }
    if (vehicle.colorCode && vehicle.colorName) {
      const key = `${vehicle.colorCode.toLowerCase()}__${vehicle.colorName.toLowerCase()}`
      if (!seen.has(key)) base.unshift({ code: vehicle.colorCode, name: vehicle.colorName })
    }
    return base
  }, [formulas, vehicle.colorCode, vehicle.colorName])

  const processiveCost = useMemo(
    () => add(...processives.map((item) => proportionalCost(item.qty, item.costPerUnit))),
    [processives]
  )
  const totalMaterialCost = add(mixMaterialCost, processiveCost)

  const orderSummary = useMemo(
    () =>
      buildOrderSummaryLines({
        mixIngredients: ingredients.map((i) => ({
          productCode: i.productCode,
          description: i.description,
          unit: i.unit,
          actualQty: i.grams,
          costPerUnit: i.costPerUnit ?? 0,
          cost: proportionalCost(i.grams, i.costPerUnit),
        })),
        processives: processives.map((p) => ({
          inventoryId: p.inventoryId,
          name: p.name,
          unit: p.unit,
          qty: p.qty,
          costPerUnit: p.costPerUnit,
        })),
        inventoryItems,
      }),
    [ingredients, processives, inventoryItems]
  )
  const mixShortages = useMemo(() => ingredientsWithStockShortage(ingredients), [ingredients])
  const mixStockBlocked = mixShortages.length > 0
  const mixStockBlockMessage = useMemo(() => {
    if (!mixStockBlocked) return ""
    const names = mixShortages
      .slice(0, 3)
      .map((s) => s.description)
      .join(", ")
    return `Stock insuficiente para el peso objetivo (${names}${mixShortages.length > 3 ? "…" : ""}). Sustituya cada ingrediente con el ícono de edición en la tabla antes de guardar la mezcla.`
  }, [mixShortages, mixStockBlocked])

  const mixTotalGrams = useMemo(() => ingredientsTotalGrams(ingredients), [ingredients])
  const mixStateKey = useMemo(
    () => buildMixPersistKey(mix.appliedWeight, ingredients),
    [mix.appliedWeight, ingredients]
  )
  const mixWeightMismatch =
    mix.appliedWeight > 0 && !ingredientsWeightMatchesTarget(ingredients, mix.appliedWeight)
  const mixWeightBlocked = mixWeightMismatch
  const mixWeightBlockMessage = useMemo(() => {
    if (!mixWeightBlocked) return ""
    return `La suma de ingredientes (${formatQuantityDisplay(mixTotalGrams, 3)} g) debe coincidir con el peso objetivo (${formatQuantityDisplay(mix.appliedWeight, 3)} g).`
  }, [mixWeightBlocked, mixTotalGrams, mix.appliedWeight])

  const canStep1 =
    vehicleStep1Schema.safeParse(vehicle).success &&
    (painterProfiles.length === 0 || isProfileUuid(vehicle.assignedPainterId))
  const canStep2 = pieces.length > 0
  const canStep3 = !!mix.formulaId && mix.appliedWeight > 0 && ingredients.length > 0
  const mixSavedToServer = mixPersistedKey !== null && mixPersistedKey === mixStateKey
  const isPersistedMixEditSession = useMemo(() => {
    if (editingBackup !== null && orderHasPersistedMixLines(editingBackup)) return true
    if (currentDraftId !== null && editMixAuthorityLocked && ingredients.length > 0) return true
    return false
  }, [editingBackup, currentDraftId, editMixAuthorityLocked, ingredients.length])
  /** OT en edición (EDITAR / borrador persistido): sin cambios en modal → puede avanzar al paso 4. */
  const mixUnchangedEditPass = isPersistedMixEditSession && !isMixDirty
  /** Nueva OT: mezcla auto-calculada desde fórmula maestra sin ediciones en modal. */
  const mixUnchangedMasterPass = useMemo(() => {
    if (isMixDirty || editingBackup || editMixAuthorityLocked) return false
    if (!mixMasterSyncKey || ingredients.length === 0) return false
    return mixMasterSyncKey === `${mix.formulaId}:${mix.appliedWeight}`
  }, [
    isMixDirty,
    editingBackup,
    editMixAuthorityLocked,
    mixMasterSyncKey,
    mix.formulaId,
    mix.appliedWeight,
    ingredients.length,
  ])
  const mixPersistedOrEditPass = mixSavedToServer || mixUnchangedEditPass
  const mixSyncedWithServer = mixPersistedOrEditPass || mixUnchangedMasterPass
  const canSaveMix =
    canStep3 && !mixStockBlocked && !mixWeightBlocked && Boolean(organizationId && branchId)
  const canAdvanceFromStep3 =
    canStep3 && mixSyncedWithServer && !isMixDirty && !mixStockBlocked && !mixWeightBlocked
  const mixStep3BlockMessage = mixStockBlocked
    ? mixStockBlockMessage
    : mixWeightBlocked
      ? mixWeightBlockMessage
      : isMixDirty
        ? "Guarde la mezcla con el botón «Guardar Mezcla» antes de continuar."
        : !mixSyncedWithServer
          ? "Guarde la mezcla con el botón «Guardar Mezcla» antes de continuar."
          : ""

  const substituteCatalogWithStock = useMemo(
    () => paintCatalogProducts.filter((p) => p.stock > 0),
    [paintCatalogProducts]
  )

  const substituteTarget = useMemo(
    () => ingredients.find((i) => i.id === substituteIngredientId) ?? null,
    [ingredients, substituteIngredientId]
  )

  const substituteSearchResults = useMemo(() => {
    const q = substituteSearch.trim().toLowerCase()
    if (!q || !substituteIngredientId) return []
    const usedCodes = new Set(
      ingredients.map((i) => i.productCode.trim().toUpperCase()).filter(Boolean)
    )
    const originalCode = substituteTarget?.productCode.trim().toUpperCase()
    return substituteCatalogWithStock
      .filter((p) => {
        const code = p.code.trim().toUpperCase()
        if (usedCodes.has(code) && code !== originalCode) return false
        return p.code.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
      })
      .slice(0, 12)
  }, [substituteSearch, substituteIngredientId, substituteTarget, ingredients, substituteCatalogWithStock])

  const canConfirmSubstitute = useMemo(() => {
    if (!substituteTarget) return false
    const requestedGrams = parseQuantityInput(substituteGramsInput)
    if (requestedGrams <= 0) return false
    if (substituteSelection) return true
    return Math.abs(requestedGrams - substituteTarget.grams) > MIX_WEIGHT_TOLERANCE
  }, [substituteTarget, substituteGramsInput, substituteSelection])

  const openSubstituteModal = useCallback((row: MixIngredient) => {
    setSubstituteIngredientId(row.id)
    setSubstituteSearch("")
    setSubstituteSelection(null)
    setSubstituteGramsInput(numberToDecimalInput(row.grams) || (row.grams === 0 ? "0" : ""))
    setMixIngredientDuplicateWarning("")
  }, [])

  const closeSubstituteModal = useCallback(() => {
    setSubstituteIngredientId(null)
    setSubstituteSearch("")
    setSubstituteSelection(null)
    setSubstituteGramsInput("")
  }, [])

  const confirmSubstitute = useCallback(() => {
    if (!substituteIngredientId || !substituteTarget) return
    const requestedGrams = parseQuantityInput(substituteGramsInput)
    if (requestedGrams <= 0) {
      setMixIngredientDuplicateWarning("Indique una cantidad válida mayor que cero.")
      return
    }

    let next: MixIngredient[] | null = null

    if (substituteSelection) {
      if (substituteSelection.stock < requestedGrams) {
        setMixIngredientDuplicateWarning(
          `El sustituto no tiene stock suficiente. Se requieren ${formatQuantityDisplay(requestedGrams, 3)} ${substituteTarget.unit}; disponible: ${formatQuantityDisplay(substituteSelection.stock, 3)} ${substituteSelection.unit}.`
        )
        return
      }
      next = substituteIngredientInList(
        ingredients,
        substituteIngredientId,
        substituteSelection,
        inventoryItems,
        paintCatalogProducts,
        requestedGrams
      )
      if (!next) {
        setMixIngredientDuplicateWarning(
          "Ese color o insumo ya está en la mezcla. Elige otro código distinto."
        )
        return
      }
    } else {
      if (Math.abs(requestedGrams - substituteTarget.grams) <= MIX_WEIGHT_TOLERANCE) {
        closeSubstituteModal()
        return
      }
      if (substituteTarget.stock < requestedGrams) {
        setMixIngredientDuplicateWarning(
          `Stock insuficiente. Se requieren ${formatQuantityDisplay(requestedGrams, 3)} ${substituteTarget.unit}; disponible: ${formatQuantityDisplay(substituteTarget.stock, 3)} ${substituteTarget.unit}.`
        )
        return
      }
      next = updateIngredientGramsInList(ingredients, substituteIngredientId, requestedGrams)
    }

    if (!next) return
    setIngredients(next)
    setMixPersistedKey(null)
    setIsMixDirty(true)
    setMixMasterSyncKey(null)
    setMixIngredientDuplicateWarning("")
    setMixStockWarning("")
    closeSubstituteModal()
  }, [
    substituteIngredientId,
    substituteTarget,
    substituteSelection,
    substituteGramsInput,
    ingredients,
    inventoryItems,
    paintCatalogProducts,
    closeSubstituteModal,
  ])


  const addPiece = () => {
    if (!draftPiece.trim() || !draftMode) return
    const cleanPiece = draftPiece.trim()
    const qty = parsePositiveIntInput(draftPieceQtyInput, 1, 1)
    setPieces((prev) => {
      if (prev.some((p) => p.label.toLowerCase() === cleanPiece.toLowerCase())) return prev
      return [
        ...prev,
        {
          id: newId("piece"),
          label: cleanPiece,
          quantity: qty,
          mode: draftMode as WorkMode,
        },
      ]
    })
    if (!pieceHistory.some((item) => item.toLowerCase() === cleanPiece.toLowerCase())) {
      setPieceHistory((prev) => [cleanPiece, ...prev].slice(0, 50))
    }
    setDraftPiece("")
    setDraftPieceQtyInput("")
    setDraftMode("")
  }

  const commitPendingPiece = useCallback((): LineItemPiece[] => {
    const trimmed = draftPiece.trim()
    if (!trimmed || !draftMode) return pieces

    const qty = parsePositiveIntInput(draftPieceQtyInput, 1, 1)
    const exists = pieces.some((p) => p.label.toLowerCase() === trimmed.toLowerCase())
    const newPiece: LineItemPiece = {
      id: newId("piece"),
      label: trimmed,
      quantity: qty,
      mode: draftMode as WorkMode,
    }
    const next = exists ? pieces : [...pieces, newPiece]

    if (!exists) {
      setPieces(next)
      if (!pieceHistory.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
        setPieceHistory((prev) => [trimmed, ...prev].slice(0, 50))
      }
    }
    setDraftPiece("")
    setDraftPieceQtyInput("")
    setDraftMode("")
    return next
  }, [draftPiece, draftMode, draftPieceQtyInput, pieces, pieceHistory])

  const addProcessive = () => {
    const qty = parseQuantityInput(draftProcessiveQtyInput)
    if (qty <= 0) {
      setProcessiveError("Indique una cantidad válida.")
      return
    }
    const item = inventoryItems.find((inv) => inv.id === draftProcessiveId)
    if (!item) return
    const alreadyUsed = processives
      .filter((p) => p.inventoryId === item.id)
      .reduce((sum, p) => sum + p.qty, 0)
    const available = Math.max(0, item.quantity - alreadyUsed)
    if (qty > available) {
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
        qty,
        costPerUnit: item.costPerUnit,
      },
    ])
    setProcessiveError("")
    setDraftProcessiveQtyInput("")
    setDraftProcessiveId("")
  }

  const goNext = async () => {
    if (stepAdvancing || draftSaving || mixSaving) return
    if (step === 1 && !canStep1) {
      setShowStep1Errors(true)
      return
    }
    setStepAdvancing(true)
    try {
      if (step === 2) {
        const nextPieces = commitPendingPiece()
        if (nextPieces.length === 0) return
        if (organizationId && branchId && canSaveDraft) {
          try {
            await saveDraft({ pieces: nextPieces, exitToGrid: false })
          } catch {
            setDraftSaveNotice("No se pudo guardar las piezas en el borrador.")
          }
        }
      }
      if (step === 3) {
        flushWeightInputsToMix()
        if (!mix.formulaId || mix.appliedWeight <= 0) return
        if (!mixSyncedWithServer) {
          setMixStockWarning("Guarde la mezcla con el botón «Guardar Mezcla» antes de continuar.")
          return
        }
      }
      setStep((s) => Math.min(6, s + 1))
    } finally {
      setStepAdvancing(false)
    }
  }

  const confirmOrder = async () => {
    if (!allowConfirm) return
    if (!activeFormula) return

    const { realPrepared: flushedRealPrepared } = flushWeightInputsToMix()

    const wasteGate = canCloseOrderWithWaste({
      targetWeight: mix.appliedWeight,
      realPrepared: flushedRealPrepared,
      criticalWasteApproved,
    })
    if (!wasteGate.allowed) {
      setConfirmError("Aprobación de Gerente Requerida: Merma excede el 10%.")
      return
    }

    const isEditingOrder = editingBackup !== null
    const priorOrder = editingBackup
    const { assignedTo, painterName } = buildOrderAssignee(vehicle, painterProfiles, {
      userId,
      operatorId,
      priorAssignedId:
        isEditingOrder && priorOrder && isProfileUuid(priorOrder.assignedOperatorId)
          ? priorOrder.assignedOperatorId
          : undefined,
    })

    if (!assignedTo || !painterName) {
      setConfirmError("Seleccione un pintor asignado de la lista antes de confirmar.")
      return
    }

    setConfirmError(null)
    setConfirming(true)
    const resolvedOrderNum = vehicle.orderNum || `OT-${Date.now().toString().slice(-5)}`
    const mixPersistLinesForConfirm = ingredientsToMixPersistLines(ingredients)
    const lines = mergeMovementLines([
      ...mixPersistLinesForConfirm.map((l) => ({
        productCode: l.productCode,
        description: l.description,
        quantity: l.actualQty,
        unit: l.unit,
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
    // Consumo de almacén: solo al confirmar (Paso 6). Sin reservas previas en el wizard.
    const priorApproval = priorOrder?.snapshot?.criticalWasteApproval
    const prepWaste = subtract(flushedRealPrepared, mix.appliedWeight)
    const criticalWasteApproval =
      wasteGate.requiresApproval && (criticalWasteApproved || priorApproval?.approved)
        ? managerWasteApproval ?? priorApproval ?? {
            approved: true,
            approvedAt: new Date().toISOString(),
            approvedBy: userId,
            wastePct: wasteGate.wastePct,
            note: wasteApprovalNote.trim() || undefined,
          }
        : priorApproval

    const order: SavedWorkOrder = {
      id: isEditingOrder && priorOrder ? priorOrder.id : resolveWizardOrderId(editingBackup, currentDraftId),
      orderNum: resolvedOrderNum,
      company_id: organizationId,
      branchId,
      assignedOperatorId: assignedTo,
      status: "active",
      otType: vehicle.otType,
      serviceSource: vehicle.serviceSource || vehicle.client,
      advisorConsultant: vehicle.advisorConsultant,
      vehicleLabel: `${vehicle.brand} ${vehicle.line} ${vehicle.year}`.trim(),
      formulaId: activeFormula.id,
      formulaName: activeFormula.name,
      targetWeight: mix.appliedWeight,
      realPrepared: flushedRealPrepared,
      suggestedPrice: totalMaterialCost,
      mixPersistLines: mixPersistLinesForConfirm.map((l) => ({
        ...l,
        mixingRatio:
          orderSummary.lines.find(
            (sl) => sl.productCode === l.productCode && sl.description === l.description
          )?.mixingRatio ?? l.mixingRatio,
        supplyType:
          orderSummary.lines.find(
            (sl) => sl.productCode === l.productCode && sl.description === l.description
          )?.supplyType ?? l.supplyType,
      })),
      lines,
      createdAt: isEditingOrder && priorOrder ? priorOrder.createdAt : new Date().toISOString(),
      snapshot: {
        orderNum: resolvedOrderNum,
        otType: vehicle.otType,
        client: vehicle.client,
        serviceSource: vehicle.serviceSource || vehicle.client,
        advisorConsultant: vehicle.advisorConsultant,
        piramide: vehicle.piramide,
        brand: vehicle.brand,
        line: vehicle.line,
        year: vehicle.year,
        vin: optionalTextToNull(vehicle.vin) ?? undefined,
        plates: vehicle.plates,
        colorCode: vehicle.colorCode,
        colorName: vehicle.colorName,
        painter: painterName,
        toneVariant: optionalTextToNull(vehicle.toneVariant) ?? undefined,
        pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => {
          const meta = orderSummary.lines.find((l) => l.description === p.name)
          return {
            name: p.name,
            qty: p.qty,
            unit: p.unit,
            costPerUnit: p.costPerUnit,
            supplyType: meta?.supplyType ?? "COMPLEMENTARIOS_ALIADOS",
            lineSubtotal: meta?.subtotal ?? proportionalCost(p.qty, p.costPerUnit),
          }
        }),
        formulaCode: activeFormula.clientCode,
        summaryLines: orderSummary.lines,
        ...(criticalWasteApproval ? { criticalWasteApproval } : {}),
      },
    }
    let confirmedOrderId: string | undefined
    try {
      const saved = await persistJobOrder({
        organizationId,
        workshopId: branchId,
        userId,
        order,
        inventoryItems,
        inventoryLinesOut: lines.length > 0 ? lines : undefined,
        waste:
          prepWaste > 0
            ? { theoretical: mix.appliedWeight, real: flushedRealPrepared, waste: prepWaste }
            : undefined,
      })
      await syncJobOrderEvidence(
        saved.company_id,
        saved.id,
        pieces.map((p) => ({ id: p.id, label: p.label })),
        evidence,
        userId
      )
      setInventoryItems(await fetchInventoryItems(saved.company_id, branchId))
      const orders = await fetchWorkOrders(saved.company_id, branchId, userId ? { userId } : undefined)
      setSavedOrders(orders)
      setUnifiedOrders(savedOrdersToUnified(orders))
      confirmedOrderId = saved.id
    } catch (error) {
      setConfirmError(formatSupabaseError(error))
      setConfirming(false)
      return
    }
    setConfirming(false)
    setCriticalWasteApproved(false)
    setWasteApprovalNote("")
    setPieces([])
    setProcessives([])
    setEvidence({})
    setDraftPiece("")
    setDraftPieceQtyInput("")
    setDraftMode("")
    setDraftProcessiveId("")
    setDraftProcessiveQtyInput("")
    setMixStockWarning("")
    setMixIngredientDuplicateWarning("")
    closeSubstituteModal()
    setProcessiveError("")
    setStep(1)
    releaseEditMixAuthority()
    setEditingBackup(null)
    setCurrentDraftId(null)
    setWizardVisible(showCreateForm)
    setVehicle({
      ...INITIAL_VEHICLE,
    })
    const firstFormula = formulas[0]
    if (firstFormula) {
      applyMixState({
        formulaId: firstFormula.id,
        targetWeight: firstFormula.baseWeight,
        appliedWeight: firstFormula.baseWeight,
        realPrepared: firstFormula.baseWeight,
      })
      setIngredients([])
    } else {
      applyMixState({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
      setIngredients([])
    }
    onOrderConfirmed?.(confirmedOrderId)
  }

  const pieceOptions = Array.from(new Set([...pieceHistory, ...pieces.map((p) => p.label)]))

  const hideFinancialsUi = role ? !can(role, "bitacora.see_costs") : !!hideFinancials
  const readOnlyAudit = !!role && can(role, "bitacora.audit_readonly") && !can(role, "bitacora.capture")
  const allowConfirm = !role || can(role, "bitacora.confirm_order")
  const canEditCapture = !role || can(role, "bitacora.capture")
  const canOpenOrderWizard = !role || can(role, "bitacora.capture") || can(role, "bitacora.see_assigned")
  const canEditVehicle = !role || can(role, "bitacora.edit_vehicle")
  const canEditPieces = !role || can(role, "bitacora.edit_pieces") || can(role, "bitacora.capture")
  const canEditMix = !role || can(role, "bitacora.edit_mix") || can(role, "bitacora.capture")
  const draftObjectiveQtyParsed = useMemo(
    () => parseQuantityInput(draftObjectiveQtyInput),
    [draftObjectiveQtyInput]
  )
  const isActiveOrderEditSession =
    editingBackup !== null && orderUsesDatabaseMixOnly(editingBackup.status)
  const canAutoSyncMixFromFormula =
    (canEditCapture || canEditMix) &&
    editingBackup === null &&
    !editMixAuthorityLocked &&
    !isActiveOrderEditSession &&
    Boolean(mix.formulaId) &&
    mix.appliedWeight > 0

  const updateMixStockWarnings = useCallback(
    (loaded: MixIngredient[]) => {
      const shortages = ingredientsWithStockShortage(loaded)
      const missingCatalog = loaded.filter(
        (row) => !getPaintCatalogProduct(paintCatalogProducts, row.productCode)
      )
      setMixIngredientDuplicateWarning("")
      if (shortages.length > 0 || missingCatalog.length > 0) {
        const notes: string[] = []
        if (missingCatalog.length > 0) {
          notes.push(
            `${missingCatalog.length} insumo(s) sin registro en inventario (Pintura/Pigmentos).`
          )
        }
        if (shortages.length > 0) {
          const top = shortages
            .slice(0, 2)
            .map((s) => s.description)
            .join(", ")
          notes.push(`Stock insuficiente en: ${top}.`)
        }
        notes.push(
          "No puede continuar. Use el ícono de edición en cada fila con stock insuficiente para sustituir el ingrediente."
        )
        setMixStockWarning(notes.join(" "))
      } else {
        setMixStockWarning("")
      }
    },
    [paintCatalogProducts]
  )

  const syncMixFromFormulaMaster = useCallback(
    async (targetWeight: number, formulaId: string) => {
      if (editingBackup !== null || editMixAuthorityLocked || isActiveOrderEditSession) return
      if (!(canEditCapture || canEditMix)) return
      if (targetWeight <= 0 || !formulaId) return

      const syncKey = `${formulaId}:${targetWeight}`
      if (lastAutoMixSyncKeyRef.current === syncKey) return

      const active = formulas.find((f) => f.id === formulaId)
      if (!active) return

      setRecalculatingMix(true)
      try {
        const loaded = await loadIngredientsFromFormulaId(
          organizationId,
          formulaId,
          targetWeight,
          inventoryItems,
          paintCatalogProducts,
          active
        )
        lastAutoMixSyncKeyRef.current = syncKey
        setIngredients(loaded)
        setMixPersistedKey(null)
        setIsMixDirty(false)
        setMixMasterSyncKey(syncKey)
        updateMixStockWarnings(loaded)
      } catch {
        setMixStockWarning("No se pudo calcular la mezcla. Intente de nuevo.")
      } finally {
        setRecalculatingMix(false)
      }
    },
    [
      editingBackup,
      editMixAuthorityLocked,
      isActiveOrderEditSession,
      canEditCapture,
      canEditMix,
      formulas,
      organizationId,
      inventoryItems,
      paintCatalogProducts,
      updateMixStockWarnings,
    ]
  )

  useEffect(() => {
    if (step !== 3 || editingBackup || editMixAuthorityLocked || isActiveOrderEditSession) return
    if (mix.formulaId && formulas.some((f) => f.id === mix.formulaId)) return
    const match =
      resolveFormulaFromColorSelection(formulas, vehicle.colorCode, vehicle.colorName) ||
      formulas[0]
    if (!match) return
    const weight = mix.appliedWeight > 0 ? mix.appliedWeight : match.baseWeight
    applyMixState({
      formulaId: match.id,
      targetWeight: weight,
      appliedWeight: weight,
      realPrepared: weight,
    })
  }, [
    step,
    editingBackup,
    editMixAuthorityLocked,
    isActiveOrderEditSession,
    mix.formulaId,
    mix.appliedWeight,
    formulas,
    vehicle.colorCode,
    vehicle.colorName,
    applyMixState,
  ])

  const handleFormulaSelectChange = useCallback(
    (code: string, name: string) => {
      if (editingBackup !== null) return
      const match = resolveFormulaFromColorSelection(formulas, code, name)
      setVehicle((prev) => ({
        ...prev,
        colorCode: code || prev.colorCode,
        colorName: name || prev.colorName,
      }))
      if (!match) {
        setMixStockWarning("No se encontró la fórmula seleccionada. Intente de nuevo.")
        return
      }
      setMixStockWarning("")
      setMixIngredientDuplicateWarning("")
      lastAutoMixSyncKeyRef.current = ""
      setMixMasterSyncKey(null)
      setMixPersistedKey(null)
      setIsMixDirty(false)
      setIngredients([])
      const weight =
        draftObjectiveQtyParsed > 0 ? draftObjectiveQtyParsed : match.baseWeight
      applyMixState({
        formulaId: match.id,
        targetWeight: weight,
        appliedWeight: weight,
        realPrepared: weight,
      })
      void syncMixFromFormulaMaster(weight, match.id)
    },
    [editingBackup, formulas, draftObjectiveQtyParsed, applyMixState, syncMixFromFormulaMaster]
  )

  useEffect(() => {
    if (step !== 3 || !canAutoSyncMixFromFormula) return
    void syncMixFromFormulaMaster(mix.appliedWeight, mix.formulaId)
  }, [step, canAutoSyncMixFromFormula, mix.appliedWeight, mix.formulaId, syncMixFromFormulaMaster])

  useEffect(() => {
    if (step !== 3 || !canAutoSyncMixFromFormula) return
    const parsed = draftObjectiveQtyParsed
    if (parsed <= 0 || Math.abs(subtract(parsed, mix.appliedWeight)) <= 0.001) return
    const timer = window.setTimeout(() => {
      setMix((m) => ({
        ...m,
        targetWeight: parsed,
        appliedWeight: parsed,
        realPrepared: parsed,
      }))
      setDraftObjectiveQtyInput(numberToDecimalInput(parsed))
      setRealPreparedInput(numberToDecimalInput(parsed))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [
    step,
    canAutoSyncMixFromFormula,
    draftObjectiveQtyParsed,
    mix.appliedWeight,
  ])

  const canEditProcessives = !role || can(role, "bitacora.edit_processives") || can(role, "bitacora.capture")
  const canSaveDraft = canEditCapture || (role === "PINTOR" && painterLimitedSession)
  const canApproveCriticalWaste = !!role && can(role, "orders.approve_critical_waste")

  const wasteGate = useMemo(
    () =>
      canCloseOrderWithWaste({
        targetWeight: mix.appliedWeight,
        realPrepared: mix.realPrepared,
        criticalWasteApproved,
      }),
    [mix.appliedWeight, mix.realPrepared, criticalWasteApproved]
  )

  const canConfirmOrder = allowConfirm && wasteGate.allowed && !!activeFormula

  const handleWizardWasteApproval = useCallback(
    async (enabled: boolean) => {
      if (!enabled) {
        setCriticalWasteApproved(false)
        return
      }
      if (!canApproveCriticalWaste) return

      const orderId = editingBackup?.id ?? currentDraftId
      if (orderId && isUuid(orderId)) {
        setApprovingWaste(true)
        setConfirmError(null)
        try {
          const updated = await approveCriticalWaste(
            organizationId,
            branchId,
            orderId,
            userId,
            wasteApprovalNote
          )
          setEditingBackup(updated)
          setCriticalWasteApproved(true)
        } catch (e) {
          setConfirmError(e instanceof Error ? e.message : "No se pudo autorizar la merma.")
          setCriticalWasteApproved(false)
        } finally {
          setApprovingWaste(false)
        }
      } else {
        setCriticalWasteApproved(true)
      }
    },
    [
      canApproveCriticalWaste,
      editingBackup?.id,
      currentDraftId,
      organizationId,
      branchId,
      userId,
      wasteApprovalNote,
    ]
  )

  const handleManagerPinApproved = useCallback(
    async (result: { approverId: string; approverName: string; approverRole: string }) => {
      const approval: CriticalWasteApproval = {
        approved: true,
        approvedAt: new Date().toISOString(),
        approvedBy: result.approverId,
        wastePct: wasteGate.wastePct,
        note:
          wasteApprovalNote.trim() ||
          `Aprobado por ${result.approverName} (${result.approverRole})`,
      }
      setManagerWasteApproval(approval)
      setCriticalWasteApproved(true)
      setConfirmError(null)

      const orderId = editingBackup?.id ?? currentDraftId
      if (orderId && isUuid(orderId)) {
        setApprovingWaste(true)
        try {
          const updated = await approveCriticalWaste(
            organizationId,
            branchId,
            orderId,
            result.approverId,
            approval.note
          )
          setEditingBackup(updated)
        } catch {
          // La aprobación queda en estado local para confirmar en esta sesión.
        } finally {
          setApprovingWaste(false)
        }
      }
    },
    [
      wasteGate.wastePct,
      wasteApprovalNote,
      editingBackup?.id,
      currentDraftId,
      organizationId,
      branchId,
    ]
  )

  const isListMode = showOrdersPanel && !showCreateForm

  const wizardBusy = draftSaving || mixSaving || stepAdvancing || confirming || approvingWaste || cancelingEdit

  const exitWizardAfterDraftSaved = useCallback(
    (savedId?: string) => {
      evidenceLoadedKeyRef.current = null
      releaseEditMixAuthority()
      setEditingBackup(null)
      setPainterLimitedSession(false)
      setCurrentDraftId(null)
      setPieces([])
      setProcessives([])
      setEvidence({})
      setDraftPiece("")
      setDraftPieceQtyInput("")
      setDraftMode("")
      setDraftProcessiveId("")
      setDraftProcessiveQtyInput("")
      setMixStockWarning("")
      setMixIngredientDuplicateWarning("")
      closeSubstituteModal()
      setProcessiveError("")
      setShowStep1Errors(false)
      setStep(1)
      setVehicle({ ...INITIAL_VEHICLE })
      const firstFormula = formulas[0]
      if (firstFormula) {
        applyMixState({
          formulaId: firstFormula.id,
          targetWeight: firstFormula.baseWeight,
          appliedWeight: firstFormula.baseWeight,
          realPrepared: firstFormula.baseWeight,
        })
        setIngredients([])
      } else {
        applyMixState({ formulaId: "", targetWeight: 100, appliedWeight: 100, realPrepared: 100 })
        setIngredients([])
        lastAutoMixSyncKeyRef.current = ""
      }
      if (showOrdersPanel) {
        setWizardVisible(false)
      } else {
        onOrderConfirmed?.(savedId)
      }
    },
    [formulas, showOrdersPanel, onOrderConfirmed, applyMixState, closeSubstituteModal, releaseEditMixAuthority]
  )

  const saveMix = async () => {
    if (!organizationId || !branchId) {
      toast({
        variant: "destructive",
        title: "No se pudo guardar",
        description: "Sesión sin sucursal. Vuelva a iniciar sesión.",
      })
      return
    }
    if (!canSaveMix || mixSaving) return

    setMixSaving(true)
    setMixStockWarning("")
    setDraftSaveNotice(null)

    const targetWeight = parseQuantityInput(draftObjectiveQtyInput)
    const realPrepared = parseQuantityInput(realPreparedInput)
    flushWeightInputsToMix()

    if (mixStockBlocked) {
      setMixStockWarning(mixStockBlockMessage)
      setMixSaving(false)
      return
    }
    if (mixWeightBlocked) {
      setMixStockWarning(mixWeightBlockMessage)
      setMixSaving(false)
      return
    }

    const mixPersistForSave = ingredientsToMixPersistLines(ingredients)
    const mixForSave = { ...mix, targetWeight, realPrepared, appliedWeight: targetWeight }
    const { assignedTo, painterName } = buildOrderAssignee(vehicle, painterProfiles, {
      userId,
      operatorId,
      priorAssignedId:
        editingBackup && isProfileUuid(editingBackup.assignedOperatorId)
          ? editingBackup.assignedOperatorId
          : undefined,
    })
    const vehicleForPersist: VehicleWithTone = {
      ...vehicle,
      assignedPainterId: assignedTo ?? vehicle.assignedPainterId,
      painter: painterName || vehicle.painter,
    }

    const draftStatus: SavedWorkOrder["status"] =
      editingBackup?.status === "active" ? "active" : "draft"
    const stripDraftMixRows = orderUsesDatabaseMixOnly(draftStatus)

    try {
      let orderId = resolveWizardOrderId(editingBackup, currentDraftId)
      const knownOrder =
        editingBackup ??
        savedOrders.find((o) => o.id === orderId) ??
        (isProfileUuid(orderId) ? undefined : null)

      if (!isProfileUuid(orderId) || !knownOrder) {
        const draftOrderNum = vehicle.orderNum?.trim() || `BORR-${Date.now().toString().slice(-5)}`
        const skeleton: SavedWorkOrder = {
          id: orderId,
          orderNum: editingBackup?.orderNum ?? draftOrderNum,
          company_id: organizationId,
          branchId,
          assignedOperatorId: assignedTo ?? undefined,
          status: draftStatus,
          otType: vehicle.otType,
          serviceSource: vehicle.serviceSource || vehicle.client,
          advisorConsultant: vehicle.advisorConsultant,
          vehicleLabel: `${vehicle.brand} ${vehicle.line} ${vehicle.year}`.trim() || "OT borrador",
          formulaId: mixForSave.formulaId || "",
          formulaName: activeFormula?.name || "Borrador",
          targetWeight: mixForSave.appliedWeight,
          realPrepared,
          suggestedPrice: totalMaterialCost,
          lines: [],
          createdAt: new Date().toISOString(),
          snapshot: {
            orderNum: editingBackup?.orderNum ?? draftOrderNum,
            otType: vehicle.otType,
            client: vehicle.client,
            serviceSource: vehicle.serviceSource || vehicle.client,
            advisorConsultant: vehicle.advisorConsultant,
            piramide: vehicle.piramide,
            brand: vehicle.brand,
            line: vehicle.line,
            year: vehicle.year,
            vin: optionalTextToNull(vehicle.vin) ?? undefined,
            plates: vehicle.plates,
            colorCode: vehicle.colorCode,
            colorName: vehicle.colorName,
            painter: painterName || vehicle.painter,
            toneVariant: optionalTextToNull(vehicle.toneVariant) ?? undefined,
            pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
            processives: processives.map((p) => ({
              name: p.name,
              qty: p.qty,
              unit: p.unit,
              costPerUnit: p.costPerUnit,
            })),
            formulaCode: activeFormula?.clientCode || "",
          },
          draftWizard: buildDraftWizardPayload(draftStatus, {
            step,
            vehicle: { ...vehicleForPersist },
            mix: { ...mixForSave },
            pieces: pieces.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
            processives: processives.map((p) => ({
              name: p.name,
              qty: p.qty,
              unit: p.unit,
              costPerUnit: p.costPerUnit,
              inventoryId: p.inventoryId,
            })),
            mixRows: ingredientsToDraftWizardRows(ingredients),
            evidence: serializeEvidenceState(evidence),
          }),
        }
        const created = await persistJobOrder({
          organizationId,
          workshopId: branchId,
          userId,
          order: skeleton,
          inventoryItems,
          skipMixLinesUpdate: true,
        })
        orderId = created.id
        setCurrentDraftId(created.id)
      }

      await replaceJobOrderMixLines(organizationId, orderId, mixPersistForSave, {
        stripDraftMixRows,
      })

      await updateJobOrderMixMetadata(organizationId, orderId, {
        targetWeight: mixForSave.appliedWeight,
        realPrepared,
        formulaId: mixForSave.formulaId || null,
        formulaName: activeFormula?.name || null,
      })

      const orders = await fetchWorkOrders(organizationId, branchId, userId ? { userId } : undefined)
      const saved = orders.find((o) => o.id === orderId)
      if (!saved) {
        throw new Error("No se pudo verificar la mezcla guardada en el servidor.")
      }

      setSavedOrders(orders)
      setUnifiedOrders(savedOrdersToUnified(orders))
      setCurrentDraftId(saved.id)
      if (editingBackup && editingBackup.id === saved.id) {
        setEditingBackup(saved)
      }

      const reloaded = applyPersistedMixRowsFromOrder(saved, inventoryItems, paintCatalogProducts)
      setIngredients(reloaded)
      editingMixSnapshotRef.current = mixPersistForSave
      mixPersistLoadedKeyRef.current = saved.id
      setEditMixAuthorityLocked(true)
      setMixPersistedKey(buildMixPersistKey(mixForSave.appliedWeight, reloaded))
      setIsMixDirty(false)
      setMixMasterSyncKey(null)
      toast({ title: "¡Mezcla guardada con éxito!" })
    } catch (error) {
      setMixPersistedKey(null)
      toast({
        variant: "destructive",
        title: "No se pudo guardar la mezcla",
        description: formatSupabaseError(error),
      })
    } finally {
      setMixSaving(false)
    }
  }

  const saveDraft = async (overrides?: { pieces?: LineItemPiece[]; exitToGrid?: boolean }) => {
    const exitToGrid = overrides?.exitToGrid ?? true
    if (!organizationId || !branchId) {
      setDraftSaveNotice("Sesión sin sucursal. Vuelva a iniciar sesión.")
      return
    }
    setDraftSaving(true)
    setDraftSaveNotice(null)
    const targetWeight = parseQuantityInput(draftObjectiveQtyInput)
    const realPrepared = parseQuantityInput(realPreparedInput)
    flushWeightInputsToMix()
    const shouldPersistMixLines = false
    const mixPersistForSave = shouldPersistMixLines
      ? ingredientsToMixPersistLines(ingredients)
      : undefined
    const draftWizardMixRows = ingredientsToDraftWizardRows(ingredients)
    const mixForSave = { ...mix, targetWeight, realPrepared }
    const piecesForSave = overrides?.pieces ?? pieces
    const { assignedTo, painterName } = buildOrderAssignee(vehicle, painterProfiles, {
      userId,
      operatorId,
      priorAssignedId:
        editingBackup && isProfileUuid(editingBackup.assignedOperatorId)
          ? editingBackup.assignedOperatorId
          : undefined,
    })
    const vehicleForPersist: VehicleWithTone = {
      ...vehicle,
      assignedPainterId: assignedTo ?? vehicle.assignedPainterId,
      painter: painterName || vehicle.painter,
    }

    if (painterLimitedSession && editingBackup) {
      const painterOrderStatus = editingBackup.status
      const painterMixPersist = shouldPersistMixLines ? mixPersistForSave : editingBackup.mixPersistLines
      const progress: SavedWorkOrder = {
        ...editingBackup,
        assignedOperatorId: assignedTo ?? editingBackup.assignedOperatorId,
        realPrepared,
        targetWeight: mixForSave.appliedWeight,
        ...(painterMixPersist?.length
          ? {
              mixPersistLines: painterMixPersist,
              lines: movementLinesFromMixPersist(painterMixPersist),
            }
          : {}),
        draftWizard: buildDraftWizardPayload(painterOrderStatus, {
          step,
          vehicle: { ...vehicleForPersist },
          mix: { ...mixForSave },
          pieces: piecesForSave.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
          processives: processives.map((p) => ({
            name: p.name,
            qty: p.qty,
            unit: p.unit,
            costPerUnit: p.costPerUnit,
            inventoryId: p.inventoryId,
          })),
          mixRows: draftWizardMixRows,
          evidence: serializeEvidenceState(evidence),
        }),
        snapshot: {
          ...(editingBackup.snapshot ?? {
            orderNum: editingBackup.orderNum,
            otType: editingBackup.otType ?? "NORMAL",
            client: "",
            serviceSource: "",
            advisorConsultant: "",
            piramide: "",
            brand: "",
            line: "",
            year: "",
            plates: "",
            colorCode: "",
            colorName: "",
            painter: "",
            pieces: [],
            processives: [],
          }),
          processives: processives.map((p) => ({
            name: p.name,
            qty: p.qty,
            unit: p.unit,
            costPerUnit: p.costPerUnit,
          })),
          painter: painterName || editingBackup.snapshot?.painter || "",
        },
      }
      try {
        const saved = await persistJobOrder({
          organizationId,
          workshopId: branchId,
          userId,
          order: progress,
          inventoryItems,
          skipMixLinesUpdate: !shouldPersistMixLines,
        })
        await syncJobOrderEvidence(
          saved.company_id,
          saved.id,
          pieces.map((p) => ({ id: p.id, label: p.label })),
          evidence,
          userId
        )
        const orders = await fetchWorkOrders(saved.company_id, branchId, userId ? { userId } : undefined)
        setSavedOrders(orders)
        setUnifiedOrders(savedOrdersToUnified(orders))
        setDraftSaveNotice("Avance de mezcla y evidencia guardado.")
      } catch (error) {
        setDraftSaveNotice(formatSupabaseError(error))
      } finally {
        setDraftSaving(false)
      }
      return
    }

    const draftId = resolveWizardOrderId(editingBackup, currentDraftId)
    const draftOrderNum = vehicle.orderNum?.trim() || `BORR-${Date.now().toString().slice(-5)}`
    const draftStatus: SavedWorkOrder["status"] =
      editingBackup?.status === "active" ? "active" : "draft"
    const draft: SavedWorkOrder = {
      id: draftId,
      orderNum: editingBackup?.orderNum ?? draftOrderNum,
      company_id: organizationId,
      branchId,
      assignedOperatorId: assignedTo ?? undefined,
      status: draftStatus,
      otType: vehicle.otType,
      serviceSource: vehicle.serviceSource || vehicle.client,
      advisorConsultant: vehicle.advisorConsultant,
      vehicleLabel: `${vehicle.brand} ${vehicle.line} ${vehicle.year}`.trim() || "OT borrador",
      formulaId: mixForSave.formulaId || "",
      formulaName: activeFormula?.name || "Borrador",
      targetWeight: mixForSave.appliedWeight,
      realPrepared,
      suggestedPrice: totalMaterialCost,
      ...(mixPersistForSave?.length
        ? { mixPersistLines: mixPersistForSave, lines: movementLinesFromMixPersist(mixPersistForSave) }
        : { lines: editingBackup?.lines ?? [] }),
      createdAt: new Date().toISOString(),
      snapshot: {
        orderNum: draftOrderNum,
        otType: vehicle.otType,
        client: vehicle.client,
        serviceSource: vehicle.serviceSource || vehicle.client,
        advisorConsultant: vehicle.advisorConsultant,
        piramide: vehicle.piramide,
        brand: vehicle.brand,
        line: vehicle.line,
        year: vehicle.year,
        vin: optionalTextToNull(vehicle.vin) ?? undefined,
        plates: vehicle.plates,
        colorCode: vehicle.colorCode,
        colorName: vehicle.colorName,
        painter: painterName || vehicle.painter,
        toneVariant: optionalTextToNull(vehicle.toneVariant) ?? undefined,
        pieces: piecesForSave.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, costPerUnit: p.costPerUnit })),
        formulaCode: activeFormula?.clientCode || "",
      },
      draftWizard: buildDraftWizardPayload(draftStatus, {
        step,
        vehicle: { ...vehicleForPersist },
        mix: { ...mixForSave },
        pieces: piecesForSave.map((p) => ({ label: p.label, quantity: p.quantity, mode: p.mode })),
        processives: processives.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit, costPerUnit: p.costPerUnit, inventoryId: p.inventoryId })),
        mixRows: draftWizardMixRows,
        evidence: serializeEvidenceState(evidence),
      }),
    }
    try {
      const saved = await persistJobOrder({
        organizationId,
        workshopId: branchId,
        userId,
        order: draft,
        inventoryItems,
        skipMixLinesUpdate: !shouldPersistMixLines,
      })
      if (shouldPersistMixLines && mixPersistForSave?.length) {
        editingMixSnapshotRef.current = mixPersistForSave
      }
      await syncJobOrderEvidence(
        saved.company_id,
        saved.id,
        piecesForSave.map((p) => ({ id: p.id, label: p.label })),
        evidence,
        userId
      )
      const orders = await fetchWorkOrders(saved.company_id, branchId, userId ? { userId } : undefined)
      setSavedOrders(orders)
      setUnifiedOrders(savedOrdersToUnified(orders))
      if (exitToGrid) {
        setDraftSaveNotice("Borrador guardado.")
        exitWizardAfterDraftSaved(saved.id)
      } else {
        setCurrentDraftId(saved.id)
        if (shouldPersistMixLines) setEditMixAuthorityLocked(true)
      }
    } catch (error) {
      setDraftSaveNotice(formatSupabaseError(error))
    } finally {
      setDraftSaving(false)
    }
  }

  const resumeDraft = (order: SavedWorkOrder) => {
    if (order.status !== "draft") return
    const draft = order.draftWizard
    if (draft?.vehicle) {
      setVehicle({
        ...INITIAL_VEHICLE,
        ...draft.vehicle,
        painter: draft.vehicle.painter ?? INITIAL_VEHICLE.painter,
        assignedPainterId:
          isProfileUuid(order.assignedOperatorId)
            ? order.assignedOperatorId
            : isProfileUuid(draft.vehicle?.assignedPainterId)
              ? draft.vehicle.assignedPainterId
              : undefined,
      })
    }
    if (draft?.mix) {
      applyMixState({
        formulaId: draft.mix.formulaId ?? "",
        targetWeight: draft.mix.targetWeight ?? 100,
        appliedWeight: draft.mix.appliedWeight ?? 100,
        realPrepared: draft.mix.realPrepared ?? 100,
      })
    }
    setPieces(
      (draft?.pieces?.length ? draft.pieces : order.snapshot?.pieces ?? []).map((p, i) => ({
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
    const hasPersisted = orderHasPersistedMixLines(order)
    editingOrderMixLockRef.current = order.id
    editingMixSnapshotRef.current = backupMixLinesFromOrder(order) ?? null
    if (hasPersisted) {
      loadPersistedIngredients(order)
      setEditMixAuthorityLocked(true)
    }
    const restoredEvidence = deserializeEvidenceState(draft?.evidence)
    setEvidence(restoredEvidence)
    void hydrateEvidencePreviewUrls(restoredEvidence).then(setEvidence)
    setStep(1)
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
      const unified = unifiedOrders.find((o) => o.id === orderId || o.orderNum === orderId)
      if (!unified) return false
      const formulaFromUnified =
        formulas.find((f) => f.clientCode.toLowerCase() === (unified.formulaCode || "").toLowerCase()) ||
        formulas.find((f) => f.name.toLowerCase() === (unified.formulaName || "").toLowerCase()) ||
        formulas.find((f) => f.color.toLowerCase() === (unified.colorName || "").toLowerCase()) ||
        formulas[0] ||
        null
      const saved = savedOrders.find((o) => o.id === unified.id)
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
        assignedPainterId: saved?.assignedOperatorId,
        vehicleSize: "Compacto",
        toneVariant: unified.toneVariant || "",
      })
      applyMixState({
        formulaId: formulaFromUnified?.id ?? "",
        targetWeight: formulaFromUnified?.baseWeight ?? 100,
        appliedWeight: formulaFromUnified?.baseWeight ?? 100,
        realPrepared: formulaFromUnified?.baseWeight ?? 100,
      })
      setIngredients([])
      setPieces([])
      setProcessives([])
      setEvidence({})
      setStep(1)
      setEditingBackup(null)
      setCurrentDraftId(null)
      releaseEditMixAuthority()
      setShowStep1Errors(false)
      setMixStockWarning("")
      setMixIngredientDuplicateWarning("")
      setProcessiveError("")
      setWizardVisible(true)
      return true
    },
    [unifiedOrders, formulas, savedOrders, releaseEditMixAuthority]
  )

  useEffect(() => {
    if (!wizardVisible) return
    gridEditInFlightRef.current = false
    setGridEditLoadingId(null)
  }, [wizardVisible])

  const onUnifiedGridEdit = useCallback(
    async (id: string) => {
      if (gridEditInFlightRef.current) return
      gridEditInFlightRef.current = true
      setGridEditLoadingId(id)
      setDraftSaveNotice(null)
      try {
        if (role === "PINTOR") {
          const so = savedOrders.find((o) => o.id === id)
          if (so) openPainterWorkSession(so)
          return
        }
        if (!canEditCapture) return
        const so =
          savedOrders.find((s) => s.orderNum === id || s.id === id) ??
          (editingBackup && (editingBackup.id === id || editingBackup.orderNum === id)
            ? editingBackup
            : undefined)
        if (!so) {
          openUnifiedOrder(id)
          return
        }
        if (so.status === "completed" || so.status === "cancelled") return
        if (so.status === "active") {
          setEditMixAuthorityLocked(true)
          editingOrderMixLockRef.current = so.id
          await beginBitacoraEdit(so)
        }
        if (so.status === "draft") resumeDraft(so)
      } catch (error) {
        setDraftSaveNotice(formatSupabaseError(error))
      } finally {
        gridEditInFlightRef.current = false
        setGridEditLoadingId(null)
      }
    },
    [
      role,
      savedOrders,
      editingBackup,
      canEditCapture,
      openPainterWorkSession,
      openUnifiedOrder,
      beginBitacoraEdit,
      resumeDraft,
      paintCatalogProducts,
    ]
  )

  const autoOpenedOrderRef = useRef<string>("")
  useEffect(() => {
    if (!initialOrderId || !canOpenOrderWizard) return
    if (autoOpenedOrderRef.current === initialOrderId) return
    const saved = savedOrders.find((o) => o.id === initialOrderId || o.orderNum === initialOrderId)
    if (saved) {
      autoOpenedOrderRef.current = initialOrderId
      if (saved.status === "draft") {
        resumeDraft(saved)
        return
      }
      if (saved.status === "active") {
        if (role === "PINTOR") {
          openPainterWorkSession(saved)
        } else {
          void beginBitacoraEdit(saved).catch((error) => {
            setDraftSaveNotice(formatSupabaseError(error))
          })
        }
        return
      }
    }

    // Fallback: OT del dashboard unificado.
    if (openUnifiedOrder(initialOrderId)) {
      autoOpenedOrderRef.current = initialOrderId
    }
  }, [initialOrderId, savedOrders, beginBitacoraEdit, resumeDraft, openUnifiedOrder, canOpenOrderWizard, role, openPainterWorkSession])

  const wasteGrams = Math.max(0, subtract(mix.realPrepared, mix.appliedWeight))
  const cards = useMemo(() => {
    if (step === 3 && hideFinancialsUi) {
      return [
        { label: t("formulas.proportionalCost"), value: formatMoneyDisplay(mixMaterialCost) },
        { label: "Mezcla objetivo", value: `${formatQuantityDisplay(mix.appliedWeight, 3)} g` },
        { label: "Real preparado", value: `${formatQuantityDisplay(mix.realPrepared, 3)} g` },
        { label: "Merma", value: `${formatQuantityDisplay(wasteGrams, 3)} g` },
      ]
    }
    if (hideFinancialsUi)
      return [
        { label: "Mezcla objetivo", value: `${formatQuantityDisplay(mix.appliedWeight, 3)} g` },
        { label: "Real preparado", value: `${formatQuantityDisplay(mix.realPrepared, 3)} g` },
        { label: "Merma", value: `${formatQuantityDisplay(wasteGrams, 3)} g` },
      ]
    return [
      { label: "Costo mezcla", value: formatMoneyDisplay(mixMaterialCost) },
      { label: "Costo procesivos", value: formatMoneyDisplay(processiveCost) },
      { label: "Costo material", value: formatMoneyDisplay(totalMaterialCost) },
      { label: "Merma", value: `${formatQuantityDisplay(wasteGrams, 3)} g` },
    ]
  }, [
    step,
    hideFinancialsUi,
    t,
    mix.appliedWeight,
    mix.realPrepared,
    mixMaterialCost,
    processiveCost,
    totalMaterialCost,
    wasteGrams,
  ])

  if (readOnlyAudit && role) {
    return (
      <div className="p-4 md:p-6 space-y-4 font-inter">
        <div>
          <h2 className="text-xl font-bold text-foreground">
            {role === "DISTRIBUIDOR"
              ? "Bitácora · Modo consulta"
              : role === "VISOR"
                ? "Bitácora · Visor"
                : "Bitácora · Auditoría"}
          </h2>
          <p className="text-sm text-muted-foreground max-w-2xl">
            {role === "DISTRIBUIDOR"
              ? "Vista de solo lectura de las órdenes de la sede. No puede crear, editar ni confirmar OT desde este perfil."
              : role === "VISOR"
                ? "Consulta de órdenes activas y cerradas. Puede buscar, filtrar e imprimir/exportar reportes PDF. No puede crear ni editar OT, confirmar mezclas ni gestionar colaboradores."
                : "Vista de solo lectura para supervisión. No se crean ni confirman OT desde este perfil; el inventario físico lo concilia el Administrador de almacén."}
          </p>
          {listSearchQuery && (
            <p className="text-sm text-muted-foreground mt-2">
              {tParams("header.searchFilteredLabel", { query: listSearchQuery })}
            </p>
          )}
        </div>
        <ActiveOrdersGrid
          title="OT en Sucursal"
          orders={filterUnifiedOrdersByQuery(unifiedOrders, listSearchQuery)}
          onEdit={() => {}}
          canEditOt={false}
          hideCost={!can(role, "bitacora.see_costs")}
          organizationId={organizationId}
          userId={userId}
        />
        <OrderCloseGovernancePanel
          organizationId={organizationId}
          workshopId={branchId}
          userId={userId}
          role={role}
          orders={savedOrders}
          onOrdersChanged={() => {
            void reloadBranchData()
          }}
        />
      </div>
    )
  }

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 font-inter max-w-[100vw] overflow-x-hidden">
      {isListMode && !wizardVisible ? (
        <div>
          <h2 className="text-xl font-bold text-foreground">{t("header.bitacoraTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("header.bitacoraSubtitle")}</p>
        </div>
      ) : wizardVisible ? (
        <div>
          <h2 className="text-xl font-bold text-foreground">
            {editingBackup ? t("wizard.editWorkOrder") : t("wizard.newWorkOrder")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {editingBackup ? t("wizard.editSubtitle") : t("wizard.flowSubtitle")}
          </p>
        </div>
      ) : null}

      {showOrdersPanel && (isAssignedOperator || role === "DISTRIBUIDOR") && !wizardVisible && (
        <>
          {draftSaveNotice && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
              {draftSaveNotice}
            </div>
          )}
          {listSearchQuery && (
            <p className="text-sm text-muted-foreground">
              {tParams("header.searchFilteredLabel", { query: listSearchQuery })}
            </p>
          )}
          <ActiveOrdersGrid
            title={t("wizard.gridDistTitle")}
            orders={listGridOrders}
            onEdit={(id) => void onUnifiedGridEdit(id)}
            canEditOt={canEditCapture || role === "PINTOR"}
            hideCost={hideFinancialsUi}
            organizationId={organizationId}
            userId={userId}
            editLoadingOrderId={gridEditLoadingId}
          />
        </>
      )}

      {wizardVisible && editingBackup && (
        <div className="sticky top-0 z-20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-sky-500/40 bg-sky-50/90 dark:bg-sky-950/30 px-4 py-3 text-sm shadow-sm">
          <p className="text-sky-950 dark:text-sky-100">
            <strong>{t("wizard.editActive")}</strong>{" "}
            <span className="font-mono">{editingBackup.orderNum}</span>. {t("wizard.editActiveBody")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("shrink-0", ACTION_PRESS_CLASS)}
            disabled={wizardBusy}
            onClick={() => void cancelBitacoraEdit()}
          >
            {cancelingEdit ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Procesando…
              </>
            ) : (
              t("buttons.cancelEdit")
            )}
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
                  painterLocked={!canEditVehicle}
                  painterProfiles={painterProfiles}
                  readOnly={!canEditVehicle}
                  organizationId={organizationId}
                  branchId={branchId}
                />
              )}

              {step === 2 && (
                <div className="mx-auto w-full max-w-3xl space-y-4">
                  <p className="text-sm text-muted-foreground text-center">
                    {canEditPieces ? t("wizard.piecesHint") : "Piezas asignadas a la OT (solo lectura)."}
                  </p>
                  {canEditPieces && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 md:items-end">
                    <div className="md:col-span-6">
                      <Combobox label={t("wizard.piece")} value={draftPiece} onChange={setDraftPiece} options={pieceOptions} placeholder={t("wizard.piecePlaceholder")} allowCustom />
                    </div>
                    <div className="md:col-span-2 space-y-1.5">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.quantity")}</Label>
                      <Input
                        type="text"
                        inputMode="numeric"
                        value={draftPieceQtyInput}
                        onChange={(e) => setDraftPieceQtyInput(sanitizeIntegerTyping(e.target.value))}
                        onBlur={commitDraftPieceQtyInput}
                        placeholder="1"
                      />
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
                  )}
                  <div className="rounded-xl border border-border divide-y divide-border bg-secondary/20">
                    {pieces.map((p) => (
                      <div key={p.id} className="px-3 py-2.5 flex items-center justify-between">
                        <span className="text-sm font-medium">{p.label} - {p.quantity}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{STEP_MODE_LABEL[p.mode]}</Badge>
                          {canEditPieces && (
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => setPieces((prev) => prev.filter((x) => x.id !== p.id))}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("wizard.formula")}</Label>
                      <select
                        value={`${vehicle.colorCode || ""}||${vehicle.colorName || ""}`}
                        disabled={!canEditCapture || editingBackup !== null}
                        onChange={(e) => {
                          const [code, name] = e.target.value.split("||")
                          handleFormulaSelectChange(code ?? "", name ?? "")
                        }}
                        className="w-full min-h-11 rounded-lg border border-border bg-card px-3 text-sm disabled:bg-muted/50 disabled:cursor-not-allowed"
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
                      <Input
                        type="text"
                        inputMode="decimal"
                        readOnly={!canEditCapture}
                        value={draftObjectiveQtyInput}
                        onChange={(e) => setDraftObjectiveQtyInput(sanitizeDecimalTyping(e.target.value))}
                        onBlur={commitTargetWeightInput}
                        className={!canEditCapture ? "bg-muted/50" : undefined}
                      />
                    </div>
                  </div>
                  {recalculatingMix && (
                    <p className="text-xs text-muted-foreground flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      Calculando ingredientes para {formatQuantityDisplay(mix.appliedWeight, 3)} g…
                    </p>
                  )}
                  {(mixStockWarning || mixStockBlocked) && (
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/80 p-2.5 text-xs text-amber-900">
                      {mixStockWarning || mixStockBlockMessage}
                    </div>
                  )}
                  {mixIngredientDuplicateWarning && (
                    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{mixIngredientDuplicateWarning}</div>
                  )}
                  {mixWeightMismatch && (
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/80 p-2.5 text-xs text-amber-900">
                      La suma de ingredientes ({formatQuantityDisplay(mixTotalGrams, 3)} g) no coincide con el
                      peso objetivo ({formatQuantityDisplay(mix.appliedWeight, 3)} g).
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-border">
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
                          {canEditMix && (
                            <th className="w-12 px-2 py-2 text-center text-[11px] uppercase text-muted-foreground">Editar</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {ingredients.map((i, idx) => (
                          <tr
                            key={i.id}
                            className={cn(
                              idx % 2 ? "bg-secondary/20" : "bg-card",
                              "border-b border-border/50",
                              i.grams > i.stock && "bg-amber-50/60"
                            )}
                          >
                            <td className="px-3 py-2 font-mono text-xs">{i.productCode}</td>
                            <td className="px-3 py-2 text-muted-foreground max-w-[260px]">{i.description}</td>
                            <MixIngredientStockCell ingredient={i} />
                            <td className="px-3 py-2 text-right font-bold text-primary tabular-nums">
                              {formatQuantityDisplay(i.grams, 3)} {i.unit}
                            </td>
                            {!hideFinancialsUi && (
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatMoneyDisplay(proportionalCost(i.grams, i.costPerUnit))}
                              </td>
                            )}
                            {canEditMix && (
                              <td className="px-2 py-2 text-center">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className={cn(
                                    "h-8 w-8 focus:outline-none focus:ring-0 focus-visible:ring-0 outline-none select-none",
                                    i.grams > i.stock
                                      ? "text-amber-700 hover:text-amber-900 hover:bg-amber-100"
                                      : "text-muted-foreground hover:text-foreground"
                                  )}
                                  onClick={() => openSubstituteModal(i)}
                                  title="Sustituir ingrediente"
                                >
                                  <Edit2 className="w-4 h-4 focus:outline-none focus:ring-0 outline-none select-none pointer-events-none" />
                                </Button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3">
                    <Button
                      type="button"
                      size="lg"
                      className={cn(
                        "min-w-[180px]",
                        mixPersistedOrEditPass && !isMixDirty
                          ? "bg-emerald-600 hover:bg-emerald-600 text-white cursor-default"
                          : "bg-primary hover:bg-primary/90",
                        ACTION_PRESS_CLASS
                      )}
                      onClick={() => void saveMix()}
                      disabled={
                        mixSaving ||
                        wizardBusy ||
                        (mixPersistedOrEditPass && !isMixDirty) ||
                        !canSaveMix ||
                        !isMixDirty
                      }
                      title={
                        mixPersistedOrEditPass && !isMixDirty
                          ? undefined
                          : !canSaveMix && mixWeightBlocked
                            ? mixWeightBlockMessage
                            : !canSaveMix && mixStockBlocked
                              ? mixStockBlockMessage
                              : !isMixDirty
                                ? "Edite un ingrediente en el modal para habilitar el guardado"
                                : undefined
                      }
                    >
                      {mixSaving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Guardando...
                        </>
                      ) : (
                        <>
                          {mixPersistedOrEditPass && !isMixDirty && <Check className="w-4 h-4" />}
                          GUARDAR MEZCLA
                        </>
                      )}
                    </Button>
                  </div>

                  <Dialog
                    open={substituteIngredientId !== null}
                    onOpenChange={(open) => {
                      if (!open) closeSubstituteModal()
                    }}
                  >
                    <DialogContent className="sm:max-w-md" showCloseButton>
                      <DialogHeader>
                        <DialogTitle>
                          Sustituir ingrediente: {substituteTarget?.description ?? "—"}
                        </DialogTitle>
                      </DialogHeader>
                      <div className="space-y-3 py-1">
                        <div className="space-y-1.5">
                          <Label htmlFor="mix-substitute-search" className="text-xs text-muted-foreground">
                            Buscar sustituto con stock (Pintura / Pigmentos)
                          </Label>
                          <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                            <Input
                              id="mix-substitute-search"
                              autoFocus
                              className="pl-9"
                              value={substituteSearch}
                              onChange={(e) => {
                                setSubstituteSearch(e.target.value)
                                setSubstituteSelection(null)
                              }}
                              placeholder="Código o nombre"
                            />
                          </div>
                        </div>
                        {substituteSelection ? (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                            <span className="font-mono text-xs text-muted-foreground">{substituteSelection.code}</span>
                            {" · "}
                            {substituteSelection.description}
                            <span className="block text-xs text-muted-foreground mt-1">
                              Stock: {formatQuantityDisplay(substituteSelection.stock, 3)} {substituteSelection.unit}
                            </span>
                          </div>
                        ) : substituteSearch.trim().length > 0 ? (
                          <div className="rounded-lg border border-border bg-card divide-y divide-border max-h-48 overflow-y-auto">
                            {substituteSearchResults.length === 0 ? (
                              <p className="px-3 py-3 text-sm text-muted-foreground">
                                Sin resultados con stock en esta sede.
                              </p>
                            ) : (
                              substituteSearchResults.map((product) => (
                                <button
                                  key={product.inventoryItemId}
                                  type="button"
                                  className="w-full text-left px-3 py-2.5 text-sm hover:bg-secondary/60 flex items-center justify-between gap-2"
                                  onClick={() => {
                                    setSubstituteSelection(product)
                                    setSubstituteSearch("")
                                    setMixIngredientDuplicateWarning("")
                                  }}
                                >
                                  <span>
                                    <span className="font-mono text-xs text-muted-foreground">{product.code}</span>
                                    {" · "}
                                    {product.description}
                                  </span>
                                  <span className="text-xs tabular-nums shrink-0">
                                    {formatQuantityDisplay(product.stock, 3)} {product.unit}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        ) : null}
                        {substituteTarget && (
                          <div className="space-y-1.5">
                            <Label htmlFor="mix-substitute-grams" className="text-xs text-muted-foreground">
                              Cantidad (g)
                            </Label>
                            <Input
                              id="mix-substitute-grams"
                              type="text"
                              inputMode="decimal"
                              step="0.000001"
                              value={substituteGramsInput}
                              onChange={(e) => setSubstituteGramsInput(sanitizeDecimalTyping(e.target.value))}
                              placeholder="0"
                            />
                          </div>
                        )}
                        {mixIngredientDuplicateWarning && (
                          <p className="text-sm text-red-700">{mixIngredientDuplicateWarning}</p>
                        )}
                      </div>
                      <DialogFooter className="flex flex-row flex-nowrap items-center justify-end gap-1.5 sm:gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 text-xs shrink-0"
                          onClick={closeSubstituteModal}
                        >
                          {t("buttons.cancel")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 px-2.5 text-xs shrink-0"
                          onClick={confirmSubstitute}
                          disabled={!canConfirmSubstitute}
                        >
                          Confirmar Sustitución
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>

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
                      <Input
                        type="text"
                        inputMode="decimal"
                        readOnly={!canEditMix}
                        value={realPreparedInput}
                        onChange={(e) => setRealPreparedInput(sanitizeDecimalTyping(e.target.value))}
                        onBlur={commitRealPreparedInput}
                        className={!canEditMix ? "bg-muted/50" : undefined}
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    {canEditProcessives
                      ? `Selecciona procesivos (lijas, thinner, esponjas, etc.)${hideFinancialsUi ? " e indica solo cantidades." : " para sumarlos al costo material."}`
                      : "Procesivos registrados en la OT (solo lectura)."}
                  </p>
                  {canEditProcessives && (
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
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={draftProcessiveQtyInput}
                        onChange={(e) => setDraftProcessiveQtyInput(sanitizeDecimalTyping(e.target.value))}
                        onBlur={commitDraftProcessiveQtyInput}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Button onClick={addProcessive} className="w-full">{t("buttons.add")}</Button>
                    </div>
                  </div>
                  )}
                  {processiveError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">{processiveError}</div>
                  )}
                  <div className="rounded-xl border border-border divide-y divide-border bg-secondary/20">
                    {processives.map((item) => (
                      <div key={item.id} className="px-3 py-2.5 flex items-center justify-between">
                        <span className="text-sm font-medium">{item.name} - {item.qty} {item.unit}</span>
                        <div className="flex items-center gap-2">
                          {!hideFinancialsUi && <Badge variant="outline">{formatMoneyDisplay(proportionalCost(item.qty, item.costPerUnit))}</Badge>}
                          {canEditProcessives && (
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => setProcessives((prev) => prev.filter((x) => x.id !== item.id))}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                          )}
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
                      role === "BITACORISTA" || role === "PINTOR"
                        ? "border-violet-500 bg-gradient-to-br from-violet-50 to-background shadow-lg shadow-violet-500/15"
                        : "border-blue-200 bg-blue-50"
                    )}
                  >
                    <p className="text-lg md:text-xl font-bold text-foreground">Cargar fotos de evidencia</p>
                    {evidenceLoading && (
                      <p className="text-xs text-muted-foreground flex items-center justify-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Sincronizando fotos guardadas en el servidor…
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {pieces.map((p) => {
                      const st = normalizePieceEvidence(evidence[p.id])
                      return (
                        <div key={p.id} className="rounded-lg border border-border p-3 bg-card">
                          <p className="text-sm font-semibold">{p.label}</p>
                          <div className="grid grid-cols-2 gap-2 mt-2">
                            {(["before", "after"] as const).map((k) => (
                              <EvidencePhotoUpload
                                key={k}
                                pieceLabel={p.label}
                                slot={k}
                                slotState={st[k]}
                                emphasized={role === "BITACORISTA" || role === "PINTOR"}
                                disabled={!canUploadEvidence || evidenceLoading}
                                onSelectFile={(file) => {
                                  void handleEvidenceUpload(p.id, k, file)
                                }}
                                onDelete={() => {
                                  void handleEvidenceDelete(p.id, k)
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {step === 6 && confirmError ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
                  {confirmError}
                </div>
              ) : null}

              {step === 6 && (
                <div className="space-y-4">
                  <Card className="border-border">
                    <CardContent className="pt-4 space-y-3">
                      <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">{t("wizard.technicalSummary")}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                        <p><strong>Orden:</strong> {vehicle.orderNum} · {vehicle.brand} {vehicle.line} {vehicle.year}</p>
                        <p><strong>Tipo OT:</strong> {JOB_ORDER_TYPE_OPTIONS.find((o) => o.value === vehicle.otType)?.label}</p>
                        <p><strong>Fuente:</strong> {vehicle.serviceSource || vehicle.client}</p>
                        <p><strong>Asesor:</strong> {vehicle.advisorConsultant || "—"}</p>
                        <p><strong>Fórmula:</strong> {activeFormula?.name ?? "N/A"}</p>
                        <p><strong>Peso:</strong> Objetivo {formatQuantityDisplay(mix.appliedWeight, 3)} g · Real {formatQuantityDisplay(mix.realPrepared, 3)} g</p>
                      </div>

                      {wasteGate.requiresApproval && (
                        <div
                          className={cn(
                            "rounded-lg border px-4 py-3 space-y-3",
                            wasteGate.allowed ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"
                          )}
                        >
                          <div className="flex items-start gap-2 text-sm">
                            <AlertTriangle
                              className={cn(
                                "w-4 h-4 shrink-0 mt-0.5",
                                wasteGate.allowed ? "text-amber-600" : "text-red-600"
                              )}
                            />
                            <div>
                              <p
                                className={cn(
                                  "font-semibold",
                                  wasteGate.allowed ? "text-amber-800" : "text-red-800"
                                )}
                              >
                                Merma de preparación: {wasteGate.wastePct.toFixed(1)}% (umbral{" "}
                                {CRITICAL_WASTE_THRESHOLD_PCT}%)
                              </p>
                              {!wasteGate.allowed && (
                                <p className="text-red-700 text-xs mt-1">
                                  Aprobación de Gerente Requerida: Merma excede el 10%.
                                </p>
                              )}
                            </div>
                          </div>

                          {canApproveCriticalWaste && !wasteGate.allowed && (
                            <div className="space-y-2 rounded-lg border border-border bg-card/80 p-3">
                              <div className="flex items-center justify-between gap-3">
                                <Label htmlFor="wizard-waste-approve" className="text-sm font-medium">
                                  Autorizar Merma Crítica
                                </Label>
                                <Switch
                                  id="wizard-waste-approve"
                                  disabled={approvingWaste}
                                  checked={criticalWasteApproved}
                                  onCheckedChange={(checked) => void handleWizardWasteApproval(checked)}
                                />
                              </div>
                              <Input
                                placeholder="Motivo / observación (opcional)"
                                value={wasteApprovalNote}
                                onChange={(e) => setWasteApprovalNote(e.target.value)}
                                className="text-sm"
                              />
                            </div>
                          )}

                          {!canApproveCriticalWaste && !wasteGate.allowed && (
                            <div className="space-y-2 rounded-lg border border-border bg-card/80 p-3">
                              {criticalWasteApproved && managerWasteApproval ? (
                                <p className="text-xs text-emerald-700 font-medium">
                                  Merma autorizada. Firmó la aprobación el perfil autorizado.
                                </p>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  className={cn(
                                    "w-full sm:w-auto border-amber-400 text-amber-900 hover:bg-amber-50",
                                    ACTION_PRESS_CLASS
                                  )}
                                  disabled={wizardBusy}
                                  onClick={() => setManagerPinModalOpen(true)}
                                >
                                  {approvingWaste ? (
                                    <>
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                      Procesando…
                                    </>
                                  ) : (
                                    "Aprobación del Gerente (Introducir PIN)"
                                  )}
                                </Button>
                              )}
                              <Input
                                placeholder="Motivo / observación (opcional)"
                                value={wasteApprovalNote}
                                onChange={(e) => setWasteApprovalNote(e.target.value)}
                                className="text-sm"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      <div className="overflow-x-auto rounded-lg border border-border">
                        <table className="w-full text-sm min-w-[900px]">
                          <thead className="bg-secondary/60">
                            <tr className="border-b border-border">
                              <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Código</th>
                              <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">Descripción</th>
                              <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Cantidad</th>
                              <th className="text-center px-3 py-2 text-[11px] uppercase text-muted-foreground">Ratio mezcla</th>
                              {!hideFinancialsUi && (
                                <>
                                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Costo unit.</th>
                                  <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">Subtotal</th>
                                </>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {orderSummary.lines.map((line, idx) => (
                              <tr key={`${line.productCode}-${idx}`} className={cn(idx % 2 ? "bg-secondary/15" : "bg-card", "border-b border-border/50")}>
                                <td className="px-3 py-2 font-mono text-xs">{line.productCode}</td>
                                <td className="px-3 py-2">{line.description}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatQuantityDisplay(line.quantity, 3)} {line.unit}</td>
                                <td className="px-3 py-2 text-center text-xs">{line.mixingRatio}</td>
                                {!hideFinancialsUi && (
                                  <>
                                    <td className="px-3 py-2 text-right tabular-nums">{formatMoneyDisplay(line.unitCost)}</td>
                                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatMoneyDisplay(line.subtotal)}</td>
                                  </>
                                )}
                              </tr>
                            ))}
                          </tbody>
                          {!hideFinancialsUi && (
                            <tfoot>
                              <tr className="border-t border-border bg-primary/5">
                                <td colSpan={5} className="px-3 py-2 text-right font-semibold text-sm">Total Pintura</td>
                                <td className="px-3 py-2 text-right font-bold text-primary tabular-nums">{formatMoneyDisplay(orderSummary.principalTotal)}</td>
                              </tr>
                              <tr className="bg-secondary/30">
                                <td colSpan={5} className="px-3 py-2 text-right font-semibold text-sm">Total Complementarios</td>
                                <td className="px-3 py-2 text-right font-bold tabular-nums">{formatMoneyDisplay(orderSummary.auxiliaryTotal)}</td>
                              </tr>
                              <tr className="bg-card border-t border-border">
                                <td colSpan={5} className="px-3 py-2 text-right font-semibold text-sm">Total material</td>
                                <td className="px-3 py-2 text-right font-bold tabular-nums">{formatMoneyDisplay(orderSummary.grandTotal)}</td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </CardContent>
            <div className="px-6 pb-6 pt-4 border-t border-border mt-6 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="ghost"
                  disabled={step === 1 || wizardBusy}
                  className={ACTION_PRESS_CLASS}
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                >
                  <ChevronLeft className="w-4 h-4 mr-1" />
                  {t("buttons.previous")}
                </Button>
                {editingBackup && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={ACTION_PRESS_CLASS}
                    disabled={wizardBusy}
                    onClick={() => void cancelBitacoraEdit()}
                  >
                    {cancelingEdit ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Procesando…
                      </>
                    ) : (
                      t("buttons.cancelEdit")
                    )}
                  </Button>
                )}
              </div>
              <span className="text-xs text-muted-foreground">{tParams("wizard.stepOf", { current: step, total: 6 })}</span>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {draftSaveNotice ? (
                  <span className="text-xs text-muted-foreground mr-1">{draftSaveNotice}</span>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className={ACTION_PRESS_CLASS}
                  onClick={() => void saveDraft()}
                  disabled={!canSaveDraft || wizardBusy}
                >
                  {draftSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Procesando…
                    </>
                  ) : (
                    painterLimitedSession ? "Guardar avance" : t("buttons.saveDraft")
                  )}
                </Button>
                {step < 6 ? (
                  <Button
                    className={ACTION_PRESS_CLASS}
                    onClick={() => void goNext()}
                    disabled={
                      wizardBusy ||
                      (step === 1 && !canStep1) ||
                      (step === 2 && !canStep2) ||
                      (step === 3 && !canAdvanceFromStep3)
                    }
                    title={step === 3 && !canAdvanceFromStep3 ? mixStep3BlockMessage : undefined}
                  >
                    {stepAdvancing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Procesando…
                      </>
                    ) : (
                      <>
                        {t("buttons.next")} <ChevronRight className="w-4 h-4 ml-1" />
                      </>
                    )}
                  </Button>
                ) : (
                  <>
                    {!wasteGate.allowed && !criticalWasteApproved && allowConfirm ? (
                      <Button
                        type="button"
                        variant="outline"
                        className={cn("border-amber-400 text-amber-900 hover:bg-amber-50", ACTION_PRESS_CLASS)}
                        disabled={wizardBusy}
                        onClick={() => setManagerPinModalOpen(true)}
                      >
                        {approvingWaste ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Procesando…
                          </>
                        ) : (
                          "Aprobación del Gerente (Introducir PIN)"
                        )}
                      </Button>
                    ) : null}
                    {!wasteGate.allowed && !criticalWasteApproved && allowConfirm ? (
                      <span className="text-xs text-red-700 font-medium max-w-xs text-right">
                        Aprobación de Gerente Requerida: Merma excede el 10%.
                      </span>
                    ) : null}
                    <Button
                      onClick={() => void confirmOrder()}
                      disabled={!canConfirmOrder || wizardBusy}
                      title={
                        !allowConfirm
                          ? t("wizard.confirmNoPermission")
                          : !wasteGate.allowed
                            ? "Aprobación de Gerente Requerida: Merma excede el 10%."
                            : undefined
                      }
                      className={cn(
                        "text-white disabled:opacity-50",
                        ACTION_PRESS_CLASS,
                        canConfirmOrder
                          ? "bg-emerald-600 hover:bg-emerald-700"
                          : "bg-muted text-muted-foreground hover:bg-muted cursor-not-allowed"
                      )}
                    >
                      {confirming ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Procesando…
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 mr-1" />
                          {t("buttons.confirm")}
                        </>
                      )}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </Card>
        </div>
        {(step === 3 || (step === 4 && !hideFinancialsUi)) && (
          <div className="w-full lg:basis-2/5 lg:max-w-xs shrink-0 mt-2">
            <Card className="border-border">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-primary" />
                  {step === 3 ? t("formulas.proportionalCost") : t("wizard.materialCalculator")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {step === 3 ? (
                  <>
                    <p className="text-xs text-muted-foreground">{t("wizard.mixCost")}</p>
                    <p className="text-3xl font-bold text-primary">{formatMoneyDisplay(mixMaterialCost)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {activeFormula ? formulaMasterDisplayName(activeFormula) : vehicle.colorName || "—"} ·{" "}
                      {formatQuantityDisplay(mix.appliedWeight, 3)} g objetivo
                    </p>
                    {!hideFinancialsUi && (
                      <>
                        <p className="text-xs text-muted-foreground pt-2">Costo procesivos</p>
                        <p className="text-lg font-semibold text-foreground">{formatMoneyDisplay(processiveCost)}</p>
                        <p className="text-xs text-muted-foreground">Costo material total</p>
                        <p className="text-2xl font-bold text-primary">{formatMoneyDisplay(totalMaterialCost)}</p>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">{t("wizard.mixCost")}</p>
                    <p className="text-lg font-bold text-foreground">{formatMoneyDisplay(mixMaterialCost)}</p>
                    <p className="text-xs text-muted-foreground">Costo procesivos</p>
                    <p className="text-lg font-semibold text-foreground">{formatMoneyDisplay(processiveCost)}</p>
                    <p className="text-xs text-muted-foreground">Costo material total</p>
                    <p className="text-2xl font-bold text-primary">{formatMoneyDisplay(totalMaterialCost)}</p>
                    <p className="text-[11px] text-muted-foreground">Suma mezcla + procesivos.</p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div> : !(isListMode && showOrdersPanel) ? (
        <Card className="border-dashed border-border">
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">{t("wizard.selectOtHint")}</p>
          </CardContent>
        </Card>
      ) : null}
      <ManagerPinApprovalDialog
        open={managerPinModalOpen}
        onClose={() => setManagerPinModalOpen(false)}
        onApproved={(result) => void handleManagerPinApproved(result)}
      />
    </div>
  )
}
