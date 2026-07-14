"use client"

import { useState } from "react"
import { verifyManagerPinAction } from "@/app/actions/verify-manager-pin"
import { PIN_LENGTH, isValidPin } from "@/lib/auth-pin"
import { getSupabaseClient, SUPABASE_CONFIG_ERROR } from "@/lib/supabase"
import { Button } from "@/components/ui/button"
import { PinInput } from "@/components/pin-input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AlertTriangle } from "lucide-react"

export type ManagerPinApprovalResult = {
  approverId: string
  approverName: string
  approverRole: "GERENTE" | "DISTRIBUIDOR"
}

type Props = {
  open: boolean
  onClose: () => void
  onApproved: (result: ManagerPinApprovalResult) => void
}

export function ManagerPinApprovalDialog({ open, onClose, onApproved }: Props) {
  const [pin, setPin] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleClose = () => {
    if (submitting) return
    setPin("")
    setError(null)
    onClose()
  }

  const handleSubmit = async () => {
    setError(null)
    if (!isValidPin(pin)) {
      setError(`El PIN debe tener exactamente ${PIN_LENGTH} dígitos numéricos.`)
      return
    }

    const client = getSupabaseClient()
    if (!client) {
      setError(SUPABASE_CONFIG_ERROR)
      return
    }

    const { data: sessionData } = await client.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      setError("Sesión expirada. Vuelva a iniciar sesión.")
      return
    }

    setSubmitting(true)
    const result = await verifyManagerPinAction(token, pin)
    setSubmitting(false)

    if (!result.ok) {
      setError(result.error)
      return
    }

    onApproved({
      approverId: result.approverId,
      approverName: result.approverName,
      approverRole: result.approverRole,
    })
    setPin("")
    setError(null)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aprobación del Gerente</DialogTitle>
          <DialogDescription>
            La merma supera el 10%. Un Gerente o Distribuidor debe autorizar con su PIN de 6 dígitos.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">PIN de autorización ({PIN_LENGTH} dígitos)</Label>
            <PinInput
              value={pin}
              onChange={(value) => {
                setError(null)
                setPin(value)
              }}
            />
          </div>
          {error && (
            <p className="text-xs text-destructive flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || pin.length !== PIN_LENGTH}
          >
            {submitting ? "Verificando…" : "Autorizar merma"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
