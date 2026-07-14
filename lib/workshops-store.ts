import { supabase, createEphemeralSupabaseClient, PROFILE_SELECT_COLUMNS } from "@/lib/supabase"
import { generateTemporaryPin } from "@/lib/auth-pin"
import { mapWorkshopRow } from "@/lib/supabase/mappers"
import type { UserRole } from "@/lib/session-types"
import { MAX_ACTIVE_WORKSHOPS, WORKSHOP_LIMIT_REACHED_MESSAGE } from "@/lib/workshop-limits"

export interface Workshop {
  id: string
  name: string
  code: string
  cityLabel: string
  efficiencyScore: number
}

export interface OrgGerente {
  id: string
  name: string
  email: string
  branchId: string
}

export interface OrgTeamMember extends OrgGerente {
  role: UserRole
}

export async function countActiveWorkshops(organizationId: string): Promise<number> {
  const { count, error } = await supabase
    .from("workshops")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("is_active", true)

  if (error) throw error
  return count ?? 0
}

export async function fetchWorkshops(organizationId: string): Promise<Workshop[]> {
  const { data, error } = await supabase
    .from("workshops")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("name")

  if (error) throw error
  return (data ?? []).map(mapWorkshopRow)
}

export async function createWorkshop(
  organizationId: string,
  input: { name: string; cityLabel: string }
): Promise<Workshop> {
  const activeCount = await countActiveWorkshops(organizationId)
  if (activeCount >= MAX_ACTIVE_WORKSHOPS) {
    throw new Error(WORKSHOP_LIMIT_REACHED_MESSAGE)
  }

  const code =
    input.name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 6) || `WS${Date.now().toString(36).slice(-4).toUpperCase()}`

  const { data, error } = await supabase
    .from("workshops")
    .insert({
      organization_id: organizationId,
      name: input.name.trim(),
      code,
      city_label: input.cityLabel.trim(),
      efficiency_score: 75,
    })
    .select("*")
    .single()

  if (error) throw error
  return mapWorkshopRow(data)
}

export async function updateWorkshop(
  organizationId: string,
  id: string,
  patch: { name: string; cityLabel: string }
): Promise<void> {
  const { error } = await supabase
    .from("workshops")
    .update({
      name: patch.name.trim(),
      city_label: patch.cityLabel.trim(),
    })
    .eq("id", id)
    .eq("organization_id", organizationId)

  if (error) throw error
}

export async function deleteWorkshop(organizationId: string, id: string): Promise<void> {
  const { error } = await supabase
    .from("workshops")
    .delete()
    .eq("id", id)
    .eq("organization_id", organizationId)

  if (error) throw error
}

function mapTeamMemberRow(p: {
  id: string
  display_name: string
  email: string
  workshop_id: string | null
  role: UserRole
}): OrgTeamMember {
  return {
    id: p.id,
    name: p.display_name,
    email: p.email,
    branchId: p.workshop_id ?? "",
    role: p.role,
  }
}

export async function fetchGerentes(organizationId: string): Promise<OrgGerente[]> {
  const members = await fetchTeamMembers(organizationId, { roles: ["GERENTE"] })
  return members.map(({ role: _role, ...g }) => g)
}

