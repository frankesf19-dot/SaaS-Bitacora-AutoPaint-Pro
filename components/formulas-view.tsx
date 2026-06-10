"use client"

import { useSession } from "@/components/session-provider"
import { can } from "@/lib/permissions"
import { FormulasTechnicalView } from "@/components/formulas-technical-view"

export function FormulasView() {
  const session = useSession()
  const readOnly = !can(session.role, "formulas.manage_catalog")
  return <FormulasTechnicalView readOnly={readOnly} />
}

