import { add, proportionalCost, ruleOfThree } from "@/lib/precision-math"

export interface FormulaComponent {
  id: string
  productCode: string
  description: string
  unit: string
  stock: number
  baseQty: number
  costPerUnit: number
}

export interface PaintFormulaMaster {
  id: string
  name: string
  clientCode: string
  assemblerCode: string
  assembler: string
  automobile: string
  year: string
  color: string
  notes: string
  baseWeight: number
  components: FormulaComponent[]
}

export const ASSEMBLERS = ["Nissan", "Toyota", "Honda", "Mazda", "Ford", "Volkswagen"]

export const INVENTORY_PRODUCTS = [
  { code: "PC-2100", description: "Monocapa Blanco", unit: "g", stock: 1520, costPerUnit: 0.32 },
  { code: "PC-2200", description: "Monocapa Negro", unit: "g", stock: 0, costPerUnit: 0.34 },
  { code: "ALU-110", description: "Aluminio fino", unit: "g", stock: 630, costPerUnit: 0.46 },
  { code: "RB-901", description: "Rojo bicapa base", unit: "g", stock: 420, costPerUnit: 0.52 },
  { code: "TR-100", description: "Transparente 2K", unit: "g", stock: 980, costPerUnit: 0.28 },
  { code: "PRL-500", description: "Perla concentrada", unit: "g", stock: 250, costPerUnit: 0.78 },
  { code: "GRS-300", description: "Gris humo pigmento", unit: "g", stock: 390, costPerUnit: 0.41 },
  { code: "AD-77", description: "Aditivo nivelador", unit: "g", stock: 700, costPerUnit: 0.2 },
]

export const SAMPLE_FORMULA_CATALOG: PaintFormulaMaster[] = [
  {
    id: "for-blanco-perlado",
    name: "Blanco Perlado",
    clientCode: "PRR35",
    assemblerCode: "ARM-001",
    assembler: "Nissan",
    automobile: "March",
    year: "2022",
    color: "Blanco Perla",
    notes: "Receta para paneles exteriores con acabado tricapa.",
    baseWeight: 100,
    components: [
      { id: "c1", productCode: "PC-2100", description: "Monocapa Blanco", unit: "g", stock: 1520, baseQty: 42, costPerUnit: 0.32 },
      { id: "c2", productCode: "PRL-500", description: "Perla concentrada", unit: "g", stock: 250, baseQty: 8, costPerUnit: 0.78 },
      { id: "c3", productCode: "TR-100", description: "Transparente 2K", unit: "g", stock: 980, baseQty: 38, costPerUnit: 0.28 },
      { id: "c4", productCode: "AD-77", description: "Aditivo nivelador", unit: "g", stock: 700, baseQty: 12, costPerUnit: 0.2 },
    ],
  },
  {
    id: "for-gris-metalico",
    name: "Gris Metálico",
    clientCode: "PRR35",
    assemblerCode: "ARM-004",
    assembler: "Mazda",
    automobile: "Mazda 3",
    year: "2021",
    color: "Gris Metálico",
    notes: "Ideal para reparación parcial en puertas y salpicaderas.",
    baseWeight: 120,
    components: [
      { id: "c1", productCode: "PC-2200", description: "Monocapa Negro", unit: "g", stock: 0, baseQty: 18, costPerUnit: 0.34 },
      { id: "c2", productCode: "GRS-300", description: "Gris humo pigmento", unit: "g", stock: 390, baseQty: 44, costPerUnit: 0.41 },
      { id: "c3", productCode: "ALU-110", description: "Aluminio fino", unit: "g", stock: 630, baseQty: 32, costPerUnit: 0.46 },
      { id: "c4", productCode: "TR-100", description: "Transparente 2K", unit: "g", stock: 980, baseQty: 26, costPerUnit: 0.28 },
    ],
  },
  {
    id: "for-rojo-bicapa",
    name: "Rojo Bicapa",
    clientCode: "PRR35",
    assemblerCode: "ARM-007",
    assembler: "Toyota",
    automobile: "Yaris",
    year: "2023",
    color: "Rojo Bicapa",
    notes: "Receta para color sólido vibrante con buena cobertura.",
    baseWeight: 90,
    components: [
      { id: "c1", productCode: "RB-901", description: "Rojo bicapa base", unit: "g", stock: 420, baseQty: 34, costPerUnit: 0.52 },
      { id: "c2", productCode: "PC-2200", description: "Monocapa Negro", unit: "g", stock: 0, baseQty: 6, costPerUnit: 0.34 },
      { id: "c3", productCode: "TR-100", description: "Transparente 2K", unit: "g", stock: 980, baseQty: 40, costPerUnit: 0.28 },
      { id: "c4", productCode: "AD-77", description: "Aditivo nivelador", unit: "g", stock: 700, baseQty: 10, costPerUnit: 0.2 },
    ],
  },
]

