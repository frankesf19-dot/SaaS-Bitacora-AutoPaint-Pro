"use server"

import { DISPLAY_NAME_DUPLICATE_ERROR, hasDuplicateDisplayName } from "@/lib/display-name-uniqueness"
import { isAuthorizedOrganizationEmail, UNAUTHORIZED_DOMAIN_ERROR } from "@/lib/login-email"
import { can } from "@/lib/permissions"
import { isUserRole, type UserRole } from "@/lib/session-types"
import {
  canCallerManageTeamMember,
  isCreatableTeamRole,
  validateTeamMemberRoleChange,
  type CreatableTeamRole,
} from "@/lib/team-member-roles"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient } from "@supabase/supabase-js"

export type UpdateTeamMemberResult = { ok: true } | { ok: false; error: string }

export async function updateTeamMember(
  accessToken: string,
  targetUserId: string,
  patch: {
    displayName?: string
    email?: string
    branchId?: string
    role?: CreatableTeamRole
  }
): Promise<UpdateTeamMemberResult> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
  }

  if (!targetUserId) {
    return { ok: false, error: "Usuario destino no especificado." }
  }

  const displayName = patch.displayName?.trim()
  const email = patch.email?.trim().toLowerCase()
  const branchId = patch.branchId?.trim()
  const role = patch.role

  if (displayName !== undefined) {
    if (!displayName) {
      return { ok: false, error: "El nombre completo es obligatorio." }
    }
    if (displayName.length > 80) {
      return { ok: false, error: "El nombre no debe superar 80 caracteres." }
    }
  }

  if (email !== undefined && !email) {
    return { ok: false, error: "El correo no puede estar vacío." }
  }

  if (email !== undefined && !isAuthorizedOrganizationEmail(email)) {
    return { ok: false, error: UNAUTHORIZED_DOMAIN_ERROR }
  }

  if (branchId !== undefined && !branchId) {
    return { ok: false, error: "Debe seleccionar una sucursal." }
  }

  if (role !== undefined && !isCreatableTeamRole(role)) {
    return { ok: false, error: "Rol no válido." }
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
    return { ok: false, error: "No tiene permiso para editar integrantes del equipo." }
  }

  const organizationId = callerProfile.organization_id

  const { data: targetProfile, error: targetProfileError } = await admin
    .from("profiles")
    .select("id, role, organization_id, workshop_id, email, is_active")
    .eq("id", targetUserId)
    .maybeSingle()

  if (targetProfileError) {
    return { ok: false, error: targetProfileError.message }
  }
  if (!targetProfile?.is_active) {
    return { ok: false, error: "El integrante no está activo." }
  }
  if (targetProfile.organization_id !== organizationId) {
    return { ok: false, error: "No puede modificar usuarios de otra organización." }
  }
  if (!isUserRole(targetProfile.role)) {
    return { ok: false, error: "Rol del integrante no válido." }
  }

  const currentTargetRole = targetProfile.role as UserRole

  const targetManageable = canCallerManageTeamMember(callerRole, callerProfile.workshop_id, {
    id: targetProfile.id,
    role: currentTargetRole,
    branchId: targetProfile.workshop_id ?? "",
  })

  if (!targetManageable) {
    return { ok: false, error: "No puede modificar este integrante." }
  }

  if (callerRole === "GERENTE") {
    const callerWorkshopId = callerProfile.workshop_id
    if (!callerWorkshopId) {
      return { ok: false, error: "Su perfil no tiene taller asignado." }
    }
    if (branchId !== undefined && branchId !== callerWorkshopId) {
      return { ok: false, error: "No puede reasignar integrantes a otro taller." }
    }
  }

  if (role !== undefined) {
    const roleCheck = validateTeamMemberRoleChange(
      callerRole,
      callerId,
      targetUserId,
      currentTargetRole,
      role
    )
    if (!roleCheck.ok) {
      return roleCheck
    }
  }

  if (branchId !== undefined) {
    const { data: workshop, error: workshopError } = await admin
      .from("workshops")
      .select("id")
      .eq("id", branchId)
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .maybeSingle()

    if (workshopError) {
      return { ok: false, error: workshopError.message }
    }
    if (!workshop) {
      return { ok: false, error: "La sucursal seleccionada no pertenece a su organización." }
    }
  }

  if (email !== undefined && email !== targetProfile.email) {
    const { data: duplicate, error: duplicateError } = await admin
      .from("profiles")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("email", email)
      .eq("is_active", true)
      .neq("id", targetUserId)
      .maybeSingle()

    if (duplicateError) {
      return { ok: false, error: duplicateError.message }
    }
    if (duplicate) {
      return { ok: false, error: "Ya existe otro usuario activo con ese correo." }
    }
  }

  if (displayName !== undefined) {
    try {
      if (await hasDuplicateDisplayName(admin, organizationId, displayName, targetUserId)) {
        return { ok: false, error: DISPLAY_NAME_DUPLICATE_ERROR }
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "No se pudo validar el nombre." }
    }
  }

  const profileUpdate: Record<string, string> = {}
  if (displayName !== undefined) {
    profileUpdate.display_name = displayName
  }
  if (email !== undefined) {
    profileUpdate.email = email
  }
  if (branchId !== undefined) {
    profileUpdate.workshop_id = branchId
  }
  if (role !== undefined) {
    profileUpdate.role = role
  }

  if (Object.keys(profileUpdate).length > 0) {
    const { error: profileError } = await admin
      .from("profiles")
      .update(profileUpdate)
      .eq("id", targetUserId)
      .eq("organization_id", organizationId)

    if (profileError) {
      return { ok: false, error: profileError.message }
    }
  }

  const authMetadata: Record<string, string> = {}
  if (role !== undefined) authMetadata.role = role
  if (displayName !== undefined) authMetadata.display_name = displayName

  if (email !== undefined || role !== undefined || displayName !== undefined) {
    const authPatch: { email?: string; user_metadata?: Record<string, string> } = {}
    if (email !== undefined) authPatch.email = email
    if (Object.keys(authMetadata).length > 0) authPatch.user_metadata = authMetadata

    const { error: authError } = await admin.auth.admin.updateUserById(targetUserId, authPatch)
    if (authError) {
      return { ok: false, error: authError.message }
    }
  }

  return { ok: true }
}
