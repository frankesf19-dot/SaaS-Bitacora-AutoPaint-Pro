import { cloneBaseInventory, type InventoryItem } from "@/lib/inventory-store"
import type { SavedWorkOrder, WasteLogEntry } from "@/lib/work-orders-store"

export const BRANCH_MONTERREY = "branch-mt-centro"
export const BRANCH_GDL = "branch-gdl-matriz"
export const BRANCH_CANCUN = "branch-cun"

export interface MockBranch {
  id: string
  name: string
  cityLabel: string
  /** Índice 0–100 para comparativa ejecutiva demo */
  efficiencyScore: number
}

export const MOCK_BRANCHES: MockBranch[] = [
  { id: BRANCH_MONTERREY, name: "Monterrey Centro", cityLabel: "MTY · Nuevo León", efficiencyScore: 84 },
  { id: BRANCH_GDL, name: "Guadalajara Matriz", cityLabel: "GDL · Jalisco", efficiencyScore: 92 },
  { id: BRANCH_CANCUN, name: "Cancún Caribe", cityLabel: "CUN · Quintana Roo", efficiencyScore: 78 },
]
const BRANCHES_KEY = "autopaint:demo-branches:v1"

export function readDemoBranches(): MockBranch[] {
  if (typeof window === "undefined") return MOCK_BRANCHES
  try {
    const raw = window.localStorage.getItem(BRANCHES_KEY)
    if (!raw) return MOCK_BRANCHES
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return MOCK_BRANCHES
    const valid = parsed.filter(
      (x): x is MockBranch =>
        !!x &&
        typeof x === "object" &&
        typeof (x as MockBranch).id === "string" &&
        typeof (x as MockBranch).name === "string" &&
        typeof (x as MockBranch).cityLabel === "string" &&
        typeof (x as MockBranch).efficiencyScore === "number"
    )
    return valid.length > 0 ? valid : MOCK_BRANCHES
  } catch {
    return MOCK_BRANCHES
  }
}

