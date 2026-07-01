import { test, expect } from "@playwright/test"
import { readRbacSuite } from "./helpers/rbac-bootstrap"
import { loginWithCredentials } from "./helpers/rbac-auth"
import {
  assertGerenteOnlyRowActions,
  assertInactiveLoginBlocked,
  assertProfileInactiveByEmail,
  assertRoleOptions,
  clearAppSession,
  deactivateMemberInTable,
  getBranchCombobox,
  goToSettings,
  randomTeamUsername,
  registerTeamMember,
  selectRole,
  TEST_MEMBER_PIN,
  teamMemberEmail,
} from "./helpers/delegated-admin"

test.describe("Administración delegada — Configuración", () => {
  test.describe.configure({ mode: "serial" })

  const suite = readRbacSuite()

  test("DISTRIBUIDOR: solo registra Gerentes, acciones acotadas y desactivación lógica", async ({ page }) => {
    test.setTimeout(180_000)

    const gerenteUsername = randomTeamUsername("e2e-deleg-gerente")
    const gerenteName = `E2E Gerente Delegado ${Date.now()}`

    await loginWithCredentials(page, suite.distribuidor, {
      expectLanding: /Dashboard|Todos/i,
    })
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/)
    await goToSettings(page)

    await expect(page.getByText("Alta de talleres")).toBeVisible()
    await expect(page.getByText("Mi Red de Talleres")).toBeVisible()

    await assertRoleOptions(page, ["Gerente"])

    await registerTeamMember(page, {
      name: gerenteName,
      username: gerenteUsername,
      pin: TEST_MEMBER_PIN,
      role: /Gerente/i,
    })

    const gerenteEmail = teamMemberEmail(gerenteUsername)
    await expect(page.locator("table tbody tr").filter({ hasText: gerenteEmail })).toBeVisible()

    await assertGerenteOnlyRowActions(page)

    await deactivateMemberInTable(page, gerenteEmail)
    await assertProfileInactiveByEmail(gerenteEmail)

    await clearAppSession(page)
    await assertInactiveLoginBlocked(page, gerenteUsername, TEST_MEMBER_PIN)
  })

  test("GERENTE: sin red de talleres, sucursal fija y desactivación local", async ({ page }) => {
    test.setTimeout(180_000)

    const pintorUsername = randomTeamUsername("e2e-deleg-pintor")
    const pintorName = `E2E Pintor Delegado ${Date.now()}`

    await loginWithCredentials(page, suite.gerente, {
      expectLanding: /Dashboard/i,
    })
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/)
    await goToSettings(page)

    await expect(page.getByText("Alta de talleres")).not.toBeVisible()
    await expect(page.getByText("Mi Red de Talleres")).not.toBeVisible()
    await expect(page.getByText("Talleres activos")).not.toBeVisible()

    await assertRoleOptions(page, ["Administrador", "Bitacorista", "Pintor"])

    const branchCombo = await getBranchCombobox(page)
    await expect(branchCombo).toBeDisabled()
    await expect(branchCombo).toContainText(suite.workshopA.name)

    await selectRole(page, /Pintor/i)
    await registerTeamMember(page, {
      name: pintorName,
      username: pintorUsername,
      pin: TEST_MEMBER_PIN,
    })

    const pintorEmail = teamMemberEmail(pintorUsername)
    const pintorRow = page.locator("table tbody tr").filter({ hasText: pintorEmail })
    await expect(pintorRow).toBeVisible()
    await expect(pintorRow.getByRole("button", { name: /Desactivar/i })).toBeVisible()

    await deactivateMemberInTable(page, pintorEmail)
    await assertProfileInactiveByEmail(pintorEmail)

    await clearAppSession(page)
    await assertInactiveLoginBlocked(page, pintorUsername, TEST_MEMBER_PIN)
  })
})
