import fs from "node:fs"
import path from "node:path"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { loadEnvLocal, requireEnv } from "./env"
import type { TestCredentials } from "../global-setup"

export type RbacRole = "BITACORISTA" | "GERENTE" | "DISTRIBUIDOR"

export type RbacTestSuite = {
  orgId: string
  workshopA: { id: string; name: string }
  workshopB: { id: string; name: string }
  bitacorista: TestCredentials
  gerente: TestCredentials
  distribuidor: TestCredentials
  ephemeral: boolean
}

const AUTH_DIR = path.resolve(__dirname, "../.auth")
export const RBAC_CREDENTIALS_PATH = path.join(AUTH_DIR, "rbac-credentials.json")

const PINS = {
  BITACORISTA: "654321",
  GERENTE: "222222",
  DISTRIBUIDOR: "333333",
} as const

async function resolveOrgContext(admin: SupabaseClient) {
  const { data: formulaOrg } = await admin
    .from("paint_formulas")
    .select("organization_id")
    .ilike("client_code", "41V")
    .limit(1)
    .maybeSingle()

  const orgId = formulaOrg?.organization_id as string | undefined
  if (orgId) {
    const { data: workshops } = await admin
      .from("workshops")
      .select("id, name")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
    if (workshops?.length) {
      return { orgId, workshops: workshops as { id: string; name: string }[] }
    }
  }

  const { data: orgRow } = await admin.from("organizations").select("id").limit(1).maybeSingle()
  if (!orgRow?.id) throw new Error("No hay organizaciones en Supabase para pruebas RBAC.")
  const { data: workshops } = await admin
    .from("workshops")
    .select("id, name")
    .eq("organization_id", orgRow.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
  if (!workshops?.length) throw new Error("No hay sedes activas para pruebas RBAC.")
  return { orgId: orgRow.id as string, workshops: workshops as { id: string; name: string }[] }
}

async function ensureTwoWorkshops(
  admin: SupabaseClient,
  orgId: string,
  workshops: { id: string; name: string }[]
) {
  if (workshops.length >= 2) {
    return { workshopA: workshops[0]!, workshopB: workshops[1]! }
  }

  const suffix = Date.now().toString().slice(-5)
  const { data: created, error } = await admin
    .from("workshops")
    .insert({
      organization_id: orgId,
      name: `E2E RBAC Sucursal B ${suffix}`,
      code: `E2E-B-${suffix}`,
      is_active: true,
    })
    .select("id, name")
    .single()

  if (error || !created?.id) {
    throw new Error(`No se pudo crear segunda sucursal E2E: ${error?.message ?? "sin id"}`)
  }

  return { workshopA: workshops[0]!, workshopB: created as { id: string; name: string } }
}

async function createRoleUser(
  admin: SupabaseClient,
  anonKey: string,
  input: {
    orgId: string
    workshopId: string | null
    role: RbacRole
    pin: string
    label: string
  }
): Promise<TestCredentials> {
  const stamp = Date.now()
  const email = `e2e-rbac-${input.role.toLowerCase()}-${stamp}@yatu.com`

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password: input.pin,
    email_confirm: true,
  })
  if (createErr || !created.user?.id) {
    throw new Error(`No se pudo crear usuario ${input.role}: ${createErr?.message ?? "sin id"}`)
  }

  const userId = created.user.id
  const { error: profileErr } = await admin.from("profiles").insert({
    id: userId,
    organization_id: input.orgId,
    workshop_id: input.workshopId,
    role: input.role,
    display_name: `E2E ${input.label}`,
    email,
    is_active: true,
  })

  if (profileErr) {
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`No se pudo crear perfil ${input.role}: ${profileErr.message}`)
  }

  const auth = createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), anonKey, {
    auth: { persistSession: false },
  })
  const { error: signInErr } = await auth.auth.signInWithPassword({ email, password: input.pin })
  if (signInErr) {
    await admin.from("profiles").delete().eq("id", userId)
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`Login ${input.role} fallido en bootstrap: ${signInErr.message}`)
  }

  return { email, pin: input.pin, userId, ephemeral: true }
}

export async function bootstrapRbacSuite(): Promise<RbacTestSuite> {
  loadEnvLocal()
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL")
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY")
  const anonKey = requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY")
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { orgId, workshops } = await resolveOrgContext(admin)
  const { workshopA, workshopB } = await ensureTwoWorkshops(admin, orgId, workshops)

  const [bitacorista, gerente, distribuidor] = await Promise.all([
    createRoleUser(admin, anonKey, {
      orgId,
      workshopId: workshopA.id,
      role: "BITACORISTA",
      pin: PINS.BITACORISTA,
      label: "Bitacorista",
    }),
    createRoleUser(admin, anonKey, {
      orgId,
      workshopId: workshopA.id,
      role: "GERENTE",
      pin: PINS.GERENTE,
      label: "Gerente",
    }),
    createRoleUser(admin, anonKey, {
      orgId,
      workshopId: workshopA.id,
      role: "DISTRIBUIDOR",
      pin: PINS.DISTRIBUIDOR,
      label: "Distribuidor",
    }),
  ])

  return {
    orgId,
    workshopA,
    workshopB,
    bitacorista,
    gerente,
    distribuidor,
    ephemeral: true,
  }
}

export function readRbacSuite(): RbacTestSuite {
  if (!fs.existsSync(RBAC_CREDENTIALS_PATH)) {
    throw new Error(
      "No se encontró rbac-credentials.json. Ejecute playwright test (global-setup) primero."
    )
  }
  return JSON.parse(fs.readFileSync(RBAC_CREDENTIALS_PATH, "utf8")) as RbacTestSuite
}

export function writeRbacSuite(suite: RbacTestSuite) {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  fs.writeFileSync(RBAC_CREDENTIALS_PATH, JSON.stringify(suite, null, 2), "utf8")
}
