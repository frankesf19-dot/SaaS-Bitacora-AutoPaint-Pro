import { expect, type Page } from "@playwright/test"
import {
  addPieceAndContinue,
  fillVehicleStep1,
  goToNextWizardStep,
  openNewBitacoraWizard,
  waitForMixIngredients,
} from "./wizard"
import { fieldInput } from "./labels"

/** Avanza el wizard hasta el paso 6 con merma crítica (>10 %). */
export async function advanceWizardToStep6WithCriticalWaste(page: Page) {
  await openNewBitacoraWizard(page)
  await fillVehicleStep1(page)
  await goToNextWizardStep(page)
  await addPieceAndContinue(page)
  await waitForMixIngredients(page)

  const targetInput = fieldInput(page, /Cantidad objetivo|Target weight/i)
  await targetInput.fill("25")
  await targetInput.blur()
  await page.getByText(/Calculando ingredientes/i).waitFor({ state: "hidden", timeout: 30_000 }).catch(() => undefined)
  await page.waitForTimeout(800)

  const realPrepared = fieldInput(page, /Cantidad real preparada|Actual prepared/i)
  await realPrepared.fill("40")
  await realPrepared.blur()
  await page.waitForTimeout(400)

  await expect(page.getByText(/Stock insuficiente/i)).not.toBeVisible({ timeout: 5_000 }).catch(() => undefined)

  const saveMix = page.getByRole("button", { name: /GUARDAR MEZCLA/i })
  if (await saveMix.isEnabled()) {
    await saveMix.click()
    await page.waitForTimeout(800)
  }

  const nextButton = page.getByRole("button", { name: /^Siguiente$/i })
  await expect(nextButton).toBeEnabled({ timeout: 30_000 })

  for (let step = 0; step < 3; step++) {
    await goToNextWizardStep(page)
    await page.waitForTimeout(600)
  }

  await expect(page.getByText(/Paso 6 de 6|Step 6 of 6/i)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/Merma de preparación/i)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/Aprobación de Gerente Requerida|10\s*%/i).first()).toBeVisible()
}
