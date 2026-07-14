const PROFILE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isProfileUuid(value: string | undefined | null): value is string {
  return typeof value === "string" && PROFILE_UUID_RE.test(value)
}

/** Campos de texto opcionales en job_orders: vacío → null para Postgres. */
export function optionalTextToNull(value: string | undefined | null): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export interface ResolveAssignedToInput {
  assignedPainterId?: string
  painterName?: string
  painterProfiles: Array<{ id: string; name: string }>
  userId?: string
  operatorId?: string
}

/**
 * UUID del perfil pintor para job_orders.assigned_to.
 * Nunca devuelve nombres en texto; solo UUID válido o null.
 */
export function resolveJobOrderAssignedTo(input: ResolveAssignedToInput): string | null {
  const { assignedPainterId, painterName, painterProfiles, userId, operatorId } = input

  if (isProfileUuid(assignedPainterId)) {
    if (painterProfiles.length === 0 || painterProfiles.some((p) => p.id === assignedPainterId)) {
      return assignedPainterId
    }
  }

  const name = painterName?.trim()
  if (name) {
    const match = painterProfiles.find(
      (p) => p.name.trim().toLowerCase() === name.toLowerCase()
    )
    if (match && isProfileUuid(match.id)) return match.id
  }

  if (isProfileUuid(operatorId)) return operatorId
  if (isProfileUuid(userId)) return userId
  return null
}

/** Nombre legible del pintor para job_orders.painter (columna de texto). */
export function resolveJobOrderPainterName(
  assignedTo: string | null,
  painterName: string | undefined,
  painterProfiles: Array<{ id: string; name: string }>
): string {
  const trimmed = painterName?.trim()
  if (trimmed) return trimmed
  if (assignedTo) {
    const match = painterProfiles.find((p) => p.id === assignedTo)
    if (match?.name.trim()) return match.name.trim()
  }
  return ""
}

export function formatSupabaseError(error: unknown): string {
  if (!error || typeof error !== "object") return "Error desconocido al guardar."
  const e = error as { message?: string; details?: string; hint?: string; code?: string }
  const parts = [e.message, e.details, e.hint].filter((x) => typeof x === "string" && x.trim())
  return parts.length ? parts.join(" — ") : "Error desconocido al guardar."
}

export function isMissingColumnError(error: { message?: string; code?: string }, column: string): boolean {
  const msg = error.message?.toLowerCase() ?? ""
  return error.code === "PGRST204" || msg.includes(column.toLowerCase())
}
