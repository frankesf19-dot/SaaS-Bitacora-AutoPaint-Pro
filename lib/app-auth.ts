import { getSupabaseClient, PROFILE_SELECT_COLUMNS, SUPABASE_CONFIG_ERROR } from "@/lib/supabase"
import type { UserRole } from "@/lib/session-types"
import { isUserRole } from "@/lib/session-types"
import type { PostgrestError } from "@supabase/supabase-js"

export interface AuthProfile {
  id: string
  organizationId: string
  workshopId: string | null
  role: UserRole
  displayName: string
  email: string
}

export type ProfileFetchResult =
  | { ok: true; profile: AuthProfile }
  | {
      ok: false
      kind: "not_found" | "inactive" | "invalid_data" | "query_error" | "timeout"
      message: string
      details: string | null
    }

function explainProfileQueryError(error: PostgrestError): string {
  const msg = error.message ?? ""
  const code = error.code ?? ""

  if (code === "42703" || /column .* does not exist/i.test(msg)) {
    const colMatch = msg.match(/column profiles\.(\w+)/i) ?? msg.match(/column "(\w+)"/i)
    const col = colMatch?.[1]
    return col
      ? `Falta o no coincide la columna «${col}» en public.profiles. Ejecute la migración 00001_initial_schema.sql en Supabase.`
      : "El esquema de public.profiles no coincide con el esperado. Revise que todas las columnas del script SQL existan en el servidor."
  }

  if (code === "42P01" || /relation .* does not exist/i.test(msg)) {
    return "La tabla public.profiles no existe en Supabase. Ejecute las migraciones SQL del proyecto."
  }

  if (code === "PGRST301" || /JWT/i.test(msg)) {
    return "Token de sesión inválido o expirado. Cierre sesión e intente de nuevo."
  }

  if (code === "42501" || /403|forbidden/i.test(msg)) {
    return "Error al cargar perfil. Por favor, inicie sesión de nuevo o contacte a soporte."
  }

  if (code === "42P17" || /infinite recursion/i.test(msg)) {
    return "Recursión infinita en políticas RLS de profiles. Ejecute en Supabase SQL Editor el script supabase/migrations/00006_bootstrap_profile_rpc.sql y pulse Reintentar."
  }

  if (/permission denied|row-level security/i.test(msg)) {
    return "Política RLS bloqueó la lectura del perfil. Ejecute supabase/migrations/00006_bootstrap_profile_rpc.sql en Supabase."
  }

  if (/42883|get_my_profile|function.*does not exist/i.test(msg)) {
    return "Falta la función get_my_profile en Supabase. Ejecute supabase/migrations/00006_bootstrap_profile_rpc.sql."
  }

  return `Error al consultar profiles (${code || "sin código"}): ${msg}`
}

function mapProfileRow(data: Record<string, unknown>): ProfileFetchResult {
  const id = String(data.id ?? "")
  const organizationId = String(data.organization_id ?? "")
  const roleRaw = String(data.role ?? "")
  const displayName = String(data.display_name ?? "").trim()
  const email = String(data.email ?? "").trim()

  const missing: string[] = []
  if (!organizationId) missing.push("organization_id")
  if (!displayName) missing.push("display_name")
  if (!email) missing.push("email")
  if (!isUserRole(roleRaw)) missing.push(`role (valor inválido: «${roleRaw}»)`)

  if (missing.length > 0) {
    return {
      ok: false,
      kind: "invalid_data",
      message: `El perfil existe pero faltan o son inválidos: ${missing.join(", ")}.`,
      details: JSON.stringify(data, null, 2),
    }
  }

  return {
    ok: true,
    profile: {
      id,
      organizationId,
      workshopId: data.workshop_id ? String(data.workshop_id) : null,
      role: roleRaw as UserRole,
      displayName,
      email,
    },
  }
}

function authClient() {
  const client = getSupabaseClient()
  if (!client) throw new Error(SUPABASE_CONFIG_ERROR)
  return client
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (
    error.name === "AbortError" ||
    /tiempo de espera|timeout|excedió el tiempo/i.test(error.message)
  )
}

function normalizeRpcProfilePayload(data: unknown): Record<string, unknown> | null {
  if (data === null || data === undefined) return null
  if (Array.isArray(data)) {
    const first = data[0]
    return first && typeof first === "object" ? (first as Record<string, unknown>) : null
  }
  if (typeof data === "string") {
    try {
      const parsed = JSON.parse(data) as unknown
      return normalizeRpcProfilePayload(parsed)
    } catch {
      return null
    }
  }
  if (typeof data === "object") {
    return data as Record<string, unknown>
  }
  return null
}

async function fetchProfileViaRpc(): Promise<ProfileFetchResult | null> {
  const { data, error } = await authClient().rpc("get_my_profile")

  if (error) {
    if (/42883|get_my_profile|does not exist/i.test(error.message ?? "")) {
      return null
    }
    return {
      ok: false,
      kind: "query_error",
      message: explainProfileQueryError(error),
      details: JSON.stringify(error, null, 2),
    }
  }

  const row = normalizeRpcProfilePayload(data)

  if (!row?.id) {
    return {
      ok: false,
      kind: "not_found",
      message:
        "No hay fila en public.profiles para este usuario. Cree el registro con id = auth.users.id, organization_id, role, display_name y email.",
      details: null,
    }
  }

  if (row.is_active === false) {
    return {
      ok: false,
      kind: "inactive",
      message: "Su cuenta ha sido desactivada. Contacte al administrador de su organización.",
      details: JSON.stringify(row, null, 2),
    }
  }

  return mapProfileRow(row)
}

