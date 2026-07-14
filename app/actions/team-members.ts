"use server"

import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import type { OrgTeamMember } from "@/lib/workshops-store"
import { isUserRole } from "@/lib/session-types"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

type ActionOk<T> = { ok: true } & T
type ActionFail = { ok: false; error: string }

async function resolveAuthenticatedOrg(accessToken: string): Promise<
  | { ok: true; organizationId: string; admin: SupabaseClient }
  | ActionFail
> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida." }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false, error: "Configuración de Supabase incompleta." }
  }

  let admin: SupabaseClient
  try {
    admin = getSupabaseAdmin()
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Falta SUPABASE_SERVICE_ROLE_KEY.",
    }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: callerAuth, error: callerAuthError } = await authClient.auth.getUser(accessToken)
  if (callerAuthError || !callerAuth.user) {
    return { ok: false, error: callerAuthError?.message ?? "Sesión expirada." }
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("organization_id, is_active")
    .eq("id", callerAuth.user.id)
    .maybeSingle()

  if (profileError) return { ok: false, error: profileError.message }
  if (!profile?.is_active) return { ok: false, error: "Perfil inactivo." }

  const organizationId = profile.organization_id
  if (!organizationId) return { ok: false, error: "organization_id no disponible." }

  return { ok: true, organizationId, admin }
}

export async function listOrganizationTeamMembersAction(
  accessToken: string
): Promise<ActionOk<{ members: OrgTeamMember[] }> | ActionFail> {
  try {
    const resolved = await resolveAuthenticatedOrg(accessToken)
    if (!resolved.ok) return resolved

    const { organizationId, admin } = resolved

    const { data, error } = await admin
      .from("profiles")
      .select("id, display_name, email, workshop_id, role")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .neq("role", "DISTRIBUIDOR")
      .order("display_name")

    if (error) return { ok: false, error: error.message }

    const members: OrgTeamMember[] = (data ?? []).map((row) => ({
      id: row.id,
      name: String(row.display_name ?? "").trim() || row.email,
      email: row.email,
      branchId: row.workshop_id ?? "",
      role: isUserRole(row.role) ? row.role : "GERENTE",
    }))

    return { ok: true, members }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al cargar cartera." }
  }
}
