/** Dominio corporativo (ej. jose → jose@yatu.com). */
export const DEFAULT_LOGIN_EMAIL_DOMAIN =
  process.env.NEXT_PUBLIC_LOGIN_EMAIL_DOMAIN?.trim().toLowerCase() || "yatu.com"

export const LOGIN_EMAIL_SUFFIX = `@${DEFAULT_LOGIN_EMAIL_DOMAIN}`

export const UNAUTHORIZED_DOMAIN_ERROR = `Solo se permiten accesos autorizados del dominio ${LOGIN_EMAIL_SUFFIX}`

/** Limpia el prefijo de correo (sin @ ni dominio). */
export function sanitizeEmailUsername(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/@.*$/, "")
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9._-]/g, "")
}

/** Arma el correo completo a partir del prefijo de usuario. */
export function buildOrganizationEmail(username: string): string {
  const local = sanitizeEmailUsername(username)
  if (!local) return ""
  return `${local}@${DEFAULT_LOGIN_EMAIL_DOMAIN}`
}

/** Convierte nombre de usuario o correo completo al email corporativo. */
export function resolveLoginEmail(usernameOrEmail: string): string {
  const raw = usernameOrEmail.trim().toLowerCase()
  if (!raw) return ""
  if (raw.includes("@")) return raw
  return buildOrganizationEmail(raw)
}

export function parseEmailUsername(email: string): string {
  const raw = email.trim().toLowerCase()
  const at = raw.indexOf("@")
  if (at <= 0) return sanitizeEmailUsername(raw)
  return sanitizeEmailUsername(raw.slice(0, at))
}

export function isAuthorizedOrganizationEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase()
  return normalized.endsWith(LOGIN_EMAIL_SUFFIX) && normalized.length > LOGIN_EMAIL_SUFFIX.length
}

export function validateAuthorizedLoginEmail(
  usernameOrEmail: string
): { ok: true; email: string } | { ok: false; error: string } {
  const raw = usernameOrEmail.trim()
  if (!raw) {
    return { ok: false, error: "Ingrese su nombre de usuario." }
  }

  const resolved = resolveLoginEmail(raw)
  if (!resolved) {
    return { ok: false, error: "Usuario no válido." }
  }

  if (!isAuthorizedOrganizationEmail(resolved)) {
    return { ok: false, error: UNAUTHORIZED_DOMAIN_ERROR }
  }

  return { ok: true, email: resolved }
}