/** Pintores / igualadores activos de la sucursal (rol PINTOR). */
export async function fetchPainterProfiles(
  organizationId: string,
  workshopId?: string
): Promise<OrgTeamMember[]> {
  const members = await fetchTeamMembers(organizationId, {
    roles: ["PINTOR"],
    workshopId,
  })
  return members
    .filter((m) => m.name.trim().length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
}

/** Nombres de pintores activos de la organización (opcionalmente filtrados por sucursal). */
export async function fetchPainterProfileNames(
  organizationId: string,
  workshopId?: string
): Promise<string[]> {
  const members = await fetchPainterProfiles(organizationId, workshopId)
  return [...new Set(members.map((m) => m.name.trim()).filter(Boolean))]
}

type ProfileTeamRow = Parameters<typeof mapTeamMemberRow>[0] & {
  organization_id?: string
  is_active?: boolean
}

function filterTeamMemberRows(
  rows: ProfileTeamRow[],
  organizationId: string,
  options?: { roles?: UserRole[]; workshopId?: string }
): OrgTeamMember[] {
  let filtered = rows.filter(
    (p) =>
      p.organization_id === organizationId &&
      p.is_active !== false &&
      p.role !== "DISTRIBUIDOR"
  )
  if (options?.roles?.length) {
    filtered = filtered.filter((p) => options.roles!.includes(p.role))
  }
  if (options?.workshopId) {
    filtered = filtered.filter((p) => p.workshop_id === options.workshopId)
  }
  return filtered.map((p) => mapTeamMemberRow(p))
}

async function fetchTeamMembersFromTable(
  organizationId: string,
  options?: { roles?: UserRole[]; workshopId?: string }
): Promise<OrgTeamMember[]> {
  let query = supabase
    .from("profiles")
    .select(PROFILE_SELECT_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .neq("role", "DISTRIBUIDOR")
    .order("display_name")

  if (options?.roles?.length) {
    query = query.in("role", options.roles)
  }
  if (options?.workshopId) {
    query = query.eq("workshop_id", options.workshopId)
  }

  const { data, error } = await query
  if (error) throw error

  return (data ?? []).map((p) => mapTeamMemberRow(p as ProfileTeamRow))
}

export async function fetchTeamMembers(
  organizationId: string,
  options?: { roles?: UserRole[]; workshopId?: string }
): Promise<OrgTeamMember[]> {
  if (!organizationId) return []

  const { data: rpcData, error: rpcError } = await supabase.rpc("list_organization_profiles")
  if (!rpcError && Array.isArray(rpcData)) {
    return filterTeamMemberRows(rpcData as ProfileTeamRow[], organizationId, options)
  }

  if (rpcError && process.env.NODE_ENV === "development") {
    console.warn("[fetchTeamMembers] RPC list_organization_profiles falló, usando consulta directa:", rpcError.message)
  }

  return fetchTeamMembersFromTable(organizationId, options)
}

export async function createGerente(
  organizationId: string,
  input: { name: string; email: string; branchId: string }
): Promise<{ gerente: OrgGerente; temporaryPin: string }> {
  const name = input.name.trim()
  const email = input.email.trim().toLowerCase()
  const branchId = input.branchId.trim()

  if (!name || !email || !branchId) {
    throw new Error("Completa nombre, correo y sucursal.")
  }

  const { data: workshop, error: workshopError } = await supabase
    .from("workshops")
    .select("id")
    .eq("id", branchId)
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .maybeSingle()

  if (workshopError) throw workshopError
  if (!workshop) throw new Error("La sucursal seleccionada no pertenece a su organización.")

  const { data: existingProfile, error: existingError } = await supabase
    .from("profiles")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("email", email)
    .eq("is_active", true)
    .maybeSingle()

  if (existingError) throw existingError
  if (existingProfile) {
    throw new Error("Ya existe un usuario activo con ese correo en su organización.")
  }

  const temporaryPin = generateTemporaryPin()
  const signupClient = createEphemeralSupabaseClient()
  if (!signupClient) {
    throw new Error("Configuración incompleta: defina NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.")
  }
  const { data: signUpData, error: signUpError } = await signupClient.auth.signUp({
    email,
    password: temporaryPin,
    options: {
      data: { display_name: name, role: "GERENTE" },
    },
  })

  if (signUpError) {
    if (/already registered|already exists|duplicate/i.test(signUpError.message)) {
      throw new Error("Ese correo ya está registrado en Supabase Auth.")
    }
    throw signUpError
  }

  const userId = signUpData.user?.id
  if (!userId) {
    throw new Error(
      "No se pudo crear el usuario en Auth. Verifique que la confirmación por correo esté desactivada en Supabase."
    )
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .insert({
      id: userId,
      organization_id: organizationId,
      workshop_id: branchId,
      role: "GERENTE",
      display_name: name,
      email,
      is_active: true,
    })
    .select(PROFILE_SELECT_COLUMNS)
    .single()

  if (profileError) {
    throw new Error(
      profileError.message.includes("row-level security")
        ? "No tiene permiso para registrar gerentes. El distribuidor debe poder insertar en profiles."
        : `No se pudo guardar el perfil: ${profileError.message}`
    )
  }

  return {
    gerente: {
      id: profileRow.id,
      name: profileRow.display_name,
      email: profileRow.email,
      branchId: profileRow.workshop_id ?? branchId,
    },
    temporaryPin,
  }
}

export async function updateGerenteProfile(
  organizationId: string,
  id: string,
  patch: { name?: string; email?: string; branchId?: string }
): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: patch.name,
      email: patch.email,
      workshop_id: patch.branchId,
    })
    .eq("id", id)
    .eq("organization_id", organizationId)

  if (error) throw error
}

export async function deactivateGerente(organizationId: string, id: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ is_active: false })
    .eq("id", id)
    .eq("organization_id", organizationId)

  if (error) throw error
}
