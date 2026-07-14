import { supabase } from "@/lib/supabase/client"
import { DEFAULT_PRIMARY_HEX, normalizePrimaryHex } from "@/lib/brand-color"

export const BRANDING_BUCKET = "branding"
export const DEFAULT_PLATFORM_NAME = "Auto Paint Pro"
const SIGNED_URL_TTL_SEC = 60 * 60 * 24
const MAX_LOGO_BYTES = 2 * 1024 * 1024

const ALLOWED_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
}

export type OrganizationBrandingSettings = {
  logoPath: string | null
  logoUrl: string | null
  customName: string | null
  primaryColor: string | null
}

export function parseOrganizationBranding(settings: unknown): OrganizationBrandingSettings {
  const empty: OrganizationBrandingSettings = {
    logoPath: null,
    logoUrl: null,
    customName: null,
    primaryColor: null,
  }
  if (!settings || typeof settings !== "object") return empty
  const branding = (settings as Record<string, unknown>).branding
  if (!branding || typeof branding !== "object") return empty
  const b = branding as Record<string, unknown>
  const logoPath = typeof b.logoPath === "string" && b.logoPath.trim() ? b.logoPath.trim() : null
  const logoUrl = typeof b.logoUrl === "string" && b.logoUrl.trim() ? b.logoUrl.trim() : null
  const customName =
    typeof b.customName === "string" && b.customName.trim() ? b.customName.trim() : null
  const primaryColor = normalizePrimaryHex(
    typeof b.primaryColor === "string" ? b.primaryColor : null
  )
  return { logoPath, logoUrl, customName, primaryColor }
}

export function mergeBrandingIntoSettings(
  currentSettings: unknown,
  patch: Partial<OrganizationBrandingSettings>
): Record<string, unknown> {
  const base =
    currentSettings && typeof currentSettings === "object"
      ? { ...(currentSettings as Record<string, unknown>) }
      : {}
  const currentBranding = parseOrganizationBranding(base)
  const nextBranding = {
    logoPath: patch.logoPath !== undefined ? patch.logoPath : currentBranding.logoPath,
    logoUrl: patch.logoUrl !== undefined ? patch.logoUrl : currentBranding.logoUrl,
    customName: patch.customName !== undefined ? patch.customName : currentBranding.customName,
    primaryColor:
      patch.primaryColor !== undefined ? patch.primaryColor : currentBranding.primaryColor,
  }
  const cleaned = Object.fromEntries(
    Object.entries(nextBranding).filter(([, v]) => v != null && v !== "")
  )
  return { ...base, branding: cleaned }
}

export function resolveOrganizationBranding(row: {
  custom_name?: string | null
  primary_color?: string | null
  settings?: unknown
} | null): OrganizationBrandingSettings {
  const fromSettings = parseOrganizationBranding(row?.settings)
  const customName =
    typeof row?.custom_name === "string" && row.custom_name.trim()
      ? row.custom_name.trim()
      : fromSettings.customName
  const primaryColor =
    normalizePrimaryHex(row?.primary_color ?? null) ?? fromSettings.primaryColor
  return {
    logoPath: fromSettings.logoPath,
    logoUrl: fromSettings.logoUrl,
    customName,
    primaryColor,
  }
}

export async function fetchOrganizationBranding(
  organizationId: string
): Promise<OrganizationBrandingSettings> {
  if (!organizationId?.trim()) {
    throw new Error("organization_id no disponible. Vuelva a iniciar sesión.")
  }

  const { data, error } = await supabase
    .from("organizations")
    .select("custom_name, primary_color, settings")
    .eq("id", organizationId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  return resolveOrganizationBranding(data)
}

export async function getOrganizationLogoSignedUrl(logoPath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(BRANDING_BUCKET)
    .createSignedUrl(logoPath, SIGNED_URL_TTL_SEC)

  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

export function logoExtensionForFile(file: File): string {
  const fromMime = ALLOWED_MIME[file.type]
  if (fromMime) return fromMime
  const ext = file.name.split(".").pop()?.toLowerCase()
  if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp" || ext === "svg") {
    return ext === "jpeg" ? "jpg" : ext
  }
  throw new Error("Formato no admitido. Use PNG, JPG, WEBP o SVG.")
}

export function buildLogoStoragePath(organizationId: string, ext: string): string {
  const orgId = organizationId.trim()
  if (!orgId) throw new Error("organization_id nulo o vacío.")
  return `${orgId}/logo.${ext}`
}

export function mapBrandingError(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message
    if (/row-level security|RLS|policy/i.test(msg)) {
      return "Permiso denegado al subir el logo. Verifique que sea Distribuidor y que la migración de branding esté aplicada en Supabase."
    }
    if (/Bucket not found|bucket/i.test(msg)) {
      return "El bucket «branding» no existe. Ejecute la migración 00010_organization_branding.sql en Supabase."
    }
    if (/schema is invalid|incompatible/i.test(msg)) {
      return "Error de esquema en Supabase. Ejecute las migraciones pendientes (00010) y verifique el bucket «branding»."
    }
    return msg
  }
  return "No se pudo completar la operación de identidad visual."
}

export { MAX_LOGO_BYTES, DEFAULT_PRIMARY_HEX }
