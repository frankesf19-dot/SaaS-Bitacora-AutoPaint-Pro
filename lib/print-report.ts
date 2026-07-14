import type { Language } from "@/lib/i18n"
import { formatCurrency } from "@/lib/format"
import { formatDateTimePrint, localePrint, tPrint } from "@/lib/i18n/print"

function withCacheBuster(url: string): string {
  const sep = url.includes("?") ? "&" : "?"
  return `${url}${sep}v=${Date.now()}`
}

export function openReportPrintWindow(input: {
  title: string
  subtitle: string
  scopeLabel: string
  periodLabel: string
  /** Nombre comercial de la organización (cabecera del PDF) */
  organizationName: string
  logoUrl?: string | null
  lang?: Language
  summaryHtml?: string
  tableHeadHtml: string
  tableBodyHtml: string
  footerNote?: string
}) {
  const w = window.open("", "_blank")
  if (!w) return

  const lang = input.lang
  const dateLabel = formatDateTimePrint(lang)
  const htmlLang = lang === "zh" ? "zh-Hans" : lang ?? "es"
  const scopeLabel = tPrint("reports.scope", lang)
  const periodLabel = tPrint("reports.period", lang)
  const pdfHint = tPrint("reports.gallery.printPdfHint", lang)
  const logoSrc = input.logoUrl?.trim() ? withCacheBuster(input.logoUrl.trim()) : null
  const logoBlock = logoSrc
    ? `<img class="logo" src="${escapeAttr(logoSrc)}" alt="" crossorigin="anonymous" />`
    : `<div class="logo-fallback">${escapeHtml(input.organizationName.slice(0, 3).toUpperCase())}</div>`

  w.document.open()
  w.document.write(`<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(input.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Noto+Sans+SC:wght@400;600;700&display=swap" />
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Inter, "Noto Sans SC", "Segoe UI", Arial, sans-serif;
      padding: 0;
      margin: 0;
      color: #18181b;
      font-size: 11px;
    }
    .report-header {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid #e4e4e7;
    }
    .logo {
      max-height: 52px;
      max-width: 160px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .logo-fallback {
      width: 52px;
      height: 52px;
      border-radius: 10px;
      background: #0284c7;
      color: #fff;
      font-weight: 800;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .header-text { min-width: 0; }
    .branch-name { font-size: 15px; font-weight: 700; line-height: 1.25; }
    .gen-date { font-size: 10px; color: #52525b; margin-top: 2px; }
    h1 { font-size: 18px; margin: 0 0 4px; font-weight: 700; }
    .meta { font-size: 10px; color: #52525b; margin-bottom: 10px; line-height: 1.5; }
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin: 10px 0 14px;
    }
    .kpi {
      border: 1px solid #e4e4e7;
      border-radius: 8px;
      padding: 8px 12px;
      min-width: 160px;
      background: #fafafa;
    }
    .kpi-label { font-size: 9px; text-transform: uppercase; color: #71717a; letter-spacing: 0.04em; }
    .kpi-value { font-size: 16px; font-weight: 700; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #e4e4e7; padding: 5px 7px; vertical-align: top; }
    th { background: #f4f4f5; text-align: left; font-size: 9px; text-transform: uppercase; color: #52525b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .footer { margin-top: 14px; font-size: 9px; color: #71717a; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <header class="report-header">
    ${logoBlock}
    <div class="header-text">
      <div class="branch-name">${escapeHtml(input.organizationName)}</div>
      <div class="gen-date">${escapeHtml(dateLabel)}</div>
    </div>
  </header>
  <h1>${escapeHtml(input.title)}</h1>
  <p class="meta">
    ${escapeHtml(input.subtitle)}<br/>
    ${escapeHtml(scopeLabel)} ${escapeHtml(input.scopeLabel)} · ${escapeHtml(periodLabel)} ${escapeHtml(input.periodLabel)}
  </p>
  ${input.summaryHtml ? `<div class="summary">${input.summaryHtml}</div>` : ""}
  <table>
    <thead><tr>${input.tableHeadHtml}</tr></thead>
    <tbody>${input.tableBodyHtml}</tbody>
  </table>
  ${input.footerNote ? `<p class="footer">${escapeHtml(input.footerNote)}</p>` : ""}
  <p class="footer">${escapeHtml(pdfHint)}</p>
  <script>
    window.addEventListener("load", function () {
      window.setTimeout(function () { window.print(); }, ${logoSrc ? 350 : 120});
    });
  </script>
</body>
</html>`)
  w.document.close()
  w.focus()
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, "&#39;")
}

export function moneyCell(value: number, lang?: Language): string {
  return formatCurrency(value, localePrint(lang))
}

export function numCell(value: number, decimals = 2, lang?: Language): string {
  if (!Number.isFinite(value)) return "—"
  return value.toLocaleString(localePrint(lang), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}
