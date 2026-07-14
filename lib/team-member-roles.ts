import type { UserRole } from "@/lib/session-types"

export const CREATABLE_TEAM_ROLES = [
  "GERENTE",
  "ADMINISTRADOR",
  "BITACORISTA",
  "PINTOR",
  "VISOR",
] as const
export type CreatableTeamRole = (typeof CREATABLE_TEAM_ROLES)[number]

export const DISTRIBUTOR_CREATABLE_ROLES = ["GERENTE"] as const satisfies readonly CreatableTeamRole[]
export const GERENTE_CREATABLE_ROLES = [
  "ADMINISTRADOR",
  "BITACORISTA",
  "PINTOR",
  "VISOR",
] as const satisfies readonly CreatableTeamRole[]

const ROLE_RANK: Record<UserRole, number> = {
  BITACORISTA: 1,
  PINTOR: 1,
  VISOR: 1,
  ADMINISTRADOR: 2,
  GERENTE: 3,
  DISTRIBUIDOR: 4,
}

export interface TeamMemberTarget {
  id: string
  role: UserRole
  branchId: string
}

export function isCreatableTeamRole(value: string): value is CreatableTeamRole {
  return (CREATABLE_TEAM_ROLES as readonly string[]).includes(value)
}

export function getCreatableTeamRoles(callerRole: UserRole): readonly CreatableTeamRole[] {
  if (callerRole === "DISTRIBUIDOR") return DISTRIBUTOR_CREATABLE_ROLES
  if (callerRole === "GERENTE") return GERENTE_CREATABLE_ROLES
  return []
}

export function canCallerCreateTeamRole(callerRole: UserRole, role: CreatableTeamRole): boolean {
  return getCreatableTeamRoles(callerRole).includes(role)
}

export function canCallerManageTeamMember(
  callerRole: UserRole,
  callerWorkshopId: string | null,
  target: TeamMemberTarget
): boolean {
  if (target.role === "DISTRIBUIDOR") return false

  if (callerRole === "DISTRIBUIDOR") {
    return target.role === "GERENTE"
  }

  if (callerRole === "GERENTE") {
    return (
      (target.role === "ADMINISTRADOR" ||
        target.role === "BITACORISTA" ||
        target.role === "PINTOR" ||
        target.role === "VISOR") &&
      !!callerWorkshopId &&
      callerWorkshopId === target.branchId
    )
  }

  return false
}

export function validateTeamMemberRoleChange(
  callerRole: UserRole,
  callerId: string,
  targetId: string,
  currentTargetRole: UserRole,
  newRole: CreatableTeamRole
): { ok: true } | { ok: false; error: string } {
  if (currentTargetRole === "DISTRIBUIDOR") {
    return { ok: false, error: "No se puede modificar el rol de un distribuidor." }
  }

  if (!isCreatableTeamRole(newRole)) {
    return { ok: false, error: "Rol no válido." }
  }

  if (callerId === targetId) {
    if (callerRole !== "DISTRIBUIDOR") {
      return { ok: false, error: "No puede modificar su propio rol." }
    }
    if (newRole !== currentTargetRole) {
      return { ok: false, error: "No puede cambiar su propio rol." }
    }
  }

  if (callerRole === "DISTRIBUIDOR") {
    if (currentTargetRole !== "GERENTE") {
      return { ok: false, error: "Solo puede editar integrantes con rol Gerente." }
    }
    if (newRole !== "GERENTE") {
      return { ok: false, error: "El distribuidor solo puede asignar el rol Gerente." }
    }
    return { ok: true }
  }

  if (callerRole === "GERENTE") {
    if (!GERENTE_CREATABLE_ROLES.includes(newRole as (typeof GERENTE_CREATABLE_ROLES)[number])) {
      return { ok: false, error: "No puede asignar ese rol." }
    }
    if (!GERENTE_CREATABLE_ROLES.includes(currentTargetRole as (typeof GERENTE_CREATABLE_ROLES)[number])) {
      return { ok: false, error: "No puede modificar el rol de este integrante." }
    }
    if (newRole !== currentTargetRole && ROLE_RANK[newRole] > ROLE_RANK[currentTargetRole]) {
      return { ok: false, error: "No puede asignar un rol de nivel superior." }
    }
    return { ok: true }
  }

  if (newRole !== currentTargetRole) {
    return { ok: false, error: "Solo el distribuidor o gerente pueden cambiar roles de integrantes." }
  }

  return { ok: true }
}
