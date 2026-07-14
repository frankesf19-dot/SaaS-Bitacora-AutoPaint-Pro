import { clearSessionProfileCache } from "@/lib/session-profile-cache"

/** Limpia tokens de Supabase y caché local tras fallo de sesión/perfil. */
export function clearSupabaseAuthStorage() {
  if (typeof window === "undefined") return
  try {
    clearSessionProfileCache()
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key && (key.startsWith("sb-") || key.includes("supabase.auth"))) {
        keys.push(key)
      }
    }
    keys.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    /* ignore */
  }
}
