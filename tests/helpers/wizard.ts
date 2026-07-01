import { expect, type Locator, type Page } from "@playwright/test"
import { parseEmailUsername } from "../../lib/login-email"
import { UI, fieldInput, fillField } from "./labels"
import { readTestCredentials } from "./test-session"
import type { FormulaExpectation } from "./formula-expectations"

export const TARGET_FORMULA_CODE = "41V"
export const TARGET_FORMULA_LABEL = "41V · Rojo Soul Mazda"
export const DECOY_FORMULA_CODE = process.env.E2E_DECOY_FORMULA_CODE?.trim() || "YN"
export const DECOY_FORMULA_NAME_PATTERN = /Blanco Alpino|Gris Oxford/i

export async function loginAsTestUser(page: Page) {
  const { email, pin } = readTestCredentials()
  const username = parseEmailUsername(email)

  await page.addInitScript(() => {
    window.localStorage.setItem("yatu-language", "es")
  })

  await page.goto("/login")
  await page.getByLabel("Usuario").fill(username)

  for (const digit of pin) {
    await page.getByRole("button", { name: digit, exact: true }).click()
  }

  await page.getByRole("button", { name: UI.enter }).click()
  await expect(page.getByRole("button", { name: UI.newBitacora })).toBeVisible({ timeout: 60_000 })
}

export async function openNewBitacoraWizard(page: Page) {
  await page.getByRole("button", { name: UI.newBitacora }).click()
  await expect(page.getByRole("heading", { name: UI.newWorkOrder })).toBeVisible()
}

export async function fillCombobox(page: Page, label: RegExp, value: string) {
  const input = fieldInput(page, label)
  await input.click()
  await input.fill(value)
  await page.getByRole("button", { name: value, exact: true }).click()
}

export async function pickFormulaSuggestion(page: Page, label: RegExp, query: string, pickText: RegExp | string) {
  const input = fieldInput(page, label)
  await input.click()
  const responseWait = page
    .waitForResponse(
      (response) => response.url().includes("paint_formulas") && response.status() === 200,
      { timeout: 20_000 }
    )
    .catch(() => null)
  await input.fill(query)
  await responseWait
  const option = page.getByRole("button").filter({ hasText: pickText }).first()
  await expect(option).toBeVisible({ timeout: 20_000 })
  await option.click()
}

export async function fillVehicleStep1(page: Page) {
  const unique = Date.now().toString().slice(-6)

  await fillField(page, UI.orderNum, `E2E-${unique}`)
  await fillCombobox(page, UI.client, "Mapfre Seguros")
  await fillField(page, UI.advisor, "Asesor E2E")
  await fillField(page, UI.pyramid, "A")
  await fillCombobox(page, UI.brand, "Volkswagen")
  await fillCombobox(page, UI.line, "Jetta")
  await fillCombobox(page, UI.year, "2024")
  await fillField(page, UI.plates, `E2E${unique}`)

  await pickFormulaSuggestion(page, UI.colorCode, TARGET_FORMULA_CODE, /41V.*Rojo Soul Mazda/i)
  await expect(fieldInput(page, UI.colorCode)).toHaveValue(/41V/i)
  await expect(fieldInput(page, UI.colorName)).toHaveValue(/Rojo Soul Mazda/i)

  const painterSelect = page.locator("select").filter({ has: page.locator("option", { hasText: UI.painterSelect }) })
  if (await painterSelect.count()) {
    const options = painterSelect.locator("option")
    if ((await options.count()) > 1) {
      await painterSelect.selectOption({ index: 1 })
    }
  }
}

export async function goToNextWizardStep(page: Page) {
  await page.getByRole("button", { name: UI.next, exact: true }).click()
}

export async function addPieceAndContinue(page: Page) {
  await fillCombobox(page, UI.piece, "Cofre")
  await fieldInput(page, UI.mode).selectOption("internal")
  await page.locator("button", { hasText: "+" }).first().click()
  await expect(page.getByText(/Cofre/)).toBeVisible()
  await goToNextWizardStep(page)
  await expect(page.getByText(UI.step3)).toBeVisible({ timeout: 20_000 })
}

export async function waitForMixIngredients(page: Page) {
  await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 30_000 })
}

export async function readMixProductCodes(page: Page): Promise<string[]> {
  const rows = page.locator("table tbody tr")
  const count = await rows.count()
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    const code = (await rows.nth(i).locator("td").first().innerText()).trim()
    if (code) codes.push(code)
  }
  return codes
}

export async function assertMixMatchesFormula(page: Page, expected: FormulaExpectation) {
  await page.getByText(/Calculando ingredientes/i).waitFor({ state: "hidden", timeout: 30_000 }).catch(() => undefined)
  await waitForMixIngredients(page)

  const formulaSelect = page.locator("select").filter({ has: page.locator("option", { hasText: TARGET_FORMULA_CODE }) })
  await expect(formulaSelect).toHaveValue(new RegExp(`${TARGET_FORMULA_CODE}.*Rojo Soul Mazda`, "i"))

  const codes = await readMixProductCodes(page)
  expect(codes.length).toBeGreaterThan(0)

  for (const code of expected.productCodes) {
    expect(codes, `Falta el ingrediente ${code} de ${expected.clientCode}`).toContain(code)
  }

  return codes
}

export async function assertMixDoesNotMatchDecoy(
  codes: string[],
  target: FormulaExpectation,
  decoy: FormulaExpectation
) {
  const targetSet = new Set(target.productCodes.map((c) => c.toUpperCase()))
  const decoyOnly = decoy.productCodes.filter((c) => !targetSet.has(c.toUpperCase()))
  const overlap = codes.filter((c) => decoyOnly.includes(c))

  const sameAsDecoy =
    decoy.productCodes.length > 0 &&
    decoy.productCodes.every((code) => codes.includes(code)) &&
    codes.length === decoy.productCodes.length

  expect(sameAsDecoy, "La mezcla cargada coincide por completo con la fórmula decoy (regresión)").toBe(
    false
  )

  if (decoyOnly.length > 0) {
    expect(
      overlap.length,
      `Ingredientes exclusivos de la fórmula decoy detectados: ${overlap.join(", ")}`
    ).toBeLessThan(decoyOnly.length)
  }
}
