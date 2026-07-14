"use server"

import { isValidPin } from "@/lib/auth-pin"
import { canResetUserPin } from "@/lib/pin-reset-permissions"
import { isUserRole, type UserRole } from "@/lib/session-types"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient } from "@supabase/supabase-js"

export type ResetUserPinResult = { ok: true } | { ok: false; error: string }

export async function resetUserPin(
  accessToken: string,
  targetUserId: string,
  newPin: string,
  confirmPin: string
): Promise<ResetUserPinResult> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
  }

  if (!isValidPin(newPin)) {
    return { ok: false, error: "El PIN debe tener exactamente 6 dígitos numéricos." }
  }

  if (newPin !== confirmPin) {
    return { ok: false, error: "Los PIN no coinciden." }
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

  const { data: targetProfile, error: targetProfileError } = await admin
    .from("profiles")
    .select("id, role, organization_id, workshop_id, is_active")
    .eq("id", targetUserId)
    .maybeSingle()

  if (targetProfileError) {
    return { ok: false, error: targetProfileError.message }
  }
  if (!targetProfile?.is_active) {
    return { ok: false, error: "El usuario destino no está activo." }
  }
  if (targetProfile.organization_id !== callerProfile.organization_id) {
    return { ok: false, error: "No puede modificar usuarios de otra organización." }
  }
  if (!isUserRole(targetProfile.role)) {
    return { ok: false, error: "Rol del usuario destino no válido." }
  }

  const allowed = canResetUserPin(
    callerProfile.role as UserRole,
    callerId,
    callerProfile.workshop_id,
    {
      id: targetProfile.id,
      role: targetProfile.role as UserRole,
      branchId: targetProfile.workshop_id ?? "",
    }
  )

  if (!allowed) {
    return { ok: false, error: "No tiene permiso para restablecer el PIN de este usuario." }
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(targetUserId, {
    password: newPin,
  })

  if (updateError) {
    return { ok: false, error: updateError.message }
  }

  return { ok: true }
}
