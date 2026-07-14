/** Redirección segura sin depender de useRouter (evita null.replace en producción). */
export function safeNavigate(path: string | null | undefined): void {
  if (typeof window === "undefined") return
  if (path && typeof path === "string") {
    window.location.replace(path)
  }
}
