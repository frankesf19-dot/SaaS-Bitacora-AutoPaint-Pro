"use server"

import { can } from "@/lib/permissions"
import { canCallerManageTeamMember } from "@/lib/team-member-roles"
import { isUserRole, type UserRole } from "@/lib/session-types"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient } from "@supabase/supabase-js"

export type DeactivateTeamMemberResult = { ok: true } | { ok: false; error: string }

export async function deactivateTeamMember(
  accessToken: string,
  targetUserId: string
): Promise<DeactivateTeamMemberResult> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
  }

  if (!targetUserId) {
    return { ok: false, error: "Usuario destino no especificado." }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false, error: "Configuración de Supabase incompleta en el servidor." }
  }

  let admin
  try {
    admin = getSupabaseAdmin()
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo inicializar el cliente admin.",
    }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: callerAuth, error: callerAuthError } = await authClient.auth.getUser(accessToken)
  if (callerAuthError || !callerAuth.user) {
    return { ok: false, error: "Sesión expirada. Inicie sesión de nuevo." }
  }

  const callerId = callerAuth.user.id

  const { data: callerProfile, error: callerProfileError } = await admin
    .from("profiles")
    .select("id, role, organization_id, workshop_id, is_active")
    .eq("id", callerId)
    .maybeSingle()

  if (callerProfileError) {
    return { ok: false, error: callerProfileError.message }
  }
  if (!callerProfile?.is_active) {
    return { ok: false, error: "Su perfil no está activo." }
  }
  if (!isUserRole(callerProfile.role)) {
    return { ok: false, error: "Rol de sesión no reconocido." }
  }

  const callerRole = callerProfile.role as UserRole
  const canManageGerentes = can(callerRole, "users.manage_gerentes")
  const canManageLocalTeam = can(callerRole, "users.manage_local_team")

  if (!canManageGerentes && !canManageLocalTeam) {
    return { ok: false, error: "No tiene permiso para desactivar integrantes del equipo." }
  }

  if (callerId === targetUserId) {
    return { ok: false, error: "No puede desactivar su propia cuenta." }
  }

  const organizationId = callerProfile.organization_id

  const { data: targetProfile, error: targetProfileError } = await admin
    .from("profiles")
    .select("id, role, organization_id, workshop_id, is_active")
    .eq("id", targetUserId)
    .maybeSingle()

  if (targetProfileError) {
    return { ok: false, error: targetProfileError.message }
  }
  if (!targetProfile?.is_active) {
    return { ok: false, error: "El integrante ya está desactivado." }
  }
  if (targetProfile.organization_id !== organizationId) {
    return { ok: false, error: "No puede modificar usuarios de otra organización." }
  }
  if (!isUserRole(targetProfile.role)) {
    return { ok: false, error: "Rol del integrante no válido." }
  }

  const targetManageable = canCallerManageTeamMember(callerRole, callerProfile.workshop_id, {
    id: targetProfile.id,
    role: targetProfile.role as UserRole,
    branchId: targetProfile.workshop_id ?? "",
  })

  if (!targetManageable) {
    return { ok: false, error: "No puede desactivar este integrante." }
  }

  const { error: updateError } = await admin
    .from("profiles")
    .update({ is_active: false })
    .eq("id", targetUserId)
    .eq("organization_id", organizationId)

  if (updateError) {
    return { ok: false, error: updateError.message }
  }

  return { ok: true }
}
