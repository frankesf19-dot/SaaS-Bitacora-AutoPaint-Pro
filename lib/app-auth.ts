/** Sesión de acceso a la app (demo). Credenciales fijas en pantalla de login. */

export const AUTH_STORAGE_KEY = "autopaint:app-auth:v1"

export function isAppAuthenticated(): boolean {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(AUTH_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

export function setAppAuthenticated(): void {
  if (typeof window === "undefined") return
  window.localStorage.setItem(AUTH_STORAGE_KEY, "1")
}

export function clearAppAuthenticated(): void {
  if (typeof window === "undefined") return
  window.localStorage.removeItem(AUTH_STORAGE_KEY)
}