export const PAINT_FORMULA_STORAGE_KEY = "autopaint:formula-catalog:v1"

function isFormulaComponent(v: unknown): v is FormulaComponent {
  if (!v || typeof v !== "object") return false
  const c = v as FormulaComponent
  return (
    typeof c.id === "string" &&
    typeof c.productCode === "string" &&
    typeof c.description === "string" &&
    typeof c.unit === "string" &&
    typeof c.stock === "number" &&
    typeof c.baseQty === "number" &&
    typeof c.costPerUnit === "number"
  )
}

function isPaintFormulaMaster(v: unknown): v is PaintFormulaMaster {
  if (!v || typeof v !== "object") return false
  const f = v as PaintFormulaMaster
  return (
    typeof f.id === "string" &&
    typeof f.name === "string" &&
    typeof f.clientCode === "string" &&
    typeof f.assemblerCode === "string" &&
    typeof f.assembler === "string" &&
    typeof f.automobile === "string" &&
    typeof f.year === "string" &&
    typeof f.color === "string" &&
    typeof f.notes === "string" &&
    typeof f.baseWeight === "number" &&
    Array.isArray(f.components) &&
    f.components.every(isFormulaComponent)
  )
}

export function readFormulaCatalog(): PaintFormulaMaster[] {
  if (typeof window === "undefined") return SAMPLE_FORMULA_CATALOG
  try {
    const raw = window.localStorage.getItem(PAINT_FORMULA_STORAGE_KEY)
    if (!raw) return SAMPLE_FORMULA_CATALOG
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return SAMPLE_FORMULA_CATALOG
    const valid = parsed.filter(isPaintFormulaMaster)
    return valid.length > 0 ? valid : SAMPLE_FORMULA_CATALOG
  } catch {
    return SAMPLE_FORMULA_CATALOG
  }
}

export function writeFormulaCatalog(formulas: PaintFormulaMaster[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(PAINT_FORMULA_STORAGE_KEY, JSON.stringify(formulas))
}

export function computeFormulaTotalCost(components: FormulaComponent[]) {
  return add(...components.map((c) => proportionalCost(c.baseQty, c.costPerUnit)))
}

export function recalculateFormula(
  formula: PaintFormulaMaster,
  targetWeight: number
): Array<FormulaComponent & { recalculatedQty: number; proportionalCost: number }> {
  const safeTarget = Number.isFinite(targetWeight) ? Math.max(targetWeight, 0) : 0
  return formula.components.map((c) => {
    const recalculatedQty = ruleOfThree(c.baseQty, formula.baseWeight, safeTarget)
    return {
      ...c,
      recalculatedQty,
      proportionalCost: proportionalCost(recalculatedQty, c.costPerUnit),
    }
  })
}

/** Catálogo demo de pigmentos/base para mezcla; no es el inventario por sucursal. */
export function getPaintCatalogProduct(code: string) {
  const n = code.trim().toUpperCase()
  return INVENTORY_PRODUCTS.find((p) => p.code.toUpperCase() === n) ?? null
}

export function listPaintCatalogProducts() {
  return INVENTORY_PRODUCTS
}

export function isPaintCatalogProductCode(code: string) {
  return getPaintCatalogProduct(code) !== null
}
