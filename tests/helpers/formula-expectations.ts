import { createClient } from "@supabase/supabase-js"
import { loadEnvLocal, requireEnv } from "./env"

export type FormulaExpectation = {
  id: string
  clientCode: string
  displayName: string
  productCodes: string[]
  descriptions: string[]
}

loadEnvLocal()

export async function fetchFormulaExpectationByClientCode(
  clientCode: string
): Promise<FormulaExpectation | null> {
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL")
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!key) {
    throw new Error(
      "Falta SUPABASE_SERVICE_ROLE_KEY o NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local"
    )
  }

  const admin = createClient(url, key)
  const { data: formula, error } = await admin
    .from("paint_formulas")
    .select("id, client_code, color, name")
    .ilike("client_code", clientCode.trim())
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(`No se pudo consultar paint_formulas: ${error.message}`)
  if (!formula?.id) return null

  const { data: components, error: compErr } = await admin
    .from("formula_components")
    .select("product_code, description")
    .eq("formula_id", formula.id)
    .order("sort_order", { ascending: true })

  if (compErr) {
    const { data: fallback, error: fallbackErr } = await admin
      .from("formula_components")
      .select("product_code, description")
      .eq("formula_id", formula.id)

    if (fallbackErr) throw new Error(`No se pudo consultar formula_components: ${fallbackErr.message}`)

    return {
      id: formula.id,
      clientCode: formula.client_code?.trim() ?? clientCode,
      displayName: formula.color?.trim() || formula.name?.trim() || clientCode,
      productCodes: (fallback ?? []).map((c) => c.product_code?.trim() ?? "").filter(Boolean),
      descriptions: (fallback ?? []).map((c) => c.description?.trim() ?? "").filter(Boolean),
    }
  }

  return {
    id: formula.id,
    clientCode: formula.client_code?.trim() ?? clientCode,
    displayName: formula.color?.trim() || formula.name?.trim() || clientCode,
    productCodes: (components ?? []).map((c) => c.product_code?.trim() ?? "").filter(Boolean),
    descriptions: (components ?? []).map((c) => c.description?.trim() ?? "").filter(Boolean),
  }
}
