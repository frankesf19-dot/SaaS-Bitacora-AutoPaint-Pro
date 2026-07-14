export type SupplyType = "SISTEMA_PRINCIPAL" | "COMPLEMENTARIOS_ALIADOS"

export type JobOrderType = "NORMAL" | "RETRABAJO" | "CORTESIA"

export const SUPPLY_TYPE_OPTIONS: { value: SupplyType; label: string }[] = [
  { value: "SISTEMA_PRINCIPAL", label: "Sistema principal" },
  { value: "COMPLEMENTARIOS_ALIADOS", label: "Complementarios / Aliados" },
]

export const JOB_ORDER_TYPE_OPTIONS: { value: JobOrderType; label: string }[] = [
  { value: "NORMAL", label: "Normal" },
  { value: "RETRABAJO", label: "Retrabajo / Garantía" },
  { value: "CORTESIA", label: "Cortesía" },
]

export function normalizeJobOrderType(
  otType: JobOrderType | string | undefined | null
): JobOrderType {
  const normalized = String(otType ?? "NORMAL").toUpperCase()
  if (normalized === "RETRABAJO" || normalized === "CORTESIA" || normalized === "NORMAL") {
    return normalized
  }
  return "NORMAL"
}

export function isReworkOrder(otType: JobOrderType | string | undefined | null): boolean {
  return normalizeJobOrderType(otType) === "RETRABAJO"
}

export function isCourtesyOrder(otType: JobOrderType | string | undefined | null): boolean {
  return normalizeJobOrderType(otType) === "CORTESIA"
}

/** Solo las OT NORMAL generan ingreso en dashboard y reportes financieros. */
export function isRevenueOrder(otType: JobOrderType | string | undefined | null): boolean {
  return normalizeJobOrderType(otType) === "NORMAL"
}

export function supplyTypeLabel(type: SupplyType | string | undefined): string {
  return SUPPLY_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? "Sistema principal"
}
