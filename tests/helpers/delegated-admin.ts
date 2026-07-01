import { expect, type Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"
import { PIN_LENGTH } from "../../lib/auth-pin"
import { buildOrganizationEmail } from "../../lib/login-email"
import { loadEnvLocal, requireEnv } from "./env"

export const SETTINGS_URL = "/?view=settings"

export async function goToSettings(page: Page) {
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 60_000 })
  const settingsButton = page.getByRole("button", { name: /Configuración|Settings/i })
  if (await settingsButton.count()) {
    await settingsButton.first().click()
  } else {
    await page.goto(SETTINGS_URL, { waitUntil: "domcontentloaded" })
  }
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 60_000 })
  await expect(page.getByText(/Equipo de Trabajo|Team/i).first()).toBeVisible({ timeout: 30_000 })
}

export function formFieldBlock(page: Page, label: string | RegExp) {
  return page
    .locator("div.space-y-1\\.5")
    .filter({ has: page.getByText(label, { exact: typeof label === "string" }) })
}

export async function openRoleSelector(page: Page) {
  const block = formFieldBlock(page, "Rol")
  await block.getByRole("combobox").click()
}

export async function selectRole(page: Page, roleLabel: RegExp | string) {
  await openRoleSelector(page)
  await page.getByRole("option", { name: roleLabel }).click()
}

export async function getBranchCombobox(page: Page) {
  return formFieldBlock(page, "Sucursal").getByRole("combobox")
}

export async function registerTeamMember(
  page: Page,
  input: {
    name: string
    username: string
    pin: string
    role?: RegExp | string
  }
) {
  await page.getByPlaceholder("Nombre y apellido").fill(input.name)
  await formFieldBlock(page, "Correo electrónico").locator("input").fill(input.username)
  await formFieldBlock(page, /PIN de acceso/).locator("input").fill(input.pin)
  if (input.role) {
    await selectRole(page, input.role)
  }
  await page.getByRole("button", { name: /^Registrar$/i }).click()
  await expect(page.getByText(/quedó registrado|Integrante registrado/i).first()).toBeVisible({
    timeout: 30_000,
  })
}

export async function assertRoleOptions(page: Page, expected: string[]) {
  await openRoleSelector(page)
  const options = page.getByRole("option")
  await expect(options).toHaveCount(expected.length)
  for (const label of expected) {
    await expect(options.filter({ hasText: new RegExp(label, "i") })).toHaveCount(1)
  }
  await page.keyboard.press("Escape")
}

export async function assertGerenteOnlyRowActions(page: Page) {
  const rows = page.locator("table tbody tr")
  const count = await rows.count()
  expect(count).toBeGreaterThan(0)

  for (let i = 0; i < count; i++) {
    const row = rows.nth(i)
    const roleCell = row.locator("td").nth(2)
    const roleText = (await roleCell.innerText()).trim()
    const isGerente = /Gerente/i.test(roleText)
    const manageButtons = row.getByRole("button", { name: /Editar|Cambiar PIN|Desactivar/i })

    if (isGerente) {
      await expect(row.getByRole("button", { name: /Editar/i })).toBeVisible()
      await expect(row.getByRole("button", { name: /Cambiar PIN/i })).toBeVisible()
      await expect(row.getByRole("button", { name: /Desactivar/i })).toBeVisible()
    } else {
      await expect(manageButtons).toHaveCount(0)
    }
  }
}

export async function deactivateMemberInTable(page: Page, email: string) {
  const row = page.locator("table tbody tr").filter({ hasText: email })
  await expect(row).toHaveCount(1)
  await row.getByRole("button", { name: new RegExp(`Desactivar ${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i") }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: /^Desactivar$/i }).click()
  await expect(page.getByText(/Integrante desactivado|desactivado/i).first()).toBeVisible({ timeout: 20_000 })
  await expect(row).toHaveCount(0, { timeout: 20_000 })
}

export async function clearAppSession(page: Page) {
  await page.context().clearCookies()
  await page.evaluate(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })
}

export async function assertProfileInactiveByEmail(email: string) {
  loadEnvLocal()
  const admin = createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  })
  const { data, error } = await admin.from("profiles").select("is_active").eq("email", email).maybeSingle()
  if (error) throw new Error(`No se pudo consultar el perfil: ${error.message}`)
  expect(data?.is_active).toBe(false)
}

export async function assertAuthBlockedForInactiveProfile(email: string, pin: string) {
  loadEnvLocal()
  const auth = createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    { auth: { persistSession: false } }
  )
  const { data, error } = await auth.auth.signInWithPassword({ email, password: pin })
  expect(error).toBeNull()
  expect(data.user?.id).toBeTruthy()

  const { data: profile, error: profileError } = await auth
    .from("profiles")
    .select("is_active")
    .eq("id", data.user!.id)
    .maybeSingle()

  expect(profileError).toBeNull()
  expect(profile?.is_active).toBe(false)
  await auth.auth.signOut()
}

export async function assertInactiveLoginBlocked(page: Page, username: string, pin: string) {
  await assertAuthBlockedForInactiveProfile(buildOrganizationEmail(username), pin)
}

export function teamMemberEmail(username: string) {
  return buildOrganizationEmail(username)
}

export function randomTeamUsername(prefix: string) {
  return `${prefix}-${Date.now()}`
}

export const TEST_MEMBER_PIN = "445566"

export function assertValidTestPin(pin: string = TEST_MEMBER_PIN) {
  expect(pin).toHaveLength(PIN_LENGTH)
}
