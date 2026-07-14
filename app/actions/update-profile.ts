"use server"

import { DISPLAY_NAME_DUPLICATE_ERROR, hasDuplicateDisplayName } from "@/lib/display-name-uniqueness"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient } from "@supabase/supabase-js"

type ActionOk = { ok: true; display_name: string }
type ActionFail = { ok: false; error: string }

export async function updateDisplayNameAction(
  accessToken: string,
  displayName: string
): Promise<ActionOk | ActionFail> {
  try {
    const name = displayName.trim()
    if (!name) {
      return { ok: false, error: "El nombre de perfil no puede estar vacío." }
    }
    if (name.length > 80) {
      return { ok: false, error: "El nombre no debe superar 80 caracteres." }
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    if (!url || !anonKey) {
      return { ok: false, error: "Configuración de Supabase incompleta." }
    }

    let admin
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

    const userId = callerAuth.user.id

    const { data: callerProfile, error: callerProfileError } = await admin
      .from("profiles")
      .select("organization_id")
      .eq("id", userId)
      .maybeSingle()

    if (callerProfileError) {
      return { ok: false, error: callerProfileError.message }
    }
    if (!callerProfile?.organization_id) {
      return { ok: false, error: "No se encontró la organización del perfil." }
    }

    try {
      if (await hasDuplicateDisplayName(admin, callerProfile.organization_id, name, userId)) {
        return { ok: false, error: DISPLAY_NAME_DUPLICATE_ERROR }
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "No se pudo validar el nombre." }
    }

    const { data: updated, error: updateError } = await admin
      .from("profiles")
      .update({ display_name: name })
      .eq("id", userId)
      .select("id, display_name")
      .single()

    if (updateError) {
      return { ok: false, error: `${updateError.message} (${updateError.code ?? "sin código"})` }
    }
    if (!updated?.id) {
      return { ok: false, error: "No se actualizó ninguna fila en profiles." }
    }

    await admin.auth.admin.updateUserById(userId, {
      user_metadata: { display_name: name },
    })

    return { ok: true, display_name: String(updated.display_name ?? name) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al guardar el nombre." }
  }
}
