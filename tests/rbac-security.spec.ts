import { test, expect } from "@playwright/test"
import { readRbacSuite } from "./helpers/rbac-bootstrap"
import {
  assertReportsAccessible,
  assertReportsBlocked,
  fillManagerPinInDialog,
  loginWithCredentials,
  assertCriticalWasteApproved,
} from "./helpers/rbac-auth"
import { advanceWizardToStep6WithCriticalWaste } from "./helpers/rbac-wizard"
import { openNewBitacoraWizard } from "./helpers/wizard"
import { UI } from "./helpers/labels"

test.describe("RBAC y seguridad — control de accesos", () => {
  test.describe.configure({ mode: "serial" })

  const suite = readRbacSuite()

  test("BITACORISTA: puede crear OT y no accede a reportes financieros", async ({ page }) => {
    await loginWithCredentials(page, suite.bitacorista, {
      expectLanding: UI.newBitacora,
    })

    await openNewBitacoraWizard(page)
    await expect(page.getByRole("heading", { name: UI.newWorkOrder })).toBeVisible()

    await assertReportsBlocked(page)

    await expect(page.getByText(/Auditoría y Mermas|Rentabilidad por Unidad/i)).not.toBeVisible()
  })

  test("GERENTE: accede a reportes y autoriza merma crítica con su PIN en paso 6", async ({ page }) => {
    test.setTimeout(180_000)
    await loginWithCredentials(page, suite.bitacorista, {
      expectLanding: UI.newBitacora,
    })
    await advanceWizardToStep6WithCriticalWaste(page)

    await page.getByRole("button", { name: /Aprobación del Gerente \(Introducir PIN\)/i }).first().click()
    await fillManagerPinInDialog(page, suite.gerente.pin)
    await assertCriticalWasteApproved(page)

    await page.context().clearCookies()
    await page.evaluate(() => {
      window.localStorage.clear()
      window.sessionStorage.clear()
    })

    await loginWithCredentials(page, suite.gerente, {
      expectLanding: /Dashboard|Centro de Reportes/i,
    })
    await assertReportsAccessible(page)

    await page.goto("/?view=reportes")
    await expect(page.getByRole("button", { name: /Generar|Generate/i }).first()).toBeVisible()
    await expect(page.getByText(/Auditoría y Mermas|waste/i).first()).toBeVisible()
  })

  test("DISTRIBUIDOR: puede cambiar entre sucursales; GERENTE solo ve su sede", async ({ page }) => {
    await loginWithCredentials(page, suite.distribuidor, {
      expectLanding: /Dashboard|Todos/i,
    })

    await expect(page.locator("header").getByText(/Seleccionar Taller/i)).toBeVisible()

    await page.locator("header").getByRole("button").filter({ hasText: /Todos|All/i }).first().click()
    await page.getByRole("menuitem", { name: suite.workshopA.name }).click()
    await expect(page.locator("header")).toContainText(suite.workshopA.name, { timeout: 15_000 })

    await page.locator("header").getByRole("button").filter({ hasText: suite.workshopA.name }).first().click()
    await page.getByRole("menuitem", { name: suite.workshopB.name }).click()
    await expect(page.locator("header")).toContainText(suite.workshopB.name, { timeout: 15_000 })

    await page.locator("header").getByRole("button").filter({ hasText: suite.workshopB.name }).first().click()
    await page.getByRole("menuitem", { name: /Todos|All/i }).click()
    await expect(page.locator("header")).toContainText(/Todos|All/i)

    await page.context().clearCookies()
    await page.evaluate(() => {
      window.localStorage.clear()
      window.sessionStorage.clear()
    })

    await loginWithCredentials(page, suite.gerente, {
      expectLanding: /Dashboard/i,
    })
    await expect(page.locator("header").getByText(/Seleccionar Taller/i)).not.toBeVisible()
    await expect(page.locator("header")).toContainText(suite.workshopA.name, { timeout: 15_000 })
    await expect(page.locator("header").getByRole("button", { name: suite.workshopB.name })).toHaveCount(0)
  })
})
