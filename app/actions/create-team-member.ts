"use server"

import { isValidPin } from "@/lib/auth-pin"
import { DISPLAY_NAME_DUPLICATE_ERROR, hasDuplicateDisplayName } from "@/lib/display-name-uniqueness"
import { isAuthorizedOrganizationEmail, UNAUTHORIZED_DOMAIN_ERROR } from "@/lib/login-email"
import { can } from "@/lib/permissions"
import { isUserRole, type UserRole } from "@/lib/session-types"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import {
  canCallerCreateTeamRole,
  canCallerManageTeamMember,
  isCreatableTeamRole,
  validateTeamMemberRoleChange,
  type CreatableTeamRole,
} from "@/lib/team-member-roles"
import { createClient } from "@supabase/supabase-js"

export type CreateTeamMemberResult = { ok: true; userId: string } | { ok: false; error: string }

export async function createTeamMember(
  accessToken: string,
  input: {
    displayName: string
    email: string
    pin: string
    role: CreatableTeamRole
    branchId: string
  }
): Promise<CreateTeamMemberResult> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
  }

  const email = input.email.trim().toLowerCase()
  const displayName = input.displayName.trim()
  const branchId = input.branchId.trim()
  const role = input.role

  if (!displayName) {
    return { ok: false, error: "El nombre completo es obligatorio." }
  }
  if (displayName.length > 80) {
    return { ok: false, error: "El nombre no debe superar 80 caracteres." }
  }

  if (!email || !branchId) {
    return { ok: false, error: "Completa correo y sucursal." }
  }

  if (!isAuthorizedOrganizationEmail(email)) {
    return { ok: false, error: UNAUTHORIZED_DOMAIN_ERROR }
  }

  if (!isCreatableTeamRole(role)) {
    return { ok: false, error: "Rol no válido para registro." }
  }

  if (!isValidPin(input.pin)) {
    return { ok: false, error: "El PIN debe tener exactamente 6 dígitos numéricos." }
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
    return { ok: false, error: "No tiene permiso para registrar integrantes del equipo." }
  }

  if (!canCallerCreateTeamRole(callerRole, role)) {
    return { ok: false, error: "No puede registrar integrantes con ese rol." }
  }

  if (callerRole === "GERENTE") {
    const callerWorkshopId = callerProfile.workshop_id
    if (!callerWorkshopId) {
      return { ok: false, error: "Su perfil no tiene taller asignado." }
    }
    if (branchId !== callerWorkshopId) {
      return { ok: false, error: "Solo puede registrar integrantes en su propio taller." }
    }
  }

  const organizationId = callerProfile.organization_id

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

  const { data: existingProfile, error: existingError } = await admin
    .from("profiles")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("email", email)
    .eq("is_active", true)
    .maybeSingle()

  if (existingError) {
    return { ok: false, error: existingError.message }
  }
  if (existingProfile) {
    return { ok: false, error: "Ya existe un usuario activo con ese correo en su organización." }
  }

  try {
    if (await hasDuplicateDisplayName(admin, organizationId, displayName)) {
      return { ok: false, error: DISPLAY_NAME_DUPLICATE_ERROR }
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo validar el nombre." }
  }

  const { data: authUser, error: authError } = await admin.auth.admin.createUser({
    email,
    password: input.pin,
    email_confirm: true,
    user_metadata: {
      display_name: displayName,
      role,
    },
  })

  if (authError) {
    if (/already registered|already exists|duplicate/i.test(authError.message)) {
      return { ok: false, error: "Ese correo ya está registrado en Supabase Auth." }
    }
    return { ok: false, error: authError.message }
  }

  const userId = authUser.user?.id
  if (!userId) {
    return { ok: false, error: "No se pudo crear el usuario en Auth." }
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: userId,
    organization_id: organizationId,
    workshop_id: branchId,
    role,
    display_name: displayName,
    email,
    is_active: true,
  })

  if (profileError) {
    await admin.auth.admin.deleteUser(userId)
    return { ok: false, error: `No se pudo guardar el perfil: ${profileError.message}` }
  }

  return { ok: true, userId }
}
