import fs from "node:fs"
import path from "node:path"
import { createClient } from "@supabase/supabase-js"
import { loadEnvLocal, requireEnv } from "./helpers/env"

const AUTH_DIR = path.resolve(__dirname, ".auth")
const CREDENTIALS_PATH = path.join(AUTH_DIR, "credentials.json")

export type TestCredentials = {
  email: string
  pin: string
  userId: string
  ephemeral: boolean
}

async function resolveWorkshopContext(admin: ReturnType<typeof createClient>) {
  const { data: formulaOrg } = await admin
    .from("paint_formulas")
    .select("organization_id")
    .ilike("client_code", "41V")
    .limit(1)
    .maybeSingle()

  const orgId = formulaOrg?.organization_id as string | undefined
  if (orgId) {
    const { data: workshop } = await admin
      .from("workshops")
      .select("id")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle()
    if (workshop?.id) return { orgId, workshopId: workshop.id as string }
  }

  const { data: orgRow } = await admin.from("organizations").select("id").limit(1).maybeSingle()
  if (!orgRow?.id) throw new Error("No hay organizaciones en Supabase para pruebas E2E.")
  const { data: workshopRow } = await admin
    .from("workshops")
    .select("id")
    .eq("organization_id", orgRow.id)
    .limit(1)
    .maybeSingle()
  if (!workshopRow?.id) throw new Error("No hay sedes activas para pruebas E2E.")
  return { orgId: orgRow.id as string, workshopId: workshopRow.id as string }
}

async function bootstrapEphemeralUser(): Promise<TestCredentials> {
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL")
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY")
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { orgId, workshopId } = await resolveWorkshopContext(admin)

  const email = `e2e-playwright-${Date.now()}@yatu.com`
  const pin = "654321"

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password: pin,
    email_confirm: true,
  })
  if (createErr || !created.user?.id) {
    throw new Error(`No se pudo crear usuario E2E: ${createErr?.message ?? "sin id"}`)
  }

  const userId = created.user.id
  const { error: profileErr } = await admin.from("profiles").insert({
    id: userId,
    organization_id: orgId,
    workshop_id: workshopId,
    role: "BITACORISTA",
    display_name: "E2E Playwright",
    email,
    is_active: true,
  })
  if (profileErr) {
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`No se pudo crear perfil E2E: ${profileErr.message}`)
  }

  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!anonKey) throw new Error("Falta NEXT_PUBLIC_SUPABASE_ANON_KEY para validar login E2E.")
  const auth = createClient(url, anonKey, { auth: { persistSession: false } })
  const { error: signInErr } = await auth.auth.signInWithPassword({ email, password: pin })
  if (signInErr) {
    await admin.from("profiles").delete().eq("id", userId)
    await admin.auth.admin.deleteUser(userId)
    throw new Error(`Login efímero fallido en global-setup: ${signInErr.message}`)
  }

  return { email, pin, userId, ephemeral: true }
}

export default async function globalSetup() {
  loadEnvLocal()
  fs.mkdirSync(AUTH_DIR, { recursive: true })

  const existingEmail = process.env.TEST_USER_EMAIL?.trim()
  const existingPin = process.env.TEST_USER_PIN?.trim()

  let credentials: TestCredentials
  if (existingEmail && existingPin) {
    credentials = {
      email: existingEmail,
      pin: existingPin,
      userId: "",
      ephemeral: false,
    }
  } else {
    credentials = await bootstrapEphemeralUser()
  }

  fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(credentials, null, 2), "utf8")
}
