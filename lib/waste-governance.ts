import { safeNumber } from "@/lib/analytics-safe"

/** Umbral de merma de preparación (teórico vs real) que exige aprobación gerencial. */
export const CRITICAL_WASTE_THRESHOLD_PCT = 10

export function computePrepWastePct(theoretical: number, real: number): number {
  const theoreticalSafe = safeNumber(theoretical)
  const realSafe = safeNumber(real)
  if (theoreticalSafe <= 0) return 0
  const waste = Math.max(0, realSafe - theoreticalSafe)
  return (waste / theoreticalSafe) * 100
}

export function isCriticalPrepWaste(theoretical: number, real: number): boolean {
  return computePrepWastePct(theoretical, real) > CRITICAL_WASTE_THRESHOLD_PCT
}

export function canCloseOrderWithWaste(input: {
  targetWeight: number
  realPrepared: number
  criticalWasteApproved: boolean
}): { allowed: boolean; wastePct: number; requiresApproval: boolean } {
  const wastePct = computePrepWastePct(input.targetWeight, input.realPrepared)
  const requiresApproval = isCriticalPrepWaste(input.targetWeight, input.realPrepared)
  const allowed = !requiresApproval || input.criticalWasteApproved
  return { allowed, wastePct, requiresApproval }
}
