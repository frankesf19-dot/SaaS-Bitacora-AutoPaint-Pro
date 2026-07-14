"use server"

import { can } from "@/lib/permissions"
import { isUserRole, ROLE_DISTRIBUIDOR, type UserRole } from "@/lib/session-types"
import { isValidPin } from "@/lib/auth-pin"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { mapWorkshopRow } from "@/lib/supabase/mappers"
import { MAX_ACTIVE_WORKSHOPS, WORKSHOP_LIMIT_REACHED_MESSAGE } from "@/lib/workshop-limits"
import { createClient } from "@supabase/supabase-js"

type WorkshopDto = {
  id: string
  name: string
  code: string
  cityLabel: string
  efficiencyScore: number
}

type ActionOk<T> = { ok: true } & T
type ActionFail = { ok: false; error: string }

function workshopCodeFromName(name: string): string {
  const fromWords =
    name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 6) || "WS"
  return fromWords
}

async function resolveUniqueWorkshopCode(
  admin: ReturnType<typeof getSupabaseAdmin>,
  organizationId: string,
  name: string
): Promise<string> {
  const base = workshopCodeFromName(name)
  for (let i = 0; i < 12; i += 1) {
    const suffix = i === 0 ? "" : String(i)
    const code = `${base.slice(0, Math.max(1, 6 - suffix.length))}${suffix}`
    const { data } = await admin
      .from("workshops")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("code", code)
      .maybeSingle()
    if (!data) return code
  }
  return `WS${Date.now().toString(36).slice(-4).toUpperCase()}`
}

async function getCallerContext(accessToken: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false as const, error: "Configuración de Supabase incompleta en el servidor." }
  }

  let admin
  try {
    admin = getSupabaseAdmin()
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "Falta SUPABASE_SERVICE_ROLE_KEY.",
    }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: callerAuth, error: callerAuthError } = await authClient.auth.getUser(accessToken)
  if (callerAuthError || !callerAuth.user) {
    return { ok: false as const, error: "Sesión expirada. Inicie sesión de nuevo." }
  }

  const { data: callerProfile, error: callerProfileError } = await admin
    .from("profiles")
    .select("id, role, organization_id, is_active, email")
    .eq("id", callerAuth.user.id)
    .maybeSingle()

  if (callerProfileError) {
    return { ok: false as const, error: callerProfileError.message }
  }
  if (!callerProfile?.is_active) {
    return { ok: false as const, error: "Su perfil no está activo." }
  }
  if (!isUserRole(callerProfile.role)) {
    return { ok: false as const, error: "Rol de sesión no reconocido." }
  }

  const callerRole = callerProfile.role as UserRole
  if (!can(callerRole, "settings.network")) {
    return { ok: false as const, error: "No tiene permiso para gestionar talleres." }
  }

  return {
    ok: true as const,
    admin,
    organizationId: callerProfile.organization_id as string,
    callerEmail: String(callerProfile.email ?? callerAuth.user.email ?? "").trim().toLowerCase(),
    callerRole,
  }
}

export async function countActiveWorkshopsAction(
  accessToken: string
): Promise<ActionOk<{ count: number }> | ActionFail> {
  try {
    const ctx = await getCallerContext(accessToken)
    if (!ctx.ok) return ctx

    const { count, error } = await ctx.admin
      .from("workshops")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.organizationId)
      .eq("is_active", true)

    if (error) return { ok: false, error: error.message }
    return { ok: true, count: count ?? 0 }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo contar talleres." }
  }
}

