export const PROFILE_LOAD_ERROR_MESSAGE =
  "Error al cargar perfil. Por favor, inicie sesión de nuevo o contacte a soporte."

export const INACTIVE_ACCOUNT_LOGIN_MESSAGE =
  "Su cuenta ha sido desactivada. Contacte al administrador de su organización."

/** @deprecated Usar PROFILE_LOAD_ERROR_MESSAGE */
export const SESSION_LOAD_FAIL_MESSAGE = PROFILE_LOAD_ERROR_MESSAGE

export function loginUrlWithMessage(message: string): string {
  return `/login?msg=${encodeURIComponent(message)}`
}
