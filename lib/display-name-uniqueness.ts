import type { SupabaseClient } from "@supabase/supabase-js"

export const DISPLAY_NAME_DUPLICATE_ERROR =
  "El nombre ya existe, por favor añade un apellido o inicial para diferenciarlo."

export function normalizeDisplayNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
}

export async function hasDuplicateDisplayName(
  admin: SupabaseClient,
  organizationId: string,
  displayName: string,
  excludeUserId?: string
): Promise<boolean> {
  const key = normalizeDisplayNameKey(displayName)
  if (!key) return false

  const { data, error } = await admin
    .from("profiles")
    .select("id, display_name")
    .eq("organization_id", organizationId)
    .eq("is_active", true)

  if (error) throw new Error(error.message)

  return (data ?? []).some(
    (row) =>
      row.id !== excludeUserId &&
      normalizeDisplayNameKey(String(row.display_name ?? "")) === key
  )
}
