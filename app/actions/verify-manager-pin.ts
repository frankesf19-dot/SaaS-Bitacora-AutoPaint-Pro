"use server"

import { isValidPin } from "@/lib/auth-pin"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

type ActionOk = {
  ok: true
  approverId: string
  approverName: string
  approverRole: "GERENTE" | "DISTRIBUIDOR"
}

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
  if (!profile.organization_id) return { ok: false, error: "organization_id no disponible." }

  return { ok: true, organizationId: profile.organization_id, admin }
}

/** Valida que el PIN pertenezca a un GERENTE o DISTRIBUIDOR activo de la misma organización. */
export async function verifyManagerPinAction(
  accessToken: string,
  pin: string
): Promise<ActionOk | ActionFail> {
  try {
    const pinTrim = pin.trim()
    if (!isValidPin(pinTrim)) {
      return { ok: false, error: "El PIN debe tener exactamente 6 dígitos numéricos." }
    }

    const resolved = await resolveAuthenticatedOrg(accessToken)
    if (!resolved.ok) return resolved

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    if (!url || !anonKey) {
      return { ok: false, error: "Configuración de Supabase incompleta." }
    }

    const { data: managers, error: managersError } = await resolved.admin
      .from("profiles")
      .select("id, display_name, email, role")
      .eq("organization_id", resolved.organizationId)
      .eq("is_active", true)
      .in("role", ["GERENTE", "DISTRIBUIDOR"])

    if (managersError) return { ok: false, error: managersError.message }
    if (!managers?.length) {
      return { ok: false, error: "No hay Gerentes ni Distribuidores activos en esta organización." }
    }

    const pinClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    for (const profile of managers) {
      const email = profile.email?.trim()
      if (!email) continue

      const { error } = await pinClient.auth.signInWithPassword({
        email,
        password: pinTrim,
      })

      if (!error) {
        await pinClient.auth.signOut()
        const role = profile.role === "DISTRIBUIDOR" ? "DISTRIBUIDOR" : "GERENTE"
        return {
          ok: true,
          approverId: profile.id,
          approverName: String(profile.display_name ?? "").trim() || email,
          approverRole: role,
        }
      }
    }

    return {
      ok: false,
      error: "PIN incorrecto o no corresponde a un Gerente o Distribuidor autorizado.",
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo verificar el PIN." }
  }
}
