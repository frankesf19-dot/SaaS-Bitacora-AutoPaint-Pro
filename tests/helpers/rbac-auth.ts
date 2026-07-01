import { expect, type Page } from "@playwright/test"
import { parseEmailUsername } from "../../lib/login-email"
import { UI } from "./labels"
import type { TestCredentials } from "../global-setup"

export const REPORTS_URL = "/?view=reportes"
export const BITACORA_URL = "/?view=bitacora"
export const NEW_BITACORA_URL = "/?view=new-bitacora"

export async function prepareSpanishLocale(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("yatu-language", "es")
  })
}

export async function loginWithCredentials(
  page: Page,
  credentials: Pick<TestCredentials, "email" | "pin">,
  options?: { expectLanding?: RegExp }
) {
  await prepareSpanishLocale(page)
  await page.goto("/login")
  const username = parseEmailUsername(credentials.email)
  await page.getByLabel("Usuario").fill(username)

  for (const digit of credentials.pin) {
    await page.getByRole("button", { name: digit, exact: true }).click()
  }

  await page.getByRole("button", { name: UI.enter }).click()
  const landing = options?.expectLanding ?? /Dashboard|Bitácora|Nueva bitácora|Centro de Reportes|Perfil/i
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 60_000 })
  await expect(page.locator("main, header").first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(landing).first()).toBeVisible({ timeout: 60_000 })
}

export async function logoutFromApp(page: Page) {
  await page.getByRole("button", { name: /E2E|Bitacorista|Gerente|Distribuidor|Perfil/i }).first().click()
  await page.getByRole("menuitem", { name: /Cerrar sesión|Log out/i }).click()
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 })
}

export async function assertReportsBlocked(page: Page) {
  await page.goto(REPORTS_URL)
  await expect(page.getByText("Centro de Reportes")).not.toBeVisible({ timeout: 10_000 })
  const restricted = page.getByText("Acceso restringido")
  const safeArea = page.getByRole("button", { name: UI.newBitacora })
  await expect(restricted.or(safeArea)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/Auditoría y Mermas|Rentabilidad por Unidad/i)).not.toBeVisible()
}

export async function assertReportsAccessible(page: Page) {
  await page.goto(REPORTS_URL)
  await expect(page.getByText("Centro de Reportes")).toBeVisible({ timeout: 20_000 })
  await expect(
    page.getByText(/Rentabilidad por Unidad|Eficiencia de Personal|Auditoría y Mermas|Trazabilidad de Insumos/i).first()
  ).toBeVisible()
}

export async function fillManagerPinInDialog(page: Page, pin: string) {
  const dialog = page.getByRole("dialog", { name: /Aprobación del Gerente/i })
  await expect(dialog).toBeVisible()
  const pinInput = dialog.locator('input[inputmode="numeric"], input[type="password"], input[type="text"]').first()
  await pinInput.fill(pin)
  await dialog.getByRole("button", { name: /Autorizar merma/i }).click()
  await expect(dialog.getByText(/PIN incorrecto|Sesión expirada|no corresponde/i)).not.toBeVisible({ timeout: 15_000 })
  await expect(dialog).not.toBeVisible({ timeout: 20_000 })
}

export async function assertCriticalWasteApproved(page: Page) {
  await expect(
    page
      .getByText(/Merma autorizada|Firmó la aprobación el perfil autorizado/i)
      .or(page.getByRole("button", { name: /^Confirmar$/i }))
  ).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole("button", { name: /^Confirmar$/i })).toBeEnabled({ timeout: 20_000 })
}