async function fetchProfileViaTable(userId: string): Promise<ProfileFetchResult> {
  const { data, error } = await authClient()
    .from("profiles")
    .select(PROFILE_SELECT_COLUMNS)
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    return {
      ok: false,
      kind: "query_error",
      message: explainProfileQueryError(error),
      details: JSON.stringify(
        {
          code: error.code,
          message: error.message,
          hint: error.hint,
          details: error.details,
          columnsRequested: PROFILE_SELECT_COLUMNS,
        },
        null,
        2
      ),
    }
  }

  if (!data) {
    return {
      ok: false,
      kind: "not_found",
      message:
        "No hay fila en public.profiles para este usuario. Cree el registro con id = auth.users.id, organization_id, role, display_name y email.",
      details: `userId consultado: ${userId}`,
    }
  }

  if (data.is_active === false) {
    return {
      ok: false,
      kind: "inactive",
      message: "Su cuenta ha sido desactivada. Contacte al administrador de su organización.",
      details: JSON.stringify(data, null, 2),
    }
  }

  return mapProfileRow(data as Record<string, unknown>)
}

/** Perfil vía RPC get_my_profile() (rápido, sin RLS recursivo). */
export async function fetchMyProfileRpc(): Promise<ProfileFetchResult> {
  const rpcResult = await fetchProfileViaRpc()
  if (rpcResult) return rpcResult
  return {
    ok: false,
    kind: "query_error",
    message:
      "No está disponible get_my_profile en Supabase. Ejecute supabase/migrations/00006_bootstrap_profile_rpc.sql.",
    details: null,
  }
}

async function fetchAuthProfileOnce(userId: string): Promise<ProfileFetchResult> {
  try {
    const rpcResult = await fetchProfileViaRpc()
    if (rpcResult?.ok) return rpcResult
    // Si el RPC oculta perfiles inactivos, consultar la tabla para distinguir baja lógica.
    if (rpcResult && !rpcResult.ok && rpcResult.kind !== "not_found") {
      return rpcResult
    }
    return await fetchProfileViaTable(userId)
  } catch (error) {
    if (isTimeoutError(error)) {
      return {
        ok: false,
        kind: "timeout",
        message:
          "La solicitud a Supabase tardó demasiado. Ejecute 00006_bootstrap_profile_rpc.sql en Supabase y verifique su conexión.",
        details: error instanceof Error ? error.message : null,
      }
    }
    throw error
  }
}

const profileFetchInflight = new Map<string, Promise<ProfileFetchResult>>()

/** Una sola petición en vuelo por userId (evita duplicados init + onAuthStateChange). */
export async function fetchAuthProfile(userId: string): Promise<ProfileFetchResult> {
  if (!userId) {
    return {
      ok: false,
      kind: "query_error",
      message: "No hay ID de usuario en la sesión.",
      details: null,
    }
  }

  const inflight = profileFetchInflight.get(userId)
  if (inflight) return inflight

  const promise = fetchAuthProfileOnce(userId)
    .finally(() => {
      profileFetchInflight.delete(userId)
    })

  profileFetchInflight.set(userId, promise)
  return promise
}

export async function getSession() {
  const client = getSupabaseClient()
  if (!client) return null
  const { data, error } = await client.auth.getSession()
  if (error) throw error
  return data.session
}

/** Valida el JWT con el servidor de Auth (más fiable que getSession tras login). */
export async function getAuthUser() {
  const client = getSupabaseClient()
  if (!client) return null
  const { data, error } = await client.auth.getUser()
  if (error || !data.user) return null
  return data.user
}

/**
 * Sesión local + usuario verificado en servidor (en paralelo para menor latencia).
 */
export async function getVerifiedSession() {
  const client = getSupabaseClient()
  if (!client) return null

  const [sessionResult, userResult] = await Promise.all([
    client.auth.getSession(),
    client.auth.getUser(),
  ])

  if (sessionResult.error || userResult.error) return null
  const session = sessionResult.data.session
  const user = userResult.data.user
  if (!session || !user) return null
  if (session.user.id !== user.id) return null

  return session
}

/** Solo lectura local — para comprobar si hay sesión sin round-trip extra a Auth. */
export async function getBootstrapSession() {
  const client = getSupabaseClient()
  if (!client) return null
  const { data, error } = await client.auth.getSession()
  if (error || !data.session) return null
  return data.session
}

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await authClient().auth.signInWithPassword({ email, password })
  if (error) throw error
  return data
}

export async function signOut() {
  const client = getSupabaseClient()
  if (!client) return
  const { error } = await client.auth.signOut()
  if (error) throw error
}

export async function updateUserPin(newPin: string) {
  const { error } = await authClient().auth.updateUser({ password: newPin })
  if (error) throw error
}
