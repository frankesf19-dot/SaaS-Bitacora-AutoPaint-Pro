"use server"

import {
  BRANDING_BUCKET,
  buildLogoStoragePath,
  logoExtensionForFile,
  mapBrandingError,
  mergeBrandingIntoSettings,
  parseOrganizationBranding,
  resolveOrganizationBranding,
  MAX_LOGO_BYTES,
} from "@/lib/organization-branding"
import { normalizePrimaryHex } from "@/lib/brand-color"
import { can } from "@/lib/permissions"
import { isUserRole, type UserRole } from "@/lib/session-types"
import { getSupabaseAdmin } from "@/lib/supabase/admin-server"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

const SIGNED_URL_TTL_SEC = 60 * 60 * 24 * 7

type ActionOk<T> = { ok: true } & T
type ActionFail = { ok: false; error: string }

export type OrganizationBrandingPayload = {
  organization_id: string
  custom_name: string | null
  primary_color: string | null
  logo_url: string | null
}

async function resolveAuthenticatedOrg(accessToken: string): Promise<
  | { ok: true; organizationId: string; admin: SupabaseClient }
  | ActionFail
> {
  if (!accessToken) {
    return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false, error: "Configuración de Supabase incompleta en el servidor." }
  }

  let admin: SupabaseClient
  try {
    admin = getSupabaseAdmin()
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Falta SUPABASE_SERVICE_ROLE_KEY en el servidor.",
    }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: callerAuth, error: callerAuthError } = await authClient.auth.getUser(accessToken)
  if (callerAuthError || !callerAuth.user) {
    return { ok: false, error: `Auth: ${callerAuthError?.message ?? "Sesión expirada."}` }
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, organization_id, is_active")
    .eq("id", callerAuth.user.id)
    .maybeSingle()

  if (profileError) return { ok: false, error: profileError.message }
  if (!profile?.is_active) return { ok: false, error: "Su perfil no está activo." }

  const organizationId = profile.organization_id
  if (!organizationId) {
    return { ok: false, error: "organization_id no disponible en el perfil." }
  }

  return { ok: true, organizationId, admin }
}

async function resolveAuthorizedOrg(accessToken: string): Promise<
  | { ok: true; organizationId: string; admin: SupabaseClient }
  | ActionFail
> {
  const resolved = await resolveAuthenticatedOrg(accessToken)
  if (!resolved.ok) return resolved

  const { organizationId, admin } = resolved

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false, error: "Configuración de Supabase incompleta en el servidor." }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: callerAuth } = await authClient.auth.getUser(accessToken)
  if (!callerAuth.user) {
    return { ok: false, error: "Sesión expirada." }
  }

  const { data: callerProfile, error: callerProfileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", callerAuth.user.id)
    .maybeSingle()

  if (callerProfileError) return { ok: false, error: callerProfileError.message }
  if (!isUserRole(callerProfile?.role)) {
    return { ok: false, error: "Rol de sesión no reconocido." }
  }

  const role = callerProfile.role as UserRole
  if (!can(role, "settings.network")) {
    return { ok: false, error: "Solo el Distribuidor puede modificar la identidad visual." }
  }

  return { ok: true, organizationId, admin }
}

async function resolveLogoUrl(
  admin: SupabaseClient,
  settings: unknown
): Promise<string | null> {
  const parsed = parseOrganizationBranding(settings)
  if (parsed.logoPath) {
    const { data, error } = await admin.storage
      .from(BRANDING_BUCKET)
      .createSignedUrl(parsed.logoPath, SIGNED_URL_TTL_SEC)
    if (!error && data?.signedUrl) return data.signedUrl
  }
  return parsed.logoUrl
}

export async function getOrganizationBrandingAction(
  accessToken: string
): Promise<ActionOk<OrganizationBrandingPayload> | ActionFail> {
  try {
    const resolved = await resolveAuthenticatedOrg(accessToken)
    if (!resolved.ok) return resolved

    const { organizationId, admin } = resolved

    const { data: org, error } = await admin
      .from("organizations")
      .select("id, custom_name, primary_color, settings")
      .eq("id", organizationId)
      .maybeSingle()

    if (error) return { ok: false, error: error.message }
    if (!org?.id) return { ok: false, error: `Organización ${organizationId} no encontrada.` }

    const branding = resolveOrganizationBranding(org)
    const logo_url = await resolveLogoUrl(admin, org.settings)

    return {
      ok: true,
      organization_id: org.id,
      custom_name: branding.customName,
      primary_color: branding.primaryColor,
      logo_url,
    }
  } catch (e) {
    return { ok: false, error: mapBrandingError(e) }
  }
}

