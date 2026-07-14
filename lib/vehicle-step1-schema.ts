import { z } from "zod"

const jobOrderTypeSchema = z.enum(["NORMAL", "RETRABAJO", "CORTESIA"])

/** Paso 1 — Vehículo. Todos obligatorios salvo VIN. */
export const vehicleStep1Schema = z.object({
  orderNum: z.string().min(1, "Campo obligatorio"),
  otType: jobOrderTypeSchema,
  client: z.string().min(1, "Campo obligatorio"),
  serviceSource: z.string().min(1, "Campo obligatorio"),
  advisorConsultant: z.string().min(1, "Campo obligatorio"),
  piramide: z.string().min(1, "Campo obligatorio"),
  brand: z.string().min(1, "Campo obligatorio"),
  line: z.string().min(1, "Campo obligatorio"),
  year: z.string().min(1, "Campo obligatorio"),
  vin: z.string().optional(),
  plates: z.string().min(1, "Campo obligatorio"),
  colorCode: z.string().min(1, "Campo obligatorio"),
  colorName: z.string().min(1, "Campo obligatorio"),
  painter: z.string().min(1, "Campo obligatorio"),
  /** Solo para cálculos internos; no validado en paso 1 */
  vehicleSize: z.string().default("Compacto"),
})

export type VehicleStep1Data = z.infer<typeof vehicleStep1Schema>
export type JobOrderType = z.infer<typeof jobOrderTypeSchema>

export function parseVehicleStep1Errors(data: unknown): Record<string, string> {
  const r = vehicleStep1Schema.safeParse(data)
  if (r.success) return {}
  const out: Record<string, string> = {}
  for (const issue of r.error.issues) {
    const path = issue.path[0]
    if (typeof path === "string" && !out[path]) out[path] = issue.message
  }
  return out
}
