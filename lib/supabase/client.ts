/**
 * Punto de entrada del cliente Supabase.
 * La implementación vive en `@/lib/supabase` e incluye:
 * - Validación de variables de entorno antes de crear el cliente
 * - Timeout en fetch (15 s) para evitar bloqueos por red
 * - Sin auto-reconexión agresiva de Realtime si no se usa
 */
export {
  supabase,
  getSupabaseClient,
  createEphemeralSupabaseClient,
  isSupabaseConfigured,
  SUPABASE_CONFIG_ERROR,
  PROFILE_SELECT_COLUMNS,
  JOB_ORDER_LIST_SELECT_COLUMNS,
  WASTE_LOG_LIST_SELECT_COLUMNS,
  type AppSupabaseClient,
} from "@/lib/supabase"