export function writeDemoBranches(rows: MockBranch[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(BRANCHES_KEY, JSON.stringify(rows))
}

export interface MockOperatorProfile {
  id: string
  displayName: string
  branchId: string
  /** ml/g gastados (supervisión gerente) */
  materialsUsedDemo: number
  /** % merma */
  wastePctDemo: number
}

export const MOCK_OPERATORS: MockOperatorProfile[] = [
  { id: "op-carlos", displayName: "Carlos Vega", branchId: BRANCH_GDL, materialsUsedDemo: 48200, wastePctDemo: 2.1 },
  { id: "op-pedro", displayName: "Pedro Torres", branchId: BRANCH_GDL, materialsUsedDemo: 55100, wastePctDemo: 1.2 },
  { id: "op-luis", displayName: "Luis Hernández", branchId: BRANCH_MONTERREY, materialsUsedDemo: 39800, wastePctDemo: 4.7 },
  { id: "op-andrea", displayName: "Andrés Morales", branchId: BRANCH_CANCUN, materialsUsedDemo: 31500, wastePctDemo: 8.3 },
]

export interface DemoGerente {
  id: string
  name: string
  email: string
  branchId: string
}

const GERENTES_KEY = "autopaint:demo-gerentes:v1"

export function readGerentesDemo(): DemoGerente[] {
  if (typeof window === "undefined") return DEFAULT_GERENTES
  try {
    const raw = window.localStorage.getItem(GERENTES_KEY)
    if (!raw) return DEFAULT_GERENTES
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return DEFAULT_GERENTES
    return parsed.filter(
      (x): x is DemoGerente =>
        !!x &&
        typeof x === "object" &&
        typeof (x as DemoGerente).id === "string" &&
        typeof (x as DemoGerente).name === "string" &&
        typeof (x as DemoGerente).branchId === "string"
    )
  } catch {
    return DEFAULT_GERENTES
  }
}

export function writeGerentesDemo(rows: DemoGerente[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(GERENTES_KEY, JSON.stringify(rows))
}

export const DEFAULT_GERENTES: DemoGerente[] = [
  {
    id: "ger-patricia",
    name: "Patricia Núñez",
    email: "p.nunez@gdl.auto-paint.mx",
    branchId: BRANCH_GDL,
  },
  {
    id: "ger-roberto",
    name: "Roberto Salas",
    email: "r.salas@mty.auto-paint.mx",
    branchId: BRANCH_MONTERREY,
  },
]

function tweakInventory(branchId: string, items: InventoryItem[]): InventoryItem[] {
  return items.map((it) => {
    let q = it.quantity
    if (branchId === BRANCH_MONTERREY) q = Math.max(0, Math.round(it.quantity * 0.92))
    if (branchId === BRANCH_CANCUN) q = Math.max(0, Math.round(it.quantity * 0.78))
    // Forzar algunos críticos distintos por sede (demo alertas red)
    if (branchId === BRANCH_CANCUN && it.id === "2") q = Math.min(q, it.minStock * 0.4)
    if (branchId === BRANCH_MONTERREY && it.id === "fp-6") q = Math.min(q, it.minStock * 0.45)
    if (branchId === BRANCH_GDL && it.id === "12") q = Math.min(q, it.minStock * 0.55)
    return { ...it, quantity: q }
  })
}

export function seedInventoryForBranch(branchId: string): InventoryItem[] {
  return tweakInventory(branchId, cloneBaseInventory())
}

export function seedWorkOrdersForBranch(branchId: string): SavedWorkOrder[] {
  const now = () => new Date().toISOString()
  if (branchId === BRANCH_GDL) {
    return [
      {
        id: "wo-gdl-1",
        orderNum: "OT-GDL-901",
        company_id: branchId,
        branchId,
        assignedOperatorId: "op-carlos",
        vehicleLabel: "Honda Civic 2021",
        formulaId: "for-rojo-bicapa",
        formulaName: "Rojo Bicapa",
        targetWeight: 120,
        realPrepared: 125,
        suggestedPrice: 3180,
        status: "active",
        lines: [],
        createdAt: now(),
        snapshot: {
          orderNum: "OT-GDL-901",
          client: "GNP Seguros",
          piramide: "B",
          brand: "Honda",
          line: "Civic",
          year: "2021",
          vin: "VINDEMO901GDL",
          plates: "JGD-8891",
          colorCode: "R-526",
          colorName: "Rojo Candy",
          painter: "Carlos Vega",
          toneVariant: "Sin ajuste",
          pieces: [{ label: "Cofre", quantity: 1, mode: "external" }],
          processives: [],
          formulaCode: "PRR35",
        },
      },
      {
        id: "wo-gdl-2",
        orderNum: "OT-GDL-902",
        company_id: branchId,
        branchId,
        assignedOperatorId: "op-pedro",
        vehicleLabel: "VW Jetta 2020",
        formulaId: "for-gris-metalico",
        formulaName: "Gris Metálico",
        targetWeight: 100,
        realPrepared: 100,
        suggestedPrice: 2760,
        status: "active",
        lines: [],
        createdAt: now(),
        snapshot: {
          orderNum: "OT-GDL-902",
          client: "Qualitas",
          piramide: "A",
          brand: "Volkswagen",
          line: "Jetta",
          year: "2020",
          vin: "VINDEMO902GDL",
          plates: "PLK-4420",
          colorCode: "G-526M",
          colorName: "Gris Metálico",
          painter: "Pedro Torres",
          pieces: [{ label: "Puerta chofer", quantity: 1, mode: "both" }],
          processives: [],
          formulaCode: "PRR35",
        },
      },
    ]
  }
  if (branchId === BRANCH_MONTERREY) {
    return [
      {
        id: "wo-mty-1",
        orderNum: "OT-MTY-201",
        company_id: branchId,
        branchId,
        assignedOperatorId: "op-luis",
        vehicleLabel: "Nissan Sentra 2023",
        formulaId: "for-blanco-perlado",
        formulaName: "Blanco Perlado",
        targetWeight: 100,
        realPrepared: 108,
        suggestedPrice: 2950,
        status: "active",
        lines: [],
        createdAt: now(),
        snapshot: {
          orderNum: "OT-MTY-201",
          client: "AXA Seguros",
          piramide: "C",
          brand: "Nissan",
          line: "Sentra",
          year: "2023",
          vin: "VINDEMO201MTY",
          plates: "MTY-1203",
          colorCode: "NH-883",
          colorName: "Blanco Perla",
          painter: "Luis Hernández",
          pieces: [{ label: "Salpicadera delantera", quantity: 1, mode: "internal" }],
          processives: [],
          formulaCode: "PRR35",
        },
      },
    ]
  }
  return [
    {
      id: "wo-cun-1",
      orderNum: "OT-CUN-501",
      company_id: branchId,
      branchId,
      assignedOperatorId: "op-andrea",
      vehicleLabel: "Mazda 3 2022",
      formulaId: "for-rojo-bicapa",
      formulaName: "Rojo Bicapa",
      targetWeight: 110,
      realPrepared: 118,
      suggestedPrice: 3320,
      status: "active",
      lines: [],
      createdAt: now(),
      snapshot: {
        orderNum: "OT-CUN-501",
        client: "HDI Seguros",
        piramide: "A",
        brand: "Mazda",
        line: "Mazda 3",
        year: "2022",
        vin: "VINDEMO501CUN",
        plates: "CUN-8844",
        colorCode: "3R3",
        colorName: "Rojo Bicapa",
        painter: "Andrés Morales",
        pieces: [{ label: "Facia delantera", quantity: 1, mode: "external" }],
        processives: [],
        formulaCode: "PRR35",
      },
    },
  ]
}

export function seedWasteLogsDemo(branchId: string): WasteLogEntry[] {
  const company = branchId
  if (branchId === BRANCH_GDL) {
    return [
      {
        id: "waste-gdl-1",
        company_id: company,
        orderId: "wo-gdl-1",
        orderNum: "OT-GDL-901",
        formulaId: "for-rojo-bicapa",
        theoretical: 120,
        real: 125,
        waste: 5,
        reason: "Merma por Preparación",
        createdAt: new Date().toISOString(),
      },
    ]
  }
  if (branchId === BRANCH_MONTERREY) {
    return [
      {
        id: "waste-mty-1",
        company_id: company,
        orderId: "wo-mty-1",
        orderNum: "OT-MTY-201",
        formulaId: "for-blanco-perlado",
        theoretical: 100,
        real: 108,
        waste: 8,
        reason: "Merma por Preparación",
        createdAt: new Date().toISOString(),
      },
    ]
  }
  return [
    {
      id: "waste-cun-1",
      company_id: company,
      orderId: "wo-cun-1",
      orderNum: "OT-CUN-501",
      formulaId: "for-rojo-bicapa",
      theoretical: 110,
      real: 118,
      waste: 8,
      reason: "Merma por Preparación",
      createdAt: new Date().toISOString(),
    },
  ]
}
