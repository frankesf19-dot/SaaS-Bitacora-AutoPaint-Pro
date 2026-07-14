"use client"

import { useSession } from "@/components/session-provider"
import { can } from "@/lib/permissions"
import { FormulasTechnicalView } from "@/components/formulas-technical-view"

export function FormulasView({
  organizationId,
  workshopId,
}: {
  organizationId: string
  workshopId?: string
}) {
  const session = useSession()
  const readOnly = !can(session.role, "formulas.manage_catalog")
  const sessionOrganizationId = session.organizationId
  return (
    <FormulasTechnicalView
      organizationId={sessionOrganizationId || organizationId}
      workshopId={workshopId}
      readOnly={readOnly}
    />
  )
}

