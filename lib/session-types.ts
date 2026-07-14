/** Control total de red / SaaS (anti-mermas: visión global). */
export const ROLE_DISTRIBUIDOR = "DISTRIBUIDOR" as const
/** Gestión de taller y supervisión operativa. */
export const ROLE_GERENTE = "GERENTE" as const
/** Inventario y almacén. */
export const ROLE_ADMINISTRADOR = "ADMINISTRADOR" as const
/** Captura en piso (bitácora, mermas). */
export const ROLE_BITACORISTA = "BITACORISTA" as const
/** Pintor / igualador — mezcla, fórmulas, evidencia y costos en solo lectura. */
export const ROLE_PINTOR = "PINTOR" as const
/** Visor — consulta de bitácora y exportación PDF; sin mutaciones. */
export const ROLE_VISOR = "VISOR" as const

export const USER_ROLES = [
  ROLE_DISTRIBUIDOR,
  ROLE_GERENTE,
  ROLE_ADMINISTRADOR,
  ROLE_BITACORISTA,
  ROLE_PINTOR,
  ROLE_VISOR,
] as const

export type UserRole = (typeof USER_ROLES)[number]

export function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value)
}

/** Operadores de piso con OT asignadas por usuario. */
export function isAssignedOrdersRole(role: UserRole): boolean {
  return role === ROLE_BITACORISTA || role === ROLE_PINTOR
}

export type CorporateBranchFilter = "global" | string
