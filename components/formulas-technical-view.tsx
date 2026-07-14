"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import {
  ASSEMBLERS,
  computeFormulaTotalCost,
  fetchFormulaCatalog,
  fetchPaintCatalogProducts,
  FORMULA_COMPOSITION_CATEGORIES,
  saveFormulaMaster,
  type FormulaComponent,
  type PaintCatalogProduct,
  type PaintFormulaMaster,
} from "@/lib/paint-formulas"
import { MX_VEHICLE_YEARS } from "@/lib/vehicle-suggestions"
import { Calculator, Edit2, FlaskConical, Loader2, Plus, Search, Trash2 } from "lucide-react"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import { formatMoneyDisplay, formatQuantityDisplay, numberToDecimalInput, parseQuantityInput, proportionalCost, sanitizeDecimalTyping } from "@/lib/precision-math"
import { toast } from "@/hooks/use-toast"
import { isUuid } from "@/lib/is-uuid"

type DraftFormula = PaintFormulaMaster

function emptyDraft(): DraftFormula {
  return {
    id: "",
    name: "",
    clientCode: "",
    assemblerCode: "",
    assembler: "",
    automobile: "",
    year: "",
    color: "",
    notes: "",
    baseWeight: 100,
    components: [],
  }
}

function FormulaModal({
  initial,
  catalogProducts,
  onSave,
  onClose,
  readOnly = false,
}: {
  initial?: DraftFormula
  catalogProducts: PaintCatalogProduct[]
  onSave: (formula: DraftFormula) => Promise<void>
  onClose: () => void
  readOnly?: boolean
}) {
  const { t, tParams, formatNumber } = useTranslation()
  const [form, setForm] = useState<DraftFormula>(initial ?? emptyDraft())
  const [baseWeightInput, setBaseWeightInput] = useState(() =>
    numberToDecimalInput((initial ?? emptyDraft()).baseWeight)
  )
  const [componentQtyInput, setComponentQtyInput] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (initial?.components ?? []).map((c) => [
        c.id,
        c.baseQty > 0 ? numberToDecimalInput(c.baseQty) : "",
      ])
    )
  )
  const [productSearch, setProductSearch] = useState("")
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const isEdit = Boolean(initial?.id && isUuid(initial.id))
  const productPickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (!productPickerRef.current?.contains(e.target as Node)) {
        setProductPickerOpen(false)
      }
    }
    document.addEventListener("mousedown", onPointerDown)
    return () => document.removeEventListener("mousedown", onPointerDown)
  }, [])

  const setField = (k: keyof DraftFormula, v: string | number) =>
    setForm((f) => ({ ...f, [k]: v as never }))

  const productOptions = useMemo(() => {
    const q = productSearch.toLowerCase().trim()
    const list = q
      ? catalogProducts.filter(
          (p) =>
            p.code.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q)
        )
      : catalogProducts
    return list.slice(0, 40)
  }, [productSearch, catalogProducts])

  const addComponentFromInventory = (product: PaintCatalogProduct) => {
    const newId = `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setForm((f) => ({
      ...f,
      components: [
        ...f.components,
        {
          id: newId,
          inventoryItemId: product.inventoryItemId,
          productCode: product.code,
          description: product.description,
          unit: product.unit,
          stock: product.stock,
          baseQty: 0,
          costPerUnit: product.costPerUnit,
        },
      ],
    }))
    setComponentQtyInput((prev) => ({ ...prev, [newId]: "" }))
    setProductSearch("")
    setProductPickerOpen(false)
  }

  const updateComponent = (id: string, patch: Partial<FormulaComponent>) => {
    setForm((f) => ({
      ...f,
      components: f.components.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }))
  }

  const removeComponent = (id: string) => {
    setForm((f) => ({ ...f, components: f.components.filter((c) => c.id !== id) }))
    setComponentQtyInput((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const resolvedComponents = useMemo(
    () =>
      form.components.map((c) => ({
        ...c,
        baseQty: parseQuantityInput(
          componentQtyInput[c.id] ?? (c.baseQty > 0 ? numberToDecimalInput(c.baseQty) : "")
        ),
      })),
    [form.components, componentQtyInput]
  )

  const formulaCost = computeFormulaTotalCost(resolvedComponents)

  const commitBaseWeightInput = () => {
    const parsed = parseQuantityInput(baseWeightInput)
    setForm((f) => ({ ...f, baseWeight: parsed > 0 ? parsed : f.baseWeight }))
    setBaseWeightInput(numberToDecimalInput(parsed))
  }

  const commitComponentQtyInput = (id: string) => {
    const parsed = parseQuantityInput(componentQtyInput[id] ?? "")
    updateComponent(id, { baseQty: parsed })
    setComponentQtyInput((prev) => ({
      ...prev,
      [id]: parsed > 0 ? numberToDecimalInput(parsed) : "",
    }))
  }

  const handleSave = async () => {
    if (readOnly || saving) return
    const baseWeight = parseQuantityInput(baseWeightInput)
    const components = resolvedComponents
    if (!form.name.trim() || baseWeight <= 0 || components.length === 0) return
    setSaving(true)
    try {
      await onSave({
        ...form,
        baseWeight,
        components,
        id: isUuid(form.id) ? form.id : "",
      })
      onClose()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error al guardar",
        description: error instanceof Error ? error.message : "No se pudo guardar la fórmula.",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-background font-inter flex flex-col">
      <div className="shrink-0 border-b border-border bg-card px-4 py-4 md:px-6 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-foreground">
            {isEdit ? t("formulas.editTechnical") : t("formulas.newTechnical")}
          </h3>
          <p className="text-sm text-muted-foreground mt-0.5">{t("formulas.modalSub")}</p>
        </div>
        <Button variant="outline" onClick={onClose}>
          {t("buttons.close")}
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 md:p-6 space-y-5">
        {readOnly && (
          <div className="rounded-lg border border-amber-300/60 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
            {t("formulas.readOnlyBanner")}
          </div>
        )}
        <fieldset disabled={readOnly} className="min-h-0 space-y-5 border-0 p-0 m-0 disabled:opacity-70">
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Card className="xl:col-span-2 border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{t("formulas.formulaData")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.colorName")}</Label>
                  <Input value={form.name} onChange={(e) => setField("name", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.clientCode")}</Label>
                  <Input value={form.clientCode} onChange={(e) => setField("clientCode", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.assemblerCode")}</Label>
                  <Input value={form.assemblerCode} onChange={(e) => setField("assemblerCode", e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="space-y-1 md:col-span-2">
                  <Label className="text-xs">{t("formulas.assembler")}</Label>
                  <Input
                    list="assembler-options"
                    value={form.assembler}
                    onChange={(e) => setField("assembler", e.target.value)}
                    placeholder={t("formulas.assemblerPlaceholder")}
                  />
                  <datalist id="assembler-options">
                    {ASSEMBLERS.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.automobile")}</Label>
                  <Input value={form.automobile} onChange={(e) => setField("automobile", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("filters.year")}</Label>
                  <Input
                    list="formula-year-options"
                    value={form.year}
                    onChange={(e) => setField("year", e.target.value)}
                    placeholder="2015–2027"
                  />
                  <datalist id="formula-year-options">
                    {MX_VEHICLE_YEARS.map((y) => (
                      <option key={y} value={y} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.baseWeight")}</Label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={baseWeightInput}
                    onChange={(e) => setBaseWeightInput(sanitizeDecimalTyping(e.target.value))}
                    onBlur={commitBaseWeightInput}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("formulas.notes")}</Label>
                  <textarea
                    value={form.notes}
                    onChange={(e) => setField("notes", e.target.value)}
                    className="min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border bg-gradient-to-br from-primary/5 to-card">
            <CardContent className="pt-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("formulas.totalFormulaCost")}</p>
              <p className="text-3xl font-bold text-primary">{formatMoneyDisplay(formulaCost)}</p>
              <Badge variant="outline">{tParams("formulas.componentsCount", { count: form.components.length })}</Badge>
            </CardContent>
          </Card>
        </div>

        <Card className="border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{t("formulas.compositionTable")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative" ref={productPickerRef}>
              <Input
                value={productSearch}
                onChange={(e) => {
                  setProductSearch(e.target.value)
                  setProductPickerOpen(true)
                }}
                onFocus={() => setProductPickerOpen(true)}
                placeholder={t("formulas.searchInventory")}
              />
              {productPickerOpen && productOptions.length > 0 && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
                  {productOptions.map((p) => (
                    <button
                      key={p.inventoryItemId}
                      type="button"
                      className="w-full text-left px-3 py-2.5 text-sm hover:bg-secondary border-b border-border/50 last:border-0"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => addComponentFromInventory(p)}
                    >
                      <span className="font-mono text-xs text-primary">{p.code}</span>
                      <span className="text-muted-foreground"> · {p.description}</span>
                      <span className="block text-[11px] text-muted-foreground mt-0.5">
                        Stock: {formatNumber(p.stock)} {p.unit} · {formatMoneyDisplay(p.costPerUnit)}/u
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {productPickerOpen && catalogProducts.length === 0 && (
                <p className="text-xs text-muted-foreground mt-2 px-1">
                  No hay productos en inventario para esta organización. Regístrelos en Inventario primero.
                </p>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm min-w-[900px]">
                <thead className="bg-secondary/60">
                  <tr className="border-b border-border">
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.code")}</th>
                    <th className="text-left px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("wizard.description")}</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("formulas.currentStock")}</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("formulas.baseQty")}</th>
                    <th className="text-right px-3 py-2 text-[11px] uppercase text-muted-foreground">{t("formulas.proportionalCost")}</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {form.components.map((c, i) => {
                    const stockLow = c.stock <= 0
                    return (
                      <tr key={c.id} className={cn(i % 2 ? "bg-secondary/20" : "bg-card")}>
                        <td className="px-3 py-2">
                          <Input
                            value={c.productCode}
                            onChange={(e) => updateComponent(c.id, { productCode: e.target.value })}
                            className="h-8"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            value={c.description}
                            onChange={(e) => updateComponent(c.id, { description: e.target.value })}
                            className="h-8"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span className={cn("font-semibold", stockLow ? "text-red-600" : "text-foreground")}>
                            {formatNumber(c.stock)}
                          </span>
                          <span className="text-xs text-muted-foreground ml-1">{c.unit}</span>
                          {stockLow && <p className="text-[11px] text-red-600">{t("formulas.noStock")}</p>}
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={
                              componentQtyInput[c.id] ??
                              (c.baseQty > 0 ? numberToDecimalInput(c.baseQty) : "")
                            }
                            onChange={(e) =>
                              setComponentQtyInput((prev) => ({
                                ...prev,
                                [c.id]: sanitizeDecimalTyping(e.target.value),
                              }))
                            }
                            onBlur={() => commitComponentQtyInput(c.id)}
                            className="h-8 text-right"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {formatMoneyDisplay(
                            proportionalCost(
                              parseQuantityInput(
                                componentQtyInput[c.id] ??
                                  (c.baseQty > 0 ? numberToDecimalInput(c.baseQty) : "")
                              ),
                              c.costPerUnit
                            )
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => removeComponent(c.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
        </fieldset>
      </div>

      <div className="shrink-0 border-t border-border bg-card px-4 py-3 md:px-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          {t("buttons.cancel")}
        </Button>
        {!readOnly && (
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            {saving ? "Cargando…" : t("formulas.saveMaster")}
          </Button>
        )}
      </div>
    </div>
  )
}

export function FormulasTechnicalView({
  organizationId,
  workshopId,
  readOnly = false,
}: {
  organizationId: string
  workshopId?: string
  readOnly?: boolean
}) {
  const { t, tParams } = useTranslation()
  const session = useSession()
  const scopedOrganizationId = session.organizationId
  const [formulas, setFormulas] = useState<PaintFormulaMaster[]>([])
  const [catalogProducts, setCatalogProducts] = useState<PaintCatalogProduct[]>([])
  const [search, setSearch] = useState("")
  const [current, setCurrent] = useState<PaintFormulaMaster | null>(null)
  const [openModal, setOpenModal] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isUuid(scopedOrganizationId)) {
      setFormulas([])
      setCatalogProducts([])
      return
    }
    if (organizationId && organizationId !== scopedOrganizationId) {
      console.error("[formulas] organizationId no coincide con la sesión activa")
      setFormulas([])
      setCatalogProducts([])
      return
    }

    let cancelled = false
    async function load() {
      try {
        const [catalog, products] = await Promise.all([
          fetchFormulaCatalog(scopedOrganizationId, workshopId),
          fetchPaintCatalogProducts(scopedOrganizationId, workshopId, {
            categories: FORMULA_COMPOSITION_CATEGORIES,
          }),
        ])
        if (!cancelled) {
          setFormulas(catalog)
          setCatalogProducts(products)
        }
      } catch {
        if (!cancelled) {
          setFormulas([])
          setCatalogProducts([])
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [scopedOrganizationId, organizationId, workshopId])

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return formulas.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.assembler.toLowerCase().includes(q) ||
        f.color.toLowerCase().includes(q) ||
        f.clientCode.toLowerCase().includes(q)
    )
  }, [formulas, search])

  const openNew = () => {
    setCurrent(null)
    setOpenModal(true)
  }

  const openEdit = (formula: PaintFormulaMaster) => {
    setCurrent(formula)
    setOpenModal(true)
  }

  const saveFormula = async (payload: PaintFormulaMaster) => {
    if (!isUuid(scopedOrganizationId)) return
    setSaving(true)
    try {
      const saved = await saveFormulaMaster(scopedOrganizationId, payload, workshopId)
      setFormulas((prev) => {
        const exists = prev.some((f) => f.id === saved.id)
        if (exists) return prev.map((f) => (f.id === saved.id ? saved : f))
        return [saved, ...prev]
      })
      toast({
        title: "¡Registro guardado!",
        description: `La fórmula «${saved.name}» quedó registrada en la nube.`,
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 font-inter max-w-[100vw] overflow-x-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">{t("formulas.title")}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{t("formulas.subtitle")}</p>
        </div>
        <Button onClick={openNew} disabled={readOnly}>
          <Plus className="w-4 h-4 mr-2" />
          {t("formulas.newTechnical")}
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <Card className="border-border xl:col-span-3">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-primary" />
              {t("formulas.catalogTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("formulas.searchCatalog")}
              />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filtered.map((f) => (
                <Card key={f.id} className="border-border">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Calculator className="w-4 h-4 text-primary" />
                      {f.name}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      {f.assembler} · {f.automobile} · {f.year} · {f.color}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-border bg-secondary/40 p-2">
                        <p className="text-[10px] text-muted-foreground">{t("formulas.masterWeight")}</p>
                        <p className="text-sm font-semibold">{f.baseWeight} g</p>
                      </div>
                      <div className="rounded-lg border border-border bg-secondary/40 p-2">
                        <p className="text-[10px] text-muted-foreground">{t("formulas.formulaCost")}</p>
                        <p className="text-sm font-semibold text-primary">
                          {formatMoneyDisplay(computeFormulaTotalCost(f.components))}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {f.components.map((c) => (
                        <div key={c.id} className="flex justify-between text-[11px]">
                          <span className="truncate text-muted-foreground">
                            {c.productCode} - {c.description}
                          </span>
                          <span className="font-medium">{c.baseQty} g</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end gap-1">
                      {!readOnly && (
                        <>
                          <Button size="icon" variant="ghost" className="w-7 h-7" onClick={() => openEdit(f)}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="w-7 h-7"
                            onClick={() => setFormulas((prev) => prev.filter((x) => x.id !== f.id))}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="border-border bg-gradient-to-br from-primary/5 to-card">
          <CardContent className="pt-5 space-y-3">
            <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              {t("formulas.masterDetail")}
            </p>
            <p className="text-sm text-muted-foreground">{t("formulas.masterDetailSub")}</p>
            <Badge variant="outline">{tParams("formulas.activeTemplates", { count: formulas.length })}</Badge>
          </CardContent>
        </Card>
      </div>

      {openModal && (
        <FormulaModal
          initial={current ?? undefined}
          catalogProducts={catalogProducts}
          onSave={saveFormula}
          onClose={() => setOpenModal(false)}
          readOnly={readOnly || saving}
        />
      )}
    </div>
  )
}
