/**
 * Auditoría estática: detecta columnas camelCase en literales de consultas Supabase
 * contra tablas PostgreSQL con snake_case.
 *
 * Uso: npm run audit:supabase-columns
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const ROOT = join(import.meta.dirname, "..")
const TABLES = new Set([
  "job_orders",
  "waste_logs",
  "job_order_mix_lines",
  "job_order_processives",
  "job_order_pieces",
])

const KNOWN_CAMEL_COLUMNS = new Set([
  "orderNum",
  "colorCode",
  "colorName",
  "targetWeight",
  "realPrepared",
  "confirmedAt",
  "suggestedPrice",
  "workshopId",
  "organizationId",
  "createdAt",
  "jobOrderId",
  "wasteAmount",
  "realAmount",
])

const SCAN_DIRS = ["app", "components", "lib", "scripts"]
const SKIP = new Set(["node_modules", ".next"])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walk(full, out)
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith("audit-supabase-column-casing.ts")) {
      out.push(full)
    }
  }
  return out
}

type Finding = { file: string; line: number; table: string; column: string; text: string }

function isBadColumn(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || trimmed === "*") return false
  if (KNOWN_CAMEL_COLUMNS.has(trimmed)) return true
  return /[a-z][A-Z]/.test(trimmed)
}

function columnsFromSelectLiteral(literal: string): string[] {
  return literal.split(",").map((c) => c.trim().split(/\s+/)[0] ?? "")
}

function auditQuotedColumns(line: string, table: string, file: string, lineNo: number): Finding[] {
  const findings: Finding[] = []
  const patterns: Array<{ re: RegExp; group: number }> = [
    { re: /\.select\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
    { re: /\.eq\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
    { re: /\.neq\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
    { re: /\.gte\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
    { re: /\.lte\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
    { re: /\.order\s*\(\s*["'`]([^"'`]+)["'`]/g, group: 1 },
  ]

  for (const { re, group } of patterns) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(line)) !== null) {
      const literal = m[group]!
      const cols = literal.includes(",") ? columnsFromSelectLiteral(literal) : [literal]
      for (const col of cols) {
        if (isBadColumn(col)) {
          findings.push({ file, line: lineNo, table, column: col, text: line.trim() })
        }
      }
    }
  }

  return findings
}

function auditInsertKeys(block: string, table: string, file: string, startLine: number): Finding[] {
  const findings: Finding[] = []
  const keyRe = /^\s*([a-zA-Z_][\w]*)\s*:/gm
  let m: RegExpExecArray | null
  while ((m = keyRe.exec(block)) !== null) {
    const key = m[1]!
    if (isBadColumn(key)) {
      const lineOffset = block.slice(0, m.index).split("\n").length - 1
      findings.push({
        file,
        line: startLine + lineOffset,
        table,
        column: key,
        text: `(insert/update key) ${key}`,
      })
    }
  }
  return findings
}

function auditFile(path: string): Finding[] {
  const rel = relative(ROOT, path)
  const content = readFileSync(path, "utf8")
  const lines = content.split(/\r?\n/)
  const findings: Finding[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const tableMatch = line.match(/\.from\(\s*["']([^"']+)["']\s*\)/)
    if (!tableMatch || !TABLES.has(tableMatch[1]!)) continue

    const table = tableMatch[1]!
    findings.push(...auditQuotedColumns(line, table, rel, i + 1))

    if (/\.(insert|update|upsert)\s*\(\s*\{/.test(line)) {
      const blockLines = [line]
      let depth = (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length
      let j = i + 1
      while (j < lines.length && depth > 0) {
        blockLines.push(lines[j]!)
        depth += (lines[j]!.match(/\{/g) ?? []).length - (lines[j]!.match(/\}/g) ?? []).length
        j++
      }
      findings.push(...auditInsertKeys(blockLines.join("\n"), table, rel, i + 1))
    }
  }

  return findings
}

function main() {
  const files = SCAN_DIRS.flatMap((d) => walk(join(ROOT, d)))
  const all = files.flatMap(auditFile)

  if (all.length === 0) {
    console.log("OK: no se detectaron columnas camelCase en literales Supabase (job_orders / waste_logs).")
    process.exit(0)
  }

  console.error("Discrepancias camelCase vs snake_case en consultas Supabase:\n")
  for (const f of all) {
    console.error(`  ${f.file}:${f.line} [${f.table}.${f.column}] ${f.text}`)
  }
  process.exit(1)
}

main()
