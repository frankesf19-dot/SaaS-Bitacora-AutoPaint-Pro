import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { expect } from "@playwright/test"
import { loadEnvLocal, requireEnv } from "./env"
import type { RbacTestSuite } from "./rbac-bootstrap"

export const DASHBOARD_METRICS_ORDER_PREFIX = "E2E-DASH-METRICS"

export function getSupabaseAdmin(): SupabaseClient {
  loadEnvLocal()
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL")
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY")
  return createClient(url, serviceKey, { auth: { persistSession: false } })
}

/** Inserta una OT cerrada en el mes indicado para validar ingresos del dashboard. */
export async function seedDashboardRevenueFixture(
  suite: RbacTestSuite,
  suggestedPrice = 15_890.5,
  confirmedAt?: string
): Promise<{ orderId: string; orderNum: string; workshopName: string }> {
  const admin = getSupabaseAdmin()
  const orderNum = `${DASHBOARD_METRICS_ORDER_PREFIX}-${Date.now()}`
  const confirmedIso =
    confirmedAt ??
    new Date(new Date().getFullYear(), new Date().getMonth(), 15, 12, 0, 0).toISOString()

  await admin
    .from("workshops")
    .update({ city_label: "Ciudad de México" })
    .eq("id", suite.workshopA.id)
    .eq("organization_id", suite.orgId)

  const { data, error } = await admin
    .from("job_orders")
    .insert({
      organization_id: suite.orgId,
      workshop_id: suite.workshopA.id,
      order_num: orderNum,
      status: "completed",
      client: "Cliente E2E Dashboard",
      piramide: "A-1",
      ot_type: "NORMAL",
      service_source: "Cliente E2E Dashboard",
      advisor_consultant: "Playwright",
      brand: "Toyota",
      line: "Corolla",
      year: "2024",
      plates: "E2E-DASH",
      color_code: "040",
      color_name: "Blanco",
      painter: "E2E Dashboard",
      vehicle_size: "Compacto",
      vehicle_label: "Toyota Corolla 2024",
      target_weight: 500,
      real_prepared: 500,
      suggested_price: suggestedPrice,
      confirmed_at: confirmedIso,
      created_at: confirmedIso,
    })
    .select("id")
    .single()

  if (error || !data?.id) {
    throw new Error(`No se pudo sembrar OT de dashboard: ${error?.message ?? "sin id"}`)
  }

  return { orderId: data.id as string, orderNum, workshopName: suite.workshopA.name }
}

export async function cleanupDashboardMetricsFixtures(orgId: string) {
  const admin = getSupabaseAdmin()
  const { data: orders } = await admin
    .from("job_orders")
    .select("id")
    .eq("organization_id", orgId)
    .like("order_num", `${DASHBOARD_METRICS_ORDER_PREFIX}%`)

  const ids = (orders ?? []).map((o) => o.id as string)
  if (ids.length === 0) return

  await admin.from("waste_logs").delete().in("job_order_id", ids)
  await admin.from("job_order_pieces").delete().in("job_order_id", ids)
  await admin.from("job_order_mix_lines").delete().in("job_order_id", ids)
  await admin.from("job_order_processives").delete().in("job_order_id", ids)
  await admin.from("job_orders").delete().in("id", ids)
}

/** Parsea montos MXN del dashboard (ej. "$15,890.50" o "$0.00"). */
export function parseDashboardCurrency(raw: string | null | undefined): number {
  if (!raw) return 0
  const normalized = raw
    .replace(/\s/g, "")
    .replace(/[^\d,.-]/g, "")
    .replace(/,/g, "")
  const value = Number.parseFloat(normalized)
  return Number.isFinite(value) ? value : 0
}

export async function goToCorporateDashboard(page: import("@playwright/test").Page) {
  await page.goto("/")
  await page.getByRole("button", { name: /Dashboard/i }).click()
  await page.getByText(/Vista corporativa|Ranking eficiencia talleres|Ingresos de la red/i).first().waitFor({
    state: "visible",
    timeout: 60_000,
  })
  await page.getByText(/Cargando estadísticas corporativas/i).waitFor({ state: "hidden", timeout: 60_000 }).catch(() => {
    /* ya hidratado */
  })
}

export function efficiencyRankingCard(page: import("@playwright/test").Page) {
  return page.locator("div.rounded-xl.border").filter({ hasText: "Ranking eficiencia talleres" }).first()
}

export function networkRevenueCard(page: import("@playwright/test").Page) {
  return page.locator("div.rounded-xl.border").filter({ hasText: "Ingresos de la red" }).first()
}

export async function readEfficiencyChartLabels(page: import("@playwright/test").Page): Promise<string[]> {
  const ranking = efficiencyRankingCard(page)
  await expect(ranking.getByText("Sin datos para este periodo")).not.toBeVisible({ timeout: 60_000 })

  const tickTexts = ranking.locator(".recharts-yAxis text")
  await expect(tickTexts.first()).toBeVisible({ timeout: 30_000 })
  return (await tickTexts.allTextContents()).map((t) => t.trim()).filter(Boolean)
}
