import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase/database.types"

export type AppSupabaseClient = SupabaseClient<Database>

/**
 * Columnas reales de public.profiles (ver 00001_initial_schema.sql).
 * Usar lista explícita evita errores 400 por columnas inexistentes en el servidor.
 */
export const PROFILE_SELECT_COLUMNS =
  "id,organization_id,workshop_id,role,display_name,email,avatar_url,is_active,created_at,updated_at" as const

/** Columnas snake_case de job_orders para listados/dashboard (Postgres). */
export const JOB_ORDER_LIST_SELECT_COLUMNS =
  "id,organization_id,workshop_id,order_num,status,assigned_to,client,piramide,ot_type,service_source,advisor_consultant,brand,line,year,vin,plates,color_code,color_name,painter,tone_variant,vehicle_size,vehicle_label,formula_id,formula_name,formula_code,target_weight,real_prepared,suggested_price,confirmed_at,cancelled_at,snapshot,draft_wizard,created_by,created_at,updated_at" as const

/** Columnas snake_case de waste_logs para lecturas analíticas. */
export const WASTE_LOG_LIST_SELECT_COLUMNS =
  "id,organization_id,workshop_id,job_order_id,order_num,formula_id,theoretical,real_amount,waste_amount,reason,created_by,created_at" as const

export const SUPABASE_CONFIG_ERROR =
  "Configuración incompleta: defina NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY (p. ej. en .env.local o en Vercel → Environment Variables)."

const SUPABASE_FETCH_TIMEOUT_MS = 25_000

/** Evita que peticiones colgadas bloqueen la carga de perfil indefinidamente. */
function createBoundedFetch(timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    if (init?.signal) {
      if (init.signal.aborted) controller.abort()
      else init.signal.addEventListener("abort", () => controller.abort(), { once: true })
    }
    try {
      return await fetch(input, { ...init, signal: controller.signal })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error("La solicitud a Supabase excedió el tiempo de espera.")
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
}

const sharedClientOptions = {
  global: {
    fetch: createBoundedFetch(SUPABASE_FETCH_TIMEOUT_MS),
  },
  realtime: {
    timeout: 10_000,
  },
} as const

function tryReadSupabaseEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url || !anonKey) return null

  if (!url.startsWith("https://") || !url.includes(".supabase.co")) {
    return null
  }

  return { url, anonKey }
}

export function isSupabaseConfigured(): boolean {
  return tryReadSupabaseEnv() !== null
}

let browserClient: AppSupabaseClient | null = null
let serverClient: AppSupabaseClient | null = null

/** Cliente singleton. Devuelve null si faltan variables de entorno (no lanza en import). */
export function getSupabaseClient(): AppSupabaseClient | null {
  const env = tryReadSupabaseEnv()
  if (!env) return null

  if (typeof window === "undefined") {
    if (!serverClient) {
      serverClient = createClient<Database>(env.url, env.anonKey, {
        ...sharedClientOptions,
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      })
    }
    return serverClient
  }

  if (!browserClient) {
    browserClient = createClient<Database>(env.url, env.anonKey, {
      ...sharedClientOptions,
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    })
  }

  return browserClient
}

function requireSupabaseClient(): AppSupabaseClient {
  const client = getSupabaseClient()
  if (!client) {
    throw new Error(SUPABASE_CONFIG_ERROR)
  }
  return client
}

/** Auth stub cuando Supabase no está configurado (evita crash al montar la app). */
function stubAuth(): Pick<SupabaseClient["auth"], "getSession" | "onAuthStateChange" | "signOut"> {
  return {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({
      data: { subscription: { unsubscribe: () => undefined } },
    }),
    signOut: async () => ({ error: null }),
  }
}

/**
 * Alias usado en stores y auth. Inicialización diferida: no crea el cliente al importar el módulo.
 */
export const supabase: AppSupabaseClient = new Proxy({} as AppSupabaseClient, {
  get(_target, prop, receiver) {
    const client = getSupabaseClient()
    if (!client) {
      if (prop === "auth") return stubAuth()
      throw new Error(SUPABASE_CONFIG_ERROR)
    }
    const value = Reflect.get(client as object, prop, receiver)
    return typeof value === "function" ? value.bind(client) : value
  },
})

/**
 * Cliente sin persistencia de sesión: usar solo para signUp de nuevos usuarios
 * sin cerrar la sesión del distribuidor logueado.
 */
export function createEphemeralSupabaseClient(): AppSupabaseClient | null {
  const env = tryReadSupabaseEnv()
  if (!env) return null

  return createClient<Database>(env.url, env.anonKey, {
    ...sharedClientOptions,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    },
  })
}

/** Para server actions que requieren cliente sí o sí. */
export { requireSupabaseClient }
