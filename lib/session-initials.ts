/** Iniciales por defecto de la app (sin sesión o sin datos de usuario). */
export const APP_DEFAULT_INITIALS = "AP"

function initialsFromNameParts(parts: string[]): string {
  if (parts.length === 0) return ""

  const first = parts[0]!
  if (parts.length >= 2 && first.length === 2) {
    return first.toUpperCase()
  }
  if (parts.length >= 2) {
    const second = parts[1]!
    return `${first[0] ?? ""}${second[0] ?? ""}`.toUpperCase()
  }

  return first.slice(0, 2).toUpperCase()
}

/**
 * Iniciales desde display_name de usuario:
 * - Una palabra: primeras 2 letras (jose → JO).
 * - Varias palabras: primera letra de las dos primeras (Javier Molina → JM, R Abrasivos → RA).
 */
export function initialsFromDisplayName(name: string): string {
  const clean = name.trim()
  if (!clean) return ""
  return initialsFromNameParts(clean.split(/\s+/).filter(Boolean))
}

/** Iniciales de marca / organización (ej. RS Pinturas → RS, R Abrasivos → RA). */
export function initialsFromBrandName(name: string): string {
  const clean = name.trim()
  if (!clean) return APP_DEFAULT_INITIALS
  const initials = initialsFromNameParts(clean.split(/\s+/).filter(Boolean))
  return initials || APP_DEFAULT_INITIALS
}

export function initialsFromEmail(email: string): string {
  const local = email.trim().split("@")[0]?.trim() ?? ""
  if (!local) return ""
  if (local.length >= 2) return local.slice(0, 2).toUpperCase()
  return local[0]!.toUpperCase()
}

/** Prioridad: display_name del perfil → email. Sin sesión: iniciales de la app. */
export function resolveSessionInitials(input: {
  displayName: string
  email: string
  isAuthenticated: boolean
}): string {
  if (!input.isAuthenticated) return APP_DEFAULT_INITIALS

  const fromName = initialsFromDisplayName(input.displayName.trim())
  if (fromName) return fromName

  const fromEmail = initialsFromEmail(input.email)
  if (fromEmail) return fromEmail

  return APP_DEFAULT_INITIALS
}