export async function createWorkshopAction(
  accessToken: string,
  input: { name: string; cityLabel: string }
): Promise<ActionOk<{ workshop: WorkshopDto }> | ActionFail> {
  try {
    const name = input.name.trim()
    const cityLabel = input.cityLabel.trim()
    if (!name || !cityLabel) {
      return { ok: false, error: "Completa nombre y ciudad del taller." }
    }

    const ctx = await getCallerContext(accessToken)
    if (!ctx.ok) return ctx

    const { count, error: countError } = await ctx.admin
      .from("workshops")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.organizationId)
      .eq("is_active", true)

    if (countError) return { ok: false, error: countError.message }
    if ((count ?? 0) >= MAX_ACTIVE_WORKSHOPS) {
      return { ok: false, error: WORKSHOP_LIMIT_REACHED_MESSAGE }
    }

    const { data: duplicateName } = await ctx.admin
      .from("workshops")
      .select("id")
      .eq("organization_id", ctx.organizationId)
      .eq("is_active", true)
      .ilike("name", name)
      .maybeSingle()

    if (duplicateName) {
      return { ok: false, error: "Ya existe un taller activo con ese nombre." }
    }

    const code = await resolveUniqueWorkshopCode(ctx.admin, ctx.organizationId, name)

    const { data, error } = await ctx.admin
      .from("workshops")
      .insert({
        organization_id: ctx.organizationId,
        name,
        code,
        city_label: cityLabel,
        efficiency_score: 75,
        is_active: true,
      })
      .select("*")
      .single()

    if (error) {
      return { ok: false, error: `${error.message} (${error.code ?? "sin código"})` }
    }

    const workshop = mapWorkshopRow(data)
    return {
      ok: true,
      workshop: {
        id: workshop.id,
        name: workshop.name,
        code: workshop.code,
        cityLabel: workshop.cityLabel,
        efficiencyScore: workshop.efficiencyScore,
      },
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error al crear taller." }
  }
}

export async function deleteWorkshopAction(
  accessToken: string,
  input: { workshopId: string; workshopName: string; distributorPin: string }
): Promise<ActionOk<Record<string, never>> | ActionFail> {
  try {
    const workshopId = input.workshopId.trim()
    const workshopName = input.workshopName.trim()
    const distributorPin = input.distributorPin.trim()

    if (!workshopId || !workshopName) {
      return { ok: false, error: "Datos del taller incompletos." }
    }

    if (!isValidPin(distributorPin)) {
      return { ok: false, error: "El PIN del Distribuidor debe tener 6 dígitos numéricos." }
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    if (!url || !anonKey) {
      return { ok: false, error: "Configuración de Supabase incompleta en el servidor." }
    }

    const ctx = await getCallerContext(accessToken)
    if (!ctx.ok) return ctx

    if (ctx.callerRole !== ROLE_DISTRIBUIDOR) {
      return { ok: false, error: "Solo el Distribuidor puede eliminar talleres." }
    }

    if (!ctx.callerEmail) {
      return { ok: false, error: "No se encontró el correo del Distribuidor." }
    }

    const pinClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { error: pinError } = await pinClient.auth.signInWithPassword({
      email: ctx.callerEmail,
      password: distributorPin,
    })

    if (pinError) {
      return { ok: false, error: "PIN del Distribuidor incorrecto." }
    }

    const { data: workshop, error: workshopError } = await ctx.admin
      .from("workshops")
      .select("id, name, organization_id, is_active")
      .eq("id", workshopId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle()

    if (workshopError) {
      return { ok: false, error: workshopError.message }
    }
    if (!workshop?.id) {
      return { ok: false, error: "Taller no encontrado en su organización." }
    }
    if (workshop.name.trim() !== workshopName) {
      return { ok: false, error: "El nombre del taller no coincide." }
    }

    const { count, error: countError } = await ctx.admin
      .from("workshops")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.organizationId)
      .eq("is_active", true)

    if (countError) {
      return { ok: false, error: countError.message }
    }
    if ((count ?? 0) <= 1) {
      return { ok: false, error: "Debe existir al menos un taller activo en la red." }
    }

    const { error: deleteError } = await ctx.admin
      .from("workshops")
      .delete()
      .eq("id", workshopId)
      .eq("organization_id", ctx.organizationId)

    if (deleteError) {
      return { ok: false, error: `${deleteError.message} (${deleteError.code ?? "sin código"})` }
    }

    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo eliminar el taller." }
  }
}
