/** Longitud mínima exigida por Supabase Auth para contraseñas/PIN. */
export const PIN_LENGTH = 6

/** PIN inicial estándar para nuevos gerentes (cumple mínimo de 6 caracteres en Supabase). */
export const DEFAULT_INITIAL_PIN = "123456"

const PIN_PATTERN = /^\d{6}$/

export function isValidPin(value: string): boolean {
  return PIN_PATTERN.test(value)
}

/** PIN asignado al dar de alta un gerente (el distribuidor puede cambiarlo después en Mi Perfil). */
export function generateTemporaryPin(): string {
  return DEFAULT_INITIAL_PIN
}
