/** Control total de red / SaaS (anti-mermas: visión global). */
export const ROLE_DISTRIBUIDOR = "DISTRIBUIDOR" as const
/** Gestión de taller y supervisión operativa. */
export const ROLE_GERENTE = "GERENTE" as const
/** Inventario y almacén. */
export const ROLE_ADMINISTRADOR = "ADMINISTRADOR" as const
/** Captura en piso (bitácora, mermas). */
export const ROLE_BITACORISTA = "BITACORISTA" as const

export const USER_ROLES = [
  ROLE_DISTRIBUIDOR,
  ROLE_GERENTE,
  ROLE_ADMINISTRADOR,
  ROLE_BITACORISTA,
] as const

export type UserRole = (typeof USER_ROLES)[number]

export function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value)
}

/** Mapeo de valores guardados en versiones anteriores del demo. */
export const LEGACY_DEMO_ROLE_MAP: Record<string, UserRole> = {
  MASTER_ADMIN: ROLE_DISTRIBUIDOR,
  GERENTE: ROLE_GERENTE,
  OPERADOR: ROLE_BITACORISTA,
}

export type CorporateBranchFilter = "global" | string
