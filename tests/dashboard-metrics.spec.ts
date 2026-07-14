import { test, expect } from "@playwright/test"
import { readRbacSuite } from "./helpers/rbac-bootstrap"
import { loginWithCredentials } from "./helpers/rbac-auth"
import {
  cleanupDashboardMetricsFixtures,
  efficiencyRankingCard,
  goToCorporateDashboard,
  networkRevenueCard,
  parseDashboardCurrency,
  readEfficiencyChartLabels,
  seedDashboardRevenueFixture,
} from "./helpers/dashboard-metrics"

test.describe("Dashboard corporativo — métricas", () => {
  test.describe.configure({ mode: "serial" })

  const suite = readRbacSuite()

  test.beforeAll(async () => {
    await cleanupDashboardMetricsFixtures(suite.orgId)
  })

  test.afterAll(async () => {
    await cleanupDashboardMetricsFixtures(suite.orgId)
  })

  test("DISTRIBUIDOR: etiquetas de talleres e ingresos de red con OTs cerradas", async ({ page }) => {
    test.setTimeout(180_000)

    await loginWithCredentials(page, suite.distribuidor, {
      expectLanding: /Dashboard|Vista corporativa|Todos/i,
    })
    await goToCorporateDashboard(page)

    await expect(page.getByText("Vista corporativa")).toBeVisible()
    await expect(page.getByText("Total red").first()).toBeVisible()

    const monthAnchor = new Date(new Date().getFullYear(), new Date().getMonth(), 15, 12, 0, 0)
    await seedDashboardRevenueFixture(suite, 15_890.5, monthAnchor.toISOString())
    await page.reload()
    await goToCorporateDashboard(page)

    const ranking = efficiencyRankingCard(page)
    await expect(ranking).toBeVisible()

    const labels = await readEfficiencyChartLabels(page)
    expect(labels.length).toBeGreaterThan(0)

    const knownWorkshopPattern = /Portales|Monarquia|Florida|Lindavista|E2E RBAC/i
    const hasWorkshopName = labels.some((label) => knownWorkshopPattern.test(label))
    expect(hasWorkshopName, `Etiquetas del gráfico: ${labels.join(" | ")}`).toBe(true)

    const ciudadMexicoOnly = labels.length > 0 && labels.every((label) => label === "Ciudad de México")
    expect(ciudadMexicoOnly, "El eje no debe mostrar solo 'Ciudad de México' repetido").toBe(false)
    await expect(ranking.getByText("Ciudad de México")).not.toBeVisible()

    const revenue = networkRevenueCard(page)
    await expect(revenue).toBeVisible()
    const amountText = await revenue.locator("p.text-3xl").first().textContent()
    const amount = parseDashboardCurrency(amountText)
    expect(amount, `Ingresos de la red mostró: ${amountText}`).toBeGreaterThan(0)
  })
})
