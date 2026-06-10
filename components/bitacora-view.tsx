"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { vehicleStep1Schema, parseVehicleStep1Errors, type VehicleStep1Data } from "@/lib/vehicle-step1-schema"
import {
  readFormulaCatalog,
  recalculateFormula,
  type PaintFormulaMaster,
} from "@/lib/paint-formulas"
import {
  applyInventoryMovement,
  readInventory,
  writeInventory,
  type InventoryMovementLine,
} from "@/lib/inventory-store"
import { add, formatMoneyDisplay, formatQuantityDisplay, proportionalCost } from "@/lib/precision-math"
import {
  ChevronRight,
  ChevronLeft,
  Check,
  Car,
  Layers,
  FlaskConical,
  Camera,
  RotateCw,
  Sparkles,
  Trash2,
  ChevronDown,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

type PartMode = null | "external" | "internal" | "both" | "fading"

/** Modo de trabajo obligatorio al agregar una pieza en el paso 2 */
type WorkMode = "external" | "internal" | "both" | "fading"

interface LineItemPiece {
  id: string
  label: string
  mode: WorkMode
}

interface CarPart {
  id: string
  label: string
  labelEs: string
}

interface MaterialCalc {
  name: string
  unit: string
  quantity: number
  perPiece: number
}

interface EvidenceState {
  before: boolean
  after: boolean
}

const BRANDS = [
  { id: "honda", name: "Honda", lines: ["Civic", "Accord", "CR-V", "HR-V", "Pilot", "Fit"] },
  { id: "toyota", name: "Toyota", lines: ["Corolla", "Camry", "RAV4", "Highlander", "Yaris", "Tacoma"] },
  { id: "nissan", name: "Nissan", lines: ["Sentra", "Altima", "Versa", "Kicks", "Rogue", "Frontier"] },
  { id: "mazda", name: "Mazda", lines: ["Mazda 3", "Mazda 6", "CX-5", "CX-30", "CX-9", "MX-5"] },
  { id: "volkswagen", name: "Volkswagen", lines: ["Jetta", "Golf", "Tiguan", "Passat", "Polo", "T-Cross"] },
  { id: "ford", name: "Ford", lines: ["Focus", "Fusion", "Escape", "Explorer", "Mustang", "F-150"] },
  { id: "chevrolet", name: "Chevrolet", lines: ["Cruze", "Malibu", "Equinox", "Traverse", "Camaro", "Silverado"] },
  { id: "kia", name: "Kia", lines: ["Rio", "Forte", "Optima", "Sportage", "Sorento", "Seltos"] },
  { id: "hyundai", name: "Hyundai", lines: ["Accent", "Elantra", "Sonata", "Tucson", "Santa Fe", "Kona"] },
  { id: "bmw", name: "BMW", lines: ["Serie 1", "Serie 3", "Serie 5", "X1", "X3", "X5"] },
]

const MODEL_YEAR_START = new Date().getFullYear() + 1
const YEARS = Array.from({ length: 18 }, (_, i) => (MODEL_YEAR_START - i).toString())

const CAR_PARTS: CarPart[] = [
  { id: "hood", label: "Hood", labelEs: "Cofre" },
  { id: "roof", label: "Roof", labelEs: "Techo" },
  { id: "trunk", label: "Trunk", labelEs: "Cajuela" },
  { id: "fender_fl", label: "Fender FL", labelEs: "Salpicadera DI" },
  { id: "fender_fr", label: "Fender FR", labelEs: "Salpicadera DD" },
  { id: "fender_rl", label: "Fender RL", labelEs: "Salpicadera TI" },
  { id: "fender_rr", label: "Fender RR", labelEs: "Salpicadera TD" },
  { id: "door_fl", label: "Door FL", labelEs: "Puerta DI" },
  { id: "door_fr", label: "Door FR", labelEs: "Puerta DD" },
  { id: "door_rl", label: "Door RL", labelEs: "Puerta TI" },
  { id: "door_rr", label: "Door RR", labelEs: "Puerta TD" },
  { id: "bumper_f", label: "Bumper F", labelEs: "Defensa Del." },
  { id: "bumper_r", label: "Bumper R", labelEs: "Defensa Tra." },
  { id: "pillar_a", label: "Pillar A", labelEs: "Pilar A" },
  { id: "pillar_b", label: "Pillar B", labelEs: "Pilar B" },
  { id: "rocker", label: "Rocker", labelEs: "Umbral" },
]

const PART_NAME_SUGGESTIONS = CAR_PARTS.map((p) => p.labelEs)

const PART_MODES: { value: PartMode; label: string; labelFull: string; color: string; bg: string }[] = [
  { value: "external", label: "Ext.", labelFull: "Exterior", color: "text-blue-600", bg: "bg-blue-50 border-blue-200" },
  { value: "internal", label: "Int.", labelFull: "Interior", color: "text-emerald-600", bg: "bg-emerald-50 border-emerald-200" },
  { value: "both", label: "Amb.", labelFull: "Ambos lados", color: "text-amber-600", bg: "bg-amber-50 border-amber-200" },
  { value: "fading", label: "Esf.", labelFull: "Esfumado", color: "text-purple-600", bg: "bg-purple-50 border-purple-200" },
]

/** Etiquetas del selector en paso Piezas (usuario pidió "Ambos" en lugar de "Amb.") */
const STEP2_MODE_SELECT: { value: WorkMode; label: string }[] = [
  { value: "external", label: "Ext." },
  { value: "internal", label: "Int." },
  { value: "both", label: "Ambos" },
  { value: "fading", label: "Esfumado" },
]

const MATERIALS_PER_PIECE: MaterialCalc[] = [
  { name: "Pintura base", unit: "ml", quantity: 0, perPiece: 80 },
  { name: "Barniz / Clear coat", unit: "ml", quantity: 0, perPiece: 60 },
  { name: "Lija P400", unit: "pzas", quantity: 0, perPiece: 0.5 },
  { name: "Lija P800", unit: "pzas", quantity: 0, perPiece: 0.5 },
  { name: "Masking tape", unit: "m", quantity: 0, perPiece: 0.8 },
  { name: "Thinner", unit: "ml", quantity: 0, perPiece: 40 },
]

const CLIENTS = ["Mapfre Seguros", "GNP Seguros", "AXA Seguros", "HDI Seguros", "Particular - Juan Garcia", "Particular - Maria Lopez"]
const PAINTERS = ["Carlos Vega", "Luis Hernandez", "Pedro Torres", "Andres Morales"]

const COLOR_CODES = [
  "NH-830M",
  "NH-883",
  "R-526",
  "B-92P",
  "G-526M",
  "Y-56",
  "K-23",
  "WP",
  "3R3",
  "1G3",
  "2Q",
]
const COLOR_NAMES = [
  "Lunar Silver Metallic",
  "Blanco Perla",
  "Rojo Candy",
  "Negro Azabache",
  "Gris Grafito",
  "Azul Marino",
  "Blanco Alpino",
  "Plata Brillante",
  "Champagne",
  "Arena",
]

const STEPS = [
  { n: 1, label: "Vehiculo", icon: Car },
  { n: 2, label: "Mezcla", icon: FlaskConical },
  { n: 3, label: "Piezas", icon: Layers },
  { n: 4, label: "Evidencia", icon: Camera },
  { n: 5, label: "Confirmar", icon: Check },
]

function StepIndicator({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-0">
      {STEPS.map((s, i) => {
        const Icon = s.icon
        const done = current > s.n
        const active = current === s.n
        return (
          <div key={s.n} className="flex items-center">
            <div className="flex flex-col items-center gap-1">
              <div
                className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all",
                  done ? "bg-primary border-primary text-primary-foreground" : active ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground"
                )}
              >
                {done ? <Check className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
              </div>
              <span className={cn("text-[11px] font-medium", active ? "text-primary" : done ? "text-foreground" : "text-muted-foreground")}>{s.label}</span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={cn("w-12 sm:w-16 h-0.5 mb-5 mx-1 transition-all rounded-full", current > s.n ? "bg-primary" : "bg-border")} />
            )}
          </div>
        )
      })}
    </div>
  )
}

