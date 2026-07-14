import type { InventoryItem } from "@/lib/inventory-store"
import type { FormulaComponent, PaintFormulaMaster } from "@/lib/paint-formulas"
import type { SavedWorkOrder } from "@/lib/work-orders-store"
import type { JobOrderType, SupplyType } from "@/lib/supply-types"
import type { Database, InventoryUnit } from "@/lib/supabase/database.types"

type InventoryRow = Database["public"]["Tables"]["inventory_items"]["Row"]
type FormulaRow = Database["public"]["Tables"]["paint_formulas"]["Row"]
type ComponentRow = Database["public"]["Tables"]["formula_components"]["Row"]
type JobOrderRow = Database["public"]["Tables"]["job_orders"]["Row"]
type PieceRow = Database["public"]["Tables"]["job_order_pieces"]["Row"]
type MixLineRow = Database["public"]["Tables"]["job_order_mix_lines"]["Row"]
type ProcessiveRow = Database["public"]["Tables"]["job_order_processives"]["Row"]
type WorkshopRow = Database["public"]["Tables"]["workshops"]["Row"]

export function mapInventoryRow(row: InventoryRow): InventoryItem {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    quantity: Number(row.quantity),
    unit: row.unit,
    minStock: Number(row.min_stock),
    costPerUnit: Number(row.cost_per_unit),
    supplier: row.supplier,
    productCode: row.product_code ?? undefined,
    supplyType: (row as InventoryRow & { supply_type?: SupplyType }).supply_type ?? "SISTEMA_PRINCIPAL",
    mixingRatio: String((row as InventoryRow & { mixing_ratio?: string | null }).mixing_ratio ?? ""),
  }
}

export function mapWorkshopRow(row: WorkshopRow) {
  return {
    id: row.id,
    name: row.name ?? "",
    code: row.code,
    cityLabel: row.city_label ?? "",
    efficiencyScore: row.efficiency_score != null ? Number(row.efficiency_score) : 0,
  }
}

export function mapFormulaRows(
  formula: FormulaRow,
  components: ComponentRow[]
): PaintFormulaMaster {
  return {
    id: formula.id,
    name: formula.name,
    clientCode: formula.client_code,
    assemblerCode: formula.assembler_code,
    assembler: formula.assembler,
    automobile: formula.automobile,
    year: formula.year,
    color: formula.color,
    notes: formula.notes,
    baseWeight: Number(formula.base_weight),
    components: components
      .filter((c) => c.formula_id === formula.id)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(mapComponentRow),
  }
}

function mapComponentRow(row: ComponentRow): FormulaComponent {
  return {
    id: row.id,
    productCode: row.product_code,
    description: row.description,
    unit: row.unit,
    stock: 0,
    baseQty: Number(row.base_qty),
    costPerUnit: Number(row.cost_per_unit),
    inventoryItemId: row.inventory_item_id ?? undefined,
  }
}

export function mapJobOrderRow(
  row: JobOrderRow,
  pieces: PieceRow[],
  mixLines: MixLineRow[],
  processives: ProcessiveRow[]
): SavedWorkOrder {
  const snapshot = row.snapshot as SavedWorkOrder["snapshot"] | null
  const draftWizard = row.draft_wizard as SavedWorkOrder["draftWizard"] | null

  const linesFromMix = mixLines.map((l) => ({
    productCode: l.product_code,
    description: l.description,
    quantity: Number(l.actual_qty ?? l.theoretical_qty),
    unit: l.unit,
  }))

  const mixPersistLines = mixLines.map((l) => ({
    productCode: l.product_code,
    description: l.description,
    unit: l.unit,
    costPerUnit: Number(l.cost_per_unit),
    theoreticalQty: Number(l.theoretical_qty),
    actualQty: Number(l.actual_qty ?? l.theoretical_qty),
    mixingRatio: (l as MixLineRow & { mixing_ratio?: string | null }).mixing_ratio ?? null,
    supplyType:
      ((l as MixLineRow & { supply_type?: SupplyType }).supply_type ??
        "SISTEMA_PRINCIPAL") as SupplyType,
    lineSubtotal: Number(
      (l as MixLineRow & { line_subtotal?: number }).line_subtotal ??
        Number(l.actual_qty ?? l.theoretical_qty) * Number(l.cost_per_unit)
    ),
  }))

  return {
    id: row.id,
    orderNum: row.order_num,
    company_id: row.organization_id,
    branchId: row.workshop_id,
    assignedOperatorId: row.assigned_to ?? undefined,
    status: row.status,
    otType: (row.ot_type ?? snapshot?.otType ?? "NORMAL") as JobOrderType,
    serviceSource: row.service_source ?? snapshot?.serviceSource ?? row.client,
    advisorConsultant: row.advisor_consultant ?? snapshot?.advisorConsultant ?? "",
    vehicleLabel: row.vehicle_label ?? `${row.brand} ${row.line} ${row.year}`.trim(),
    formulaId: row.formula_id ?? "",
    formulaName: row.formula_name ?? "",
    targetWeight: Number(row.target_weight),
    realPrepared: Number(row.real_prepared),
    suggestedPrice: Number(row.suggested_price ?? 0),
    confirmedAt: row.confirmed_at ?? null,
    lines: linesFromMix,
    mixPersistLines: mixPersistLines.length > 0 ? mixPersistLines : undefined,
    createdAt: row.created_at,
    snapshot: snapshot ?? {
      orderNum: row.order_num,
      otType: (row.ot_type ?? "NORMAL") as JobOrderType,
      client: row.client,
      serviceSource: row.service_source ?? row.client,
      advisorConsultant: row.advisor_consultant ?? "",
      piramide: row.piramide,
      brand: row.brand,
      line: row.line,
      year: row.year,
      vin: row.vin ?? undefined,
      plates: row.plates,
      colorCode: row.color_code,
      colorName: row.color_name,
      painter: row.painter,
      toneVariant: row.tone_variant ?? undefined,
      pieces: pieces.map((p) => ({
        label: p.label,
        quantity: p.quantity,
        mode: p.mode,
      })),
      processives: processives.map((p) => ({
        name: p.name,
        qty: Number(p.qty),
        unit: p.unit,
        costPerUnit: Number(p.cost_per_unit),
        supplyType: (p as typeof p & { supply_type?: SupplyType }).supply_type ?? "COMPLEMENTARIOS_ALIADOS",
        lineSubtotal: Number((p as typeof p & { line_subtotal?: number }).line_subtotal ?? Number(p.qty) * Number(p.cost_per_unit)),
      })),
      formulaCode: row.formula_code ?? undefined,
    },
    draftWizard: draftWizard ?? undefined,
  }
}

export function toInventoryUnit(unit: string): InventoryUnit {
  if (unit === "ml" || unit === "g" || unit === "pzas" || unit === "rollos") return unit
  return "pzas"
}
