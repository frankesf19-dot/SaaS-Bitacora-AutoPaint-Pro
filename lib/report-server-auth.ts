import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { can, type AppPermission } from "@/lib/permissions"
import { isUserRole, type UserRole } from "@/lib/session-types"

export type ReportAuthContext = {
  userId: string
  role: UserRole
  organizationId: string
  client: SupabaseClient
}

export function supabaseEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) return null
  return { url, anonKey }
}

export async function resolveReportAuth(
  accessToken: string,
  organizationId: string
): Promise<{ ok: true; ctx: ReportAuthContext } | { ok: false; error: string }> {
  const env = supabaseEnv()
  if (!env) {
    return { ok: false, error: "Configuración de Supabase incompleta." }
  }
  if (!accessToken?.trim()) {
    return { ok: false, error: "Sesión no válida." }
  }

  const authClient = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: caller, error: callerError } = await authClient.auth.getUser(accessToken)
  if (callerError || !caller.user) {
    return { ok: false, error: callerError?.message ?? "Sesión expirada." }
  }

  const client = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("role, organization_id, workshop_id")
    .eq("id", caller.user.id)
    .maybeSingle()

  if (profileError) {
    return { ok: false, error: profileError.message }
  }
  if (!profile?.organization_id) {
    return { ok: false, error: "Perfil sin organización asignada." }
  }
  if (profile.organization_id !== organizationId) {
    return { ok: false, error: "No autorizado para esta organización." }
  }
  if (!profile.role || !isUserRole(profile.role)) {
    return { ok: false, error: "Rol de usuario no válido." }
  }

  return {
    ok: true,
    ctx: {
      userId: caller.user.id,
      role: profile.role,
      organizationId: profile.organization_id,
      client,
    },
  }
}

export function assertReportPermission(
  role: UserRole,
  permission: AppPermission
): { ok: true } | { ok: false; error: string } {
  if (!can(role, permission)) {
    return { ok: false, error: "No tiene permiso para este reporte." }
  }
  return { ok: true }
}

/** Valida que cada sede pertenezca a la org y sea accesible para el rol del caller. */
export async function assertWorkshopScope(
  client: SupabaseClient,
  organizationId: string,
  role: UserRole,
  workshopIds: string[],
  homeWorkshopId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const unique = [...new Set(workshopIds.filter(Boolean))]
  if (unique.length === 0) {
    return { ok: false, error: "Seleccione al menos una sede." }
  }

  const { data: workshops, error } = await client
    .from("workshops")
    .select("id")
    .eq("organization_id", organizationId)
    .in("id", unique)

  if (error) {
    return { ok: false, error: error.message }
  }
  if ((workshops ?? []).length !== unique.length) {
    return { ok: false, error: "Una o más sedes no pertenecen a su organización." }
  }

  if (role === "DISTRIBUIDOR") {
    return { ok: true }
  }

  if (!homeWorkshopId) {
    return { ok: false, error: "Su perfil no tiene sede asignada." }
  }
  if (unique.length !== 1 || unique[0] !== homeWorkshopId) {
    return { ok: false, error: "No autorizado para consultar otras sedes." }
  }

  return { ok: true }
}
