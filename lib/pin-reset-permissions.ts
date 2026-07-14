import type { UserRole } from "@/lib/session-types"

export interface PinResetTarget {
  id: string
  role: UserRole
  branchId: string
}

export function canResetUserPin(
  callerRole: UserRole,
  callerUserId: string,
  callerWorkshopId: string | null,
  target: PinResetTarget
): boolean {
  if (target.id === callerUserId) return false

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
