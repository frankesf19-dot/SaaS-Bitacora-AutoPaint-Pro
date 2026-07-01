import { test, expect } from "@playwright/test"
import {
  fetchFormulaExpectationByClientCode,
  type FormulaExpectation,
} from "./helpers/formula-expectations"
import {
  DECOY_FORMULA_CODE,
  TARGET_FORMULA_CODE,
  addPieceAndContinue,
  assertMixDoesNotMatchDecoy,
  assertMixMatchesFormula,
  fillVehicleStep1,
  goToNextWizardStep,
  loginAsTestUser,
  openNewBitacoraWizard,
  readMixProductCodes,
  waitForMixIngredients,
} from "./helpers/wizard"

test.describe("Wizard Paso 3 — selección de fórmula", () => {
  let targetFormula: FormulaExpectation
  let decoyFormula: FormulaExpectation | null

  test.beforeAll(async () => {
    const target = await fetchFormulaExpectationByClientCode(TARGET_FORMULA_CODE)
    if (!target || target.productCodes.length === 0) {
      throw new Error(
        `No se encontró la fórmula ${TARGET_FORMULA_CODE} con componentes en Supabase.`
      )
    }
    targetFormula = target
    decoyFormula = await fetchFormulaExpectationByClientCode(DECOY_FORMULA_CODE)
  })

  test("carga ingredientes de 41V · Rojo Soul Mazda al llegar al Paso 3", async ({ page }) => {
    await loginAsTestUser(page)
    await openNewBitacoraWizard(page)
    await fillVehicleStep1(page)
    await goToNextWizardStep(page)
    await expect(page.getByText("Paso 2 de 6")).toBeVisible()
    await addPieceAndContinue(page)

    const codes = await assertMixMatchesFormula(page, targetFormula)

    if (decoyFormula && decoyFormula.productCodes.length > 0) {
      await assertMixDoesNotMatchDecoy(codes, targetFormula, decoyFormula)
    }

    await expect(page.getByText(/Blanco Alpino VW/i)).not.toBeVisible()
  })

  test("actualiza ingredientes al cambiar la fórmula en el selector del Paso 3", async ({ page }) => {
    test.skip(!decoyFormula || decoyFormula.productCodes.length === 0, "Sin fórmula decoy en Supabase")

    await loginAsTestUser(page)
    await openNewBitacoraWizard(page)
    await fillVehicleStep1(page)
    await goToNextWizardStep(page)
    await addPieceAndContinue(page)
    await waitForMixIngredients(page)

    const formulaSelect = page.locator("select").filter({ has: page.locator(`option[value*="${DECOY_FORMULA_CODE}"]`) })
    const decoyOption = formulaSelect.locator("option").filter({ hasText: DECOY_FORMULA_CODE }).first()
    const decoyValue = await decoyOption.getAttribute("value")
    expect(decoyValue).toBeTruthy()
    await formulaSelect.selectOption(decoyValue!)
    await page.waitForTimeout(800)

    const decoyCodes = await readMixProductCodes(page)
    expect(decoyCodes.length).toBeGreaterThan(0)

    const targetOption = formulaSelect.locator("option").filter({ hasText: TARGET_FORMULA_CODE }).first()
    const targetValue = await targetOption.getAttribute("value")
    expect(targetValue).toBeTruthy()
    await formulaSelect.selectOption(targetValue!)
    await page.waitForFunction(
      (expectedCode) => {
        const firstCell = document.querySelector("table tbody tr td")
        return Boolean(firstCell?.textContent?.trim())
      },
      targetFormula.productCodes[0],
      { timeout: 20_000 }
    )

    const codes = await assertMixMatchesFormula(page, targetFormula)
    await assertMixDoesNotMatchDecoy(codes, targetFormula, decoyFormula!)
  })
})