type VehicleFormData = VehicleStep1Data

function VehicleCombobox({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  error,
  showError,
  disabled,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: readonly string[]
  placeholder?: string
  error?: string
  showError?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState(value)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setInput(value)
  }, [value])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [])

  const filtered = useMemo(() => {
    const q = input.trim().toLowerCase()
    if (!q) return options.slice(0, 80)
    const list = options as string[]
    return list.filter((o) => o.toLowerCase().includes(q)).slice(0, 80)
  }, [options, input])

  const invalid = !!(showError && error)

  return (
    <div className="space-y-1.5 relative" ref={wrapRef}>
      <Label htmlFor={id} className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        {label}
      </Label>
      <Input
        id={id}
        value={input}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => {
          const v = e.target.value
          setInput(v)
          onChange(v)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        className={cn(
          "bg-card border-border focus-visible:ring-primary h-10 text-sm",
          invalid && "border-destructive focus-visible:ring-destructive/30"
        )}
      />
      {invalid && <p className="text-xs text-destructive/90">{error}</p>}
      {open && !disabled && filtered.length > 0 && (
        <ul
          className="absolute z-50 left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-card shadow-xl py-1"
          role="listbox"
        >
          {filtered.map((opt) => (
            <li key={opt}>
              <button
                type="button"
                role="option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(opt)
                  setInput(opt)
                  setOpen(false)
                }}
                className={cn(
                  "w-full text-left px-3 py-2 text-sm hover:bg-secondary transition-colors",
                  value === opt && "bg-primary/10 text-primary font-medium"
                )}
              >
                {opt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Step1({
  data,
  onChange,
  showValidation,
}: {
  data: VehicleFormData
  onChange: (d: VehicleFormData) => void
  /** Errores visibles solo tras intentar "Siguiente" con datos incompletos */
  showValidation: boolean
}) {
  const patch = (partial: Partial<VehicleFormData>) => onChange({ ...data, ...partial })

  const errors = useMemo(() => parseVehicleStep1Errors(data), [data])
  const showErr = (k: keyof VehicleFormData) => showValidation && !!errors[k as string]
  const errMsg = (k: keyof VehicleFormData) => errors[k as string]

  const brandOptions = useMemo(() => BRANDS.map((b) => b.name), [])
  const lineOptions = useMemo(() => {
    const b = BRANDS.find((x) => x.name === data.brand)
    if (b) return b.lines
    return Array.from(new Set(BRANDS.flatMap((x) => x.lines)))
  }, [data.brand])

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="orderNum" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Orden #
          </Label>
          <Input
            id="orderNum"
            value={data.orderNum}
            onChange={(e) => patch({ orderNum: e.target.value })}
            placeholder="OT-2024-001"
            className={cn(
              "bg-card border-border focus-visible:ring-primary h-10",
              showErr("orderNum") && "border-destructive focus-visible:ring-destructive/30"
            )}
          />
          {showErr("orderNum") && <p className="text-xs text-destructive/90">{errMsg("orderNum")}</p>}
        </div>

        <VehicleCombobox
          id="client"
          label="Cliente / Aseguradora"
          placeholder="Buscar o escribir cliente..."
          options={CLIENTS}
          value={data.client}
          onChange={(v) => patch({ client: v })}
          error={errMsg("client")}
          showError={showErr("client")}
        />

        <div className="space-y-1.5">
          <Label htmlFor="piramide" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Pirámide
          </Label>
          <Input
            id="piramide"
            value={data.piramide}
            onChange={(e) => patch({ piramide: e.target.value })}
            placeholder="Ej. P1, referencia interna..."
            className={cn(
              "bg-card border-border focus-visible:ring-primary h-10",
              showErr("piramide") && "border-destructive focus-visible:ring-destructive/30"
            )}
          />
          {showErr("piramide") && <p className="text-xs text-destructive/90">{errMsg("piramide")}</p>}
        </div>

        <VehicleCombobox
          id="brand"
          label="Marca"
          placeholder="Buscar marca o escribir una nueva..."
          options={brandOptions}
          value={data.brand}
          onChange={(v) => patch({ brand: v, line: data.brand !== v ? "" : data.line })}
          error={errMsg("brand")}
          showError={showErr("brand")}
        />

        <VehicleCombobox
          id="line"
          label="Línea / Tipo"
          placeholder="Buscar línea o escribir..."
          options={lineOptions}
          value={data.line}
          onChange={(v) => patch({ line: v })}
          error={errMsg("line")}
          showError={showErr("line")}
        />

        <VehicleCombobox
          id="year"
          label="Año"
          placeholder="Año o escribir..."
          options={YEARS}
          value={data.year}
          onChange={(v) => patch({ year: v })}
          error={errMsg("year")}
          showError={showErr("year")}
        />

        <div className="space-y-1.5">
          <Label htmlFor="vin" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            VIN <span className="text-muted-foreground/70 font-normal normal-case">(opcional)</span>
          </Label>
          <Input
            id="vin"
            value={data.vin ?? ""}
            onChange={(e) => patch({ vin: e.target.value })}
            placeholder="1HGBH41JXMN109186"
            className="bg-card border-border focus-visible:ring-primary h-10 text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="plates" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Placas
          </Label>
          <Input
            id="plates"
            value={data.plates}
            onChange={(e) => patch({ plates: e.target.value })}
            placeholder="ABC-123-D"
            className={cn(
              "bg-card border-border focus-visible:ring-primary h-10 uppercase",
              showErr("plates") && "border-destructive focus-visible:ring-destructive/30"
            )}
          />
          {showErr("plates") && <p className="text-xs text-destructive/90">{errMsg("plates")}</p>}
        </div>

        <VehicleCombobox
          id="colorCode"
          label="Código de color"
          placeholder="Código o nuevo..."
          options={COLOR_CODES}
          value={data.colorCode}
          onChange={(v) => patch({ colorCode: v })}
          error={errMsg("colorCode")}
          showError={showErr("colorCode")}
        />

        <VehicleCombobox
          id="colorName"
          label="Nombre del color"
          placeholder="Nombre comercial o nuevo..."
          options={COLOR_NAMES}
          value={data.colorName}
          onChange={(v) => patch({ colorName: v })}
          error={errMsg("colorName")}
          showError={showErr("colorName")}
        />

        <VehicleCombobox
          id="painter"
          label="Pintor asignado"
          placeholder="Buscar o escribir pintor..."
          options={PAINTERS}
          value={data.painter}
          onChange={(v) => patch({ painter: v })}
          error={errMsg("painter")}
          showError={showErr("painter")}
        />
      </div>
    </div>
  )
}

function newPieceId() {
  return globalThis.crypto?.randomUUID?.() ?? `p-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

type MixState = {
  formulaId: string
  targetWeight: number
  appliedWeight: number
}

type MixIngredient = {
  productCode: string
  description: string
  unit: string
  stock: number
  qty: number
  cost: number
}

const COMMON_PIECES = [
  "Puerta chofer",
  "Puerta copiloto",
  "Salpicadera delantera",
  "Cofre",
  "Facia delantera",
  "Facia trasera",
  "Tapa cajuela",
]

function computeMixResult(formulas: PaintFormulaMaster[], mix: MixState) {
  const active = formulas.find((f) => f.id === mix.formulaId)
  if (!active) {
    return { active: null, ingredients: [] as MixIngredient[], materialCost: 0, suggestedPrice: 0 }
  }
  const ingredients = recalculateFormula(active, mix.appliedWeight).map((x) => ({
    productCode: x.productCode,
    description: x.description,
    unit: x.unit,
    stock: x.stock,
    qty: x.recalculatedQty,
    cost: x.proportionalCost,
  }))
  const materialCost = add(...ingredients.map((i) => i.cost))
  const suggestedPrice = add(materialCost, proportionalCost(materialCost, 0.18), proportionalCost(materialCost, 0.35))
  return { active, ingredients, materialCost, suggestedPrice }
}

function Step2Mix({
  formulas,
  mix,
  onChange,
}: {
  formulas: PaintFormulaMaster[]
  mix: MixState
  onChange: (next: MixState) => void
}) {
  const [loading, setLoading] = useState(false)
  const result = useMemo(() => computeMixResult(formulas, mix), [formulas, mix])

  const handleFormula = (id: string) => {
    const f = formulas.find((x) => x.id === id)
    if (!f) return
    setLoading(true)
    onChange({ formulaId: id, targetWeight: f.baseWeight, appliedWeight: f.baseWeight })
    setTimeout(() => setLoading(false), 250)
  }

  const handleRecalculate = () => {
    setLoading(true)
    onChange({ ...mix, appliedWeight: Math.max(0, mix.targetWeight || 0) })
    setTimeout(() => setLoading(false), 220)
  }

  return (
    <div className="space-y-5 font-inter">
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Fórmula catálogo</Label>
          <select
            value={mix.formulaId}
            onChange={(e) => handleFormula(e.target.value)}
            className="w-full h-10 rounded-lg border border-border bg-card px-2 text-sm"
          >
            {formulas.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cantidad objetivo (g)</Label>
          <Input
            type="number"
            inputMode="decimal"
            value={mix.targetWeight}
            onChange={(e) => onChange({ ...mix, targetWeight: Number(e.target.value) || 0 })}
            className="h-10"
          />
        </div>
        <div className="flex items-end">
          <Button type="button" onClick={handleRecalculate} className="w-full h-10 text-base">
            Recalcular
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-border overflow-hidden relative">
        {loading && (
          <div className="absolute inset-0 z-10 bg-background/70 flex items-center justify-center text-xs text-muted-foreground">
            Recalculando mezcla...
          </div>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-secondary/50 border-b border-border">
              <th className="text-left px-4 py-3 text-xs uppercase text-muted-foreground">Código</th>
              <th className="text-left px-4 py-3 text-xs uppercase text-muted-foreground">Descripción</th>
              <th className="text-right px-4 py-3 text-xs uppercase text-muted-foreground">Stock</th>
              <th className="text-right px-4 py-3 text-xs uppercase text-muted-foreground">Cantidad</th>
              <th className="text-right px-4 py-3 text-xs uppercase text-muted-foreground">Costo</th>
            </tr>
          </thead>
          <tbody>
            {result.ingredients.map((r, i) => (
              <tr key={`${r.productCode}-${i}`} className={cn(i % 2 === 0 ? "bg-card" : "bg-secondary/20", "border-b border-border/50")}>
                <td className="px-4 py-2.5 font-medium">{r.productCode}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{r.description}</td>
                <td className={cn("px-4 py-2.5 text-right font-semibold", r.stock <= 0 ? "text-red-600" : "text-foreground")}>
                  {r.stock.toLocaleString("es-MX", { maximumFractionDigits: 1 })} {r.unit}
                </td>
                <td className="px-4 py-2.5 text-right font-bold text-primary">
                  {r.qty.toLocaleString("es-MX", { maximumFractionDigits: 2 })} {r.unit}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold">
                  {formatMoneyDisplay(r.cost)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Peso aplicado</p>
          <p className="text-lg font-bold text-foreground mt-0.5">{formatQuantityDisplay(mix.appliedWeight, 3)} g</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Costo material</p>
          <p className="text-lg font-bold text-foreground mt-0.5">{formatMoneyDisplay(result.materialCost)}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
          <p className="text-xs uppercase tracking-wider text-emerald-700 font-semibold">Precio venta sugerido</p>
          <p className="text-lg font-bold text-emerald-700 mt-0.5">{formatMoneyDisplay(result.suggestedPrice)}</p>
        </div>
      </div>
    </div>
  )
}

function Step3Work({
  pieces,
  onAdd,
  onRemove,
}: {
  pieces: LineItemPiece[]
  onAdd: (label: string, mode: WorkMode) => void
  onRemove: (id: string) => void
}) {
  const [draftLabel, setDraftLabel] = useState("")
  const [draftMode, setDraftMode] = useState<WorkMode | "">("")
  const opts = useMemo(() => Array.from(new Set([...COMMON_PIECES, ...pieces.map((p) => p.label)])), [pieces])

  const handleAdd = () => {
    const label = draftLabel.trim()
    if (!label || !draftMode) return
    onAdd(label, draftMode)
    setDraftLabel("")
    setDraftMode("")
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Paso informativo para pintor. No modifica costos ni consumo de fórmula.</p>
      <div className="flex flex-col lg:flex-row gap-2 lg:items-end">
        <div className="flex-1">
          <VehicleCombobox
            id="pieza-libre"
            label="Pieza (autocomplete)"
            value={draftLabel}
            onChange={setDraftLabel}
            options={opts}
            placeholder="Ej. Puerta chofer"
          />
        </div>
        <div className="w-full lg:w-48 space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Lado</Label>
          <select
            value={draftMode}
            onChange={(e) => setDraftMode((e.target.value || "") as WorkMode | "")}
            className="w-full h-10 rounded-lg border border-border bg-card px-3 text-sm"
          >
            <option value="">Seleccionar...</option>
            <option value="internal">int</option>
            <option value="external">ext</option>
            <option value="both">ambos</option>
            <option value="fading">esfumado</option>
          </select>
        </div>
        <Button onClick={handleAdd} disabled={!draftLabel.trim() || !draftMode} className="h-10">
          Agregar
        </Button>
      </div>
      <div className="rounded-xl border border-border divide-y divide-border bg-secondary/20">
        {pieces.map((p) => (
          <div key={p.id} className="px-3 py-2.5 flex justify-between items-center gap-2">
            <span className="text-sm font-medium truncate">{p.label}</span>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px]">{p.mode === "internal" ? "int" : p.mode === "external" ? "ext" : p.mode === "both" ? "ambos" : "esfumado"}</Badge>
              <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => onRemove(p.id)}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Step4Evidence({
  pieces,
  evidence,
  onChange,
}: {
  pieces: LineItemPiece[]
  evidence: Record<string, EvidenceState>
  onChange: (p: Record<string, EvidenceState>) => void
}) {
  const toggleSlot = (partId: string, slot: "before" | "after") => {
    const current = evidence[partId] || { before: false, after: false }
    onChange({
      ...evidence,
      [partId]: {
        ...current,
        [slot]: !current[slot],
      },
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 p-4 rounded-xl bg-blue-50 border border-blue-200">
        <Camera className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
        <div>
          <p className="text-sm font-semibold text-foreground">Evidencia fotográfica por pieza (opcional)</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Puedes continuar sin cargar imágenes. Si deseas, captura foto <span className="font-semibold">ANTES</span> y{" "}
            <span className="font-semibold">DESPUÉS</span>.
          </p>
        </div>
      </div>

      {pieces.length === 0 && (
        <div className="p-4 rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground bg-secondary/30">
          Primero agrega una o más piezas en el paso anterior para ver los contenedores de fotos.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {pieces.map((part) => {
          const state = evidence[part.id] || { before: false, after: false }
          return (
            <div key={part.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Fotos {part.label}
                  </p>
                  <p className="text-sm font-medium text-foreground">Pieza: {part.label}</p>
                </div>
                <Badge variant="outline" className="text-[10px] border-blue-200 bg-blue-50 text-blue-700">
                  Evidencia
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {(["before", "after"] as const).map((slot) => {
                  const loaded = state[slot]
                  const label = slot === "before" ? "SUBIR FOTO ANTES" : "SUBIR FOTO DESPUÉS"
                  const subtitle = slot === "before" ? "Estado inicial" : "Resultado final"
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => toggleSlot(part.id, slot)}
                      className={cn(
                        "aspect-[4/3] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-2 px-3 text-center transition-all",
                        loaded
                          ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                          : "border-border hover:border-primary/50 bg-secondary/40 text-muted-foreground hover:text-primary"
                      )}
                    >
                      <div className="w-10 h-10 rounded-full flex items-center justify-center bg-background border border-border shadow-sm">
                        <Camera
                          className={cn(
                            "w-5 h-5",
                            loaded ? "text-emerald-600" : "text-muted-foreground"
                          )}
                        />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider">{label}</p>
                        <p className="text-[10px] text-muted-foreground">{subtitle}</p>
                      </div>
                      <div className="flex items-center justify-center gap-1 text-[11px] mt-1">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold",
                            loaded
                              ? "bg-emerald-600 text-white border-emerald-700"
                              : "bg-secondary text-muted-foreground border-border"
                          )}
                        >
                          {loaded ? (
                            <>
                              <Check className="w-3 h-3" />
                              Cargado
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3 h-3" />
                              Pendiente
                            </>
                          )}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const INITIAL_VEHICLE: VehicleFormData = {
  orderNum: "OT-2024-053",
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

interface SavedWorkOrder {
  id: string
  orderNum: string
  formulaId: string
  targetWeight: number
  status: "active" | "cancelled"
  lines: InventoryMovementLine[]
}

function Step5Review({
  vehicle,
  mix,
  formulas,
  pieces,
}: {
  vehicle: VehicleFormData
  mix: MixState
  formulas: PaintFormulaMaster[]
  pieces: LineItemPiece[]
}) {
  const result = useMemo(() => computeMixResult(formulas, mix), [formulas, mix])
  return (
    <div className="space-y-4 font-inter">
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Vehículo</p>
        <p className="text-sm text-foreground">
          Orden {vehicle.orderNum} · {vehicle.brand} {vehicle.line} {vehicle.year} · Color {vehicle.colorName}
        </p>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Mezcla y finanzas</p>
        <p className="text-sm text-foreground">
          Fórmula: <strong>{result.active?.name ?? "Sin fórmula"}</strong> · Objetivo: <strong>{formatQuantityDisplay(mix.appliedWeight, 3)} g</strong>
        </p>
        <p className="text-sm mt-1">
          Costo material: <strong>{formatMoneyDisplay(result.materialCost)}</strong> · Precio sugerido: <strong>{formatMoneyDisplay(result.suggestedPrice)}</strong>
        </p>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Detalle de trabajo (informativo)</p>
        {pieces.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin piezas registradas.</p>
        ) : (
          <div className="space-y-1">
            {pieces.map((p) => (
              <p key={p.id} className="text-sm text-foreground">
                {p.label} - {p.mode === "internal" ? "int" : p.mode === "external" ? "ext" : p.mode === "both" ? "ambos" : "esfumado"}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function MaterialSidebar({
  formulas,
  mix,
}: {
  formulas: PaintFormulaMaster[]
  mix: MixState
}) {
  const result = useMemo(() => computeMixResult(formulas, mix), [formulas, mix])
  return (
    <Card className="bg-card border-border rounded-2xl shadow-sm w-full font-inter">
      <CardHeader className="pb-2 pt-4">
        <CardTitle className="text-sm flex items-center gap-2 text-foreground">
          <FlaskConical className="w-4 h-4 text-primary" />
          Calculadora de material (Paso 2)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pb-5">
        <div className="rounded-lg border border-border bg-secondary/40 p-3">
          <p className="text-[11px] text-muted-foreground">Fórmula</p>
          <p className="text-sm font-semibold text-foreground">{result.active?.name ?? "Sin seleccionar"}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border bg-card p-2">
            <p className="text-[10px] text-muted-foreground">Objetivo</p>
            <p className="text-base font-bold">{formatQuantityDisplay(mix.appliedWeight, 3)} g</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-2">
            <p className="text-[10px] text-muted-foreground">Costo</p>
            <p className="text-base font-bold">{formatMoneyDisplay(result.materialCost)}</p>
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
          <p className="text-[10px] text-emerald-700 font-semibold uppercase tracking-wider">Precio sugerido</p>
          <p className="text-lg font-bold text-emerald-700">{formatMoneyDisplay(result.suggestedPrice)}</p>
        </div>
      </CardContent>
    </Card>
  )
}

export function BitacoraView() {
  const [step, setStep] = useState(1)
  const [vehicle, setVehicle] = useState<VehicleFormData>(INITIAL_VEHICLE)
  const [mix, setMix] = useState<MixState>({ formulaId: "", targetWeight: 100, appliedWeight: 100 })
  const [lineItems, setLineItems] = useState<LineItemPiece[]>([])
  const [evidence, setEvidence] = useState<Record<string, EvidenceState>>({})
  const [step1ShowErrors, setStep1ShowErrors] = useState(false)
  const [formulaCatalog, setFormulaCatalog] = useState<PaintFormulaMaster[]>(() => readFormulaCatalog())
  const [savedOrders, setSavedOrders] = useState<SavedWorkOrder[]>([])

  useEffect(() => {
    const refreshCatalog = () => setFormulaCatalog(readFormulaCatalog())
    window.addEventListener("focus", refreshCatalog)
    window.addEventListener("storage", refreshCatalog)
    return () => {
      window.removeEventListener("focus", refreshCatalog)
      window.removeEventListener("storage", refreshCatalog)
    }
  }, [])

  useEffect(() => {
    if (formulaCatalog.length === 0) return
    if (!mix.formulaId || !formulaCatalog.some((f) => f.id === mix.formulaId)) {
      const first = formulaCatalog[0]
      setMix({ formulaId: first.id, targetWeight: first.baseWeight, appliedWeight: first.baseWeight })
    }
  }, [formulaCatalog, mix.formulaId])

  const addLineItem = (label: string, mode: WorkMode) => {
    setLineItems((prev) => [...prev, { id: newPieceId(), label, mode }])
  }

  const removeLineItem = (id: string) => {
    setLineItems((prev) => prev.filter((p) => p.id !== id))
    setEvidence((ev) => {
      const next = { ...ev }
      delete next[id]
      return next
    })
  }

  const pieceCount = lineItems.length
  const canNext1 = vehicleStep1Schema.safeParse(vehicle).success
  const canNext2 = !!mix.formulaId && mix.appliedWeight > 0
  const canNext3 = pieceCount > 0
  const canNext4 = true

  useEffect(() => {
    if (canNext1 && step1ShowErrors) setStep1ShowErrors(false)
  }, [canNext1, step1ShowErrors])

  const goNext = () => {
    if (step === 1) {
      const ok = vehicleStep1Schema.safeParse(vehicle).success
      if (!ok) {
        setStep1ShowErrors(true)
        return
      }
      setStep1ShowErrors(false)
    }
    if (step === 2 && !canNext2) return
    if (step === 3 && !canNext3) return
    if (step === 4 && !canNext4) return
    setStep((s) => Math.min(5, s + 1))
  }

  const mixResult = useMemo(() => computeMixResult(formulaCatalog, mix), [formulaCatalog, mix])

  const confirmOrder = () => {
    if (!mixResult.active) return
    const lines: InventoryMovementLine[] = mixResult.ingredients.map((i) => ({
      productCode: i.productCode,
      description: i.description,
      quantity: i.qty,
      unit: i.unit,
    }))
    const nextInventory = applyInventoryMovement(readInventory(), lines, "out")
    writeInventory(nextInventory)
    setSavedOrders((prev) => [
      {
        id: `wo-${Date.now()}`,
        orderNum: vehicle.orderNum,
        formulaId: mixResult.active!.id,
        targetWeight: mix.appliedWeight,
        status: "active",
        lines,
      },
      ...prev,
    ])
    setStep(1)
  }

  const cancelOrder = (id: string) => {
    const order = savedOrders.find((o) => o.id === id)
    if (!order || order.status === "cancelled") return
    writeInventory(applyInventoryMovement(readInventory(), order.lines, "in"))
    setSavedOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: "cancelled" } : o)))
  }

  const reduceOrderMix = (id: string) => {
    const order = savedOrders.find((o) => o.id === id)
    if (!order || order.status !== "active") return
    const formula = formulaCatalog.find((f) => f.id === order.formulaId)
    if (!formula) return
    const newTarget = order.targetWeight * 0.8
    const newLines = recalculateFormula(formula, newTarget).map((i) => ({
      productCode: i.productCode,
      description: i.description,
      quantity: i.recalculatedQty,
      unit: i.unit,
    }))
    let inventory = readInventory()
    inventory = applyInventoryMovement(inventory, order.lines, "in")
    inventory = applyInventoryMovement(inventory, newLines, "out")
    writeInventory(inventory)
    setSavedOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, targetWeight: newTarget, lines: newLines } : o))
    )
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-foreground">Nueva Orden de Trabajo</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Registra una nueva orden de pintura automotriz</p>
        </div>
        <Button variant="outline" className="border-border text-muted-foreground hover:text-foreground self-start sm:self-auto">
          <RotateCw className="w-4 h-4 mr-2" />Ver historial
        </Button>
      </div>
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <div className={cn("flex-1 min-w-0", step >= 2 && "lg:basis-3/5")}>
          <div className="flex justify-center mb-6"><StepIndicator current={step} /></div>
          <Card className="bg-card border-border">
            <CardContent className="pt-6 font-inter">
              {step === 1 && (
                <Step1 data={vehicle} onChange={setVehicle} showValidation={step1ShowErrors} />
              )}
              {step === 2 && <Step2Mix formulas={formulaCatalog} mix={mix} onChange={setMix} />}
              {step === 3 && <Step3Work pieces={lineItems} onAdd={addLineItem} onRemove={removeLineItem} />}
              {step === 4 && <Step4Evidence pieces={lineItems} evidence={evidence} onChange={setEvidence} />}
              {step === 5 && <Step5Review vehicle={vehicle} mix={mix} formulas={formulaCatalog} pieces={lineItems} />}
            </CardContent>
            <div className="flex items-center justify-between px-6 pb-6 pt-4 border-t border-border mt-6">
              <Button variant="ghost" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1} className="text-muted-foreground hover:text-foreground"><ChevronLeft className="w-4 h-4 mr-1" />Anterior</Button>
              <span className="text-xs text-muted-foreground">Paso {step} de {STEPS.length}</span>
              {step < 5 ? (
                <Button
                  onClick={goNext}
                  disabled={(step === 2 && !canNext2) || (step === 3 && !canNext3) || (step === 4 && !canNext4)}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  Siguiente
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              ) : (
                <Button onClick={confirmOrder} className="bg-emerald-600 text-white hover:bg-emerald-700"><Check className="w-4 h-4 mr-1" />Confirmar y descontar inventario</Button>
              )}
            </div>
          </Card>
        </div>
        {step === 2 && (
          <div className="w-full lg:basis-2/5 lg:max-w-xs shrink-0 mt-4 lg:mt-6">
            <MaterialSidebar formulas={formulaCatalog} mix={mix} />
          </div>
        )}
      </div>
      {savedOrders.length > 0 && (
        <Card className="border-border bg-card font-inter">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Órdenes guardadas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {savedOrders.map((o) => (
              <div key={o.id} className="rounded-lg border border-border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{o.orderNum}</p>
                  <p className="text-xs text-muted-foreground">Fórmula {o.formulaId} · {formatQuantityDisplay(o.targetWeight, 3)} g · {o.status}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={o.status !== "active"} onClick={() => reduceOrderMix(o.id)}>
                    Editar (reducir 20%)
                  </Button>
                  <Button size="sm" variant="outline" disabled={o.status !== "active"} onClick={() => cancelOrder(o.id)}>
                    Cancelar y devolver
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