export async function saveOrganizationBrandingAction(
  accessToken: string,
  input: { custom_name?: string; primary_color?: string }
): Promise<ActionOk<OrganizationBrandingPayload> | ActionFail> {
  try {
    const resolved = await resolveAuthorizedOrg(accessToken)
    if (!resolved.ok) return resolved

    const { organizationId, admin } = resolved
    console.log("ID de Org a guardar:", organizationId)

    const custom_name = input.custom_name?.trim() || null
    const primary_color = normalizePrimaryHex(input.primary_color)

    if (input.primary_color?.trim() && !primary_color) {
      return { ok: false, error: "Color primario no válido. Use formato hexadecimal (#RRGGBB)." }
    }

    const { data: org, error: readError } = await admin
      .from("organizations")
      .select("id, settings")
      .eq("id", organizationId)
      .maybeSingle()

    if (readError) return { ok: false, error: readError.message }
    if (!org?.id) {
      return { ok: false, error: `No existe la organización ${organizationId} en public.organizations.` }
    }

    const nextSettings = mergeBrandingIntoSettings(org.settings, {
      customName: custom_name,
      primaryColor: primary_color,
    })

    const { data: updated, error: updateError } = await admin
      .from("organizations")
      .update({
        custom_name,
        primary_color,
        settings: nextSettings,
      })
      .eq("id", organizationId)
      .select("id, custom_name, primary_color, settings")
      .single()

    if (updateError) {
      console.error("[branding] update error:", updateError)
      return { ok: false, error: `${updateError.message} (${updateError.code ?? "sin código"})` }
    }
    if (!updated?.id) {
      return { ok: false, error: "Supabase no actualizó ninguna fila. Verifique migraciones 00012/00013." }
    }

    const logo_url = await resolveLogoUrl(admin, updated.settings)

    console.info("[branding] Guardado verificado:", {
      organization_id: updated.id,
      custom_name: updated.custom_name,
      primary_color: updated.primary_color,
    })

    return {
      ok: true,
      organization_id: updated.id,
      custom_name: updated.custom_name ?? null,
      primary_color: updated.primary_color ?? null,
      logo_url,
    }
  } catch (e) {
    console.error("[branding] saveOrganizationBrandingAction:", e)
    return { ok: false, error: mapBrandingError(e) }
  }
}

export async function uploadOrganizationLogoAction(
  accessToken: string,
  formData: FormData
): Promise<ActionOk<{ logo_url: string; logo_path: string }> | ActionFail> {
  try {
    const resolved = await resolveAuthorizedOrg(accessToken)
    if (!resolved.ok) return resolved

    const { organizationId, admin } = resolved
    console.log("ID de Org a guardar:", organizationId)

    const file = formData.get("file")
    if (!(file instanceof File)) {
      return { ok: false, error: "No se recibió ningún archivo." }
    }
    if (file.size > MAX_LOGO_BYTES) {
      return { ok: false, error: "El logotipo no debe superar 2 MB." }
    }

    const ext = logoExtensionForFile(file)
    const logo_path = buildLogoStoragePath(organizationId, ext)
    const buffer = Buffer.from(await file.arrayBuffer())

    const { error: uploadError } = await admin.storage.from(BRANDING_BUCKET).upload(logo_path, buffer, {
      contentType: file.type || `image/${ext === "svg" ? "svg+xml" : ext}`,
      upsert: true,
      cacheControl: "31536000",
    })

    if (uploadError) {
      console.error("[branding] storage.upload:", uploadError)
      return { ok: false, error: `${uploadError.message} (${uploadError.name})` }
    }

    const { data: signed, error: signError } = await admin.storage
      .from(BRANDING_BUCKET)
      .createSignedUrl(logo_path, SIGNED_URL_TTL_SEC)

    if (signError || !signed?.signedUrl) {
      return {
        ok: false,
        error: signError?.message ?? "No se pudo generar la URL del logotipo tras subir.",
      }
    }

    const logo_url = signed.signedUrl

    const { data: org, error: readError } = await admin
      .from("organizations")
      .select("settings")
      .eq("id", organizationId)
      .maybeSingle()

    if (readError) return { ok: false, error: readError.message }

    const nextSettings = mergeBrandingIntoSettings(org?.settings, {
      logoPath: logo_path,
      logoUrl: logo_url,
    })

    const { data: updated, error: updateError } = await admin
      .from("organizations")
      .update({ settings: nextSettings })
      .eq("id", organizationId)
      .select("id")
      .maybeSingle()

    if (updateError) {
      return { ok: false, error: `${updateError.message} (${updateError.code ?? "sin código"})` }
    }
    if (!updated?.id) {
      return { ok: false, error: `No se pudo guardar logoUrl en settings para org ${organizationId}.` }
    }

    return { ok: true, logo_url, logo_path }
  } catch (e) {
    console.error("[branding] uploadOrganizationLogoAction:", e)
    return { ok: false, error: mapBrandingError(e) }
  }
}
